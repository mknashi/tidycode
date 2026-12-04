import { isDesktop } from '../../../utils/platform.js';
import { normalizeProfile, validateKey } from './profiles.js';
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_OUTPUT_CHARS = 1024 * 1024;
export function httpError(status) {
  const reason = ({401:'Authentication failed. Re-enter the API key.',403:'Access denied. Check model access and permissions.',404:'Endpoint or model not found. Check the base URL and model ID.',429:'Rate or usage limit reached. Check the provider account.'})[status] || 'Check the model, request compatibility and provider configuration.';
  return new Error(`Provider returned HTTP ${status}. ${reason} The request was not retried.`);
}
export function createResponseParser(stream, onChunk = () => {}) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0, buffer = '', data = [], output = '', completed = false, usage = null;
  const addText = text => {
    if (typeof text !== 'string') throw new Error('The provider returned unsupported content. Text chat is required.');
    output += text;
    if (output.length > MAX_OUTPUT_CHARS) throw new Error('Generated output exceeds the 1 MiB character limit.');
    if (text) onChunk(text, false);
  };
  const consume = raw => {
    if (completed || !raw.trim()) return;
    if (raw.trim() === '[DONE]') { completed = true; return; }
    let event;
    try { event = JSON.parse(raw); } catch { throw new Error('The provider returned a malformed streaming event.'); }
    if (event.error) throw new Error('The provider reported an inference error. Check its configuration.');
    if (event.usage) usage = event.usage;
    const choice = event.choices?.[0];
    if (choice?.delta?.content != null) addText(choice.delta.content);
    // Finish reasons are tracked separately; usage may arrive in a following event.
    if (choice?.finish_reason) ended = true;
  };
  let ended = false;
  const line = text => {
    if (!text) { if (data.length) consume(data.join('\n')); data = []; }
    else if (text.startsWith('data:')) data.push(text.slice(5).replace(/^ /, ''));
  };
  return {
    push(bytes) {
      total += bytes.byteLength;
      if (total > MAX_RESPONSE_BYTES) throw new Error('Provider response exceeds 4 MiB.');
      buffer += decoder.decode(bytes, { stream: true });
      if (stream) {
        let match;
        while ((match = /\r\n|\n|\r/.exec(buffer))) {
          // Retain a trailing CR so CRLF can span network chunks.
          if (match[0] === '\r' && match.index === buffer.length - 1) break;
          line(buffer.slice(0, match.index)); buffer = buffer.slice(match.index + match[0].length);
        }
      }
    },
    finish() {
      buffer += decoder.decode();
      if (stream) {
        if (buffer) line(buffer.replace(/\r$/, ''));
        if (data.length) consume(data.join('\n'));
        if (!completed && !ended) throw new Error('The response ended before generation completed. It was not retried.');
      } else {
        let value;
        try { value = JSON.parse(buffer); } catch { throw new Error('The provider returned invalid JSON.'); }
        if (value.error || typeof value.choices?.[0]?.message?.content !== 'string') throw new Error('The provider did not return a compatible text response.');
        addText(value.choices[0].message.content); usage = value.usage || null;
      }
      if (!output) throw new Error('The provider returned no text. Check the model and compatible API.');
      onChunk('', true);
      return { text: output, usage };
    }
  };
}
async function nativeBytes(snapshot, operation, body, signal, onBytes) {
  const { invoke, Channel } = await import('@tauri-apps/api/core');
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const requestId = crypto.randomUUID(), channel = new Channel();
  let expected = 1, failure;
  channel.onmessage = event => {
    if (failure || signal?.aborted) return;
    try {
      if (event.sequence !== expected++) throw new Error('The native response arrived out of order.');
      onBytes(Uint8Array.from(event.bytes));
      void invoke('llm_stream_ack', { requestId, sequence: event.sequence }).catch(() => {});
    } catch (err) { failure = err; void invoke('llm_stream_cancel', { requestId }).catch(() => {}); }
  };
  const abort = () => { void invoke('llm_stream_cancel', { requestId }).catch(() => {}); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    if (signal?.aborted) { abort(); throw new DOMException('Cancelled', 'AbortError'); }
    await invoke('llm_stream_request', { request: { requestId, baseUrl: snapshot.profile.baseUrl, allowHttp: snapshot.profile.allowHttp, credentialId: snapshot.profile.auth === 'bearer' ? snapshot.profile.credentialId : null, operation, body: body ? JSON.stringify(body) : null }, channel });
    if (failure) throw failure;
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  } catch (err) {
    if (failure) throw failure;
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    throw new Error(typeof err === 'string' ? err : 'Native model transport failed. Check the connection and TLS certificate.');
  } finally { signal?.removeEventListener('abort', abort); }
}
async function browserBytes(snapshot, operation, body, signal, onBytes) {
  const controller = new AbortController();
  let expired = false, reader, idle;
  const expire = () => { expired = true; controller.abort(); };
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const overall = setTimeout(expire, 120000);
  idle = setTimeout(expire, 10000);
  try {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const headers = { Accept: operation === 'chat' && snapshot.profile.stream ? 'text/event-stream' : 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (snapshot.profile.auth === 'bearer') headers.Authorization = `Bearer ${validateKey(snapshot.key)}`;
    let response;
    try { response = await fetch(`${snapshot.profile.baseUrl}/${operation === 'models' ? 'models' : 'chat/completions'}`, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, signal: controller.signal, redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }); }
    catch { if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError'); throw new Error('The browser could not read this endpoint. Check CORS, redirects, mixed content and network/TLS settings, or use desktop. No relay or retry was used.'); }
    if (!response.ok) throw httpError(response.status);
    if (operation === 'chat' && snapshot.profile.stream && !response.headers.get('content-type')?.toLowerCase().includes('text/event-stream')) throw new Error('Streaming requires a text/event-stream response. Disable streaming if this endpoint only returns JSON.');
    if (!response.body) throw new Error('The provider returned no response body.');
    reader = response.body.getReader();
    while (true) {
      clearTimeout(idle); idle = setTimeout(expire, 20000);
      const { done, value } = await reader.read();
      if (done) break;
      onBytes(value);
    }
  } catch (err) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (expired) throw new Error('The connection timed out. The provider may already have processed the request. It was not retried.');
    throw err;
  } finally {
    controller.abort();
    clearTimeout(overall); clearTimeout(idle); signal?.removeEventListener('abort', abort);
    await reader?.cancel().catch(() => {});
  }
}
async function bytes(snapshot, operation, body, signal, onBytes) {
  normalizeProfile(snapshot.profile);
  if (body && new TextEncoder().encode(JSON.stringify(body)).length > 1024 * 1024) throw new Error('Model request exceeds 1 MiB. Reduce context.');
  return (isDesktop() ? nativeBytes : browserBytes)(snapshot, operation, body, signal, onBytes);
}
export async function streamConnection(snapshot, messages, onChunk, { signal, test = false } = {}) {
  snapshot = Object.freeze({ profile: normalizeProfile(snapshot.profile), key: snapshot.key });
  if (!snapshot.profile.model) throw new Error('Enter a model ID in Models & connections before sending.');
  if (messages.some(message => typeof message.content !== 'string' || !['system','user','assistant'].includes(message.role))) throw new Error('This connection supports text chat only. Remove images or unsupported content.');
  const parser = createResponseParser(snapshot.profile.stream, onChunk);
  const body = { model: snapshot.profile.model, messages: messages.map(({role,content}) => ({role,content})), stream: snapshot.profile.stream, max_tokens: test ? Math.min(32, snapshot.profile.maxOutput) : snapshot.profile.maxOutput };
  await bytes(snapshot, 'chat', body, signal, chunk => parser.push(chunk));
  return parser.finish();
}
export async function discoverModels(snapshot, signal) {
  snapshot = Object.freeze({ profile: normalizeProfile(snapshot.profile), key: snapshot.key });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, text = '';
  await bytes(snapshot, 'models', null, signal, chunk => { size += chunk.length; if (size > 1024 * 1024) throw new Error('Model discovery exceeds 1 MiB. Enter a model ID manually.'); text += decoder.decode(chunk, { stream: true }); });
  text += decoder.decode();
  let value; try { value = JSON.parse(text); } catch { throw new Error('Model discovery returned invalid JSON. Enter a model ID manually.'); }
  if (!Array.isArray(value.data)) throw new Error('Model discovery is not supported. Enter a model ID manually.');
  return value.data.slice(0, 500).filter(model => typeof model.id === 'string' && model.id.length > 0 && model.id.length <= 200 && !/[\x00-\x1f]/.test(model.id)).map(model => model.id);
}

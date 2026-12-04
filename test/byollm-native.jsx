import React from 'react';
import { createRoot } from 'react-dom/client';
import { useLLMConnections } from '../src/hooks/useLLMConnections.js';
import { streamConnection } from '../src/services/ai/connections/transport.js';
const keys = new Map(), callbacks = new Map();
let next = 1, activeCancel;
window.bridgeCalls = [];
window.nativeMode = 'normal';
window.__TAURI_INTERNALS__ = {
  transformCallback(fn) { const id = next++; callbacks.set(id, fn); return id; },
  unregisterCallback(id) { callbacks.delete(id); },
  async invoke(command, args) {
    window.bridgeCalls.push({ command, args: command === 'llm_credential_set' ? { id: args.id, baseUrl: args.baseUrl } : args });
    if (command === 'llm_credential_set') { keys.set(args.id, { baseUrl: args.baseUrl, key: args.value }); return; }
    if (command === 'llm_credential_delete') { keys.delete(args.id); return; }
    if (command === 'llm_stream_ack') return;
    if (command === 'llm_stream_cancel') { activeCancel?.(); return; }
    if (command !== 'llm_stream_request') throw new Error('Unexpected bridge command');
    const { request, channel } = args;
    if (request.credentialId && keys.get(request.credentialId)?.baseUrl !== request.baseUrl) throw 'Credential destination mismatch';
    if (window.nativeMode === 'wait') return new Promise((resolve, reject) => { activeCancel = () => { channel.cleanupCallback(); reject('Cancelled'); }; });
    if (window.nativeMode === 'bad-order') { channel.onmessage({ sequence: 2, bytes: [] }); channel.cleanupCallback(); return; }
    const bytes = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Native 🌍"}}]}\n\ndata: [DONE]\n\n');
    for (let i = 0; i < bytes.length; i++) channel.onmessage({ sequence: i + 1, bytes: [bytes[i]] });
    channel.cleanupCallback();
  },
};
function Harness() {
  const connections = useLLMConnections(); window.connections = connections;
  return <span>{connections.ready ? 'Ready' : 'Loading'}</span>;
}
window.streamNative = streamConnection;
createRoot(document.getElementById('root')).render(<Harness/>);

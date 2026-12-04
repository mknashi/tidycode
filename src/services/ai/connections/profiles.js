export const PROFILES_KEY = 'tidycode-llm-connections-v1';
export const SELECTED_KEY = 'tidycode-llm-selected-v1';
export const sessionCredentials = new Map();
export function normalizeProfile(input) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id || '')) throw new Error('Invalid connection identifier.');
  const name = String(input.name || '').trim(), model = String(input.model || '').trim();
  if (!name || name.length > 80 || model.length > 200 || /[\x00-\x1f]/.test(model)) throw new Error('Enter a name (up to 80 characters) and a model ID of at most 200 characters.');
  if (String(input.baseUrl).length > 2048) throw new Error('Base URL exceeds 2,048 characters.');
  let url;
  try { url = new URL(String(input.baseUrl).trim()); } catch { throw new Error('Enter a valid base URL.'); }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Use an HTTP(S) base URL without credentials, query parameters or fragments.');
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if (url.protocol === 'http:' && !loopback && input.allowHttp !== true) throw new Error('Remote HTTP exposes prompts and credentials. Explicitly allow it or use HTTPS.');
  if (!['none','bearer'].includes(input.auth)) throw new Error('Choose no authentication or a Bearer API key.');
  const maxOutput = Number(input.maxOutput ?? 1024);
  if (!Number.isInteger(maxOutput) || maxOutput < 1 || maxOutput > 16384) throw new Error('Output limit must be between 1 and 16,384 tokens.');
  const maxInputChars = Number(input.maxInputChars ?? 100000);
  if (!Number.isInteger(maxInputChars) || maxInputChars < 1000 || maxInputChars > 100000) throw new Error('Input budget must be between 1,000 and 100,000 characters.');
  const credentialId = input.credentialId || input.id;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(credentialId)) throw new Error('Invalid credential reference.');
  return Object.freeze({ credentialId, maxInputChars, id: input.id, name, baseUrl: url.href.replace(/\/+$/, ''), model, auth: input.auth,
    stream: input.stream !== false, allowHttp: input.allowHttp === true, maxOutput,
    dataHandling: input.dataHandling === 'on-device' ? 'on-device' : 'external', revision: Number.isSafeInteger(input.revision) && input.revision > 0 ? input.revision : 1 });
}
export function loadProfiles() {
  const raw = localStorage.getItem(PROFILES_KEY);
  if (!raw) return [];
  const list = JSON.parse(raw);
  if (!Array.isArray(list) || list.length > 30) throw new Error('Connection metadata is invalid. Existing data was preserved.');
  const result = list.map(normalizeProfile);
  if (new Set(result.map(profile => profile.id)).size !== result.length) throw new Error('Duplicate connection identifiers.');
  return result;
}
export function writeProfiles(profiles) {
  if (profiles.length > 30) throw new Error('Use at most 30 connections.');
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles.map(normalizeProfile)));
}
export function validateKey(key) {
  if (!key || key.length > 16384 || /[^\x21-\x7e]/.test(key)) throw new Error('Enter an API key without whitespace (up to 16 KiB).');
  return key;
}

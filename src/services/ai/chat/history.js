import {validateSkillSnapshots, verifySkillSnapshots} from '../../skills/packages.js';
const LEGACY_KEY = 'tidycode-chat-sessions';
const DB_NAME = 'tidycode-ai-assistant';
const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_SESSIONS = 20;

export function validateSessions(value) {
  if (!Array.isArray(value)) throw new Error('Chat history is not a session list.');
  const ids = new Set();
  for (const session of value) {
    if (!session || typeof session.id !== 'string' || ids.has(session.id) || typeof session.title !== 'string' || !Array.isArray(session.messages)) throw new Error('Chat history contains an invalid session.');
    ids.add(session.id);
    validateSkillSnapshots(session.skills);
    for (const message of session.messages) {
      if (!message || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string') throw new Error('Chat history contains an invalid message.');
      validateSkillSnapshots(message.skills);
      if (message.attachments !== undefined && (!Array.isArray(message.attachments) || message.attachments.some(item => !item || typeof item.content !== 'string' || typeof item.title !== 'string'))) throw new Error('Chat history contains invalid attached context.');
      if (message.images !== undefined && (!Array.isArray(message.images) || message.images.some(image => !image || typeof image.dataUrl !== 'string' || !image.dataUrl.startsWith('data:image/')))) throw new Error('Chat history contains an invalid image.');
    }
  }
  return value;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('history');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Could not open AI Assistant history storage.'));
    request.onblocked = () => reject(new Error('History storage is blocked by another window.'));
  });
}
async function record(mode, value) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('history', mode);
      const store = tx.objectStore('history');
      const request = mode === 'readonly' ? store.get('sessions') : store.put(value, 'sessions');
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(new Error('Could not save AI Assistant history. Check available storage.'));
    });
  } finally { db.close(); }
}
export async function saveChatHistory(sessions) {
  validateSessions(sessions);
  const saved = sessions.filter(session => session.persisted);
  if (saved.length > MAX_SESSIONS) throw new Error('You can save up to 20 conversations. Delete older conversations first.');
  if (new Blob([JSON.stringify(saved)]).size > MAX_BYTES) throw new Error('Saved chat history exceeds 10 MiB. Delete older conversations or use session-only mode.');
  await record('readwrite', saved);
}
async function verifyHistory(sessions) {
  for (const session of sessions) { await verifySkillSnapshots(session.skills); for (const message of session.messages) await verifySkillSnapshots(message.skills); }
  return sessions;
}
export async function loadChatHistory() {
  const existing = await record('readonly');
  if (existing !== undefined) return (await verifyHistory(validateSessions(existing))).map(session => ({ ...session, persisted: true }));
  const raw = localStorage.getItem(LEGACY_KEY);
  if (!raw) return [];
  // Validate the entire original before importing; never discard a malformed source.
  const legacy = await verifyHistory(validateSessions(JSON.parse(raw)));
  if (legacy.length > MAX_SESSIONS) throw new Error('Legacy history has too many sessions. Original history was preserved.');
  const migrated = legacy.map(session => ({ ...session, persisted: true }));
  await saveChatHistory(migrated);
  const verified = await record('readonly');
  if (JSON.stringify(verified) !== JSON.stringify(migrated)) throw new Error('Chat history migration could not be verified. Original history was preserved.');
  localStorage.removeItem(LEGACY_KEY);
  return migrated;
}

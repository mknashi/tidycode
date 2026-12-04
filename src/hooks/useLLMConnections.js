import { useCallback, useEffect, useState } from 'react';
import { isDesktop } from '../utils/platform.js';
import { loadProfiles, writeProfiles, normalizeProfile, sessionCredentials, validateKey, SELECTED_KEY } from '../services/ai/connections/profiles.js';
import { streamConnection, discoverModels } from '../services/ai/connections/transport.js';
export function useLLMConnections() {
  const [profiles, setProfiles] = useState([]), [selectedId, setSelectedId] = useState(null), [error, setError] = useState(null), [ready, setReady] = useState(false), [metadataValid, setMetadataValid] = useState(false);
  useEffect(() => {
    try { const saved = loadProfiles(); setProfiles(saved); setMetadataValid(true); const id = localStorage.getItem(SELECTED_KEY); setSelectedId(id || null); setError(null); }
    catch { setError('Could not load custom connection metadata. Existing data was preserved.'); try { setSelectedId(localStorage.getItem(SELECTED_KEY) || null); } catch {} }
    setReady(true);
  }, []);
  const select = useCallback(id => {
    if (id && !profiles.some(profile => profile.id === id)) return;
    try { if (id) localStorage.setItem(SELECTED_KEY, id); else localStorage.removeItem(SELECTED_KEY); setSelectedId(id || null); setError(null); }
    catch { setError('Could not remember the selected connection.'); }
  }, [profiles]);
  const save = useCallback(async (input, key) => {
    if (!metadataValid) throw new Error('Existing connection metadata could not be loaded. It was preserved; saving is disabled.');
    const previous = profiles.find(profile => profile.id === input.id);
    const hasNewKey = input.auth === 'bearer' && !!key;
    if (hasNewKey) validateKey(key);
    if (input.auth === 'bearer' && !hasNewKey && (!previous || previous.baseUrl !== normalizeProfile(input).baseUrl || previous.auth !== 'bearer')) throw new Error('Enter the API key for this destination before saving.');
    const profile = normalizeProfile({ ...input, credentialId: hasNewKey ? crypto.randomUUID() : previous?.credentialId || input.id, revision: (previous?.revision || 0) + 1 });
    if (!previous && profiles.length >= 30) throw new Error('Use at most 30 connections.');
    if (hasNewKey) {
      if (isDesktop()) { const { invoke } = await import('@tauri-apps/api/core'); await invoke('llm_credential_set', { id: profile.credentialId, baseUrl: profile.baseUrl, allowHttp: profile.allowHttp, value: key }); }
      else sessionCredentials.set(profile.credentialId, { baseUrl: profile.baseUrl, key });
    }
    const next = previous ? profiles.map(item => item.id === profile.id ? profile : item) : [...profiles, profile];
    try { writeProfiles(next); }
    catch {
      if (hasNewKey) {
        sessionCredentials.delete(profile.credentialId);
        if (isDesktop()) { const { invoke } = await import('@tauri-apps/api/core'); await invoke('llm_credential_delete', { id: profile.credentialId }).catch(() => {}); }
      }
      throw new Error('Could not save connection metadata. The previous connection was preserved.');
    }
    setProfiles(next); setError(null);
    if (previous?.auth === 'bearer' && (previous.credentialId !== profile.credentialId || profile.auth === 'none')) {
      sessionCredentials.delete(previous.credentialId);
      if (isDesktop()) { const { invoke } = await import('@tauri-apps/api/core'); await invoke('llm_credential_delete', { id: previous.credentialId }).catch(() => setError('Connection saved, but an older OS credential could not be removed.')); }
    }
    return profile;
  }, [profiles, metadataValid]);
  const remove = useCallback(async id => {
    if (!metadataValid) throw new Error('Connection metadata is unavailable. No deletion was performed.');
    if (isDesktop() && profiles.find(profile => profile.id === id)?.auth === 'bearer') { const { invoke } = await import('@tauri-apps/api/core'); await invoke('llm_credential_delete', { id: profiles.find(profile => profile.id === id).credentialId }); }
    const next = profiles.filter(profile => profile.id !== id);
    writeProfiles(next); sessionCredentials.delete(profiles.find(profile => profile.id === id)?.credentialId || id); setProfiles(next);
    if (selectedId === id) setError('The selected connection was removed. Explicitly choose another connection before sending.');
  }, [profiles, selectedId, metadataValid]);
  const capture = useCallback((id = selectedId) => {
    const profile = typeof id === 'object' ? normalizeProfile(id) : profiles.find(item => item.id === id);
    if (!profile) throw new Error('Choose a saved connection.');
    const key = sessionCredentials.get(profile.credentialId);
    if (!isDesktop() && profile.auth === 'bearer' && (!key || key.baseUrl !== profile.baseUrl)) throw new Error('Re-enter the API key in Models & connections. Browser keys are session-only.');
    return Object.freeze({ profile: Object.freeze({ ...profile }), key: profile.auth === 'bearer' ? key?.key : undefined });
  }, [profiles, selectedId, metadataValid]);
  return { profiles, selectedId, selected: profiles.find(profile => profile.id === selectedId), ready, error, select, save, remove, capture,
    test: (id, signal) => streamConnection(capture(id), [{ role: 'user', content: 'Reply with OK.' }], () => {}, { signal, test: true }),
    discover: (id, signal) => discoverModels(capture(id), signal),
  };
}

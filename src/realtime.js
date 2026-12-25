// Firestore canlı dinleyici. Kimliği presence.js yönetir (REST); Firestore SDK'sına anahtar, 'auth-internal' arayüzüyle verilir.
import { initializeApp, _registerComponent } from 'firebase/app';
import { getFirestore, collection, onSnapshot } from 'firebase/firestore';
import { Component } from '@firebase/component';

const listeners = new Set(); let source = { uid: null, getToken: async () => '' }; let db = null;
_registerComponent(new Component('auth-internal', () => ({
  getUid: () => source.uid,
  getToken: async (force) => { const t = await source.getToken(force); return t ? { accessToken: t } : null; },
  addAuthTokenListener: (f) => { listeners.add(f); Promise.resolve().then(() => f('x')); },
  removeAuthTokenListener: (f) => listeners.delete(f),
}), 'PRIVATE'));

/** Oyuncuya gönderilen değişiklikleri dinler; bekleyen varsa onPending çağrılır. Durdurma işlevi döner. */
export function watchGrants({ cfg, uid, getToken, onPending }) {
  const changed = source.uid !== uid; source = { uid, getToken };
  db ||= getFirestore(initializeApp({ apiKey: cfg.apiKey, projectId: cfg.projectId }));
  if (changed) listeners.forEach((f) => f('x'));
  return onSnapshot(collection(db, 'players', uid, 'grants'), (s) => { if (!s.empty) onPending(); }, () => { /* kopma: düzenli sinyal yine teslim eder */ });
}

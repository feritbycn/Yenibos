// Oyuncu sayacı: sahte Firebase ile (ağ kullanmaz).
import assert from 'node:assert/strict';
import { Presence } from '../src/presence.js';
const mk = (store = new Map(), state = {}) => {
  const db = state.db ||= new Map(); state.signups ??= 0; state.log ||= []; const clock = state.clock ||= { t: 1e6 };
  const res = (status, j) => ({ status, ok: status < 300, json: async () => j });
  const fetch = async (url, o) => {
    if (state.offline) throw new Error('offline'); const b = JSON.parse(o.body); state.log.push(url);
    if (url.includes('signUp')) { const n = ++state.signups; return res(200, { localId: 'u' + n, refreshToken: 'r' + n, idToken: 'i' + n, expiresIn: '3600' }); }
    if (url.includes('securetoken')) return state.dead ? (state.dead = false, res(400, { error: { message: 'USER_NOT_FOUND' } })) : res(200, { id_token: 'x', refresh_token: b.refresh_token, expires_in: '3600' });
    const w = b.writes[0], id = w.update.name.split('/').pop(), has = db.has(id);
    if (w.currentDocument.exists !== has) return res(has ? 409 : 404, {});
    db.set(id, { ...w.update.fields, stamps: w.updateTransforms.map((x) => x.fieldPath) });
    if (state.loseReply) { state.loseReply = false; throw new Error('lost'); }
    return res(200, {});
  };
  const save = { data: { account: { name: 'Oyuncu1234' }, level: 7, coins: 90 }, save() {} };
  return { state, db, clock, store, p: new Presence(save, { fetch, now: () => clock.t, cfg: { apiKey: 'k', projectId: 'p', everyMs: 120000, minGapMs: 60000 }, store: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } }) };
};
const a = mk();
assert.equal(await a.p.beat(), true); assert.deepEqual(a.db.get('u1').stamps, ['lastSeen', 'created']); assert.equal(a.db.get('u1').level.integerValue, '7');
assert.equal(await a.p.beat(), false, 'çok sık sinyal gönderilmez');
a.clock.t += 120000; assert.equal(await a.p.beat(), true); assert.deepEqual(a.db.get('u1').stamps, ['lastSeen'], 'ilk giriş zamanı korunur');
const b = mk(a.store, a.state); a.clock.t += 120000; assert.equal(await b.p.beat(), true); assert.equal(a.state.signups, 1, 'yeniden açılışta aynı oyuncu');
a.state.offline = true; a.clock.t += 120000; assert.equal(await b.p.beat(), false); a.state.offline = false; assert.equal(await b.p.beat(), true);
const c = mk(); c.state.loseReply = true; assert.equal(await c.p.beat(), false); assert.equal(await c.p.beat(), true); assert.equal(c.db.size, 1, 'yanıt kaybolursa çift kayıt olmaz');
a.db.delete('u1'); a.clock.t += 120000; assert.equal(await b.p.beat(), true); assert.equal(a.db.size, 1, 'silinen kayıt yeniden oluşur');
a.state.dead = true; const e = mk(a.store, a.state); a.clock.t += 120000; assert.equal(await e.p.beat(), true); assert.equal(a.state.signups, 2, 'hesap silinmişse yenisi açılır');
let n = 0; assert.equal(await new Presence({}, { fetch: () => n++, cfg: { apiKey: '' }, store: { getItem: () => null } }).beat(), false); assert.equal(n, 0);
console.log('PASS presence: signup, heartbeat, reopen, offline, lost reply, deleted record/account, disabled without config');

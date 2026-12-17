// Oyuncu sayacı: sahte Firebase ile (ağ kullanmaz).
import assert from 'node:assert/strict';
import { Presence } from '../src/presence.js';
const mk = (store = new Map(), state = {}) => {
  const db = state.db ||= new Map(); state.signups ??= 0; state.log ||= []; const clock = state.clock ||= { t: 1e6 };
  const res = (status, j) => ({ status, ok: status < 300, json: async () => j });
  const fetch = async (url, o) => {
    if (state.offline) throw new Error('offline'); if (o.method === 'GET') return res(200, { documents: (state.grants || []).map((g) => ({ name: 'projects/p/databases/(default)/documents/players/u1/grants/' + g.id, fields: g.fields })) });
    if (o.method === 'DELETE') { if (state.failDelete) { state.failDelete = false; throw new Error('lost'); } state.grants = state.grants.filter((g) => !url.endsWith('/' + g.id)); return res(200, {}); }
    const b = JSON.parse(o.body); state.log.push(url);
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
// panelden gelen değişiklikler: gerçek Game.applyGrant ile
{ globalThis.window = { addEventListener() {} }; globalThis.document ||= { querySelector: () => null, getElementById: () => null, createElement: () => ({ style: {}, getContext: () => null }) };
  const { Game } = await import('../src/game.js'); const { defaults } = await import('../src/save.js');
  const data = defaults(); data.account.name = 'Oyuncu1'; const toasts = [];
  const game = { save: { data, save() {} }, phase: 'play', ui: { setCoins() {}, toast: (t) => toasts.push(t), renderMenu() {}, hasModal: false }, sound: { play() {} }, renderPowerBar() {}, goMenu() {} };
  const g = mk(); g.p.save = game.save; g.p.onGrant = (x) => Game.prototype.applyGrant.call(game, x); await g.p.beat();
  const iv = (v) => ({ integerValue: String(v) });
  g.state.grants = [{ id: 'A', fields: { coins: iv(500), powerups: { mapValue: { fields: { call: iv(3), vip: iv(-5), bad: iv(9), __proto__x: iv(1) } } } } }, { id: 'B', fields: { level: iv(12) } }];
  g.state.failDelete = true; g.clock.t += 120000; assert.equal(await g.p.beat(), true, 'silme hatası sinyali bozmaz');
  assert.equal(data.coins, 560); assert.equal(data.powerups.call, 4); assert.equal(data.powerups.vip, 0); assert.ok(!('bad' in data.powerups));
  assert.equal(g.db.get('u1').coins.integerValue, '560', 'yeni değer aynı sinyalde panele döner');
  g.clock.t += 120000; await g.p.beat(); assert.equal(data.coins, 560, 'iki kez uygulanmaz'); assert.equal(data.level, 1, 'oyun ortasında seviye değişmez'); assert.deepEqual(g.state.grants.map((x) => x.id), ['B']);
  game.phase = 'menu'; g.clock.t += 120000; await g.p.beat(); assert.equal(data.level, 12); assert.equal(g.state.grants.length, 0);
  g.state.grants = [{ id: 'C', fields: { coins: iv(-9999) } }]; g.clock.t += 120000; await g.p.beat(); assert.equal(data.coins, 0, 'jeton eksiye düşmez'); assert.equal(toasts.length, 3);
  console.log('PASS admin grants: add/remove, clamp, once-only, level waits for menu'); }
let n = 0; assert.equal(await new Presence({}, { fetch: () => n++, cfg: { apiKey: '' }, store: { getItem: () => null } }).beat(), false); assert.equal(n, 0);
console.log('PASS presence: signup, heartbeat, reopen, offline, lost reply, deleted record/account, disabled without config');

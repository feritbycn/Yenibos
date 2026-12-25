// Oyuncu sayacı: sahte Firebase ile (ağ kullanmaz).
import assert from 'node:assert/strict';
import { Presence, fitName } from '../src/presence.js';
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
assert.equal(a.db.get('u1').adBy.mapValue.fields._gen.integerValue, '9', 'panele oyun sürümü gider');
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
  { const t = Object.assign(Object.create(Game.prototype), { adsAllowed: () => true, save: game.save, ui: { toast() {} }, ads: { available: () => true, showRewarded: async (p) => p === 'bad' ? { ok: false, reason: 'cancelled' } : { ok: true, token: 'k' }, consume: () => true }, addCoins() {}, sound: { play() {} }, renderPowerBar() {} });
    assert.equal(await t.adPower('vip'), true); assert.equal(await t.requestAd('bad'), false); await t.doubleReward(40);
    assert.deepEqual(data.activity.map((x) => [x.k, x.p, x.v]), [['ad', 'power-vip', 0], ['adskip', 'bad', 0], ['ad', 'double-reward', 40]]); assert.equal(data.stats.ads, 2); assert.deepEqual(data.adBy, { 'power-vip': 1, 'got-vip': 1, 'double-reward': 1, 'got-coins': 40 });
    for (let i = 0; i < 40; i++) t.track('win', '3', i); assert.equal(data.activity.length, 30); data.powerups.vip = 1;
    const { sanitize } = await import('../src/save.js'); assert.deepEqual(sanitize(JSON.parse(JSON.stringify(data))).activity, data.activity); assert.deepEqual(sanitize(JSON.parse(JSON.stringify(data))).adBy, data.adBy); console.log('PASS activity log: ad reward, skipped ad, 30 limit, saved'); }
  const g = mk(); g.p.save = game.save; g.p.onGrant = (x) => Game.prototype.applyGrant.call(game, x); await g.p.beat();
  const iv = (v) => ({ integerValue: String(v) });
  g.state.grants = [{ id: 'A', fields: { coins: iv(500), powerups: { mapValue: { fields: { call: iv(3), vip: iv(-5), bad: iv(9), __proto__x: iv(1) } } } } }, { id: 'B', fields: { level: iv(12) } }];
  g.state.failDelete = true; g.clock.t += 120000; assert.equal(await g.p.beat(), true, 'silme hatası sinyali bozmaz');
  assert.equal(g.db.get('u1').adBy.mapValue.fields['power-vip'].integerValue, '1'); assert.equal(data.coins, 560); assert.equal(data.powerups.call, 4); assert.equal(data.powerups.vip, 0); assert.ok(!('bad' in data.powerups));
  assert.equal(g.db.get('u1').coins.integerValue, '560', 'yeni değer aynı sinyalde panele döner');
  g.clock.t += 120000; await g.p.beat(); assert.equal(data.coins, 560, 'iki kez uygulanmaz'); assert.equal(data.level, 1, 'oyun ortasında seviye değişmez'); assert.deepEqual(g.state.grants.map((x) => x.id), ['B']);
  game.phase = 'menu'; g.clock.t += 120000; await g.p.beat(); assert.equal(data.level, 12); assert.equal(g.state.grants.length, 0);
  g.state.grants = [{ id: 'C', fields: { coins: iv(-9999) } }]; g.clock.t += 120000; await g.p.beat(); assert.equal(data.coins, 0, 'jeton eksiye düşmez'); assert.equal(toasts.length, 3);
  console.log('PASS admin grants: add/remove, clamp, once-only, level waits for menu'); }
// Google girişi, yedek, hesap silme
{ const cloud = { players: new Map(), saves: new Map(), google: null, deleted: 0 }; let seq = 0;
  const res = (status, j) => ({ status, ok: status < 300, json: async () => j });
  const uidOf = (t) => t.split('|')[0], enc = (u) => ({ idToken: u + '|' + ++seq, refreshToken: u, expiresIn: '3600', localId: u });
  const fetch = async (url, o) => { const b = o.body ? JSON.parse(o.body) : null, auth = uidOf((o.headers.authorization || '').slice(7)), path = url.split('/documents/')[1]?.split('?')[0];
    if (url.includes('signUp')) return res(200, enc('anon' + ++seq));
    if (url.includes('securetoken')) { const e = enc(b.refresh_token); return res(200, { id_token: e.idToken, refresh_token: e.refreshToken, expires_in: '3600' }); }
    if (url.includes('signInWithIdp')) { if (b.idToken) { if (cloud.google) return res(400, { error: { message: 'FEDERATED_USER_ID_ALREADY_LINKED' } }); cloud.google = uidOf(b.idToken); } return res(200, enc(cloud.google)); }
    if (url.includes('accounts:lookup')) return res(200, { users: [{ providerUserInfo: [{ displayName: 'Ayşe  Nur <b>Karahanoğulları' }] }] });
    if (url.includes('accounts:delete')) { cloud.deleted++; cloud.google = null; return res(200, {}); }
    if (o.method === 'GET') { const [c, id] = path.split('/'); if (path.endsWith('/grants')) return res(200, {}); assert.equal(auth, id); const f = cloud[c].get(id); return f ? res(200, { fields: f }) : res(404, {}); }
    if (o.method === 'DELETE') { const [c, id] = path.split('/'); assert.equal(auth, id, 'yalnızca kendi kaydını siler'); cloud[c].delete(id); return res(200, {}); }
    assert.ok(url.endsWith('/documents:commit'), url); const w = b.writes[0], [c, id] = w.update.name.split('/documents/')[1].split('/'); assert.equal(auth, id);
    if (w.currentDocument && w.currentDocument.exists !== cloud[c].has(id)) return res(409, {}); cloud[c].set(id, w.update.fields); return res(200, {}); };
  const phone = (level, pick) => { const store = new Map(), st = { asked: 0, restored: null }; const save = { data: { account: { name: 'Oyuncu1234' }, level, coins: 5 }, save() {} };
    const make = () => new Presence(save, { fetch, cfg: { apiKey: 'k', projectId: 'p', webClientId: 'w', everyMs: 1e5, minGapMs: 0 }, store: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, google: { signIn: async () => ({ idToken: 'g' }), signOut: async () => {} }, chooseSave: async () => { st.asked++; return pick(); }, restore: (j) => { st.restored = JSON.parse(j); } });
    return { save, st, make, p: make() }; };
  const A = phone(20, () => 'local'); await A.p.beat(true); const first = A.p.cred.uid;
  assert.equal((await A.p.signIn()).ok, true); assert.equal(A.p.cred.uid, first, 'misafir kaydı aynı oyuncu olarak bağlanır'); assert.equal(cloud.saves.get(first).level.integerValue, '20'); assert.equal(A.st.asked, 0);
  await A.p.beat(true); assert.equal(A.save.data.account.name, 'Ayşe Nur'); assert.equal(cloud.players.get(first).name.stringValue, 'Ayşe Nur', 'panelde Google adı görünür');
  let choice = null; const B = phone(3, () => choice); await B.p.beat(true); const guest = B.p.cred.uid;
  assert.equal((await B.p.signIn()).reason, 'cancel'); assert.equal(B.p.cred.uid, guest); assert.equal(cloud.saves.get(first).level.integerValue, '20', 'vazgeçince yedek korunur');
  choice = 'cloud'; const r = await B.p.signIn(); assert.ok(r.restored); assert.equal(B.st.restored.level, 20); assert.equal(B.p.cred.uid, first); assert.ok(!cloud.players.has(guest), 'misafir kaydı çift kalmaz');
  B.save.data.level = 25; assert.equal(await B.p.backup(), true);
  const A2 = A.make(); assert.equal(await A2.backup(), false, 'eski telefon sormadan yeni yedeğin üzerine yazmaz'); await A2._cloudCheck(); assert.equal(A.st.asked, 1);
  const f = B.p.beat(true, true), off = B.p.beat(true, false); await f; await off; assert.equal(cloud.players.get(first).online.booleanValue, false, 'çıkış sinyali kaybolmaz');
  B.save.data.account.name = 'Kaptan'; B.p.nameTried = false; await B.p.beat(true); assert.equal(B.save.data.account.name, 'Kaptan', 'kendi takma adı korunur');
  B.save.data.account.name = B.p.cred.gname;
  assert.equal(await B.p.deleteAccount(), true); assert.match(B.save.data.account.name, /^Oyuncu\d{4}$/, 'çıkınca gerçek ad kalmaz'); assert.ok(!cloud.players.has(first) && !cloud.saves.has(first) && cloud.deleted === 1 && !B.p.signedIn);
  console.log('PASS google: link, restore, cancel keeps backup, second phone asks first, offline signal, account deletion'); }
assert.equal(fitName('Ferit Yılmaz'), 'Ferit Yılmaz'); assert.equal(fitName('A'.repeat(30)).length, 20); assert.equal(fitName(''), '');
let n = 0; assert.equal(await new Presence({}, { fetch: () => n++, cfg: { apiKey: '' }, store: { getItem: () => null } }).beat(), false); assert.equal(n, 0);
console.log('PASS presence: signup, heartbeat, reopen, offline, lost reply, deleted record/account, disabled without config');

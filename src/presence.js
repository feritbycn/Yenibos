/**
 * Oyuncu kaydı: ilk açılışta arka planda anonim hesap + otomatik isim, oyun açıkken "buradayım" sinyali, panelden gelen
 * değişikliklerin anında uygulanması, isteğe bağlı Google girişi ve (yalnızca Google ile girenlere) bulut yedeği.
 * Firebase Auth + Firestore REST API; canlı dinleme realtime.js. Zamanları sunucu yazar. Ağ yoksa oyun beklemeden devam eder.
 * Kimlik oyun kaydından ayrı saklanır: "İlerlemeyi sıfırla" yeni oyuncu oluşturmaz.
 */
import { PRESENCE, GAME_GEN } from './config.js';

const LS_KEY = 'bpd.presence';
const DEAD = /USER_NOT_FOUND|USER_DISABLED|INVALID_REFRESH_TOKEN|TOKEN_EXPIRED/;
const ROOT = 'https://firestore.googleapis.com/v1/', IDP = 'https://identitytoolkit.googleapis.com/v1/accounts:';
/** Panelde görünen ve panelden değiştirilebilen güçlendiriciler. */
export const SHARED_POWERS = ['call', 'vip', 'shuffle', 'hint', 'extraSlot'];
const rand = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
export const autoName = () => 'Oyuncu' + (1000 + rand(9000));
/** Google adını en çok 20 karaktere, mümkünse kelime ortasından kesmeden sığdırır. */
export function fitName(s) {
  const t = String(s || '').replace(/[<>&"\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim(); let out = '';
  for (const w of t.split(' ')) { const n = out ? out + ' ' + w : w; if (n.length > 20) break; out = n; }
  if (!out) for (const c of t) { if (out.length + c.length > 20) break; out += c; }
  return out;
}
const fint = (v) => ({ integerValue: String(v) }), int = (v) => (v && v.integerValue !== undefined ? Number(v.integerValue) : 0);

export class Presence {
  constructor(save, opts = {}) {
    this.save = save; this.cfg = opts.cfg || PRESENCE;
    this.fetch = opts.fetch || ((...a) => globalThis.fetch(...a));
    this.store = opts.store || globalThis.localStorage;
    this.now = opts.now || (() => Date.now());
    this.onGrant = opts.onGrant || null;        // (grant) => true: uygulandı ya da zaten uygulanmıştı; false: sonra yeniden dene
    this.chooseSave = opts.chooseSave || (async () => null);   // ({level, coins}) => 'cloud' | 'local' | null
    this.restore = opts.restore || (() => {});  // (json) => buluttaki kaydı yükle
    this.onAccount = opts.onAccount || (() => {});
    this.isBusy = opts.isBusy || (() => false); // reklam açıkken "çevrimdışı" yazma
    this.google = opts.google || null;          // yerel Google giriş eklentisi
    this.watch = opts.watch || null; this.app = opts.app || null; this.paused = false; this.version = opts.version || (async () => 0); this.ver = 0;            // realtime.js watchGrants
    this.idToken = ''; this.idExp = 0; this.timer = null; this.busy = null; this.lastAt = 0; this.sentLevel = 0; this.sentAct = 0;
    this.deferred = false; this.signing = false; this.cloudReady = false; this.unwatch = null;
    try { this.cred = JSON.parse(this.store.getItem(LS_KEY)) || {}; } catch { this.cred = {}; }
  }
  get enabled() { return !!(this.cfg.apiKey && this.cfg.projectId); }
  get signedIn() { return !!this.cred.google; }
  get canSignIn() { return this.enabled && !!this.google && !!this.cfg.webClientId; }
  _keep() { try { this.store.setItem(LS_KEY, JSON.stringify(this.cred)); } catch { /* kota */ } }

  start() {
    if (!this.enabled) return;
    const acc = this.save.data.account;
    if (!acc.name) { acc.name = autoName(); this.save.save(true); }
    const sync = () => { const off = document.hidden || this.paused; if (off === this.asleep) return; this.asleep = off; if (off) this._sleep(); else this._wake(); };
    document.addEventListener('visibilitychange', sync);
    // Yerel duraklama, sayfanın 'gizlendi' olayından önce gelir: oyun kaydırılarak kapatılsa da çıkış sinyali yetişsin.
    this.app?.addListener?.('appState', (e) => { this.paused = !e.active; sync(); });
    this.asleep = undefined; sync();
  }
  _wake() {
    clearInterval(this.timer);
    this.beat(true).then(() => { this._listen(); this._cloudCheck(); });
    this.timer = setInterval(() => {
      if (!this.unwatch) this._listen();
      const fresh = this.save.data.level !== this.sentLevel || this._act() !== this.sentAct;   // seviye atladı ya da reklam izledi: hemen bildir
      if (this.now() - this.lastAt >= (fresh ? 5000 : this.cfg.everyMs)) { const up = this.save.data.level !== this.sentLevel; this.beat(true).then((ok) => { if (ok && up) this.backup(); }); }
    }, 5000);
  }
  _sleep() {
    clearInterval(this.timer); this.timer = null; this._unlisten();
    if (this.isBusy() || this.signing) return;
    this.beat(true, false); this.backup();
  }
  _listen() {
    if (!this.watch || this.unwatch || !this.cred.created || document.hidden) return;
    try { this.unwatch = this.watch({ cfg: this.cfg, uid: this.cred.uid, getToken: (force) => { if (force) this.idExp = 0; return this._token().catch(() => ''); }, onPending: () => this.beat(true) }); } catch { this.unwatch = null; }
  }
  _unlisten() { try { this.unwatch?.(); } catch { /* yok say */ } this.unwatch = null; }
  _act() { return this.save.data.activity?.at(-1)?.t || 0; }
  /** Ana menüye dönüldü: oyun sırasında bekletilen seviye değişikliği varsa şimdi uygula. */
  onMenu() { if (this.deferred) { this.deferred = false; this.beat(true); } }

  _post(url, body, headers) { return this._req('POST', url, body, headers); }
  async _req(method, url, body, headers = {}) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const text = body ? JSON.stringify(body) : undefined;
      const r = await this.fetch(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: text, signal: ctl.signal, keepalive: !text || text.length < 30000 });
      return { status: r.status, ok: r.ok, j: await r.json().catch(() => ({})) };
    } finally { clearTimeout(t); }
  }
  _key() { return '?key=' + encodeURIComponent(this.cfg.apiKey); }
  _path(p) { return `projects/${this.cfg.projectId}/databases/(default)/documents/${p}`; }
  _token() { return (this._tk ||= this._fetchToken().finally(() => { this._tk = null; })); }
  async _fetchToken() {
    if (this.idToken && this.now() < this.idExp) return this.idToken;
    if (this.cred.refresh) {
      const r = await this._post('https://securetoken.googleapis.com/v1/token' + this._key(), { grant_type: 'refresh_token', refresh_token: this.cred.refresh });
      if (r.ok) { this.cred.refresh = r.j.refresh_token; this._keep(); return this._setToken(r.j.id_token, r.j.expires_in); }
      if (!DEAD.test(r.j?.error?.message || '')) return '';        // geçici hata: mevcut hesabı koru
      this._setCred({}); this.onAccount();
    }
    const r = await this._post(IDP + 'signUp' + this._key(), { returnSecureToken: true });
    if (!r.ok) return '';
    this._setCred({ uid: r.j.localId, refresh: r.j.refreshToken, created: false });
    return this._setToken(r.j.idToken, r.j.expiresIn);
  }
  _setCred(c) { const dev = this.cred.dev || 'd' + rand(4e9).toString(36) + rand(4e9).toString(36); this.cred = { ...c, dev }; this.idToken = ''; this.idExp = 0; this.cloudReady = false; this._unlisten(); this._keep(); }
  _setToken(t, sec) { this.idToken = t; this.idExp = this.now() + (Number(sec) - 300) * 1000; return t; }

  _write(create, online) {
    const d = this.save.data;
    const fields = {
      name: { stringValue: String(d.account.name || 'Oyuncu').slice(0, 20) },
      level: fint(d.level), coins: fint(d.coins),
      stars: fint(Object.values(d.completed || {}).reduce((a, b) => a + (Number(b) || 0), 0)),
      powerups: { mapValue: { fields: Object.fromEntries(SHARED_POWERS.map((k) => [k, fint(d.powerups?.[k] || 0)])) } },
      ads: fint(d.stats?.ads || 0),
      adBy: { mapValue: { fields: Object.fromEntries([...Object.entries(d.adBy || {}).slice(0, 38).map(([k, v]) => [k, fint(v)]), ['_gen', fint(GAME_GEN)], ['_ver', fint(this.ver)]]) } },   // _gen/_ver: oyun sürümü (sunucu kuralları değişmeden taşınır)
      log: { arrayValue: { values: (d.activity || []).slice(-30).map((x) => ({ mapValue: { fields: { t: fint(x.t), k: { stringValue: x.k }, p: { stringValue: x.p }, v: fint(x.v) } } })) } },
      online: { booleanValue: online }, google: { booleanValue: this.signedIn },
    };
    const stamp = (fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' });
    return { writes: [{
      update: { name: this._path('players/' + this.cred.uid), fields },
      updateMask: { fieldPaths: Object.keys(fields) },
      updateTransforms: create ? [stamp('lastSeen'), stamp('created')] : [stamp('lastSeen')],
      currentDocument: { exists: !create },
    }] };
  }
  /** Yönetim panelinden gelen değişiklikleri al, uygula, sonra sunucudan sil. Aynı kayıt iki kez uygulanmaz (onGrant kimliği saklar). */
  async _grants(token) {
    if (!this.onGrant) return false;
    const h = { authorization: 'Bearer ' + token }; let any = false;
    const r = await this._req('GET', ROOT + this._path(`players/${this.cred.uid}/grants?pageSize=20`), null, h);
    if (!r.ok) return false;
    for (const doc of r.j.documents || []) {
      const f = doc.fields || {}, pw = f.powerups?.mapValue?.fields || {};
      const ok = this.onGrant({ id: doc.name.split('/').pop(), coins: int(f.coins), level: int(f.level), powerups: Object.fromEntries(Object.entries(pw).map(([k, v]) => [k, int(v)])) });
      if (ok) { any = true; await this._req('DELETE', ROOT + doc.name, null, h); } else this.deferred = true;
    }
    return any;
  }
  /** Tek sinyal. Başarılıysa true. Sinyaller sıraya girer; böylece "çevrimdışı" yazısı kaybolmaz. */
  async beat(force = false, online = true) {
    if (!this.enabled || (!force && (this.busy || this.now() - this.lastAt < this.cfg.minGapMs))) return false;
    if (this.busy) { this.next = { online }; return this.busy.then(() => { if (!this.next) return true; const n = this.next; this.next = null; return this.beat(true, n.online); }); }
    this.busy = this._beat(online).catch(() => false);
    try { return await this.busy; } finally { this.busy = null; }
  }
  /** Google ile giren oyuncuya otomatik isim yerine Google adını verir. Oyuncunun kendi yazdığı takma ada dokunmaz. */
  async _googleName(token) {
    const acc = this.save.data.account;
    if (!this.signedIn || this.nameTried || (acc.name && !/^Oyuncu\d{4}$/.test(acc.name))) return;
    const r = await this._post(IDP + 'lookup' + this._key(), { idToken: token }); if (!r.ok) return;
    this.nameTried = true; const u = r.j.users?.[0] || {};
    const name = fitName(u.displayName || u.providerUserInfo?.find((p) => p.displayName)?.displayName);
    if (name) { acc.name = name; this.cred.gname = name; this._keep(); this.save.save(true); }
  }
  /** Çıkışta gerçek ad misafir kaydına taşınmasın. */
  _dropName() { const acc = this.save.data.account; if (this.cred.gname && acc.name === this.cred.gname) { acc.name = autoName(); this.save.save(true); } this.nameTried = false; }
  async _beat(online) {
    this.ver ||= await this.version().catch(() => 0) || 0;
    const token = await this._token(); if (!token) return false;
    try { await this._googleName(token); } catch { /* sonraki sinyalde */ }
    let got = false;
    if (this.cred.created && online) { try { got = await this._grants(token); } catch { /* sonraki sinyalde */ } }
    const level = this.save.data.level, act = this._act();
    const send = (create) => this._post(ROOT + this._path('').slice(0, -1) + ':commit', this._write(create, online), { authorization: 'Bearer ' + token });
    let r = await send(!this.cred.created);
    // Kayıt zaten var (ilk yanıt yolda kaybolmuş) ya da silinmiş: diğer yolla bir kez daha dene.
    if (!r.ok && [400, 403, 404, 409].includes(r.status)) r = await send(!!this.cred.created);
    if (!r.ok) return false;
    if (!this.cred.created) { this.cred.created = true; this._keep(); }
    this.lastAt = this.now(); this.sentLevel = level; this.sentAct = act;
    if (got) this.backup();
    return true;
  }

  // ---------------------------------------------------------------- Google girişi ve bulut yedeği
  async _readSave(uid, token) {
    const r = await this._req('GET', ROOT + this._path('saves/' + uid), null, { authorization: 'Bearer ' + token });
    if (r.status === 404) return null; if (!r.ok) throw new Error('save');
    const f = r.j.fields || {}; return { data: f.data?.stringValue || '', level: int(f.level), coins: int(f.coins), dev: f.dev?.stringValue || '' };
  }
  /** Google ile girenlerin ilerlemesini buluta yazar. Hangi kaydın geçerli olduğu netleşmeden (cloudReady) asla üzerine yazmaz. */
  async backup() {
    if (!this.signedIn || !this.cloudReady) return false;
    try {
      const d = this.save.data, token = await this._token(); if (!token) return false;
      const fields = { data: { stringValue: JSON.stringify(d) }, level: fint(d.level), coins: fint(d.coins), dev: { stringValue: this.cred.dev } };
      const r = await this._post(ROOT + this._path('').slice(0, -1) + ':commit', { writes: [{ update: { name: this._path('saves/' + this.cred.uid), fields }, updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] }] }, { authorization: 'Bearer ' + token });
      return r.ok;
    } catch { return false; }
  }
  /** Açılışta: yedek başka bir telefondan geldiyse oyuncuya sor; aynı telefonsa yedeklemeye devam et. */
  async _cloudCheck() {
    if (!this.signedIn || this.cloudReady || this.checking) return; this.checking = true;
    try {
      const token = await this._token(); if (!token) return; const c = await this._readSave(this.cred.uid, token);
      if (!c || !c.data || c.dev === this.cred.dev) { this.cloudReady = true; return; }
      await this._resolve(c);
    } catch { /* sonraki açılışta */ } finally { this.checking = false; }
  }
  async _resolve(c) {
    const pick = await this.chooseSave({ level: c.level, coins: c.coins }); if (!pick) return false;
    this.cloudReady = true;
    if (pick === 'cloud') { this.restore(c.data, () => this.backup()); } else await this.backup();
    return true;
  }
  /** { ok } ya da { ok:false, reason: 'cancel' | 'setup' | 'network' } */
  async signIn() {
    if (!this.canSignIn || this.signing) return { ok: false, reason: 'setup' };
    this.signing = true;
    try {
      let g; try { g = await this.google.signIn({ clientId: this.cfg.webClientId }); } catch (e) { const code = String(e?.code || ''); return { ok: false, reason: ['12501', 'CANCELED'].includes(code) ? 'cancel' : code === '7' ? 'network' : 'setup', code }; }
      const idp = (idToken) => this._post(IDP + 'signInWithIdp' + this._key(), { postBody: 'providerId=google.com&id_token=' + encodeURIComponent(g.idToken), requestUri: 'http://localhost', returnSecureToken: true, returnIdpCredential: false, ...(idToken ? { idToken } : {}) });
      const anon = await this._token(); if (!anon) return { ok: false, reason: 'network' };
      let r = await idp(anon); const msg = r.j?.error?.message || r.j?.errorMessage || '';
      if (r.ok && !msg) {                                        // bu telefondaki oyuncu kaydı Google hesabına bağlandı
        this.cred.google = true; this.cred.refresh = r.j.refreshToken; this._keep(); this._setToken(r.j.idToken, r.j.expiresIn); this.cloudReady = true;
        await this.backup();
      } else if (/ALREADY_LINKED|EMAIL_EXISTS/.test(msg)) {     // bu Google hesabının zaten bir oyuncusu var: ona geç
        r = await idp(); if (!r.ok) return { ok: false, reason: 'network' };
        const c = await this._readSave(r.j.localId, r.j.idToken), pick = c?.data ? await this.chooseSave({ level: c.level, coins: c.coins }) : 'local';
        if (!pick) return { ok: false, reason: 'cancel' };
        await this._req('DELETE', ROOT + this._path('players/' + this.cred.uid), null, { authorization: 'Bearer ' + anon }).catch(() => {});   // misafir kaydı panelde çift görünmesin
        this._setCred({ uid: r.j.localId, refresh: r.j.refreshToken, created: false, google: true }); this._setToken(r.j.idToken, r.j.expiresIn); this.cloudReady = true;
        if (pick === 'cloud') { this.restore(c.data, () => this.backup()); return { ok: true, restored: true }; }
        await this.backup();
      } else return { ok: false, reason: r.status >= 500 ? 'network' : 'setup', code: msg };
      this.beat(true).then(() => this._listen()); this.onAccount();
      return { ok: true };
    } catch { return { ok: false, reason: 'network' }; } finally { this.signing = false; }
  }
  async signOut() {
    await this.beat(true, false); await this.backup();
    try { await this.google?.signOut(); } catch { /* yok say */ }
    this._dropName(); this._setCred({}); this.onAccount(); this.beat(true).then(() => this._listen());
  }
  /** Sunucudaki oyuncu kaydını, yedeği ve hesabı kalıcı siler. Telefondaki ilerleme kalır. */
  async deleteAccount() {
    this.signing = true;
    try {
      let token = await this._token(); if (!token) return false; const h = { authorization: 'Bearer ' + token };
      // Silme için yeni giriş istenebilir; önce bunu netleştir ki yarım silinmiş hesap kalmasın.
      const g = await this.google.signIn({ clientId: this.cfg.webClientId });
      const r = await this._post(IDP + 'signInWithIdp' + this._key(), { postBody: 'providerId=google.com&id_token=' + encodeURIComponent(g.idToken), requestUri: 'http://localhost', returnSecureToken: true });
      if (!r.ok || r.j.localId !== this.cred.uid) return false;
      token = r.j.idToken; h.authorization = 'Bearer ' + token; this.cloudReady = false; this._unlisten();
      for (const p of ['saves/', 'players/']) { const x = await this._req('DELETE', ROOT + this._path(p + this.cred.uid), null, h); if (!x.ok) return false; }
      const x = await this._post(IDP + 'delete' + this._key(), { idToken: token }); if (!x.ok) return false;
      try { await this.google.signOut(); } catch { /* yok say */ }
      this._dropName(); this._setCred({}); this.onAccount(); return true;
    } catch { return false; } finally { this.signing = false; }
  }
}

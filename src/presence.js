/**
 * Oyuncu sayacı: ilk açılışta arka planda anonim hesap + otomatik isim oluşturur, oyun açıkken düzenli "buradayım" sinyali gönderir.
 * Firebase Auth (anonim) + Firestore REST API kullanır; ek kütüphane yoktur. Zamanları sunucu yazar (cihaz saati kullanılmaz).
 * Ağ yoksa / ayar boşsa sessizce atlar; oyunu hiçbir durumda bekletmez. Kimlik ayrı saklanır: "İlerlemeyi sıfırla" yeni oyuncu oluşturmaz.
 */
import { PRESENCE } from './config.js';

const LS_KEY = 'bpd.presence';
const DEAD = /USER_NOT_FOUND|USER_DISABLED|INVALID_REFRESH_TOKEN|TOKEN_EXPIRED/;

/** Panelde görünen ve panelden değiştirilebilen güçlendiriciler. */
export const SHARED_POWERS = ['call', 'vip', 'shuffle', 'hint', 'extraSlot'];

export const autoName = () => 'Oyuncu' + (1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));

export class Presence {
  constructor(save, opts = {}) {
    this.save = save; this.cfg = opts.cfg || PRESENCE;
    this.fetch = opts.fetch || ((...a) => globalThis.fetch(...a));
    this.store = opts.store || globalThis.localStorage;
    this.now = opts.now || (() => Date.now());
    this.onGrant = opts.onGrant || null;      // (grant) => true: uygulandı ya da zaten uygulanmıştı; false: sonra yeniden dene
    this.idToken = ''; this.idExp = 0; this.timer = null; this.busy = false; this.lastAt = 0;
    try { this.cred = JSON.parse(this.store.getItem(LS_KEY)) || {}; } catch { this.cred = {}; }
  }
  get enabled() { return !!(this.cfg.apiKey && this.cfg.projectId); }
  _keep() { try { this.store.setItem(LS_KEY, JSON.stringify(this.cred)); } catch { /* kota */ } }

  start() {
    if (!this.enabled) return;
    const acc = this.save.data.account;
    if (!acc.name) { acc.name = autoName(); this.save.save(true); }
    document.addEventListener('visibilitychange', () => (document.hidden ? this._stop() : this._run()));
    if (!document.hidden) this._run();
  }
  _run() { this._stop(); this.beat(); this.timer = setInterval(() => this.beat(), this.cfg.everyMs); }
  _stop() { clearInterval(this.timer); this.timer = null; }

  _post(url, body, headers) { return this._req('POST', url, body, headers); }
  async _req(method, url, body, headers = {}) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await this.fetch(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
      return { status: r.status, ok: r.ok, j: await r.json().catch(() => ({})) };
    } finally { clearTimeout(t); }
  }
  async _token() {
    if (this.idToken && this.now() < this.idExp) return this.idToken;
    const key = '?key=' + encodeURIComponent(this.cfg.apiKey);
    if (this.cred.refresh) {
      const r = await this._post('https://securetoken.googleapis.com/v1/token' + key, { grant_type: 'refresh_token', refresh_token: this.cred.refresh });
      if (r.ok) { this.cred.refresh = r.j.refresh_token; this._keep(); return this._setToken(r.j.id_token, r.j.expires_in); }
      if (!DEAD.test(r.j?.error?.message || '')) return '';        // geçici hata: mevcut hesabı koru
      this.cred = {}; this._keep();
    }
    const r = await this._post('https://identitytoolkit.googleapis.com/v1/accounts:signUp' + key, { returnSecureToken: true });
    if (!r.ok) return '';
    this.cred = { uid: r.j.localId, refresh: r.j.refreshToken, created: false }; this._keep();
    return this._setToken(r.j.idToken, r.j.expiresIn);
  }
  _setToken(t, sec) { this.idToken = t; this.idExp = this.now() + (Number(sec) - 300) * 1000; return t; }

  _write(create) {
    const d = this.save.data;
    const fields = {
      name: { stringValue: String(d.account.name || 'Oyuncu').slice(0, 20) },
      level: { integerValue: String(d.level) }, coins: { integerValue: String(d.coins) },
      stars: { integerValue: String(Object.values(d.completed || {}).reduce((a, b) => a + (Number(b) || 0), 0)) },
      powerups: { mapValue: { fields: Object.fromEntries(SHARED_POWERS.map((k) => [k, { integerValue: String(d.powerups?.[k] || 0) }])) } },
    };
    const stamp = (fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' });
    return { writes: [{
      update: { name: `projects/${this.cfg.projectId}/databases/(default)/documents/players/${this.cred.uid}`, fields },
      updateMask: { fieldPaths: Object.keys(fields) },
      updateTransforms: create ? [stamp('lastSeen'), stamp('created')] : [stamp('lastSeen')],
      currentDocument: { exists: !create },
    }] };
  }
  /** Yönetim panelinden gelen değişiklikleri al, uygula, sonra sunucudan sil. Aynı kayıt iki kez uygulanmaz (onGrant kimliği saklar). */
  async _grants(token) {
    if (!this.onGrant) return;
    const root = 'https://firestore.googleapis.com/v1/', h = { authorization: 'Bearer ' + token };
    const r = await this._req('GET', `${root}projects/${this.cfg.projectId}/databases/(default)/documents/players/${this.cred.uid}/grants?pageSize=20`, null, h);
    if (!r.ok) return;
    const int = (v) => (v && v.integerValue !== undefined ? Number(v.integerValue) : 0);
    for (const doc of r.j.documents || []) {
      const f = doc.fields || {}, pw = f.powerups?.mapValue?.fields || {};
      const ok = this.onGrant({ id: doc.name.split('/').pop(), coins: int(f.coins), level: int(f.level), powerups: Object.fromEntries(Object.entries(pw).map(([k, v]) => [k, int(v)])) });
      if (ok) await this._req('DELETE', root + doc.name, null, h);
    }
  }
  /** Tek sinyal. Başarılıysa true. */
  async beat() {
    if (!this.enabled || this.busy || this.now() - this.lastAt < this.cfg.minGapMs) return false;
    this.busy = true;
    try {
      const token = await this._token(); if (!token) return false;
      const url = `https://firestore.googleapis.com/v1/projects/${this.cfg.projectId}/databases/(default)/documents:commit`;
      if (this.cred.created) { try { await this._grants(token); } catch { /* sonraki sinyalde */ } }
      const send = (create) => this._post(url, this._write(create), { authorization: 'Bearer ' + token });
      let r = await send(!this.cred.created);
      // Kayıt zaten var (ilk yanıt yolda kaybolmuş) ya da silinmiş: diğer yolla bir kez daha dene.
      if (!r.ok && [400, 403, 404, 409].includes(r.status)) { const flip = !!this.cred.created; r = await send(flip); }
      if (!r.ok) return false;
      if (!this.cred.created) { this.cred.created = true; this._keep(); }
      this.lastAt = this.now(); return true;
    } catch { return false; } finally { this.busy = false; }
  }
}

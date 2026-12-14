// Ödüllü reklam servisi. Ödül yalnızca reklam GERÇEKTEN tamamlandığında verilir.
//  mode 'test'  : açıkça "TEST REKLAMI" etiketli geliştirme reklamı (geri sayım bitince ödül)
//  mode 'admob' : @capacitor-community/admob eklentisi (README'de kurulum); eklenti yoksa ödül verilmez
//  mode 'off'   : reklam yok, ödül yok
import { ADS } from './config.js';

let tokenSeq = 0;
export class AdService {
  constructor(ui) {
    this.ui = ui; this.consumed = new Set(); this.inited = false; this.shown = 0; this.testUnits = false;
    // Telefonda (yerel uygulama + AdMob eklentisi) gerçek AdMob; tarayıcıda/testte etiketli sahte reklam.
    if (window.Capacitor?.isNativePlatform?.() && window.Capacitor?.Plugins?.AdMob && ADS.mode !== 'off') {
      ADS.mode = 'admob';
      // debug APK'da adenv.json bulunur → Google test birimleri (gerçek birimlere kendin tıklamamak için)
      fetch('adenv.json').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.test) this.testUnits = true; }).catch(() => {});
    }
  }
  /** Açılışta AdMob'u başlatır ve ödüllü + geçiş reklamını ÖNCEDEN yükler (gösterilmez). Böylece AdMob istekleri hemen görür ve reklam anında hazır olur. Döngü yok: her tür için en çok bir yükleme. */
  warm({ interstitial = true } = {}) {
    if (ADS.mode !== 'admob' || this._warmed) return; this._warmed = true;
    // debug APK'da adenv.json okunana kadar kısa bekle (test birimleri doğru seçilsin)
    setTimeout(async () => {
      try {
        const AdMob = window.Capacitor?.Plugins?.AdMob; if (!AdMob) return;
        if (!this.inited) { await AdMob.initialize({ initializeForTesting: this.testUnits }); this.inited = true; }
        this._pre('r'); if (interstitial) this._pre('i');
      } catch { /* sessizce geç: reklam yoksa oyun etkilenmez */ }
    }, 1500);
  }
  _pre(k) {
    const AdMob = window.Capacitor?.Plugins?.AdMob; if (!AdMob) return Promise.resolve(false);
    this._ready = this._ready || {};
    const p = (k === 'r' ? AdMob.prepareRewardVideoAd({ adId: this._units().r }) : AdMob.prepareInterstitial({ adId: this._units().i })).then(() => { this.lastError = ''; return true; }).catch((e) => { this.lastError = String(e?.code ?? '') + ' ' + String(e?.message ?? e ?? '').slice(0, 80); return false; });
    this._ready[k] = p; return p;
  }
  /** Önceden yüklenmiş reklam varsa onu bekler, yoksa/başarısızsa bir kez yükler. */
  async _need(k) {
    const cur = this._ready && this._ready[k]; if (cur && (await cur)) { this._ready[k] = null; return; }
    const ok = await this._pre(k); this._ready[k] = null; if (!ok) throw new Error('yükleme: ' + (this.lastError || 'bilinmiyor'));
  }
  _units() { return this.testUnits ? { r: ADS.admob.testRewardedUnitAndroid, i: ADS.admob.testInterstitialUnitAndroid } : { r: ADS.admob.rewardedUnitAndroid, i: ADS.admob.interstitialUnitAndroid }; }
  get mode() { return ADS.mode; }
  available() {
    if (ADS.mode === 'test') return true;
    if (ADS.mode === 'admob') return !!window.Capacitor?.Plugins?.AdMob;
    return false;
  }
  /** @returns {Promise<{ok:boolean, token?:string, reason?:string}>} */
  async showRewarded(placement) {
    if (!this.available()) return { ok: false, reason: 'unavailable' };
    try {
      if (ADS.mode === 'test') {
        const done = await this.ui.testAd(ADS.testDurationMs, placement);
        if (!done) return { ok: false, reason: 'cancelled' };
        this.shown++; return { ok: true, token: `t${++tokenSeq}-${Date.now()}` };
      }
      const AdMob = window.Capacitor.Plugins.AdMob;
      if (!this.inited) { await AdMob.initialize({ initializeForTesting: this.testUnits }); this.inited = true; }
      let rewarded = false; const subs = [];
      try {
        subs.push(await AdMob.addListener('onRewardedVideoAdReward', () => { rewarded = true; }));
        const dismissed = new Promise((res) => { AdMob.addListener('onRewardedVideoAdDismissed', () => res()).then((h) => subs.push(h)).catch(() => res()); });
        await this._need('r');
        await AdMob.showRewardVideoAd();
        await dismissed;
        // Bazı cihazlarda ödül olayı kapanış olayından hemen SONRA gelir: kısa süre bekle.
        for (let i = 0; i < 15 && !rewarded; i++) await new Promise((r) => setTimeout(r, 100));
      } finally { for (const h of subs) { try { h?.remove?.(); } catch { /* yok say */ } } setTimeout(() => this._pre('r'), 800); }
      if (!rewarded) return { ok: false, reason: 'cancelled', error: 'ödül olayı gelmedi' };
      this.shown++; return { ok: true, token: `a${++tokenSeq}-${Date.now()}` };
    } catch (e) {
      return { ok: false, reason: 'error', error: String(e?.message || e) };
    }
  }
  /** Zorunlu geçiş reklamı (ödül yok). Gerçek AdMob yoksa/hata olursa oyun devam eder. */
  async showInterstitial(placement) {
    if (!this.available()) return false;
    try {
      if (ADS.mode === 'test') { await this.ui.testAd(ADS.testDurationMs, placement, { interstitial: true }); this.shown++; return true; }
      const AdMob = window.Capacitor.Plugins.AdMob;
      if (!this.inited) { await AdMob.initialize({ initializeForTesting: this.testUnits }); this.inited = true; }
      let h = null; const dismissed = new Promise((res) => { AdMob.addListener('onInterstitialAdDismissed', () => res()).then((x) => { h = x; }).catch(() => res()); });
      try { await this._need('i'); await AdMob.showInterstitial(); await dismissed; } finally { try { h?.remove?.(); } catch { /* yok say */ } setTimeout(() => this._pre('i'), 800); }
      this.shown++; return true;
    } catch { return false; }
  }
  /** Bir ödül jetonunu yalnızca bir kez tüketir (çift ödül engeli). */
  consume(token) { if (!token || this.consumed.has(token)) return false; this.consumed.add(token); return true; }
}

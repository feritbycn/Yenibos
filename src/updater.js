/**
 * Google Play uygulama içi güncelleme.
 * - Yeni sürüm varsa menüde "Güncelleme var" penceresi çıkar (arka planda indirilir, hazır olunca "Yeniden başlat").
 * - ZORUNLU güncelleme: docs/update.json içindeki minVersionCode, çalışan sürümün kodundan büyükse oyuna güncellemeden girilmez
 *   (Play'in tam ekran güncellemesi; bitene kadar pencere kapanmaz).
 * Yalnızca Play'den kurulmuş yerel uygulamada çalışır; APK/debug/tarayıcıda sessizce atlanır.
 */
const MANIFEST_URL = 'https://feritbycn.github.io/Yenibos/update.json';
const ASK_GAP_MS = 12 * 3600 * 1000;      // isteğe bağlı güncelleme penceresi en çok 12 saatte bir
const LS_KEY = 'bpd.updateAskedAt';

export class Updater {
  constructor(game) { this.G = game; this.busy = false; this.downloaded = false; this.listening = false; }
  get plugin() { return window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.AppUpdate : null; }
  async minCode() {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(MANIFEST_URL + '?t=' + Date.now(), { signal: ctl.signal, cache: 'no-store' }); clearTimeout(t);
      const j = await r.json(); return Number(j.minVersionCode) || 0;
    } catch { return 0; }
  }
  _asked() { try { return Number(localStorage.getItem(LS_KEY)) || 0; } catch { return 0; } }
  _markAsked() { try { localStorage.setItem(LS_KEY, String(Date.now())); } catch { /* yok say */ } }
  /** Menüde çağrılır. Oyun sırasında pencere açmaz. */
  async check() {
    const AU = this.plugin; if (!AU || this.busy) return; this.busy = true;
    try {
      if (this.downloaded) { await this.promptRestart(); return; }
      let info; try { info = await AU.getAppUpdateInfo(); } catch { return; }       // Play dışı kurulum: sessizce çık
      const available = info.updateAvailability === 2 || info.updateAvailability === 3;
      const cur = Number(info.currentVersionCode) || 0;
      const mandatory = cur > 0 && cur < (await this.minCode());
      if (!available) { if (mandatory) await this.notReady(); return; }
      if (mandatory) { this.forced(); return; }
      if (Date.now() - this._asked() < ASK_GAP_MS) return;
      await this.optional(info);
    } finally { this.busy = false; }
  }
  _win({ title, text, buttons, closable }) {
    const ui = this.G.ui;
    return new Promise((res) => {
      let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
      const c = ui.modal({ title, head: 'blue', body: `<p style="text-align:center;font-weight:800">${text}</p>`, foot: `<div style="display:flex;flex-direction:column;gap:8px;width:100%">${buttons.map((b) => `<button class="btn ${b.cls}" data-act="${b.id}">${b.label}</button>`).join('')}</div>`, closable, onClose: () => fin('later') });
      ui.onAct(c, Object.fromEntries(buttons.map((b) => [b.id, () => { fin(b.id); if (b.close !== false) c.close(); }])));
    });
  }
  async optional(info) {
    for (let i = 0; i < 20 && this.G.ui.hasModal; i++) await new Promise((r) => setTimeout(r, 1000));   // başka pencere açıksa bekle
    if (this.G.ui.hasModal || this.G.phase !== 'menu') return;
    this._markAsked();
    const v = info.availableVersionName ? ` (${info.availableVersionName})` : '';
    const a = await this._win({ title: 'Güncelleme var', text: `Oyunun yeni sürümü hazır${v}. Arka planda indirilir, oynamaya devam edebilirsin.`, closable: true,
      buttons: [{ id: 'go', cls: 'green', label: 'Güncelle' }, { id: 'later', cls: 'gray', label: 'Sonra' }] });
    if (a === 'go') await this.flexible();
  }
  async flexible() {
    const AU = this.plugin;
    try {
      if (!this.listening) {
        this.listening = true;
        await AU.addListener('onFlexibleUpdateStateChange', (s) => {
          if (s.installStatus === 2 && s.totalBytesToDownload) this.G.ui.toast(`Güncelleme indiriliyor %${Math.round(100 * (s.bytesDownloaded || 0) / s.totalBytesToDownload)}`);
          if (s.installStatus === 11) { this.downloaded = true; if (this.G.phase === 'menu') this.check(); else this.G.ui.toast('Güncelleme hazır. Menüye dönünce yeniden başlatabilirsin.', 'good'); }
          if (s.installStatus === 5) this.G.ui.toast('Güncelleme indirilemedi. Daha sonra tekrar dene.', 'bad');
        });
      }
      const r = await AU.startFlexibleUpdate();
      if (r && r.code === 0) this.G.ui.toast('Güncelleme arka planda indiriliyor…', 'good');
    } catch { this.G.ui.toast('Güncelleme başlatılamadı. Play Store\'dan güncelle.', 'bad'); try { await AU.openAppStore(); } catch { /* yok say */ } }
  }
  async promptRestart() {
    const a = await this._win({ title: 'Güncelleme hazır', text: 'Yeni sürüm indirildi. Yeniden başlatınca yüklenir. İlerlemen kaydedilir.', closable: true,
      buttons: [{ id: 'go', cls: 'green', label: 'Yeniden başlat' }, { id: 'later', cls: 'gray', label: 'Sonra' }] });
    if (a === 'go') { try { this.G.save.save(true); await this.plugin.completeFlexibleUpdate(); } catch { /* yok say */ } }
  }
  forced() {
    const ui = this.G.ui;                               // pencere kapatılamaz; güncelleme yapılana kadar açık kalır
    const c = ui.modal({ title: 'Zorunlu güncelleme', head: 'red', closable: false, body: '<p style="text-align:center;font-weight:800">Bu sürüm artık desteklenmiyor. Oyuna girmek için güncellemen gerekiyor. İlerlemen korunur.</p>', foot: '<button class="btn green" data-act="go">Şimdi güncelle</button>' });
    ui.onAct(c, { go: () => this._forcedRun() });
    this._forcedRun();
  }
  async _forcedRun() {
    if (this.running) return; this.running = true; const AU = this.plugin;
    try { this.G.save.save(true); await AU.performImmediateUpdate(); }
    catch { try { await AU.openAppStore(); } catch { /* yok say */ } }
    finally { this.running = false; }
  }
  async notReady() {
    await this._win({ title: 'Güncelleme gerekli', text: 'Yeni sürüm Play Store\'da henüz hazır değil. Birkaç dakika sonra tekrar dene.', closable: true,
      buttons: [{ id: 'ok', cls: 'gray', label: 'Tamam' }] });
  }
}

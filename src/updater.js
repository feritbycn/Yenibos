/**
 * Google Play uygulama içi güncelleme (yerel kısım: AppUpdaterPlugin.java).
 * - Yeni sürüm varsa menüde "Güncelleme var" penceresi çıkar. "Güncelle": Play'in tam ekran güncellemesi indirir, kurar, oyunu yeniden açar.
 * - Yarım kalan ya da eski sürümün arka planda indirdiği güncelleme de aynı düğmeyle tamamlanır.
 * - Hata olursa nedeni yazılır ve Play Store düğmesi gösterilir.
 * - ZORUNLU güncelleme: docs/update.json içindeki minVersionCode, çalışan sürümün kodundan büyükse güncellemeden oynanmaz.
 * Yalnızca Play'den kurulmuş uygulamada çalışır; APK/tarayıcıda sessizce atlanır.
 */
const MANIFEST_URL = 'https://feritbycn.github.io/Yenibos/update.json';
const ASK_GAP_MS = 12 * 3600 * 1000;      // "Sonra" denirse en çok 12 saatte bir sorulur
const LS_KEY = 'bpd.updateAskedAt';
const DOWNLOADED = 11;

/** Play hata metnini oyuncunun anlayacağı nedene çevirir. */
export function reasonOf(e) {
  const m = String(e?.message || e || ''), n = Number(m.match(/\((-\d+)\)/)?.[1] || m.match(/^(-\d+)/)?.[1] || 0);
  if (n === -10) return 'Oyun bu telefona Play Store\'dan kurulmamış ya da Play\'deki hesap farklı.';
  if (n === -6) return 'Telefon şu an kuruluma izin vermiyor. Boş alanı, pili ve interneti kontrol et.';
  if (n === -9 || n === -3) return 'Play Store uygulaması bulunamadı ya da güncel değil.';
  if (n === -7) return 'Başka bir indirme sürüyor. Bitince tekrar dene.';
  return `Play güncellemeyi başlatamadı${m ? ` (${m.slice(0, 70)})` : ''}.`;
}

export class Updater {
  constructor(game) { this.G = game; this.busy = false; this.declined = false; }
  get plugin() { return window.Capacitor?.isNativePlatform?.() ? (window.Capacitor.Plugins?.AppUpdater || null) : null; }
  async version() { try { return Number((await this.plugin.version()).code) || 0; } catch { return 0; } }
  async minCode() {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
    try { const r = await fetch(MANIFEST_URL + '?t=' + Date.now(), { signal: ctl.signal, cache: 'no-store' }); return Number((await r.json()).minVersionCode) || 0; } catch { return 0; } finally { clearTimeout(t); }
  }
  _asked() { try { return Number(localStorage.getItem(LS_KEY)) || 0; } catch { return 0; } }
  _markAsked() { try { localStorage.setItem(LS_KEY, String(Date.now())); } catch { /* yok say */ } }
  /** Menüde çağrılır; oyun sırasında pencere açmaz. */
  async check() {
    const P = this.plugin; if (!P || this.busy) return; this.busy = true;
    try {
      let i; try { i = await P.info(); } catch { return; }                       // Play dışı kurulum: sessizce çık
      const ready = i.installStatus === DOWNLOADED, half = i.availability === 3, available = ready || half || i.availability === 2;
      const cur = await this.version(), forced = cur > 0 && cur < (await this.minCode());
      if (!available) { if (forced) await this._win({ title: 'Güncelleme gerekli', text: 'Yeni sürüm Play Store\'da henüz hazır değil. Birkaç dakika sonra tekrar dene.', buttons: [{ id: 'ok', cls: 'gray', label: 'Tamam' }] }); return; }
      if (!forced && (this.declined || (!ready && !half && Date.now() - this._asked() < ASK_GAP_MS))) return;
      for (let k = 0; k < 20 && this.G.ui.hasModal; k++) await new Promise((r) => setTimeout(r, 1000));     // başka pencere açıksa bekle
      if (this.G.ui.hasModal || this.G.phase !== 'menu') return;
      this._markAsked(); await this.run(forced);
    } finally { this.busy = false; }
  }
  /** Pencere → Play güncellemesi. Zorunluysa bitene kadar kapanmaz. */
  async run(forced) {
    let text = forced ? 'Bu sürüm artık desteklenmiyor. Oynamak için güncelle. İlerlemen korunur.' : 'Yeni sürüm hazır. Güncelleme bitince oyun kapanıp yeniden açılır. İlerlemen korunur.';
    let title = forced ? 'Zorunlu güncelleme' : 'Güncelleme var', failed = false;
    for (;;) {
      const buttons = [{ id: 'go', cls: 'green', label: failed ? 'Tekrar dene' : 'Güncelle' }]; if (failed) buttons.push({ id: 'store', cls: 'blue', label: 'Play Store\'dan güncelle' }); if (!forced) buttons.push({ id: 'later', cls: 'gray', label: 'Sonra' });
      const a = await this._win({ title, text, buttons, closable: !forced });
      if (a === 'later') { this.declined = true; return; }
      if (a === 'store') { try { await this.plugin.openStore(); } catch { /* yok say */ } if (!forced) return; continue; }
      this.G.save.save(true);
      try {
        const r = await this.plugin.start();                                       // başarılıysa Play oyunu kapatıp yeniden açar
        if (r.status === 'none' || r.status === 'ok') return;
        if (!forced) { this.declined = true; return; }                             // oyuncu Play ekranında vazgeçti
      } catch (e) { failed = true; title = 'Güncelleme yapılamadı'; text = reasonOf(e); }
    }
  }
  _win({ title, text, buttons, closable = true }) {
    const ui = this.G.ui;
    return new Promise((res) => {
      let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
      const c = ui.modal({ title, head: 'blue', body: '<p class="upd-t" style="text-align:center;font-weight:800"></p>', foot: `<div style="display:flex;flex-direction:column;gap:8px;width:100%">${buttons.map((b) => `<button class="btn ${b.cls}" data-act="${b.id}">${b.label}</button>`).join('')}</div>`, closable, onClose: () => fin('later') });
      c.q('.upd-t').textContent = text;
      ui.onAct(c, Object.fromEntries(buttons.map((b) => [b.id, () => { fin(b.id); c.close(); }])));
    });
  }
}

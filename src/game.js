// Oyun denetleyicisi: motor + sahne + arayüz + ekonomi + eğitim entegrasyonu.
import { GameScene } from './scene.js';
import * as E from './engine.js';
import { getLevel } from './levels.js';
import { solve } from './solver.js';
import { Save, sanitize } from './save.js';
import { Sound } from './audio.js';
import { AdService } from './ads.js';
import { IapService } from './iap.js';
import { UI, diffLabel } from './ui.js';
import { Tutorial } from './tutorial.js';
import { ico } from './icons.js';
import { SUPPLY, WHEEL, OFFER, PREMIUM, PREMIUM_DAILY_BONUS, UNLOCKS, PRICES, COLORS, ADS, IAP, CONV_LIMIT, MAX_REVIVES, BACKEND, WEEKLY_CHEST, PACKS, INTERSTITIAL, REMOVE_ADS } from './config.js';
import { Notifier } from './notify.js';
import { makeRng } from './rng.js';
import { createBackend } from './backend.js';
import { Clock } from './time.js';
import { Updater } from './updater.js';
import { starsForMoves, starsForExtra, levelScore } from './clockmath.js';
import { SHOP, DAILY_REWARDS, POWER_INFO, ACHIEVEMENTS, ensureDailyQuests, questDef, dayKey, dayDiff } from './economy.js';

const $ = (s) => document.querySelector(s);
const POWER_BAR = [
  ['hint', 'İpucu', 'hint'], ['call', 'Çağır', 'call'], ['shuffle', 'Karıştır', 'shuffle'], ['vipcall', 'VIP', 'vip'], ['shop', 'Mağaza', 'shop'],
];
const unlockOf = (k) => UNLOCKS[k] || 1;

/** Karşılığı tek hak olan reklam yerleri. */
const AD_GIVES = { 'offer-power': 'vip', 'color-shuffle': 'shuffle', 'extra-slot': 'extraSlot', 'call-pick': 'call', convert: 'convert', 'revive-undo': 'undo' };

export class Game {
  constructor(opts = {}) {
    this.save = new Save();
    Clock.init(this.save);
    this.backend = createBackend(this.save);
    this.sound = new Sound();
    this.ui = new UI(this);
    this.ads = new AdService(this.ui); this.updater = new Updater(this); queueMicrotask(() => this.ads.warm({ interstitial: !this.save.data.ads?.removed })); this.iap = new IapService(this); this.notifier = new Notifier(this); this.skipInterstitial = false;
    const d = this.save.data;
    this.sound.setSound(d.settings.sound); this.sound.setVibe(d.settings.vibe);
    this.scene = new GameScene($('#stage'), { quality: d.settings.quality, preserve: !!opts.preserve });
    this.tut = new Tutorial(this);
    this.phase = 'menu'; this.paused = false; this.adOpen = false; this.mode = null;
    this.adSlotLevel = null; this.adSlots = []; this.adSlotPending = false;
    this.levelCache = new Map(); this.snapshots = []; this.hintTimer = null;
    ensureDailyQuests(this.save); this.save.save();
    this.bindScene(); this.bindHud();
    this.ui.bindMenu();
    this.goMenu(true);
    this.goOnline();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { Clock.tick(); this.recordLogin(); this.syncInbox(); if (this.phase === 'menu') this.ui.renderMenu(); } });
  }

  // ---------------------------------------------------------------- sunucu
  /** Sunucuya bağlan (varsa): hesap + sunucu saati + gelen kutusu. Başarısızlık oyunu engellemez. */
  async goOnline() {
    try { await this.backend.init(); } catch { /* çevrimdışı */ }
    this.recordLogin(); this.syncInbox(); this.pushProfile();
    if (this.phase === 'menu') this.ui.renderMenu();
  }
  profileSnapshot() {
    const d = this.save.data;
    return { coins: d.coins, level: d.level, perm: d.perm.slots, powerups: d.powerups, owned: d.owned, stats: d.stats, stars: Object.values(d.completed).reduce((a, b) => a + b, 0) };
  }
  pushProfile() { if (this.backend.online) this.backend.sync(this.profileSnapshot()).catch(() => {}); }
  /** Yöneticinin (sunucu panelinden) gönderdiği hediyeleri ve haftalık sıralama ödüllerini teslim al. */
  async syncInbox() {
    if (!this.backend.online) return;
    const r = await this.backend.inbox(); if (!r.ok) return;
    const d = this.save.data;
    for (const it of r.items || []) {
      if (d.inboxDone.includes(it.id)) { await this.backend.claimInbox(it.id); continue; }
      const c = await this.backend.claimInbox(it.id); if (!c.ok) continue;     // önce sunucuda "alındı" işaretlenir; çift teslim olmaz
      d.inboxDone.push(it.id);
      const parts = [];
      if (it.coins) { d.coins += it.coins; d.stats.coinsEarned += it.coins; parts.push(`+${it.coins} jeton`); }
      for (const [k, v] of Object.entries(it.powerups || {})) if (k in d.powerups) { d.powerups[k] += v; parts.push(`+${v} ${POWER_INFO[k]?.name || k}`); }
      for (const [cat, ids] of Object.entries(it.items || {})) for (const id of ids) if (d.owned[cat] && SHOP[cat]?.some((x) => x.id === id) && !d.owned[cat].includes(id)) { d.owned[cat].push(id); parts.push(SHOP[cat].find((x) => x.id === id).name); }
      this.save.save(true); this.ui.setCoins(d.coins, true);
      this.ui.toast(`${it.note || 'Hediye'}: ${parts.join(', ') || 'alındı'}`, 'good'); this.sound.play('coin');
    }
    this.renderPowerBar();
  }
  /** Buluttaki kaydı bu telefona yükler ve oyunu yeniden açar. */
  async restoreSave(json, done) {
    let d; try { d = sanitize(JSON.parse(json)); } catch { this.ui.toast('Buluttaki kayıt okunamadı.', 'bad'); return; }
    this.save.data = d; this.save.save(true); await done?.(); location.reload();
  }
  /** Yönetim panelinden gelen değişiklik. coins/powerups = fark (+/-), level = yeni seviye. true: sunucudan silinebilir. */
  applyGrant(g) {
    const d = this.save.data;
    if (d.inboxDone.includes(g.id)) return true;
    if (g.level > 0 && this.phase !== 'menu') return false;      // seviye oyun ortasında değişmez; menüye dönünce uygulanır
    const int = (v) => (Number.isFinite(v) ? Math.trunc(v) : 0), parts = []; let minus = false;
    const add = (v, name) => { if (v > 0) parts.push(`+${v} ${name}`); else if (v < 0) minus = true; };
    const c = int(g.coins); if (c) { d.coins = Math.min(1e9, Math.max(0, d.coins + c)); if (c > 0) d.stats.coinsEarned += c; add(c, 'jeton'); }
    for (const [k, v0] of Object.entries(g.powerups || {})) { const v = int(v0); if (v && Object.hasOwn(d.powerups, k)) { d.powerups[k] = Math.min(999, Math.max(0, d.powerups[k] + v)); add(v, POWER_INFO[k]?.name || k); } }
    const lv = int(g.level); if (lv > 0) d.level = Math.min(100000, lv);
    d.inboxDone.push(g.id); this.save.save(true);
    this.ui.setCoins(d.coins, true); this.renderPowerBar();
    if (this.phase === 'menu') { if (lv > 0 && !this.ui.hasModal) this.goMenu(); else this.ui.renderMenu(); }
    if (parts.length) { this.ui.toast(`Hediye geldi: ${parts.join(', ')}`, 'good'); this.sound.play('coin'); }
    else if (minus || lv > 0) this.ui.toast('Hesabın güncellendi.');
    return true;
  }
  /** Günlük giriş: zamana güvenilebiliyorsa bu haftanın giriş günlerine bugünü işler. */
  recordLogin() {
    if (!Clock.trusted()) return;
    const w = this.save.data.weekly, wk = Clock.weekKey(), wd = Clock.weekday();
    if (w.week !== wk) { w.week = wk; w.days = []; w.claimed = false; }
    if (!w.days.includes(wd)) { w.days.push(wd); this.save.save(); }
  }
  canClaimWeekly() { const w = this.save.data.weekly; return Clock.trusted() && w.week === Clock.weekKey() && !w.claimed && w.days.length >= WEEKLY_CHEST.need; }
  claimWeekly() {
    if (!this.canClaimWeekly()) return false;
    const d = this.save.data; d.weekly.claimed = true;
    this.addCoins(WEEKLY_CHEST.coins, false); d.powerups[WEEKLY_CHEST.power[0]] += WEEKLY_CHEST.power[1];
    this.save.save(true); this.sound.play('coin'); this.ui.toast(`Haftalık sandık: +${WEEKLY_CHEST.coins} jeton, +${WEEKLY_CHEST.power[1]} ${POWER_INFO[WEEKLY_CHEST.power[0]].name}!`, 'good'); this.ui.renderMenu(); return true;
  }

  peekLevel(n) { if (!this.levelCache.has(n)) this.levelCache.set(n, getLevel(n)); return this.levelCache.get(n); }

  bindScene() {
    const sc = this.scene;
    sc.sfx = (n) => this.sound.play(n);
    sc.onBusTap = (id) => this.handleTap(id);
    sc.onTapRejected = (id) => { this.ui.toast('Önce parmağın gösterdiği otobüsü sürükle.'); sc.shakeBus(id); this.sound.play('error'); };
    sc.onSlotTap = (i) => this.handleSlotTap(i);
    sc.onIdle = () => this.onIdle();
    sc.onBoarded = (color, bus) => { const s = this.save.data.stats; s.passengers++; this.emit('passenger', 1, false); this.refreshProgress(); void bus; };
    sc.onBusDepart = () => { this.save.data.stats.buses++; this.emit('busFull', 1, false); };
    sc.onBusArrive = (b) => { if (b.slot === 'V' && !this.vipCounted) { this.vipCounted = true; this.save.data.stats.vip++; this.emit('vip', 1); this.ui.toast('VIP otobüs kendi rengindeki yolcuları kuyruğun her yerinden alır!', 'good'); } };
  }

  // ---------------------------------------------------------------- HUD
  bindHud() {
    $('#btnPause').innerHTML = ico('pause', 26);

    $('#btnPause').addEventListener('click', () => { if (this.phase !== 'play') return; this.sound.play('click'); this.pause(); });
    $('#hudCoins').addEventListener('click', () => { if (this.phase === 'play') { this.sound.play('click'); this.ui.shop('power'); } });
    $('#powerBar').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) this.onPowerTap(b.dataset.p); });
    $('#modeBanner').addEventListener('click', (e) => { if (e.target.closest('[data-cancel]')) { this.setMode(null); this.scene.idleFired = false; } });
  }

  renderPowerBar() {
    const d = this.save.data;
    $('#powerBar').innerHTML = POWER_BAR.map(([k, name, ic]) => {
      let cnt = '';
      if (k === 'shop') return `<button class="pw shop" data-p="shop" aria-label="Mağaza"><span class="btn">${ico('shop', 28)}</span><span class="cnt ad" style="visibility:hidden">.</span><span>Mağaza</span></button>`;
      if (!this.isUnlocked(k)) return `<button class="pw ${k} locked" data-p="${k}" aria-label="${name} (kilitli)"><span class="btn">${ico(ic, 28)}<i class="lk">${ico('lock', 16)}</i></span><span class="cnt lv">Sv ${unlockOf(k)}</span><span>${name}</span></button>`;
      if (['undo', 'hint', 'recall', 'call', 'convert', 'vipcall', 'shuffle'].includes(k)) { const n = d.powerups[k === 'vipcall' ? 'vip' : k]; cnt = `<span class="cnt ${n ? '' : 'zero'}">${n || '+'}</span>`; }
      else cnt = `<span class="cnt ad">${ico('ad', 12)}</span>`;
      return `<button class="pw ${k}" data-p="${k}" aria-label="${name}"><span class="btn">${ico(ic, 28)}</span>${cnt}<span>${name}</span></button>`;
    }).join('');
  }

  refreshHud() {
    const lvl = this.lvl; if (!lvl) return;
    $('#lvlName').textContent = 'SEVİYE ' + this.levelN;
    $('#lvlDiff').textContent = (lvl.special ? 'MEYDAN OKUMA' : diffLabel(lvl.difficulty)) + (lvl.stages.length > 1 ? ` · AŞAMA ${this.stageIdx + 1}/${lvl.stages.length}` : '');
    this.ui.setCoins(this.save.data.coins);
    this.renderPowerBar(); this.refreshProgress(); this.refreshChips();
  }

  refreshProgress() {
    if (!this.lvl || !this.state) return;
    const total = this.lvl.stages.reduce((a, s) => a + s.queue.length, 0);
    const done = this.prevPassengers + this.state.qi;
    $('#progBar').style.width = (total ? (done / total) * 100 : 0) + '%';
    $('#progTxt').textContent = `${done}/${total} yolcu`;
  }

  refreshChips() {
    $('#chipMoves').hidden = true; $('#chipTime').hidden = true;   // hamle ve süre sınırı yok
    this.refreshStars();
  }

  /** Hamle sayısına göre anlık yıldız göstergesi (3 yıldızdan başlar; fazla hamle yaptıkça düşer). */
  refreshStars() {
    const el = $('#chipStars'); if (!el) return;
    if (!this.lvl || this.neededMoves === undefined) { el.hidden = true; return; }
    const r = starsForExtra(this.extraSoFar(), this.neededMoves);     // hatalar (engele çarpma, geri çağırma, geri alma…) anında yıldızı düşürür
    el.hidden = false; el.dataset.stars = r.stars;
    el.innerHTML = `<span class="st">${[1, 2, 3].map((i) => ico('star', 15, i <= r.stars ? 'on' : '')).join('')}</span><b>${this.moveCount || 0}</b>`;
    el.title = `3 yıldız için en fazla ${r.t3} fazla hamle, 2 yıldız için ${r.t2}`;
  }
  /** Şimdiye kadar yapılan fazla hamle = toplam hamle − yola çıkmış (park eden/biten) gerçek otobüs sayısı. */
  extraSoFar() {
    const launched = (this.prevNormal || 0) + (this.state ? this.state.buses.filter((b) => !b.vip && (b.st === 'parked' || b.st === 'gone')).length : 0);
    return Math.max(0, (this.moveCount || 0) - launched);
  }
  countMove(id) { this.moveCount++; if (id !== undefined && this.moveLog.length < 400) this.moveLog.push(id); this.refreshStars(); }

  setMode(m, text) {
    this.mode = m; const b = $('#modeBanner');
    this.scene.clearGlows();
    if (!m) { b.hidden = true; return; }
    const M = {
      vip: ['vip', 'VIP NOKTASI', 'Bir <em>otobüs</em> seç', 'Seçtiğin otobüs VIP alanına gelir, rengindeki yolcuları kuyruğun her yerinden alır'],
      call: ['call', 'ÇAĞIR', 'Çağıracağın <em>otobüsü</em> seç', 'Yolu kapalı olsa bile park alanına gelir'],
      recall: ['recall', 'GERİ ÇAĞIR', 'Park eden <em>otobüse</em> dokun', ''],
      convert: ['convert', 'DEĞİŞTİR', 'Bir <em>otobüs</em> seç', ''],
    }[m] || ['hint', '', text, ''];
    b.hidden = false; b.className = 'mode-banner m-' + m; void b.offsetWidth;
    b.innerHTML = `<div class="mb-ico">${ico(M[0], 30)}</div><div class="mb-tx">${M[1] ? `<small>${M[1]}</small>` : ''}<b>${M[2]}</b>${M[3] ? `<span>${M[3]}</span>` : ''}</div><button class="mb-x" data-cancel aria-label="İptal">${ico('x', 18)}</button>`;
    if (m === 'recall') for (const bus of this.state.buses) if (bus.st === 'parked' && bus.arrived) this.scene.setGlow(bus.id, 0x7dffc0);
    if (m === 'convert') for (const bus of this.state.buses) if (bus.st === 'board' && !bus.vip) this.scene.setGlow(bus.id, 0xc9a7ff);
    if (m === 'vip') for (const bus of this.state.buses) if (bus.st === 'board') this.scene.setGlow(bus.id, 0xffd45a);
  }

  // ---------------------------------------------------------------- akış
  goMenu(first = false) {
    this.tut.stop(); this.ui.closeAll(); this.setMode(null);
    this.phase = 'menu'; this.paused = false;
    $('#hud').hidden = true; $('#app').classList.add('menu-mode'); $('#menu').hidden = false;
    this.cosApply();
    const n = this.save.data.level; this.scene.vipLocked = n < unlockOf('vipcall'); const lvl = this.peekLevel(n);
    this.state = E.makeState(lvl.stages[0], { slotsOpen: Math.min(7, (lvl.slotsBase || 4) + this.save.data.perm.slots) });
    this.scene.loadStage(this.state); this.lvl = null;
    this.ui.renderMenu(); this.presence?.onMenu();
    if (first) setTimeout(() => { if (this.phase === 'menu' && this.canClaimDaily() && !this.ui.hasModal) this.ui.daily(); }, 900);
  }

  cosApply() { this.scene.setCosmetics(this.save.data.equipped); }

  startLevel(n) {
    this.ui.closeAll(); this.sound.unlock(); this.setMode(null);
    const d = this.save.data;
    if(this.adSlotLevel !== n) { this.adSlotLevel=n; this.adSlots=[]; }
    this.levelN = n; this.scene.vipLocked = !this.isUnlocked('vipcall'); this.lvl = this.peekLevel(n); this.stageIdx = 0; this.assists = 0; this.prevPassengers = 0; this.vipCounted = false; this.paused = false;
    this.moveCount = 0; this.prevNormal = 0; this.moveLog = []; this.revives = 0; this.neededMoves = this.lvl.stages.reduce((a, st) => a + st.buses.filter((b) => !b.v).length, 0);
    if (d.temp.level !== n) d.temp = { slotVersion: 2, level: n, slots: [], conv: 0, vipCalls: 0 };
    this.timeLeft = null;           // süre ve hamle sınırı yok
    if (d.cur.level !== n) d.cur = { level: n, fails: 0, rescues: 0, startedAt: Clock.now() };
    this.cosApply();
    this.beginStage(0, null);
    this.recordLogin();
    this.phase = 'play';
    $('#menu').hidden = true; $('#hud').hidden = false; $('#app').classList.remove('menu-mode');
    this.refreshHud();
    const tutOn = d.tutorial.enabled;
    if (n === 1 && tutOn && !d.tutorial.l1) this.tut.start(1);
    else this.tut.stop();
    this.maybeVipIntro();
    const intro={6:'Kilitli otobüs: aynı numaralı açıcıyı önce çıkar.',10:'Gizemli otobüs: işaretli aracı çıkar, branda kalkıp rengi açılsın.',15:'Tünel: işaretli araç çıkınca yeni otobüs gelir.',20:'Renkli park: yalnızca aynı renkteki araç girebilir.',25:'Anahtar: aynı numaralı kilidi açmak için anahtarlı aracı çıkar.'}[n];
    if(intro) setTimeout(()=>{if(this.phase==='play'&&this.levelN===n&&!this.ui.hasModal)this.ui.toast(intro,'good');},1800);
    setTimeout(() => this.maybeHardOffer(), 1200);
    this.save.save();
  }

  beginStage(i, prevOpen) {
    this.finalPending = false; this.pendingTaps = [];
    const lvl = this.lvl; const stage = lvl.stages[i]; const d = this.save.data;
    const base = stage.slots ?? lvl.slotsBase ?? 4;
    const state = E.makeState(stage, { slotsOpen: Math.min(7, base + d.perm.slots) });
    if (prevOpen) prevOpen.forEach((o, k) => { if (o) state.slotOpen[k] = true; });
    for (const k of this.effectiveTempSlots()) state.slotOpen[k] = true;
    this.state = state; this.snapshots = []; this.stageIdx = i;
    this.scene.forceDepart = false;
    this.scene.loadStage(state, this.effectiveTempSlots());
    this.refreshHud();
  }

  /** VIP hakkı tanıtımı: 2. seviyeden itibaren yalnızca BİR kez. (Eğitim sadece 1. seviyededir.) */
  /** Açılan özelliği (call / vipcall / shuffle) bir kez tanıtır. Önceden VIP tanıtımını görmüş oyuncuya tekrar göstermez. */
  maybeVipIntro() {
    const d = this.save.data; const tu = d.tutorial; if (this.tut.active) return;
    if (tu.vip) tu.intro.vipcall = true;
    const kind = ['call', 'vipcall', 'shuffle'].find((k) => this.levelN >= unlockOf(k) && !tu.intro[k]);
    if (!kind) return;
    setTimeout(() => {
      if (tu.intro[kind] || this.phase !== 'play' || this.ui.hasModal || this.paused || this.tut.active) return;
      tu.intro[kind] = true; if (kind === 'vipcall') tu.vip = true; this.save.save(true);
      this.sound.play('unlock'); this.ui.unlockIntro(kind);
    }, 1200);
  }

  restart() { this.ui.closeAll(); const d = this.save.data; d.temp = { slotVersion: 2, level: this.levelN, slots: [], conv: 0, vipCalls: 0 }; this.startLevel(this.levelN); }
  /** Seviye sonu: 4-5 seviyede bir zorunlu (ödülsüz) reklam; arada bir (seyrek) reklamsız teklifi. */
  async nextLevel() {
    try { await this.levelBreak(); } catch { /* reklam/teklif hatası oyunu durdurmaz */ }
    this.startLevel(this.levelN + 1);
  }
  adDue(now = Date.now()) {
    const a = this.save.data.ads;
    return !a.removed && ADS.mode !== 'off' && this.levelN >= INTERSTITIAL.startAfterLevel && a.since >= a.nextAt && now - a.last >= INTERSTITIAL.minGapMs && !this.skipInterstitial;
  }
  removeAdsOfferDue() {
    const a = this.save.data.ads, n = this.levelN;
    return !a.removed && this.iap.available() && n >= REMOVE_ADS.firstAfterLevel && a.offers < REMOVE_ADS.maxOffers && n - a.offerLevel >= REMOVE_ADS.everyLevels && a.offerDay !== dayKey();
  }
  async levelBreak() {
    const a = this.save.data.ads, nf = this.save.data.notif;
    if (!nf.asked && this.levelN >= 2 && this.notifier.available()) {
      nf.asked = true; this.save.save(true);
      if (await this.ui.confirm({ title: 'Günlük ödül hatırlatması', text: 'Günlük ödülünü almanı ve uzun süre ara verirsen oyuna dönmeni hatırlatan nadir bildirimler gönderelim mi? Ayarlardan istediğin zaman kapatabilirsin.', yes: 'Evet, hatırlat', no: 'Hayır' })) await this.notifier.enable();
      return 'notif';
    }
    if (this.adDue()) {
      this.adOpen = true; const shown = await this.ads.showInterstitial('level-break'); this.adOpen = false; if (shown) { this.track('adauto'); this.save.save(); }
      if (shown) { a.since = 0; a.nextAt = INTERSTITIAL.every[0] + Math.floor(Math.random() * (INTERSTITIAL.every[1] - INTERSTITIAL.every[0] + 1)); a.last = Date.now(); }
      this.save.save(true); return 'ad';
    }
    if (this.removeAdsOfferDue()) {
      a.offers++; a.offerDay = dayKey(); a.offerLevel = this.levelN; this.save.save(true);
      await this.ui.removeAdsOffer(); return 'offer';
    }
    return null;
  }
  async buyRemoveAds() {
    const r = await this.iap.buyRemoveAds();
    this.ui.toast(r.ok ? 'Reklamlar kaldırıldı. Teşekkürler!' : r.reason === 'unavailable' ? 'Gerçek parayla satın alma bu sürümde kapalı.' : 'Satın alma tamamlanmadı.', r.ok ? 'good' : 'bad');
    return r.ok;
  }
  pause() { this.paused = true; this.ui.pause(); }
  resume() { this.paused = false; }

  frame(dt) {
    this.scene.inputLocked = this.phase !== 'play' || this.ui.hasModal || this.paused;
    this.scene.alertEnabled = this.phase === 'play' && !this.paused && !this.ui.hasModal;
    this.scene.update(this.paused ? 0 : dt);
    if (this.phase === 'play') this.tut.update(dt);
    this.moodTick(dt);
    if (this.pendingTaps?.length && this.phase === 'play' && !this.paused && !this.mode && !this.ui.hasModal && !this.scene.isBusy()) this.handleTap(this.pendingTaps.shift());
    else if (this.pendingTaps?.length && this.phase !== 'play') this.pendingTaps.length = 0;
  }
  /** Akıllı emoji: oyuncu uzun süre dokunmazsa yolcular sıkılır. Hızlı ve hatasız art arda hamlede "Harika!" gibi övgü. */
  moodTick(dt) {
    this.clock = (this.clock || 0) + dt;
    const active = this.phase === 'play' && !this.paused && !this.adOpen && !this.ui.hasModal && !this.mode && !this.tut.active && this.state;
    if (!active || this.scene.isBusy()) { this.idleT = 0; this.scene.setMood(null); return; }
    this.idleT = (this.idleT || 0) + dt;
    const free = this.state.slotOpen.filter((o, i) => o && this.state.slots[i] === null).length;
    const t = this.idleT; let e = null;
    if (t >= 30) e = '😡'; else if (t >= 20) e = '😴'; else if (t >= 12) e = '😒'; else if (t >= 7) e = '🥱';
    else if (t >= 4 && free <= 1) e = '😰';
    this.scene.setMood(e);
  }
  /** Başarılı hamle: 3 sn içinde art arda hatasız hamleler seri oluşturur. */
  trackStreak() {
    const now = this.clock || 0;
    this.streak = (this.lastMoveAt !== undefined && now - this.lastMoveAt < 3.2) ? (this.streak || 0) + 1 : 1;
    this.lastMoveAt = now; this.idleT = 0; this.scene.setMood(null);
    const words = { 3: 'Harika!', 5: 'Süper!', 7: 'Muhteşem!', 10: 'İnanılmaz!' };
    const w = words[this.streak] || (this.streak > 10 && (this.streak - 10) % 4 === 0 ? 'Efsane!' : null);
    if (w) { this.ui.praise(w); this.sound.play('coin'); }
  }
  breakStreak() { this.streak = 0; }
  refreshChipsThrottled(dt) { this._ct = (this._ct || 0) + dt; if (this._ct > 0.25) { this._ct = 0; this.refreshChips(); } }

  // ---------------------------------------------------------------- hamleler
  handleTap(id) {
    if (this.phase !== 'play' || this.paused) return;
    if (this.mode === 'convert') { this.openConvert(id); return; }
    if (this.mode === 'call') { this.openCall(id); return; }
    if (this.mode === 'vip') { this.doVipSend(id); return; }
    if (this.mode === 'recall') return;
    const s = this.state; const snap = E.clone(s);
    const r = E.tap(s, id);
    this.scene.clearGlows();
    if (r.ok) {
      this.countMove(id); this.trackStreak();
      this.snapshots.push(snap); if (this.snapshots.length > 40) this.snapshots.shift();
      this.scene.startDriveToSlot(id, r.slot);
      this.tut.onMove(id); this.refreshChips();
      if (s.buses[id].vip) this.ui.toast('VIP otobüs yola çıktı!', 'good');
    } else if (r.reason === 'locked' || r.reason === 'mystery') {
      this.countMove(id); this.breakStreak(); this.sound.play('error'); this.scene.shakeBus(id);
      for(const b of r.blockers) this.scene.flashBus(b,0xffc414,0.9);
      this.ui.toast(r.reason==='mystery'?'Brandayı açmak için aynı numaralı işaretli aracı çıkar.': 'Kilitli! Aynı numaralı anahtar/açıcı aracı önce çıkar.', 'bad'); this.refreshChips();
    } else if (r.reason === 'blocked') {
      this.countMove(id); this.breakStreak(); this.idleT = 0;                      // engele çarpmak da hamledir (yıldızı etkiler)
      this.scene.bump(id, r.blockers); for (const b of r.blockers) this.scene.flashBus(b, 0xff4d4d, 0.7); this.refreshChips();
      if (s.moveLimit !== null) this.scene.idleFired = false;
    } else if (r.reason === 'noslot') {
      if (this.scene.isBusy()) { this.queueTap(id); return; }   // yolcular biniyor / otobüs yoldaysa yer açılabilir: sıraya al
      this.breakStreak(); this.sound.play('error'); this.ui.toast('Uygun park yeri yok! Renkli parklar sadece aynı renge açık.', 'bad'); this.scene.shakeBus(id);
    } else if (r.reason === 'vipfull') { this.sound.play('error'); this.ui.toast('VIP alanı dolu.', 'bad'); } else if (r.reason === 'limit') { this.scene.idleFired = false; }
  }

  /** Sahne meşgulken verilen dokunuşu sıraya alır; sahne boşalınca uygulanır (park yeri boşalıyorsa otobüs çıkar). */
  queueTap(id) {
    const b = this.state.buses[id]; this.pendingTaps ||= [];
    if (!b || b.st !== 'board' || this.pendingTaps.includes(id) || this.pendingTaps.length >= 3) return;
    this.pendingTaps.push(id); this.scene.flashBus(id, 0x7be26b, 0.35);
  }

  handleSlotTap(i) {
    if (this.phase !== 'play' || this.paused) return;
    const s = this.state;
    if (this.mode === 'recall') {
      const id = i === 'V' ? s.vipSlot : s.slots[i];
      if (id === null || id === undefined) { this.ui.toast('Bu alanda otobüs yok.'); return; }
      this.doRecall(id); return;
    }
    if (i === 'V') { if (!this.isUnlocked('vipcall')) { this.ui.toast(`VIP alanı Seviye ${unlockOf('vipcall')}'de açılır.`); return; } if (this.mode === 'vip') { this.setMode(null); return; } if (s.vipSlot !== null) { this.ui.toast('VIP alanı dolu. Otobüs dolup kalkınca tekrar kullanabilirsin.'); return; } this.sound.play('click'); this.onPower('vipcall'); return; }
    if (!s.slotOpen[i]) { if (this.tut.active && this.tut.cur?.kind !== 'slot') return; this.sound.play('click'); this.ui.slotOffer(); }
  }

  onIdle() {
    if (this.phase === 'transition') { if (!this.state.buses.some((b) => b.st === 'parked')) { if (this.finalPending) { this.finalPending = false; this.levelComplete(); } else this.nextStage(); } return; }
    if (this.phase !== 'play') return;
    this.tut.onIdle();
    const ev = E.evaluate(this.state);
    if (ev.status === 'won') this.stageDone();
    else if (ev.status === 'lost') this.fail(ev.reason);
  }

  stageDone() {
    if (this.stageIdx + 1 < this.lvl.stages.length) {
      this.phase = 'transition'; this.scene.forceDepart = true; this.scene.idleFired = false; this.tut.stop();
      this.sound.play('coin'); this.ui.toast('Aşama tamamlandı!', 'good');
      if (!this.state.buses.some((b) => b.st === 'parked')) this.nextStage();
    } else if (this.state.buses.some((b) => b.st === 'parked')) {
      // Seviye bitti: park yerinde kalan (yarım) otobüsler de yolcularıyla ayrılsın, sonra sonuç ekranı
      this.phase = 'transition'; this.finalPending = true; this.scene.forceDepart = true; this.scene.idleFired = false; this.tut.stop();
    } else this.levelComplete();
  }

  nextStage() {
    const prevOpen = this.state.slotOpen.slice(); this.prevPassengers += this.state.queue.length; this.prevNormal += this.state.buses.filter((b) => !b.vip).length;
    const b = $('#stageBanner'); b.hidden = false; b.textContent = `AŞAMA ${this.stageIdx + 2}/${this.lvl.stages.length}`; setTimeout(() => { b.hidden = true; }, 1800);
    this.beginStage(this.stageIdx + 1, prevOpen); this.phase = 'play'; this.scene.idleFired = true;
  }

  fail(reason) {
    if (this.phase !== 'play') return;
    this.pendingTaps = [];
    this.phase = 'ended'; this.tut.stop(); this.setMode(null); this.sound.play('lose'); this.save.data.cur.fails++; this.save.save();
    const s = this.state;
    const left = MAX_REVIVES - this.revives; const adOk = ADS.mode !== 'off';
    const canSlotAd = this.canAdSlot() && adOk && left > 0;
    setTimeout(() => { if (this.phase === 'ended') this.ui.fail({ reason, canSlotAd, canUndo: this.snapshots.length > 0 && adOk && left > 0, revivesLeft: left, adOk, canVip: this.isUnlocked('vipcall') && s.vipSlot === null && s.buses.some((b) => b.st === 'board') }); }, 600);
  }
  /** Reklam/jetonla devam edildi: hak sayacını artır ve oyunu sürdür. Seviye başına en fazla MAX_REVIVES. */
  reviveAfter() { this.save.data.cur.rescues++; this.revives++; this.phase = 'play'; this.scene.idleFired = false; this.refreshHud(); }
  /** Kayıp ekranı: ödüllü reklamla, hâlâ kazanılabilir en son konuma geri dön (en fazla 3 kez). */
  async reviveUndo() {
    if (this.revives >= MAX_REVIVES) { this.ui.toast('Geri alma hakkın bitti. Seviyeyi yeniden başlatmalısın.', 'bad'); return false; }
    if (!this.snapshots.length) { this.ui.toast('Geri alınacak hamle yok.'); return false; }
    if (!(await this.requestAd('revive-undo'))) return false;
    const d = this.save.data; let pick = null;
    while (this.snapshots.length) {                         // geriye doğru, çözülebilir ilk konumu bul
      const snap = this.snapshots.pop(); pick = snap;
      const r1 = solve(snap, { useVip: false, maxNodes: 200000 });
      if (r1.solved || r1.aborted) break;
      if (solve(snap, { useVip: true, maxNodes: 200000 }).solved) break;
    }
    for (const k of this.effectiveTempSlots()) pick.slotOpen[k] = true;
    this.state = pick; this.scene.loadStage(pick, this.effectiveTempSlots()); this.refreshHud(); this.sound.play('whoosh');
    this.scene.fx.ring(0, -5.2, 0x7dd3ff, 0.5, 5, 0.8);
    return true;
  }

  levelComplete() {
    this.phase = 'ended'; this.tut.stop(); this.setMode(null);
    const d = this.save.data, n = this.levelN;
    this.scene.celebrate();
    const { stars, extra, t3, t2 } = starsForMoves(this.moveCount, this.neededMoves);   // yıldız = hamle verimliliği
    const coins = 15 + stars * 5 + Math.min(15, Math.floor(n / 3));      // jeton zor kazanılır: ~25-45 / seviye
    d.completed[n] = Math.max(d.completed[n] || 0, stars);
    d.best[n] = d.best[n] ? Math.min(d.best[n], this.moveCount) : this.moveCount;
    d.level = Math.max(d.level, n + 1);
    d.stats.levels++; if (stars === 3) d.stats.threeStars++;
    d.ads.since++; this.skipInterstitial = false;
    let rewardPower = null;
    if (n % 5 === 0) { rewardPower = ['hint', 'call', 'shuffle', 'vip', 'extraSlot'][(n / 5) % 5]; d.powerups[rewardPower]++; }
    if (n === 1) d.tutorial.l1 = true; if (n === 2) d.tutorial.l2 = true;
    this.track('win', String(stars), n);
    this.emit('level', 1, false); if (stars === 3) this.emit('threeStar', 1, false);
    this.addCoins(coins, false);
    this.save.save(true);
    // sıralama: puan sunucuda hamle verisinden yeniden hesaplanır
    const entry = { level: n, moves: this.moveCount, needed: this.neededMoves, stars, extra, log: this.moveLog };
    Promise.resolve(this.backend.submitScore(entry)).then(() => this.pushProfile()).catch(() => {});
    setTimeout(() => this.ui.result({ level: n, stars, coins, canDouble: ADS.mode !== 'off', rewardPower, moves: this.moveCount, needed: this.neededMoves, extra, t3, t2, best: d.best[n], score: levelScore({ stars, extra }) }), 1800);
  }

  // ---------------------------------------------------------------- ekonomi
  addCoins(n, fx = true) {
    const d = this.save.data; d.coins += n; d.stats.coinsEarned += n; this.ui.setCoins(d.coins, true); this.save.save();
    if (fx) { const p = this.ui.coinPos(); this.ui.floatText('+' + n, p.x, p.y + 20, 'coin'); this.sound.play('coin'); }
  }
  spendCoins(n) {
    const d = this.save.data;
    if (d.coins < n) { this.ui.toast('Yeterli jetonun yok!', 'bad'); this.sound.play('error'); return false; }
    d.coins -= n; this.ui.setCoins(d.coins, true); this.save.save(); return true;
  }
  buyItem(cat, id) {
    const it = SHOP[cat].find((x) => x.id === id); const d = this.save.data;
    if (!it || d.owned[cat].includes(id)) return false;
    if (!this.spendCoins(it.price)) return false;
    d.owned[cat].push(id); d.equipped[cat] = id; this.cosApply(); this.save.save(true);
    this.ui.toast(`${it.name} satın alındı ve kullanıma alındı!`, 'good'); this.sound.play('unlock'); return true;
  }
  equip(cat, id) { const d = this.save.data; if (!d.owned[cat].includes(id)) return; d.equipped[cat] = id; this.cosApply(); this.save.save(true); if (this.phase === 'menu') { this.scene.loadStage(this.state); } }
  buyPower(kind) { const p = POWER_INFO[kind]; if (!this.spendCoins(p.price)) return false; this.save.data.powerups[kind]++; this.track('buy', kind, p.price); this.save.save(); this.renderPowerBar(); this.ui.toast(`+1 ${p.name}`, 'good'); return true; }
  async adPower(kind) { if (!(await this.requestAd('power-' + kind))) return false; this.save.data.powerups[kind]++; this.save.save(); this.renderPowerBar(); this.ui.toast(`+1 ${POWER_INFO[kind].name}`, 'good'); return true; }
  buyPermSlot(applyNow = false) {
    const d = this.save.data; const n = d.perm.slots; if (n >= 3) return false;
    if (!this.spendCoins(PRICES.permSlot[n])) return false;
    d.perm.slots++; d.stats.slots++; this.emit('slot', 1, false);
    if (this.phase === 'play' && this.state) { const idx = E.unlockSlot(this.state); if (idx >= 0) this.scene.unlockSlotFx(idx, false); }
    this.save.save(true); this.ui.toast('Kalıcı Premium park yeri açıldı!', 'good'); void applyNow; return true;
  }
  /** Son 30 etkinliği tutar; yönetim paneline presence.js taşır. */
  track(k, p = '', v = 0) { const d = this.save.data; d.activity.push({ t: Math.round(Clock.now()), k, p, v }); if (d.activity.length > 30) d.activity.splice(0, d.activity.length - 30); }
  /** Reklamdan kazanılan toplamlar, adBy içinde 'got-' önekiyle tutulur (got-coins, got-vip ...). */
  adGain(kind, n) { const a = this.save.data.adBy, k = 'got-' + kind; if (n > 0) a[k] = (a[k] || 0) + n; }
  async requestAd(placement) {
    if (!this.ads.available()) { this.ui.toast('Reklam servisi hazır değil. Ödül verilmedi.', 'bad'); return false; }
    if (this.adBusy) return false;                       // çift dokunuşta ikinci reklam/ödül olmasın
    this.adBusy = true; this.adOpen = true; let r; try { r = await this.ads.showRewarded(placement); } finally { this.adOpen = false; this.adBusy = false; }
    if (!r.ok) { this.track(r.reason === 'cancelled' ? 'adskip' : 'aderr', placement); this.save.save(); this.ui.toast(r.reason === 'cancelled' ? 'Reklam tamamlanmadı, ödül verilmedi.' : 'Reklam yüklenemedi. Daha sonra tekrar dene.' + (r.error ? ` (${String(r.error).slice(0, 70)})` : ''), 'bad'); return false; }
    if (!this.ads.consume(r.token)) return false;
    this.save.data.stats.ads++; this.save.data.adBy[placement] = (this.save.data.adBy[placement] || 0) + 1; this.track('ad', placement);
    const g = placement.startsWith('power-') ? placement.slice(6) : AD_GIVES[placement]; if (g) this.adGain(g, 1);
    this.save.save(); return true;
  }
  async buyCoinPack(id) {
    const pk = IAP.packs.find((x) => x.id === id); if (!pk) return false;
    const r = await this.iap.buy(pk);
    if (r.ok) { this.ui.setCoins(this.save.data.coins, true); this.sound.play('coin'); this.ui.toast(`+${pk.coins} jeton!`, 'good'); return true; }
    this.ui.toast(r.reason === 'unavailable' ? 'Gerçek parayla satın alma bu sürümde kapalı.' : 'Satın alma tamamlanmadı, jeton verilmedi.', 'bad'); return false;
  }
  async doubleReward(coins) { if (!(await this.requestAd('double-reward'))) return false; this.save.data.activity.at(-1).v = coins; this.adGain('coins', coins); this.skipInterstitial = true; this.addCoins(coins, false); this.sound.play('coin'); return true; }

  // günlük / görev / başarı
  canClaimDaily() { Clock.tick(); return Clock.trusted() && dayKey() > this.save.data.daily.lastClaim; }
  nextDailyIndex() { const dl = this.save.data.daily; if (!dl.lastClaim) return 0; return dayDiff(dl.lastClaim, dayKey()) === 1 ? dl.streak % 7 : 0; }
  /** Günlük ödül. Zaman SUNUCUDAN (ya da geri alınamayan yerel saatten) gelir; cihaz saatini değiştirmek ödül kazandırmaz. */
  async claimDaily() {
    if (!Clock.trusted()) { this.ui.toast(Clock.why(), 'bad'); return false; }
    if (!this.canClaimDaily()) return false;
    const d = this.save.data; let idx = this.nextDailyIndex(), day = dayKey(), streak = idx + 1;
    if (this.backend.mode === 'http') {                       // gün kararını sunucu verir
      const r = await this.backend.claimDaily();
      if (!r.ok) { this.ui.toast(r.reason === 'already' ? 'Bugünkü ödül zaten alındı.' : 'Sunucuya ulaşılamadı, günlük ödül verilmedi.', 'bad'); return false; }
      idx = r.index; day = r.day; streak = r.streak;
    }
    const r = DAILY_REWARDS[idx];
    d.daily.streak = streak; d.daily.lastClaim = day;
    this.addCoins(r.coins + (d.premium.owned.prem_daily ? PREMIUM_DAILY_BONUS : 0), false); if (r.power) d.powerups[r.power[0]] += r.power[1];
    this.recordLogin();
    this.save.save(true); this.sound.play('coin'); this.ui.toast(`+${r.coins} jeton${r.power ? ` ve +${r.power[1]} ${POWER_INFO[r.power[0]].name}` : ''}!`, 'good'); this.ui.renderMenu();
    return true;
  }
  emit(ev, n = 1, doSave = true) {
    const q = this.save.data.quests; ensureDailyQuests(this.save);
    for (const it of q.list) { const def = questDef(it.id); if (def && def.ev === ev) q.progress[it.id] = (q.progress[it.id] || 0) + n; }
    if (doSave) this.save.save();
  }
  hasClaimableQuest() {
    const d = this.save.data;
    return d.quests.list.some((q) => { const def = questDef(q.id); return (d.quests.progress[q.id] || 0) >= def.goal && !d.quests.claimed[q.id]; })
      || ACHIEVEMENTS.some((a) => (d.stats[a.stat] || 0) >= a.goal && !d.ach.claimed[a.id]);
  }
  claimQuest(id) { const d = this.save.data; const def = questDef(id); if (!def || d.quests.claimed[id] || (d.quests.progress[id] || 0) < def.goal) return; d.quests.claimed[id] = true; this.addCoins(def.reward, false); this.sound.play('coin'); this.save.save(true); this.ui.renderMenu(); }
  /** Alınabilir (tamamlanmış, alınmamış) görev ('q') ya da başarı ('a') sayısı. */
  claimableCount(kind) {
    const d = this.save.data;
    if (kind === 'q') return d.quests.list.filter((q) => { const def = questDef(q.id); return def && !d.quests.claimed[q.id] && (d.quests.progress[q.id] || 0) >= def.goal; }).length;
    return ACHIEVEMENTS.filter((a) => !d.ach.claimed[a.id] && (d.stats[a.stat] || 0) >= a.goal).length;
  }
  /** Tümünü al: hepsi tek seferde, tek toast. */
  claimAll(kind) {
    const d = this.save.data; let sum = 0, n = 0;
    if (kind === 'q') for (const q of d.quests.list) { const def = questDef(q.id); if (def && !d.quests.claimed[q.id] && (d.quests.progress[q.id] || 0) >= def.goal) { d.quests.claimed[q.id] = true; sum += def.reward; n++; } }
    else for (const a of ACHIEVEMENTS) if (!d.ach.claimed[a.id] && (d.stats[a.stat] || 0) >= a.goal) { d.ach.claimed[a.id] = true; sum += a.reward; n++; }
    if (!n) return 0;
    this.addCoins(sum, false); this.sound.play('coin'); this.save.save(true); this.ui.renderMenu(); this.ui.toast(`${n} ödül alındı: +${sum} jeton`, 'good'); return sum;
  }
  claimAch(id) { const d = this.save.data; const a = ACHIEVEMENTS.find((x) => x.id === id); if (!a || d.ach.claimed[id] || (d.stats[a.stat] || 0) < a.goal) return; d.ach.claimed[id] = true; this.addCoins(a.reward, false); this.sound.play('coin'); this.save.save(true); this.ui.renderMenu(); }

  applySettings() { const s = this.save.data.settings; this.sound.setSound(s.sound); this.sound.setVibe(s.vibe); this.scene.setQuality(s.quality); this.save.save(true); }
  resetTutorial() { const t = this.save.data.tutorial; t.l1 = false; t.l2 = false; t.vip = false; t.intro = {}; t.enabled = true; this.save.save(true); }
  resetProgress() { this.adSlots=[]; this.adSlotLevel=null; this.save.reset(); this.sound.setSound(true); this.goMenu(); this.ui.toast('İlerleme sıfırlandı.'); }

  // ---------------------------------------------------------------- güçlendiriciler
  isUnlocked(k) { return this.levelN >= unlockOf(k); }
  /** Alt çubuk düğmesi: kilitliyse bilgi verir, mağaza doğrudan açılır, diğerleri onPower'a gider. */
  onPowerTap(k) {
    if (this.phase !== 'play' || this.paused) return;
    if (k === 'shop') { this.sound.play('click'); this.ui.shop('power'); return; }
    if (!this.isUnlocked(k)) { this.sound.play('error'); this.ui.toast(`${POWER_INFO[k === 'vipcall' ? 'vip' : k].name} Seviye ${unlockOf(k)}'de açılır.`); return; }
    this.onPower(k);
  }
  onPower(kind) {
    if (this.phase !== 'play' || this.paused) return;
    if (this.tut.active) { this.ui.toast('Önce eğitimi tamamla.'); return; }
    this.sound.play('click');
    if (this.mode) this.setMode(null);
    const d = this.save.data;
    const pk = kind === 'vipcall' ? 'vip' : kind;
    if (kind === 'shuffle') { this.ui.shuffleMenu(); return; }
    if (['undo', 'hint', 'recall', 'call', 'convert', 'vip'].includes(pk) && d.powerups[pk] <= 0) { this.ui.powerBuy(pk); return; }
    if (this.scene.isBusy() && kind !== 'hint') { this.ui.toast('Animasyon bitsin, sonra dene.'); return; }
    switch (kind) {
      case 'undo': if (this.doUndo()) this.usePower('undo'); break;
      case 'hint': if (this.doHint()) this.usePower('hint'); break;
      case 'recall': this.setMode('recall', 'Geri çağırmak istediğin park eden otobüse dokun'); break;
      case 'call': this.setMode('call', 'Çağıracağın otobüse dokun'); this.suggestCall(); break;
      case 'convert': this.startConvertMode(); break;
      case 'vipcall': this.startVipMode(); break;
      default: break;
    }
  }
  usePower(kind) { const d = this.save.data; if (d.powerups[kind] > 0) d.powerups[kind]--; this.assists++; this.save.save(); this.renderPowerBar(); }

  doUndo() {
    if (!this.snapshots.length) { this.ui.toast('Geri alınacak hamle yok.'); return false; }
    const snap = this.snapshots.pop(); const d = this.save.data;
    for (const k of this.effectiveTempSlots()) snap.slotOpen[k] = true;
    this.state = snap; this.scene.loadStage(snap, this.effectiveTempSlots()); this.refreshHud(); this.sound.play('whoosh');
    this.scene.fx.ring(0, -5.2, 0x7dd3ff, 0.5, 5, 0.8);
    return true;
  }
  doHint() {
    const r = solve(this.state, { useVip: false, maxNodes: 250000 });
    if (!r.solved || !r.order.length) { this.ui.toast('Bu durumda çözüm yok. Geri al ya da yeniden başla!', 'bad'); return false; }
    this.scene.clearGlows(); this.scene.setGlow(r.order[0], 0xffe066); this.sound.play('unlock');
    clearTimeout(this.hintTimer); this.hintTimer = setTimeout(() => this.scene.clearGlows(), 5000);
    this.ui.toast('Parlayan otobüsü çıkar!', 'good'); return true;
  }
  doRecall(id) {
    const snap = E.clone(this.state);
    const r = E.recall(this.state, id);
    if (!r.ok) { this.ui.toast(r.reason === 'occupied' ? 'Başlangıç yeri dolu, geri çağrılamaz.' : 'Bu otobüs geri çağrılamaz.', 'bad'); this.sound.play('error'); return; }
    this.countMove(id); this.snapshots.push(snap); this.scene.animateRecall(id); this.setMode(null); this.usePower('recall'); this.scene.idleFired = false;
  }
  /** Sıradaki yolcunun renginde, en az engelli otobüsü parlatarak önerir. */
  suggestCall() {
    const s = this.state; const c = E.headColor(s); if (c === null) return;
    let best = null, sc = 1e9;
    for (const b of s.buses) { if (b.st !== 'board' || b.vip || b.color !== c) continue; const n = E.blockers(s, b).length; if (n < sc) { sc = n; best = b; } }
    if (best) this.scene.setGlow(best.id, 0xffe066);
  }
  /** Çağır modunda bir otobüse dokunuldu: ödeme seçeneklerini göster. */
  openCall(id) {
    const s = this.state; const b = s.buses[id]; const d = this.save.data;
    if (!b || b.st !== 'board') return;
    if (b.vip) { this.ui.toast('VIP otobüsler çağrılamaz; VIP için VIP Çağır\'ı kullan.'); return; }
    if (E.slotFor(s, b) === -1) { this.ui.toast('Park yeri yok! Önce yer aç.', 'bad'); this.sound.play('error'); return; }
    if (this.scene.isBusy()) { this.ui.toast('Animasyon bitsin, sonra dene.'); return; }
    if (d.powerups.call > 0) { this.callPick(id, 'item'); return; }
    const cname = COLORS[b.color]?.name || '';
    const c = this.ui.modal({
      title: 'Otobüs Çağır', head: 'purple', onClose: () => { if (this.mode === 'call') this.setMode(null); },
      body: `<p>Seçtiğin <b>${cname}</b> otobüs (${b.seats} koltuk), önündeki engellere takılmadan park alanına gelir.</p>`,
      foot: `${d.powerups.call > 0 ? `<button class="btn blue" data-act="item">${ico('call', 22)} Envanterden kullan (${d.powerups.call})</button>` : ''}${ADS.mode !== 'off' ? `<button class="btn gold" data-act="ad">${ico('ad', 22)} Reklam izle</button>` : ''}<button class="btn orange" data-act="coin">${ico('coin', 22)} ${PRICES.call} jeton</button>`,
    });
    this.ui.onAct(c, { item: async () => { if (await this.callPick(id, 'item')) c.close(); }, ad: async () => { if (await this.callPick(id, 'ad')) c.close(); }, coin: async () => { if (await this.callPick(id, 'coin')) c.close(); } });
  }
  async callPick(id, pay) {
    const s = this.state; const d = this.save.data; const b = s.buses[id];
    if (!b || b.st !== 'board' || b.vip || E.slotFor(s, b) === -1) { this.ui.toast('Bu otobüs şu an çağrılamaz.', 'bad'); return false; }
    if (pay === 'item') { if (d.powerups.call <= 0) return false; }
    else if (pay === 'ad') { if (!(await this.requestAd('call-pick'))) return false; }
    else if (!this.spendCoins(PRICES.call)) return false;
    const snap = E.clone(s); const r = E.callBus(s, id);
    if (!r.ok) { this.ui.toast('Çağrılamadı.', 'bad'); return false; }
    if (pay === 'item') d.powerups.call--;
    this.countMove(id); this.snapshots.push(snap); this.setMode(null); this.scene.startCraneToSlot(r.id, r.slot); this.assists++; this.scene.idleFired = false; this.refreshChips(); this.renderPowerBar(); this.save.save();
    return true;
  }
  doCall() {
    const snap = E.clone(this.state);
    const r = E.callMatching(this.state);
    if (!r.ok) { this.ui.toast(r.reason === 'noslot' ? 'Park yeri yok!' : 'Sıradaki yolcunun renginde otobüs kalmadı.', 'bad'); this.sound.play('error'); return false; }
    this.countMove(r.id); this.snapshots.push(snap); this.scene.startCraneToSlot(r.id, r.slot); this.refreshChips(); return true;
  }
  startConvertMode() {
    const d = this.save.data;
    if (d.temp.conv >= CONV_LIMIT) { this.ui.toast('Bu seviyede dönüştürme hakkın bitti.', 'bad'); return; }
    this.setMode('convert', 'Dönüştürmek istediğin otobüse dokun');
  }
  openConvert(id) {
    const s = this.state; const b = s.buses[id]; const d = this.save.data;
    if (!b || b.st !== 'board') return;
    if (b.vip) { this.ui.toast('VIP otobüsler dönüştürülemez.'); return; }
    if (E.isMystery(s,b)) { this.ui.toast('Önce gizemli otobüsün brandasını aç.'); return; }
    const colors = [...new Set(s.queue.slice(s.qi))].filter((c) => c !== b.color);
    this.ui.convertDialog({ id, colors, seats: b.seats, canGrow: !!E.canGrow(s, id), canSeat: E.canAddSeat(s, id), maxSeats: E.capOf(b.len), left: CONV_LIMIT - d.temp.conv });
  }
  async applyConvert(id, sel, pay) {
    if (!sel) return false;
    const s = this.state; const d = this.save.data;
    // çözülebilirlik güvencesi: dönüşümü kopya üzerinde dene
    const test = E.clone(s);
    if (sel.type === 'color') E.convertColor(test, id, sel.v); else if (sel.type === 'seat') E.addSeat(test, id); else E.grow(test, id);
    const chk = solve(test, { useVip: false, maxNodes: 150000 });
    if (!chk.solved && !chk.aborted) { this.ui.toast('Bu dönüşüm seviyeyi çözümsüz yapar, başka seçenek dene.', 'bad'); return false; }
    if (pay === 'item') { if (d.powerups.convert <= 0) return false; }
    else if (pay === 'ad') { if (!(await this.requestAd('convert'))) return false; } else if (!this.spendCoins(sel.type === 'seat' ? PRICES.seat : PRICES.convert)) return false;
    const snap = E.clone(s);
    const r = sel.type === 'color' ? E.convertColor(s, id, sel.v) : sel.type === 'seat' ? E.addSeat(s, id) : E.grow(s, id);
    if (!r.ok) { this.ui.toast('Dönüştürme uygulanamadı.', 'bad'); return false; }
    this.countMove(id); this.snapshots.push(snap);
    if (sel.type === 'color') this.scene.convertFx(id, 'color'); else this.scene.rebuildBus(id);
    if (pay === 'item') d.powerups.convert--; d.temp.conv++; this.assists++; this.renderPowerBar(); this.save.save(); this.setMode(null); this.ui.toast(sel.type === 'seat' ? 'Koltuk eklendi!' : 'Otobüs dönüştürüldü!', 'good'); return true;
  }
  /** VIP: hak varsa otobüs seçme moduna geç (hak yoksa onPower zaten satın alma penceresini açar). */
  startVipMode() {
    const s = this.state;
    if (s.vipSlot !== null) { this.ui.toast('VIP alanı dolu. Otobüs dolup kalkınca tekrar kullanabilirsin.'); return false; }
    if (!s.buses.some((b) => b.st === 'board')) { this.ui.toast('Tahtada otobüs kalmadı.'); return false; }
    this.setMode('vip', 'VIP alanına göndermek istediğin otobüse dokun');
    return true;
  }
  /** VIP otobüs seçildi: yol açıksa sürerek, kapalıysa kanatlanıp uçarak VIP alanına gider; rengindeki yolcuları kuyruğun her yerinden alır. */
  doVipSend(id) {
    const s = this.state; const b = s.buses[id]; const d = this.save.data;
    if (!b || b.st !== 'board') return false;
    if (d.powerups.vip <= 0) { this.setMode(null); this.ui.powerBuy('vip'); return false; }
    if (this.scene.isBusy()) { this.ui.toast('Animasyon bitsin, sonra dene.'); return false; }
    const snap = E.clone(s); const r = E.vipSend(s, id);
    if (!r.ok) { this.ui.toast(r.reason === 'vipfull' ? 'VIP alanı dolu.' : 'Bu otobüs seçilemez.', 'bad'); return false; }
    d.powerups.vip--; this.assists++;
    this.countMove(id); this.snapshots.push(snap); this.setMode(null);
    if (r.blocked) this.scene.startCraneToSlot(id, 'V', { wings: true }); else this.scene.startDriveToSlot(id, 'V');
    this.sound.play('vip'); this.scene.idleFired = false; this.renderPowerBar(); this.refreshChips(); this.save.save();
    return true;
  }
  /** Kayıp ekranından: VIP ile kurtar (hak varsa seçim moduna, yoksa satın alma penceresine). */
  vipRescue() {
    if (!this.isUnlocked('vipcall')) { this.ui.reshowFail(); return; }
    // Hak yoksa oyun "bitti" durumunda kalır (yoksa boşta algısı kayıp ekranını tekrar açardı); hak alınınca devam edilir.
    const go = () => { this.phase = 'play'; this.scene.idleFired = true; this.startVipMode(); };
    if (this.save.data.powerups.vip > 0) go();
    else this.ui.powerBuy('vip', { onGot: go, onCancel: () => this.ui.reshowFail() });
  }
  /** Karıştır: kalan otobüslerin yerlerini yeniden dizer; sonuç her zaman çözülebilirdir. */
  /** Karıştır = renk karıştırma. Kaynak: 'stock' (hak), 'coin' (100 altın), 'ad' (doğrulanmış ödüllü reklam → 1 hak). Hak/altın yalnızca işlem başarılı olunca harcanır. */
  async colorShuffle(source) {
    if (this.shuffleTx) return false;
    if (this.phase !== 'play' || !this.state) return false;
    if (this.scene.isBusy()) { this.ui.toast('Animasyon bitsin, sonra dene.'); return false; }
    this.shuffleTx = true;
    try {
      const d = this.save.data; const s = this.state;
      if (source === 'stock' && d.powerups.shuffle <= 0) return false;
      if (source === 'coin' && d.coins < PRICES.shuffle) { this.ui.toast('Yeterli jetonun yok!', 'bad'); return false; }
      let granted = false;
      if (source === 'ad') { if (!(await this.requestAd('color-shuffle'))) return false; d.powerups.shuffle++; granted = true; this.save.save(true); if (this.phase !== 'play' || this.state !== s || this.scene.isBusy()) return false; }
      const rng = makeRng((this.levelN * 7919 + this.moveCount * 104729 + s.qi * 31 + Date.now()) >>> 0);
      const map = E.colorShuffleMap(s, rng, COLORS.length);
      if (!map) { this.ui.toast('Karıştırılacak yeterli renk yok.', 'bad'); return false; }
      if (source === 'coin') { if (!this.spendCoins(PRICES.shuffle)) return false; } else if (d.powerups.shuffle > 0) d.powerups.shuffle--;
      void granted;
      E.applyColorMap(s, map); this.assists++;
      this.scene.loadStage(s, this.effectiveTempSlots()); this.scene.shuffleFx(); this.sound.play('whoosh');
      this.scene.fx.ring(0, -5.2, 0xffd34d, 0.5, 6, 0.9);
      this.ui.toast('Renkler karıştırıldı!', 'good'); this.save.save(true); this.renderPowerBar();
      return true;
    } finally { this.shuffleTx = false; }
  }
  // ---------------------------------------------------------------- günlük ikmal istasyonu
  supplyState() {
    const d = this.save.data; const day = dayKey();
    if (d.supply.day !== day) d.supply = { day, claimed: {}, nextAt: 0 };
    const now = Clock.now(); const trusted = Clock.trusted();
    const idx = SUPPLY.tiers.findIndex((t) => !d.supply.claimed[t.id]);
    const wait = Math.max(0, d.supply.nextAt - now);
    return { day, trusted, next: idx, wait, tiers: SUPPLY.tiers.map((t, i) => ({ ...t, done: !!d.supply.claimed[t.id], ready: i === idx && wait === 0 && trusted })) };
  }
  async claimSupply(id) {
    if (this.supplyTx) return false;
    const st = this.supplyState(); const t = SUPPLY.tiers[st.next];
    if (!st.trusted) { this.ui.toast(Clock.why(), 'bad'); return false; }
    if (!t || t.id !== id) return false;                       // sıra dışı / zaten alınmış
    if (st.wait > 0) { this.ui.toast('Sıradaki ikmal için bekleme süresi bitmedi.'); return false; }
    this.supplyTx = true;
    try {
      if (t.ad && !(await this.requestAd('supply-' + t.id))) return false;
      const d = this.save.data; if (d.supply.claimed[t.id] || d.supply.day !== dayKey()) return false;
      d.supply.claimed[t.id] = true; d.supply.nextAt = Clock.now() + SUPPLY.gapMs;
      if (t.ad) { d.activity.at(-1).v = t.coins; this.adGain('coins', t.coins); } this.addCoins(t.coins, false); this.save.save(true); this.sound.play('coin'); this.ui.toast(`+${t.coins} jeton!`, 'good');
      return true;
    } finally { this.supplyTx = false; }
  }
  // ---------------------------------------------------------------- şanslı çark
  wheelState() {
    const d = this.save.data; const day = dayKey();
    if (d.wheel.day !== day) d.wheel = { day, free: 0, ad: 0, last: '' };
    return { freeLeft: Math.max(0, WHEEL.freePerDay - d.wheel.free), adLeft: Math.max(0, WHEEL.adSpinsPerDay - d.wheel.ad), last: d.wheel.last };
  }
  /** Sonuç ÖNCE belirlenir, ödül verilir ve kaydedilir; animasyon yalnızca bu sonuca döner. Bir çevirme = bir ödül. */
  async spinWheel(mode) {
    if (this.wheelTx) return null;
    if (!Clock.trusted()) { this.ui.toast(Clock.why(), 'bad'); return null; }
    this.wheelTx = true;
    try {
      const w = this.wheelState();
      if (mode === 'free' && w.freeLeft <= 0) return null;
      if (mode === 'ad' && w.adLeft <= 0) return null;
      if (mode === 'ad' && !(await this.requestAd('wheel'))) return null;
      const d = this.save.data; const w2 = this.wheelState();
      if (mode === 'free' ? w2.freeLeft <= 0 : w2.adLeft <= 0) return null;
      const sum = WHEEL.segments.reduce((a, s) => a + s.w, 0);
      let r = (crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296) * sum, idx = 0;
      for (; idx < WHEEL.segments.length - 1; idx++) { r -= WHEEL.segments[idx].w; if (r < 0) break; }
      const seg = WHEEL.segments[idx];
      if (mode === 'free') d.wheel.free++; else d.wheel.ad++;
      d.wheel.last = seg.id; this.track('wheel', seg.power ? seg.power[0] : '', seg.coins || seg.power[1]);
      if (mode === 'ad') this.adGain(seg.power ? seg.power[0] : 'coins', seg.coins || seg.power[1]);
      if (seg.coins) this.addCoins(seg.coins, false); if (seg.power) d.powerups[seg.power[0]] = Math.min(999, d.powerups[seg.power[0]] + seg.power[1]);
      this.save.save(true); this.renderPowerBar?.();
      return { index: idx, seg };
    } finally { this.wheelTx = false; }
  }
  // ---------------------------------------------------------------- zor seviye teklifi
  hardScore() {
    const c = this.save.data.cur; if (c.level !== this.levelN) return 0;
    const mins = (Clock.now() - c.startedAt) / 60000;
    const hard = ['hard', 'expert', 'master', 'endless'].includes(this.lvl?.difficulty) ? 1 : 0;
    return c.fails * 2 + Math.min(10, mins) / 2 + c.rescues * 2 + hard;
  }
  offerDue() {
    const d = this.save.data; const o = d.offers; const day = dayKey(); if (o.day !== day) d.offers = { day, count: 0, lastAt: o.lastAt, done: {} };
    const oo = d.offers; const now = Clock.now();
    return this.phase === 'play' && !this.ui.hasModal && d.cur.fails >= 1 && this.levelN > 5 && !oo.done[this.levelN] && oo.count < OFFER.maxPerDay && now - oo.lastAt >= OFFER.cooldownMs && this.hardScore() >= OFFER.minScore;
  }
  maybeHardOffer() {
    if (!this.offerDue()) return false;
    const o = this.save.data.offers; o.count++; o.lastAt = Clock.now(); o.done[this.levelN] = true; this.save.save(true);
    this.ui.hardOffer(); return true;
  }
  buyOffer() {
    if (this.offerTx) return false; this.offerTx = true;
    try {
      if (!this.spendCoins(OFFER.price)) return false;
      const d = this.save.data; for (const [k, n] of Object.entries(OFFER.items)) d.powerups[k] = Math.min(999, d.powerups[k] + n);
      this.save.save(true); this.renderPowerBar(); this.sound.play('unlock'); return true;
    } finally { this.offerTx = false; }
  }
  async offerAd() {
    if (!(await this.requestAd('offer-power'))) return false;
    const d = this.save.data; d.powerups.vip++; this.save.save(true); this.renderPowerBar(); this.ui.toast('+1 VIP hakkı', 'good'); return true;
  }
  // ---------------------------------------------------------------- premium ürünler (gerçek para; yalnızca mağaza başarı bildirirse)
  async buyPremium(id) {
    const p = PREMIUM.find((x) => x.id === id); if (!p) return false;
    if (this.premTx) return false;
    if (!p.consumable && this.save.data.premium.owned[id]) { this.ui.toast('Bu ürün zaten sende.'); return false; }
    this.premTx = true;
    try {
      const r = await this.iap.buyProduct(p);
      if (!r.ok) { this.ui.toast(r.reason === 'unavailable' ? 'Satın alma şu an kullanılamıyor.' : r.reason === 'duplicate' ? 'Bu satın alma zaten işlendi.' : 'Satın alma tamamlanmadı. Ücret alınmadı.', 'bad'); return false; }
      this.grantPremium(p); this.sound.play('unlock'); this.ui.toast(`${p.name} etkinleştirildi!`, 'good'); return true;
    } finally { this.premTx = false; }
  }
  grantPremium(p) {
    const d = this.save.data;
    if (p.id === 'prem_noads') d.ads.removed = true;
    if (p.id === 'prem_vip') for (const k of ['platinum', 'royal']) if (!d.owned.vipSkin.includes(k)) d.owned.vipSkin.push(k);
    if (p.id === 'prem_power') for (const k of ['vip', 'shuffle', 'call']) d.powerups[k] = Math.min(999, d.powerups[k] + 3);
    if (!p.consumable) d.premium.owned[p.id] = true;
    this.save.save(true); this.renderPowerBar?.();
  }
  async restorePremium() {
    const r = await this.iap.restore();
    if (!r.ok) { this.ui.toast(r.reason === 'unavailable' ? 'Geri yükleme şu an kullanılamıyor.' : 'Geri yüklenecek satın alma bulunamadı.', 'bad'); return 0; }
    let n = 0; for (const id of r.ids) { const p = PREMIUM.find((x) => x.productId === id && !x.consumable); if (p && !this.save.data.premium.owned[p.id]) { this.grantPremium(p); n++; } }
    this.ui.toast(n ? `${n} satın alma geri yüklendi.` : 'Yeni geri yüklenecek bir şey yok.', n ? 'good' : ''); return n;
  }
  buyPack(id) {
    const pk = PACKS.find((x) => x.id === id); if (!pk) return false;
    if (!this.spendCoins(pk.price)) return false;
    const d = this.save.data; for (const [k, n] of Object.entries(pk.items)) d.powerups[k] = Math.min(999, (d.powerups[k] || 0) + n);
    this.track('pack', pk.name, pk.price); this.save.save(true); this.renderPowerBar(); this.sound.play('unlock'); this.ui.toast(`${pk.name} satın alındı!`, 'good'); return true;
  }
  effectiveTempSlots() {
    return [...new Set([...this.save.data.temp.slots,...(this.adSlotLevel===this.levelN?this.adSlots:[])])];
  }
  adSlotsLeft() { return Math.max(0,3-(this.adSlotLevel===this.levelN?this.adSlots.length:0)); }
  canAdSlot() { return this.adSlotsLeft()>0 && !!this.state?.slotOpen.some(o=>!o); }
  async unlockSlot(mode) {
    const s=this.state, d=this.save.data, level=this.levelN;
    if(!s?.slotOpen.some(o=>!o)) {this.ui.toast('Tüm park yerleri zaten açık.');return false;}
    if(this.adSlotPending) return false;
    if(mode==='ad') {
      if(!this.canAdSlot()){this.ui.toast('Bu bölümde 3 reklamlı park hakkını kullandın.','bad');return false;}
      this.adSlotPending=true;
      try { if(!(await this.requestAd('extra-slot')))return false; }
      finally {this.adSlotPending=false;}
      if(this.state!==s||this.levelN!==level||!this.canAdSlot())return false;
    } else if(mode==='coin') {if(!this.spendCoins(PRICES.extraSlot))return false;}
    else if(mode==='item') {if(d.powerups.extraSlot<=0)return false;d.powerups.extraSlot--;}
    else return false;
    const idx=E.unlockSlot(s);if(idx<0)return false;
    if(mode==='ad') this.adSlots.push(idx); else d.temp.slots.push(idx);
    d.stats.slots++;this.emit('slot',1,false);this.assists++;
    this.scene.unlockSlotFx(idx,true);this.save.save(true);
    this.ui.toast(mode==='ad'?'Park açıldı! Kalan reklam hakkı: '+this.adSlotsLeft()+'/3':'Ek park yeri açıldı! (sadece bu seviye)','good');this.renderPowerBar();
    return true;
  }
}
void COLORS;

// Oyun denetleyicisi: motor + sahne + arayüz + ekonomi + eğitim entegrasyonu.
import { GameScene } from './scene.js';
import * as E from './engine.js';
import { getLevel, prefetchLevel } from './levels.js';
import { isHard, SCENARIOS } from './levelgen.js';
import { solve } from './solver.js';
import { Save, sanitize } from './save.js';
import { Sound } from './audio.js';
import { AdService } from './ads.js';
import { IapService } from './iap.js';
import { UI, diffLabel } from './ui.js';
import { Tutorial } from './tutorial.js';
import { ico } from './icons.js';
import { SUPPLY, WHEEL, OFFER, PREMIUM, PREMIUM_DAILY_BONUS, UNLOCKS, PRICES, COLORS, ADS, IAP, SPEEDS, MAX_REVIVES, BACKEND, WEEKLY_CHEST, PACKS, INTERSTITIAL, REMOVE_ADS, VIP_EXTRA_PER_LEVEL, ADS_START_LEVEL, HARD_BONUS } from './config.js';
import { Notifier } from './notify.js';
import { makeRng } from './rng.js';
import { createBackend } from './backend.js';
import { Clock } from './time.js';
import { Updater } from './updater.js';
import { starsForMoves, starsForExtra, levelScore } from './clockmath.js';
/** Reklam yeri → oyuncunun kazandığı hak (yönetim panelindeki toplamlar). */
const AD_GIVES = { 'undo-move': 'undo', 'offer-power': 'vip', 'color-shuffle': 'shuffle', 'extra-slot': 'extraSlot' };
import { SHOP, DAILY_REWARDS, POWER_INFO, ACHIEVEMENTS, ensureDailyQuests, questDef, dayKey, dayDiff } from './economy.js';

const $ = (s) => document.querySelector(s);
const POWER_BAR = [['hint', 'İpucu', 'hint'], ['undo', 'Geri Al', 'undo'], ['call', 'Çağır', 'call'], ['shuffle', 'Karıştır', 'shuffle'], ['vipcall', 'VIP', 'vip']];
const unlockOf = (k) => UNLOCKS[k] || 1;

export class Game {
  constructor(opts = {}) {
    this.save = new Save();
    Clock.init(this.save);
    this.backend = createBackend(this.save);
    this.sound = new Sound();
    this.ui = new UI(this);
    this.ads = new AdService(this.ui); this.updater = new Updater(this); queueMicrotask(() => this.ads.warm({ interstitial: !this.save.data.ads?.removed })); this.iap = new IapService(this); this.notifier = new Notifier(this); this.skipInterstitial = false;
    const d = this.save.data;
    this.sound.setSound(d.settings.sound); this.sound.setVibe(d.settings.vibe); this.sound.setMusic(d.settings.music); this.speedIdx = 0;
    this.scene = new GameScene($('#stage'), { quality: d.settings.quality, preserve: !!opts.preserve });
    this.tut = new Tutorial(this);
    this.phase = 'menu'; this.paused = false; this.adOpen = false; this.mode = null;
    this.levelCache = new Map(); this.hintTimer = null; this.scene.noShake = d.settings.shake === false;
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

  peekLevel(n) { prefetchLevel(n + 1); if (!this.levelCache.has(n)) this.levelCache.set(n, getLevel(n)); return this.levelCache.get(n); }

  bindScene() {
    const sc = this.scene;
    sc.sfx = (n, v) => this.sound.play(n, v);
    sc.onBusTap = (id) => this.handleTap(id);
    sc.onTapRejected = (id) => { this.ui.toast('Önce parmağın gösterdiği araca dokun.'); sc.shakeBus(id); this.sound.play('error'); };
    sc.onSlotTap = (i) => this.handleSlotTap(i);
    sc.onIdle = () => this.onIdle();
    sc.onBoarded = () => { this.save.data.stats.passengers++; this.emit('passenger', 1, false); this.refreshProgress(); };
    sc.onBusDepart = () => { this.save.data.stats.buses++; this.emit('busFull', 1, false); };
    sc.onBusArrive = (b) => { if (b.slot === 'V' && !this.vipCounted) { this.vipCounted = true; this.save.data.stats.vip++; this.emit('vip', 1);  } };
  }

  // ---------------------------------------------------------------- HUD
  bindHud() {
    $('#btnPause').innerHTML = ico('gear', 26);

    $('#btnPause').addEventListener('click', () => { if (this.phase !== 'play') return; this.sound.play('click'); this.pause(); });
    $('#hudCoins').addEventListener('click', () => { if (this.phase === 'play') { this.sound.play('click'); this.ui.shop('power'); } });
    $('#powerBar').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) this.onPowerTap(b.dataset.p); });
    $('#modeBanner').addEventListener('click', (e) => { if (e.target.closest('[data-cancel]')) { this.setMode(null); this.scene.idleFired = false; } });
  }

  renderPowerBar() {
    this.refreshPad(); const d = this.save.data; const x = SPEEDS[this.speedIdx];
    $('#powerBar').innerHTML = POWER_BAR.map(([k, name, ic]) => {
      if (!this.isUnlocked(k)) return `<button class="pw ${k} locked" data-p="${k}" aria-label="${name} (Seviye ${unlockOf(k)}'de açılır)"><b>Sv ${unlockOf(k)}</b><i class="lk">${ico('lock', 15)}</i></button>`;
      const n = d.powerups[k === 'vipcall' ? 'vip' : k];
      return `<button class="pw ${k}" data-p="${k}" aria-label="${name}">${ico(ic, 26)}<span>${name}</span><i class="cnt ${n ? '' : 'zero'}">${n || '+'}</i></button>`;
    }).join('') + `<button class="pw speed ${x > 1 ? 'fast' : ''}" data-p="speed" aria-label="Oyun hızı"><b>x${x}</b><em><i></i><i></i></em></button>`;
  }
  /** VIP pistinin sahnedeki durumu: 6. seviyeye kadar kilitli, sonra hak sayısıyla. */
  refreshPad() { const n = this.phase === 'menu' ? this.save.data.level : this.levelN; this.scene.setVipPad({ locked: !(n >= unlockOf('vipcall')), level: unlockOf('vipcall'), count: this.save.data.powerups.vip }); }
  toggleSpeed() { this.speedIdx = (this.speedIdx + 1) % SPEEDS.length; this.scene.setSpeed(SPEEDS[this.speedIdx]); this.sound.setTempo(SPEEDS[this.speedIdx] > 1 ? 1.25 : 1); this.sound.play('whoosh'); this.renderPowerBar(); }

  refreshHud() {
    const lvl = this.lvl; if (!lvl) return;
    $('#lvlName').textContent = 'Seviye ' + this.levelN; document.getElementById('app').classList.toggle('hard-level', ['hard', 'super'].includes(lvl.difficulty));
    $('#lvlDiff').textContent = diffLabel(lvl.difficulty) + (lvl.stages.length > 1 ? ` ${this.stageIdx + 1}/${lvl.stages.length}` : '');
    this.ui.setCoins(this.save.data.coins);
    this.renderPowerBar(); this.refreshProgress(); this.refreshChips();
  }

  refreshProgress() {
    const s = this.state; if (!this.lvl || !s) return;
    const all = this.totalAll || s.total, dn = (this.prevPassengers || 0) + s.done; const k = all ? dn / all : 0; $('#progBar').style.width = (k * 100).toFixed(1) + '%';
    const left = all - dn; const el = $('#progTxt'); if (el._v !== left) { el._v = left; el.innerHTML = `${ico('people', 14)} ${left}`; }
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
    const launched = (this.prevNormal || 0) + (this.state ? this.state.buses.filter((b) => !b.extra && b.st !== 'board' && b.st !== 'garage').length : 0);
    return Math.max(0, (this.moveCount || 0) - launched);
  }
  countMove(id) { this.moveCount++; if (id !== undefined && this.moveLog.length < 400) this.moveLog.push(id); this.refreshStars(); }

  setMode(m, text) {
    this.mode = m; const b = $('#modeBanner');
    this.scene.clearGlows();
    if (!m) { b.hidden = true; return; }
    const M = {
      vip: ['vip', 'VIP KURTARMA', 'Bir <em>araç</em> seç', 'Önü kapalı olsa da uçar, rengindeki yolcuları her yerden toplar'],
      call: ['call', 'ÇAĞIR', 'Çağıracağın <em>aracı</em> seç', 'Yolu kapalı olsa bile uçarak park yerine gelir'],
    }[m] || ['hint', '', text, ''];
    b.hidden = false; b.className = 'mode-banner m-' + m; void b.offsetWidth;
    b.innerHTML = `<div class="mb-ico">${ico(M[0], 30)}</div><div class="mb-tx">${M[1] ? `<small>${M[1]}</small>` : ''}<b>${M[2]}</b>${M[3] ? `<span>${M[3]}</span>` : ''}</div><button class="mb-x" data-cancel aria-label="İptal">${ico('x', 18)}</button>`;
    if (m === 'vip') for (const bus of this.state.buses) if (bus.st === 'board') this.scene.setGlow(bus.id, 0xffd45a);
  }

  // ---------------------------------------------------------------- akış
  goMenu(first = false) {
    this.tut.stop(); this.ui.closeAll(); this.setMode(null);
    this.phase = 'menu'; this.paused = false;
    $('#hud').hidden = true; $('#app').classList.add('menu-mode'); $('#menu').hidden = false;
    this.cosApply();
    const n = this.save.data.level; const lvl = this.peekLevel(n);
    this.state = E.makeState(lvl.stages[0], { slotsOpen: Math.min(7, 4 + this.save.data.perm.slots) });
    this.scene.setSpeed(1); this.scene.loadStage(this.state); this.lvl = null; $('#app').classList.remove('hard-level');
    this.ui.renderMenu(); this.presence?.onMenu();
    if (first) setTimeout(() => { if (this.phase === 'menu' && this.canClaimDaily() && !this.ui.hasModal) this.ui.daily(); }, 900);
  }

  cosApply() { this.scene.setCosmetics(this.save.data.equipped); }

  startLevel(n) {
    this.ui.closeAll(); this.sound.unlock(); this.setMode(null);
    const d = this.save.data;
    this.levelN = n; this.vipExtraUsed = 0; this.lvl = this.peekLevel(n); this.stageIdx = 0; this.assists = 0; this.prevPassengers = 0; this.vipCounted = false; this.paused = false;
    this.moveCount = 0; this.prevNormal = 0; this.moveLog = []; this.revives = 0; this.neededMoves = this.lvl.stages.reduce((a, st) => a + st.buses.length, 0); this.totalAll = this.lvl.stages.reduce((a, st) => a + st.flow.reduce((x, r) => x + r[1], 0), 0);
    d.temp = { level: n, slots: [], conv: 0, vipCalls: 0 };      // geçici park yeri yalnızca bu deneme içindir: oyun kapanınca, menüye dönünce ya da bölüm geçince kapanır
    this.timeLeft = null;           // süre ve hamle sınırı yok
    if (d.cur.level !== n) d.cur = { level: n, fails: 0, rescues: 0, startedAt: Clock.now() };
    this.grantVipGift(); this.phase = 'play';
    this.cosApply();
    this.beginStage(0, null);
    this.recordLogin();
    $('#menu').hidden = true; $('#hud').hidden = false; $('#app').classList.remove('menu-mode');
    this.refreshHud();
    const tutOn = d.tutorial.enabled;
    if (n === 1 && tutOn && !d.tutorial.l1) this.tut.start(1);
    else { this.tut.stop(); if (n > 1 && !(d.tutorial.v8 && d.tutorial.v9)) setTimeout(() => { if (this.phase === 'play' && !this.ui.hasModal) this.ui.whatsNew(); }, 700); }
    if (n === 1) d.tutorial.v8 = d.tutorial.v9 = true; this.scene.setSpeed(SPEEDS[this.speedIdx]); this.sound.startMusic();
    const sc = SCENARIOS[this.lvl.scenario]; if (n >= 6 && this.introFor !== n) { this.introFor = n; this.ui.levelIntro({ n, difficulty: this.lvl.difficulty, hard: isHard(n), scenario: sc?.name, stages: this.lvl.stages.length }); if (isHard(n)) this.sound.play('hard'); }
    this.maybeVipIntro(isHard(n) ? 2600 : 1500);
    setTimeout(() => this.maybeHardOffer(), 2800);
    this.save.save();
  }

  beginStage(i, prevOpen) {
    this.finalPending = false; this.pendingTaps = []; this.history = [];
    void prevOpen; const lvl = this.lvl; const stage = lvl.stages[i]; const d = this.save.data;
    const base = stage.slots ?? lvl.slotsBase ?? 4;
    const state = E.makeState(stage, { slotsOpen: Math.min(7, base + d.perm.slots) });
    for (const k of d.temp.slots) state.slotOpen[k] = true;
    this.state = state; this.stageIdx = i;
    this.scene.loadStage(state, d.temp.slots);
    this.refreshHud();
  }

  /** İlk ücretsiz VIP hakkı: yalnızca BİR kez, 6. seviyede. İşaret ve hak aynı anda diske yazılır (kapat/aç ya da yeniden başlatma çoğaltamaz). */
  grantVipGift() {
    const d = this.save.data; this.vipGifted = false; if (d.gifts.vip6 || !this.isUnlocked('vipcall')) return false;
    d.gifts.vip6 = true; d.powerups.vip++; this.vipGifted = true; this.save.save(true); return true;
  }
  /** Yeni açılan özelliği ya da ilk kez karşılaşılan mekaniği bir kez tanıtır. */
  maybeVipIntro(delay = 1500) {
    const d = this.save.data; const tu = d.tutorial; if (this.tut.active) return;
    if (tu.vip) tu.intro.vipcall = true;
    const st = this.lvl.stages; const has = { tunnel: st.some((s) => s.garages), hidden: st.some((s) => s.buses.some((b) => b.q)), multi: st.length > 1 };
    const kind = ['vipcall', 'call'].find((k) => this.levelN >= unlockOf(k) && !tu.intro[k]) || ['tunnel', 'hidden', 'multi'].find((k) => has[k] && !tu.intro[k]) || ['undo', 'shuffle'].find((k) => this.levelN > unlockOf(k) && !tu.intro[k]);
    if (!kind) return; const gifted = this.vipGifted;
    setTimeout(() => {
      if (tu.intro[kind] || this.phase !== 'play' || this.ui.hasModal || this.paused || this.tut.active) return;
      tu.intro[kind] = true; if (kind === 'vipcall') tu.vip = true; this.save.save(true);
      this.sound.play('unlock'); if (['tunnel', 'hidden', 'multi'].includes(kind)) this.ui.mechanicIntro(kind); else this.ui.unlockIntro(kind, { gifted });
    }, delay);
  }

  restart() { this.ui.closeAll(); this.startLevel(this.levelN); }
  /** Seviye sonu: 4-5 seviyede bir zorunlu (ödülsüz) reklam; arada bir (seyrek) reklamsız teklifi. */
  async nextLevel() {
    try { await this.levelBreak(); } catch { /* reklam/teklif hatası oyunu durdurmaz */ }
    this.startLevel(this.levelN + 1);
  }
  /** İlk 5 bölümde hiçbir reklam gösterilmez/teklif edilmez. */
  adsAllowed() { return (this.phase === 'menu' ? this.save.data.level : this.levelN) >= ADS_START_LEVEL; }
  adOk() { return ADS.mode !== 'off' && this.adsAllowed(); }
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
      this.adOpen = true; const shown = await this.ads.showInterstitial('level-break'); this.adOpen = false; if (shown) this.track('adauto');
      a.since = 0; a.nextAt = INTERSTITIAL.every[0] + Math.floor(Math.random() * (INTERSTITIAL.every[1] - INTERSTITIAL.every[0] + 1)); if (shown) a.last = Date.now();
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
    if (this.pendingTaps?.length && this.phase === 'play' && !this.paused && !this.mode && !this.ui.hasModal && E.freeSlotCount(this.state) > 0) this.handleTap(this.pendingTaps.shift());
    else if (this.pendingTaps?.length && this.phase !== 'play') this.pendingTaps.length = 0;
  }
  moodTick(dt) { this.clock = (this.clock || 0) + dt; }
  /** Başarılı hamle: 3 sn içinde art arda hatasız hamleler seri oluşturur. */
  trackStreak() {
    const now = this.clock || 0;
    this.streak = (this.lastMoveAt !== undefined && now - this.lastMoveAt < 3.2) ? (this.streak || 0) + 1 : 1;
    this.lastMoveAt = now;
    const w = { 4: 'Hızlısın! ⚡', 7: 'Durdurulamaz! 🔥', 11: 'Efsane! 👑' }[this.streak];
    if (w) { this.ui.praise(w); this.sound.play('coin'); }
  }
  breakStreak() { this.streak = 0; }
  refreshChipsThrottled(dt) { this._ct = (this._ct || 0) + dt; if (this._ct > 0.25) { this._ct = 0; this.refreshChips(); } }

  // ---------------------------------------------------------------- hamleler
  handleTap(id) {
    if (this.phase !== 'play' || this.paused) return;
    if (this.mode === 'call') { this.openCall(id); return; }
    if (this.mode === 'vip') { this.doVipSend(id); return; }
    const s = this.state; const snap = E.clone(s); const r = E.tap(s, id); this.scene.clearGlows();
    if (r.ok) {
      this.pushHistory(snap); this.countMove(id); this.trackStreak(); this.scene.startDriveToSlot(id, r.slot, r.released); this.scene.reveal(r.revealed); this.scene.idleFired = false; this.tut.onMove(id); this.sound.haptic(14);
    } else if (r.reason === 'blocked') {
      this.countMove(id); this.breakStreak(); this.scene.bump(id, r.blockers);
    } else if (r.reason === 'noslot') {
      if (E.pending(s) || this.scene.isBusy()) { this.queueTap(id); return; }   // yer açılabilir: sıraya al
      this.breakStreak(); this.sound.play('error'); this.ui.toast('Park yerleri dolu! + alanlardan yer açabilirsin.', 'bad'); this.scene.shakeBus(id);
    }
  }

  // ---------------------------------------------------------------- son hamleyi geri alma
  pushHistory(snap) { this.history.push(snap); if (this.history.length > 12) this.history.shift(); }
  /** VIP / Karıştır / kurtarma harcanınca geçmiş silinir: harcanan hak geri alınıp tekrar kullanılamaz. */
  clearHistory() { this.history = []; }
  canUndo() { return !!this.history?.length; }
  async undoMove(source = 'stock') {
    if (this.undoTx || !this.state || !['play', 'ended'].includes(this.phase)) return false;
    if (!this.canUndo()) { this.ui.toast('Geri alınacak hamle yok.'); return false; }
    this.undoTx = true;
    try {
      const d = this.save.data, st = this.state; if (source === 'stock' && d.powerups.undo <= 0) return false;
      if (source === 'ad') { if (!(await this.requestAd('undo-move'))) return false; if (this.state !== st || !this.canUndo()) { d.powerups.undo++; this.save.save(true); return false; } }
      const snap = this.history.pop(); snap.slotOpen = st.slotOpen.slice();                // sonradan açılan park yerleri açık kalır
      this.state = snap; this.pendingTaps = []; this.setMode(null); this.scene.loadStage(snap, d.temp.slots);
      if (source === 'stock') this.usePower('undo'); else this.assists++;
      this.sound.play('undo'); this.ui.toast('Son hamle geri alındı', 'good'); this.refreshHud(); return true;
    } finally { this.undoTx = false; }
  }

  /** Sahne meşgulken verilen dokunuşu sıraya alır; sahne boşalınca uygulanır (park yeri boşalıyorsa otobüs çıkar). */
  queueTap(id) {
    const b = this.state.buses[id]; this.pendingTaps ||= [];
    if (!b || b.st !== 'board' || this.pendingTaps.includes(id) || this.pendingTaps.length >= 3) return;
    this.pendingTaps.push(id); this.scene.flashBus(id, 0xffffff, 0.35); this.scene.emote(id, '⏳', 1);
  }

  handleSlotTap(i) {
    if (this.phase !== 'play' || this.paused) return;
    const s = this.state;
    if (i === 'V') { if (!this.isUnlocked('vipcall')) { this.sound.play('error'); this.ui.toast(`🔒 VIP pisti ${unlockOf('vipcall')}. seviyede açılır.`); return; } if (this.mode === 'vip') { this.setMode(null); return; } this.onPower('vipcall'); return; }
    if (!s.slotOpen[i]) { if (this.tut.active && this.tut.cur?.kind !== 'slot') return; this.sound.play('click'); this.ui.slotOffer(); }
  }

  onIdle() {
    if (this.phase !== 'play') return;
    this.tut.onIdle(); const ev = E.evaluate(this.state);
    if (ev.status === 'won') { if (this.stageIdx + 1 < this.lvl.stages.length) this.nextStage(); else this.levelComplete(); } else if (ev.status === 'lost' && !this.scene.isBusy()) this.fail(ev.reason);
  }

  /** Çok aşamalı bölüm: sıradaki tahta. Geçici park yerleri açık kalır. */
  nextStage() {
    this.phase = 'between'; this.setMode(null); this.prevNormal += this.state.buses.filter((b) => !b.extra).length; this.prevPassengers += this.state.total; this.scene.celebrate(); const i = this.stageIdx + 1, lv = this.lvl;
    setTimeout(() => { if (this.phase !== 'between' || this.lvl !== lv) return; this.phase = 'play'; this.beginStage(i, null); this.ui.levelIntro({ stage: i + 1, stages: lv.stages.length }); this.sound.play('unlock'); }, 1700);
  }

  fail(reason) {
    if (this.phase !== 'play') return;
    this.pendingTaps = [];
    this.phase = 'ended'; this.tut.stop(); this.setMode(null); this.sound.play('lose'); this.save.data.cur.fails++; this.save.save();
    const s = this.state;
    const left = MAX_REVIVES - this.revives; const adOk = this.adOk();
    const canSlot = s.slotOpen.some((o) => !o);
    setTimeout(() => { if (this.phase === 'ended') this.ui.fail({ reason, canSlot, revivesLeft: left, adOk, canVip: s.vipSlot === null && s.buses.some((b) => b.st === 'board') }); }, 600);
  }
  /** Reklam/jetonla devam edildi: hak sayacını artır ve oyunu sürdür. Seviye başına en fazla MAX_REVIVES. */
  reviveAfter(free = false) { this.save.data.cur.rescues++; if (!free) this.revives++; this.phase = 'play'; this.scene.idleFired = false; this.refreshHud(); }
  /** Kayıp ekranı: park etmiş 2 aracı kalan yolcularıyla doldurup gönderir. Yolcular banttan/kuyruktan alınır; sayılar bozulmaz. */
  async reviveClear(pay = 'ad') {
    if (this.revives >= MAX_REVIVES) { this.ui.toast('Devam hakkın bitti. Seviyeyi yeniden başlatmalısın.', 'bad'); return false; }
    if (pay === 'ad') { if (!(await this.requestAd('revive-clear'))) return false; } else if (!this.spendCoins(PRICES.revive)) return false;
    const s = this.state; const ids = s.slots.filter((x) => x !== null); let best = null;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {        // çözüm bırakan çifti seç
      const t = E.clone(s); for (const id of [ids[i], ids[j]]) while (E.takeAnywhere(t, id)); E.settle(t);
      const r = solve(t, { maxNodes: 600 }); const need = [ids[i], ids[j]].reduce((a, id) => a + s.buses[id].seats - s.buses[id].boarded, 0);
      const sc = (r.solved ? 0 : 1e4) + need; if (!best || sc < best.sc) best = { sc, pair: [ids[i], ids[j]] };
    }
    this.clearHistory(); for (const id of best ? best.pair : ids) this.scene.rescueFill(id);
    return true;
  }

  levelComplete() {
    this.phase = 'ended'; this.tut.stop(); this.setMode(null);
    const d = this.save.data, n = this.levelN;
    this.scene.celebrate();
    const { stars, extra, t3, t2 } = starsForMoves(this.moveCount, this.neededMoves);   // yıldız = hamle verimliliği
    const coins = 15 + stars * 5 + Math.min(15, Math.floor(n / 3)) + (HARD_BONUS[this.lvl.difficulty] || 0);      // zor bölüm daha çok kazandırır
    d.completed[n] = Math.max(d.completed[n] || 0, stars);
    d.best[n] = d.best[n] ? Math.min(d.best[n], this.moveCount) : this.moveCount;
    d.level = Math.max(d.level, n + 1);
    this.track('win', String(stars), n); d.stats.levels++; if (stars === 3) d.stats.threeStars++;
    d.ads.since++; this.skipInterstitial = false;
    let rewardPower = null;
    if (n % 5 === 0) { rewardPower = ['hint', 'call', 'shuffle', 'vip', 'extraSlot'][(n / 5) % 5]; d.powerups[rewardPower]++; }
    if (n === 1) d.tutorial.l1 = true; if (n === 2) d.tutorial.l2 = true;
    this.emit('level', 1, false); if (stars === 3) this.emit('threeStar', 1, false);
    this.addCoins(coins, false);
    this.save.save(true);
    // sıralama: puan sunucuda hamle verisinden yeniden hesaplanır
    const entry = { level: n, moves: this.moveCount, needed: this.neededMoves, stars, extra, log: this.moveLog };
    Promise.resolve(this.backend.submitScore(entry)).then(() => this.pushProfile()).catch(() => {});
    this.sound.duck(2.5); setTimeout(() => this.ui.result({ level: n, stars, coins, canDouble: this.adOk(), hard: isHard(n), bonus: HARD_BONUS[this.lvl.difficulty] || 0, rewardPower, moves: this.moveCount, needed: this.neededMoves, extra, t3, t2, best: d.best[n], score: levelScore({ stars, extra }) }), 1800);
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
  buyPower(kind) { const p = POWER_INFO[kind]; if (!this.spendCoins(p.price)) return false; this.save.data.powerups[kind]++; this.track('buy', kind, p.price); this.save.save(); this.save.save(true); this.renderPowerBar(); this.ui.toast(`+1 ${p.name}`, 'good'); return true; }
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
    if (!this.adsAllowed()) { this.ui.toast(`İlk ${ADS_START_LEVEL - 1} bölüm reklamsız! Reklamlı ödüller ${ADS_START_LEVEL}. seviyede açılır.`); return false; }
    if (!this.ads.available()) { this.ui.toast('Reklam servisi hazır değil. Ödül verilmedi.', 'bad'); return false; }
    if (this.adBusy) return false;                       // çift dokunuşta ikinci reklam/ödül olmasın
    this.adBusy = true; this.adOpen = true; let r; try { r = await this.ads.showRewarded(placement); } finally { this.adOpen = false; this.adBusy = false; }
    if (!r.ok) { this.track(r.reason === 'cancelled' ? 'adskip' : 'aderr', placement, r.code || 0); this.save.save(); this.ui.toast(r.reason === 'cancelled' ? 'Reklam tamamlanmadı, ödül verilmedi.' : 'Reklam yüklenemedi. Daha sonra tekrar dene.' + (r.error ? ` (${String(r.error).slice(0, 70)})` : ''), 'bad'); return false; }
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

  applySettings() { const s = this.save.data.settings; this.sound.setSound(s.sound); this.sound.setMusic(s.music); this.scene.noShake = s.shake === false; this.sound.setVibe(s.vibe); this.scene.setQuality(s.quality); this.save.save(true); }
  resetTutorial() { const t = this.save.data.tutorial; t.l1 = false; t.l2 = false; t.vip = false; t.v8 = false; t.v9 = true; t.intro = {}; t.enabled = true; this.save.save(true); }
  resetProgress() { this.save.reset(); this.sound.setSound(true); this.goMenu(); this.ui.toast('İlerleme sıfırlandı.'); }

  // ---------------------------------------------------------------- güçlendiriciler
  isUnlocked(k) { return this.levelN >= unlockOf(k); }
  /** Alt çubuk düğmesi: kilitliyse bilgi verir, mağaza doğrudan açılır, diğerleri onPower'a gider. */
  onPowerTap(k) {
    if (this.phase !== 'play' || this.paused) return;
    if (k === 'speed') { this.toggleSpeed(); return; }
    if (!this.isUnlocked(k)) { this.sound.play('error'); this.ui.toast(`🔒 ${POWER_INFO[k === 'vipcall' ? 'vip' : k].name} Seviye ${unlockOf(k)}'de açılır.`); return; }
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
    if (kind === 'undo' && !this.canUndo()) { this.ui.toast('Geri alınacak hamle yok.'); return; }
    if (kind === 'vipcall' && this.state.vipSlot !== null) { this.ui.toast('VIP pisti dolu. Araç dolup kalkınca tekrar kullanabilirsin.'); return; }
    if (['hint', 'call', 'vip', 'undo'].includes(pk) && d.powerups[pk] <= 0) { this.ui.powerBuy(pk); return; }
    switch (kind) {
      case 'hint': if (this.doHint()) this.usePower('hint'); break;
      case 'call': this.setMode('call'); this.suggestCall(); break;
      case 'undo': this.undoMove('stock'); break;
      case 'vipcall': this.ui.vipMenu(); break;
      default: break;
    }
  }
  usePower(kind) { const d = this.save.data; if (d.powerups[kind] > 0) d.powerups[kind]--; this.assists++; this.save.save(true); this.renderPowerBar(); }

  /** İpucu yalnızca çözücüden gelir. Kazandıran hamle yoksa hak harcanmaz ve oyuncuya açıkça söylenir. */
  doHint() {
    const s = this.state, known = this.lvl.stages[this.stageIdx].par; let r = solve(s, { maxNodes: 1500, known }); if (!r.solved && r.aborted) r = solve(s, { maxNodes: 12000 });
    if (!r.solved || !r.order.length) {
      if (!r.solved) { this.ui.toast(r.aborted ? 'Şu an kesin bir çözüm bulunamadı. Hakkın harcanmadı.' : 'Bu durumdan yardımsız kazanılamaz! Geri Al, VIP ya da ek park yeri dene. Hakkın harcanmadı.', 'bad'); this.sound.play('error'); } return false;
    }
    const id = r.order[0]; this.scene.clearGlows(); this.scene.setGlow(id, 0xffe066); this.scene.emote(id, '👆', 3); this.sound.play('unlock');
    clearTimeout(this.hintTimer); this.hintTimer = setTimeout(() => this.scene.clearGlows(), 5000);
    this.ui.toast('Parlayan araca dokun!', 'good'); return true;
  }
  /** Bir araç için banttaki uygun yolcu oranı (park etmiş aynı renkler düşülür). */
  need() {
    const s = this.state; const c = {}; for (const x of s.ring) if (x >= 0) c[x] = (c[x] || 0) + 1;
    for (const id of s.slots) if (id !== null) { const b = s.buses[id]; c[b.color] = (c[b.color] || 0) - (b.seats - b.boarded); }
    return (b) => Math.min(1, Math.max(0, c[b.color] || 0) / b.seats);
  }
  suggestCall() { const f = this.need(); const l = this.state.buses.filter((b) => b.st === 'board').sort((a, b) => f(b) - f(a)).slice(0, 3); for (const b of l) if (f(b) > 0) this.scene.setGlow(b.id, 0xffe066); }
  /** Çağır modunda araca dokunuldu: hakkı kullan. */
  openCall(id) {
    const s = this.state, b = s.buses[id], d = this.save.data; if (!b || b.st !== 'board') return;
    if (d.powerups.call <= 0) { this.setMode(null); this.ui.powerBuy('call'); return; }
    const r = E.callBus(s, id); if (!r.ok) { this.ui.toast('Park yeri yok! Önce yer aç.', 'bad'); this.sound.play('error'); return; }
    this.clearHistory(); this.usePower('call'); this.countMove(id); this.setMode(null); this.scene.reveal([id]); this.scene.startFlyToSlot(id, r.slot, r.released); this.scene.reveal(r.revealed); this.scene.idleFired = false;
  }
  startVipMode() {
    const s = this.state;
    if (s.vipSlot !== null) { this.ui.toast('VIP pisti dolu. Araç dolup kalkınca tekrar kullanabilirsin.'); return false; }
    if (!s.buses.some((b) => b.st === 'board')) { this.ui.toast('Tahtada araç kalmadı.'); return false; }
    this.phase = 'play'; this.scene.idleFired = true; this.setMode('vip'); return true;
  }
  /** VIP: araç uçarak bandın ortasındaki piste iner; rengindeki yolcuları bandın ve kuyrukların her yerinden toplar. */
  doVipSend(id) {
    const d = this.save.data; if (d.powerups.vip <= 0) { this.setMode(null); this.ui.powerBuy('vip'); return false; }
    const r = E.vipSend(this.state, id); if (!r.ok) { this.ui.toast('Bu araç seçilemez.', 'bad'); return false; }
    this.clearHistory(); this.usePower('vip'); this.countMove(id); this.setMode(null); this.scene.reveal([id]); this.scene.startFlyToSlot(id, 'V', r.released); this.scene.reveal(r.revealed); this.scene.idleFired = false; return true;
  }
  extraLeft() { return Math.max(0, VIP_EXTRA_PER_LEVEL - (this.vipExtraUsed || 0)); }
  /** Ekstra VIP için seçilebilir renkler: [{ color, left, seats, target }]. Eşdeğer araç, bölüm çözülebilir kalacak şekilde seçilir. */
  extraOptions() { const s = this.state, rem = E.remaining(s); return Object.keys(rem).map(Number).filter((c) => E.vipExtraTargets(s, c).length).map((c) => ({ color: c, left: rem[c] })).sort((a, b) => b.left - a.left); }
  extraTarget(color) {
    const s = this.state; const l = E.vipExtraTargets(s, color).sort((a, b) => (s.buses[a].st === 'parked' ? 0 : 1) - (s.buses[b].st === 'parked' ? 0 : 1)); let first = null;
    for (const id of l.slice(0, 8)) { const t = E.clone(s); if (!E.vipExtra(t, color, id).ok) continue; first ??= id; E.settle(t); if (E.evaluate(t).status === 'won' || solve(t, { maxNodes: 1500 }).solved) return id; }
    return first ?? l[0];
  }
  /** B) Ekstra VIP araç: dışarıdan gelir, seçilen renkten eşdeğer bir aracın kalan yolcularını taşır; eşdeğer araç sistemden çıkar. */
  doVipExtra(color) {
    const d = this.save.data, s = this.state; if (d.powerups.vip <= 0) { this.ui.powerBuy('vip'); return false; }
    if (!this.extraLeft()) { this.ui.toast('Bu bölümde ekstra VIP araç hakkını kullandın.', 'bad'); return false; }
    const r = E.vipExtra(s, color, this.extraTarget(color)); if (!r.ok) { this.ui.toast(r.reason === 'vipfull' ? 'VIP pisti dolu.' : 'Bu renkte bekleyen araç kalmadı.', 'bad'); return false; }
    this.vipExtraUsed++; this.clearHistory(); this.usePower('vip'); this.countMove(r.target); this.phase = 'play'; this.setMode(null); this.scene.startVipExtra(r); this.scene.reveal(r.revealed); this.scene.idleFired = false; return true;
  }
  /** Kayıp ekranından VIP ile kurtarma (hak yoksa satın alma penceresi). */
  vipRescue() {
    const go = () => this.ui.vipMenu({ onCancel: () => this.ui.reshowFail() });
    if (this.save.data.powerups.vip > 0) go(); else this.ui.powerBuy('vip', { onGot: go, onCancel: () => this.ui.reshowFail() });
  }
  /** Karıştır: kalan yolcuları yeniden dizer; park etmiş ve yolu açık araçların yolcuları banda gelir. Hak/jeton yalnızca işlem olunca harcanır. */
  async colorShuffle(source) {
    if (this.shuffleTx || !this.state || !['play', 'ended'].includes(this.phase)) return false;
    this.shuffleTx = true;
    try {
      const d = this.save.data, s = this.state;
      if (source === 'stock' && d.powerups.shuffle <= 0) return false;
      if (source === 'ad') { if (!(await this.requestAd('color-shuffle'))) return false; d.powerups.shuffle++; if (this.state !== s) { this.save.save(true); return false; } }
      if (source === 'coin') { if (!this.spendCoins(PRICES.shuffle)) return false; } else d.powerups.shuffle--;
      const rng = makeRng((Date.now() ^ (this.levelN * 7919)) >>> 0); let best = null;
      for (let i = 0; i < 10; i++) { const t = E.clone(s); E.shufflePassengers(t, rng); best = t; if (solve(t, { maxNodes: 900 }).solved) break; }   // mümkünse çözülebilir dizilim
      this.clearHistory(); s.ring = best.ring; s.feedL = best.feedL; s.feedR = best.feedR; s.li = best.li; s.ri = best.ri; this.assists++;
      this.scene.shuffleFx(); this.sound.play('shuffle'); this.ui.toast('Yolcular karıştırıldı! 🔀', 'good'); this.save.save(true); this.renderPowerBar(); return true;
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
  async unlockSlot(mode) {
    const s = this.state; const d = this.save.data;
    if (!s.slotOpen.some((o) => !o)) { this.ui.toast('Tüm park yerleri zaten açık.'); return false; }
    if (mode === 'ad') { if (!(await this.requestAd('extra-slot'))) return false; }
    else if (mode === 'coin') { if (!this.spendCoins(PRICES.extraSlot)) return false; }
    else if (mode === 'item') { if (d.powerups.extraSlot <= 0) return false; d.powerups.extraSlot--; }
    const idx = E.unlockSlot(s); if (idx < 0) return false;
    d.temp.slots.push(idx); d.stats.slots++; this.emit('slot', 1, false); this.assists++;
    this.scene.unlockSlotFx(idx, true); this.save.save(true); this.ui.toast('Ek park yeri açıldı! (sadece bu seviye)', 'good'); this.renderPowerBar();
    return true;
  }
}
void COLORS;

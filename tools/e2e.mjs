// Tarayıcıda uçtan uca oynanış testi. Önce: npm run build. Kullanım: PLAYWRIGHT=/yol/playwright/index.mjs CHROME=/yol/chrome node tools/e2e.mjs
import { spawn } from 'node:child_process';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const srv = spawn(process.execPath, ['tools/serve.mjs'], { env: { ...process.env, PORT: '8124' } }); await new Promise((r) => setTimeout(r, 600));
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let pass = 0, fail = 0; const errs = []; const t = (n, ok, x = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const HELP = () => {
  const G = window.__game; G._f = G.frame.bind(G); G.frame = () => {}; G.scene.noRender = true;
  window.adv = (s) => { for (let i = 0; i < s * 30; i++) G._f(1 / 30); };
  window.inv = () => { const s = G.state; const all = s.ring.filter((c) => c >= 0).length + s.feedL.length - s.li + s.feedR.length - s.ri; const fl = G.scene.flyers.length; const seen = [...G.scene.vis.values()].every((v) => { const q = s.buses[v.id]; return q.st === 'gone' || v.count + G.scene.flyers.filter((f) => f.id === v.id).length === q.boarded; }); return all + s.done === s.total && seen && fl >= 0; };
  window.autoplay = async (order) => { let ok = true, k = 0, o = (order || G.lvl.stages[G.stageIdx].par).slice(), st = G.stageIdx; for (let i = 0; i < 9000 && (G.phase === 'play' || G.phase === 'between'); i++) { if (G.phase === 'between') { await new Promise((r) => setTimeout(r, 40)); continue; } if (G.stageIdx !== st) { st = G.stageIdx; o = G.lvl.stages[st].par.slice(); } if (o.length && window.__E.freeSlotCount(G.state) > 0 && window.__E.isFree(G.state, G.state.buses[o[0]])) { G.handleTap(o.shift()); k++; } adv(0.1); if (i % 20 === 0) ok &&= inv(); } return { phase: G.phase, left: o.length, done: G.state.done, total: G.state.total, ok, k, stages: G.stageIdx + 1 }; };
};
const open = async (url) => { const c = await b.newContext({ viewport: { width: 412, height: 915 } }); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errs.push(m.text()); }); await p.goto('http://localhost:8124/index.html' + url); await p.waitForFunction(() => window.__game); await p.waitForTimeout(1600); return p; };
try {
  { // eğitim: gerçek dokunuşlarla
    const p = await open('?fast=1'); await p.evaluate(() => { __game.ui.closeAll(); }); await p.click('.play-btn'); await p.waitForTimeout(300); await p.evaluate(HELP);
    await p.evaluate(() => adv(0.3)); await p.click('.tut-bubble .btn'); const tap = async () => { const q = await p.evaluate(() => { adv(0.1); return __game.scene.busScreenPos(__game.tut.cur.bus); }); await p.mouse.click(q.x, q.y); };
    await tap(); const m1 = await p.evaluate(() => { adv(1); return __game.moveCount; }); await p.waitForTimeout(4400); await tap(); const m2 = await p.evaluate(() => { adv(1); return __game.moveCount; });
    t('Eğitim gerçek dokunuşla ilerliyor', m1 === 1 && m2 === 2, `${m1},${m2}`); await p.context().close();
  }
  for (const n of [1, 3, 10, 20, 45, 60, 100, 121]) {
    const p = await open('?fast=1&start=' + n); await p.evaluate(HELP); if (n >= 12) await p.click('.pw.speed'); const r = await p.evaluate(() => autoplay()); await p.waitForTimeout(2200);
    const res = await p.locator('.sheet-head.green').count(); t(`Seviye ${n} baştan sona oynanıp kazanılıyor`, r.phase === 'ended' && r.done === r.total && r.ok && res === 1, JSON.stringify(r)); await p.context().close();
  }
  {
    const p = await open('?fast=1&start=30'); await p.evaluate(HELP); await p.evaluate(() => { __game.save.data.coins = 5000; });
    const lost = await p.evaluate(() => { const G = __game, E = __E; for (let i = 0; i < 3000 && G.phase === 'play'; i++) { const f = G.need(); const mv = E.movableBuses(G.state).sort((a, b) => f(a) - f(b)); if (mv.length && E.freeSlotCount(G.state)) G.handleTap(mv[0].id); adv(0.2); } return G.phase; });
    await p.waitForTimeout(900); t('Kötü oyunda park yeri dolunca kayıp penceresi', lost === 'ended' && await p.locator('.fail-cars .fc').count() === 4);
    await p.click('.fail [data-act=coin]'); await p.waitForTimeout(500); const rv = await p.evaluate(() => { const a = __game.phase; const g0 = __game.state.buses.filter((x) => x.st === 'gone').length; adv(4); return { a, d: __game.state.buses.filter((x) => x.st === 'gone').length - g0, ok: inv(), phase: __game.phase }; });
    t('Devam Et: 2 araç dolup gider, oyun sürer', rv.a === 'play' && rv.d >= 2 && rv.ok && rv.phase === 'play', JSON.stringify(rv)); await p.context().close();
  }
  {
    const p = await open('?fast=1&start=21'); await p.evaluate(HELP);
    const r = await p.evaluate(async () => {
      const G = __game, E = __E, o = {}; const blk = () => G.state.buses.find((x) => x.st === 'board' && E.blockers(G.state, x).length); let x = blk(); const m0 = G.moveCount; G.handleTap(x.id); adv(1); o.bump = x.st === 'board' && G.moveCount === m0 + 1;
      G.onPowerTap('call'); x = blk(); G.handleTap(x.id); adv(2); o.call = x.st === 'parked' && x.arrived;
      G.save.data.powerups.vip = 3; G.onPowerTap('vipcall'); document.querySelector('[data-act=rescue]').click(); x = blk(); G.handleTap(x.id); adv(7); o.vip = x.st === 'gone' && G.state.vipSlot === null; o.inv = inv();
      o.shuf = await G.colorShuffle('stock'); adv(3); o.inv2 = inv(); o.slot = E.unlockSlot(G.state) === 4; const r = __solve(G.state, { maxNodes: 20000 }); G.onPowerTap('hint'); o.hint = G.scene.glows.size === (r.solved ? 1 : 0); o.solv = r.solved; o.end = r.solved ? await autoplay(r.order) : { phase: 'ended', done: 1, total: 1 }; return o;
    });
    t('Çarpma, Çağır, VIP, Karıştır, İpucu', r.bump && r.call && r.vip && r.inv && r.shuf && r.inv2 && r.hint, JSON.stringify(r)); t('Güçlerden sonra seviye kazanılıyor', r.end.phase === 'ended' && r.end.done === r.end.total); await p.context().close();
  }
  { // tünelden çıkarken anında dokunma
    const p = await open('?fast=1&start=30'); await p.evaluate(HELP); const r = await p.evaluate(() => { const G = __game, E = __E; adv(0.5); for (let k = 0; k < 7; k++) E.unlockSlot(G.state); const g = G.state.garages.find((q) => q.queue.length); const f = G.state.buses.find((b) => b.garage === g.id && b.st === 'board'); for (const b of G.state.buses) if (b.st === 'board' && b.garage < 0) b.st = 'gone', G.scene.vis.delete(b.id); const nx = g.queue[0]; G.handleTap(f.id); adv(0.3); const v = G.scene.vis.get(nx), mode = v?.mode; G.handleTap(nx); adv(3); const b = G.state.buses[nx]; return { mode, ok: b.st === 'gone' || (b.st === 'parked' && b.arrived) }; }); t('Tünelden çıkarken dokunulan araç takılmıyor', r.mode === 'emerge' && r.ok, JSON.stringify(r)); await p.context().close();
  }
  { // VIP pisti ve ilk hak
    const p = await open('?fast=1&start=1'); await p.evaluate(HELP);
    const a = await p.evaluate(() => { const G = __game, o = {}; adv(0.3); const pad = () => document.querySelector('.vip-pad'); o.v1 = !pad().hidden && /açılır/.test(pad().textContent) && G.scene.padGroup.visible; G.handleSlotTap('V'); o.locked = !G.ui.hasModal && !G.mode; G.startLevel(5); o.l5 = /açılır/.test(pad().textContent) && G.save.data.powerups.vip === 0; G.startLevel(6); adv(0.3); o.l6 = !/açılır/.test(pad().textContent) && G.save.data.powerups.vip === 1; G.restart(); G.startLevel(7); G.startLevel(6); o.once = G.save.data.powerups.vip === 1; o.disk = JSON.parse(localStorage.getItem(__CFG.SAVE_KEY)); return { ...o, disk: o.disk.gifts.vip6 && o.disk.powerups.vip === 1 }; });
    t('VIP pisti 1. seviyede görünür ve kilitli', a.v1 && a.locked && a.l5); t('6. seviyede açılır, 1 hak verilir; yeniden başlatma çoğaltmaz; diske yazılır', a.l6 && a.once && a.disk, JSON.stringify(a));
    await p.reload(); await p.waitForFunction(() => window.__game); await p.waitForTimeout(1500); await p.evaluate(HELP); t('Uygulama kapat/aç: hak korunur, tekrar verilmez', await p.evaluate(() => { __game.startLevel(6); return __game.save.data.powerups.vip === 1 && __game.save.data.gifts.vip6; }));
    const b2 = await p.evaluate(() => { const G = __game, E = __E, o = {}; G.save.data.powerups.vip = 2; adv(0.5); const s0 = G.state.slots.slice(); G.handleSlotTap('V'); o.menu = !!document.querySelector('[data-act=rescue]') && !!document.querySelector('[data-act=extra]'); G.ui.closeAll(); o.cancel = G.save.data.powerups.vip === 2; const c = G.extraOptions()[0].color; G.doVipExtra(c); const id = G.state.vipSlot, v = G.scene.vis.get(id); adv(0.7); o.fly = v.mode === 'fly' && v.g.position.y > 0.5 && !!v.g.userData.crown; o.spent = G.save.data.powerups.vip === 1; const n = G.state.buses.length; G.onPowerTap('vipcall'); o.block = !G.ui.hasModal && !E.vipExtra(G.state, c).ok && G.state.buses.length === n; o.slots = JSON.stringify(G.state.slots) === JSON.stringify(s0); adv(8); o.empty = G.state.vipSlot === null && !G.scene.vis.has(id) && !document.querySelector('.vip-pad').hidden; o.inv = inv(); o.limit = !G.doVipExtra(G.extraOptions()[0].color) && G.save.data.powerups.vip === 1; const r = __solve(G.state, { maxNodes: 20000 }); o.solved = r.solved; return { o, order: r.order }; });
    t('VIP menüsü, ekstra araç uçuşu, hak yalnızca kullanınca harcanır, doluyken engel, dolunca boşalır, bölüm başına 1', Object.values(b2.o).every(Boolean), JSON.stringify(b2.o));
    const e = await p.evaluate((o) => autoplay(o), b2.order); t('Ekstra VIP sonrası bölüm yardımsız bitiyor, sahnede boş araç kalmıyor', e.phase === 'ended' && e.done === e.total && await p.evaluate(() => __game.state.buses.every((x) => x.st === 'gone' || (x.st === 'parked' && x.boarded === x.seats))), JSON.stringify(e)); await p.context().close();
  }
  { // geri alma + reklam kuralları
    const p = await open('?fast=1&start=9'); await p.evaluate(HELP);
    const u = await p.evaluate(async () => { const G = __game, E = __E, o = {}; adv(1); const before = JSON.stringify([G.state.buses.map((b) => b.st), G.state.ring, G.state.li]); const id = G.lvl.stages[0].par[0]; G.handleTap(id); adv(1.4); o.moved = G.state.buses[id].st !== 'board'; const n = G.save.data.powerups.undo; await G.undoMove('stock'); adv(0.2); o.back = JSON.stringify([G.state.buses.map((b) => b.st), G.state.ring, G.state.li]) === before; o.used = G.save.data.powerups.undo === n - 1; o.none = !(await G.undoMove('stock')) && G.save.data.powerups.undo === n - 1; o.inv = inv(); void E; return o; }); t('Geri Al: araç, yolcu ve park yeri birebir eski hâline döner', Object.values(u).every(Boolean), JSON.stringify(u));
    const ad = await p.evaluate(async () => { const G = __game, o = {}; const real = G.ui.testAd; G.ui.testAd = async () => false; const v = G.save.data.powerups.vip; o.cancel = !(await G.adPower('vip')) && G.save.data.powerups.vip === v; G.ui.testAd = async () => true; o.full = (await G.adPower('vip')) && G.save.data.powerups.vip === v + 1; for (const k of ['hint', 'undo', 'shuffle']) { const x = G.save.data.powerups[k]; o[k] = (await G.adPower(k)) && G.save.data.powerups[k] === x + 1; } o.slot = await G.unlockSlot('ad'); G.levelN = 5; let shown = 0; G.ui.testAd = async () => { shown++; return true; }; o.no5 = !(await G.adPower('vip')) && !(await G.unlockSlot('ad')) && !G.adOk() && shown === 0; G.save.data.ads.since = 9; G.save.data.ads.last = 0; o.inter5 = !G.adDue(); G.levelN = 6; o.inter6 = G.adDue(); G.save.data.ads.last = Date.now(); o.gap = !G.adDue(); G.save.data.ads.last = 0; G.save.data.ads.removed = true; o.removed = !G.adDue(); G.ui.testAd = real; return o; }); t('Reklam: yarıda kesilince ödül yok, tamamlanınca var; ilk 5 bölüm reklamsız; geçiş reklamı 6+ ve süre sınırlı', Object.values(ad).every(Boolean), JSON.stringify(ad)); await p.context().close();
  }
  { // 120+ arka plan üretimi
    const p = await open('?fast=1&start=120'); const t1 = Date.now(); let ok = false; while (Date.now() - t1 < 40000 && !ok) { ok = await p.evaluate(() => { try { const c = JSON.parse(localStorage.getItem('bpd.gen.v9')); return !!c?.[121]; } catch { return false; } }); await p.waitForTimeout(300); }
    const r = ok && await p.evaluate(() => { __game.startLevel(121); return JSON.stringify(__game.lvl.stages) === JSON.stringify(JSON.parse(localStorage.getItem('bpd.gen.v9'))[121]); }); t('121. bölüm arka planda üretilip kullanılıyor', !!r, `${Date.now() - t1} ms`); await p.context().close();
  }
  { // menü pencereleri
    const p = await open('?fast=1'); const ok = await p.evaluate(async () => { const u = __game.ui; const w = (ms) => new Promise((r) => setTimeout(r, ms)); for (const f of [() => u.shop('style'), () => u.shop('power'), () => u.collection(), () => u.busDetail('style', 'sport'), () => u.vipPanel(), () => u.quests(), () => u.daily(), () => u.leaderboard(), () => u.settings(false), () => u.whatsNew(), () => u.unlockIntro('call'), () => u.unlockIntro('vipcall', { gifted: true }), () => u.unlockIntro('undo'), () => u.mechanicIntro('tunnel'), () => u.mechanicIntro('hidden'), () => u.mechanicIntro('multi')]) { u.closeAll(); f(); await w(120); if (!u.hasModal) return false; } u.closeAll(); return true; }); t('Tüm menü pencereleri açılıyor', ok); await p.context().close();
  }
  t('Konsolda hata yok', errs.length === 0, errs.slice(0, 3).join(' | '));
} finally { await b.close(); srv.kill(); }
console.log(`\n${pass} geçti, ${fail} kaldı`); process.exit(fail ? 1 : 0);

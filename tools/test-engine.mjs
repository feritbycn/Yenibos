// Motor + seviye testleri (tarayıcısız). Çalıştır: npm test
import esbuild from 'esbuild'; import os from 'node:os'; import path from 'node:path'; import fs from 'node:fs';
const entry = `export * from './src/engine.js'; export * from './src/solver.js'; export * from './src/levels.js'; export * from './src/levelgen.js'; export * from './src/config.js'; export * from './src/clockmath.js'; export { makeRng } from './src/rng.js'; export { Clock } from './src/time.js'; export { LocalBackend } from './src/backend.js'; export { sanitize, defaults } from './src/save.js';`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bpd-')); const out = path.join(tmp, 'bundle.mjs');
await esbuild.build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'js' }, bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'silent', loader: { '.json': 'json' } });
const M = await import(out);
const { starsForMoves, levelScore, dayKeyOf, weekKeyOf, weekdayOf, dayDiffKeys, Clock, LocalBackend, sanitize, defaults, BACKEND, VIP_CALL_PRICE, MAX_REVIVES, makeState, tap, settle, evaluate, solve, replay, getLevel, PREBUILT_COUNT, makeRng, clone, Sim, SLOTS, targetFor, playerWinRate, makeLevel, fallbackStages, remaining, vipExtra, vipExtraTargets, rectOf, hit, blockers, movableBuses, shufflePassengers, vipSend, callBus, takeAnywhere, expand, garageRect, freeSlotCount } = M;
let pass = 0, fail = 0;
const t = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };
const count = (a) => a.reduce((m, c) => { if (c >= 0) m[c] = (m[c] || 0) + 1; return m; }, {});

// ---- Bölüm kataloğu
const ST = (n) => getLevel(n).stages;
{
  let ok = true, bal = true, geo = true, off = [], capOk = true, four = true, sigs = new Set(), near = 0;
  for (let n = 1; n <= PREBUILT_COUNT; n++) {
    let W = 1; const [a, b] = targetFor(n);
    ST(n).forEach((st, k) => {
      if (!replay(st, SLOTS, st.par).ok) { ok = false; console.log('  çözüm hatası: bölüm', n); }
      const seats = {}; for (const x of st.buses) seats[x.c] = (seats[x.c] || 0) + ({ 3: 32, 4: 48, 5: 64 })[x.l];
      if (JSON.stringify(Object.entries(seats).sort()) !== JSON.stringify(Object.entries(count(expand(st.flow))).sort())) bal = false;
      const s = makeState(st, SLOTS); if (s.ring.length !== st.cap || s.slotOpen.filter(Boolean).length !== 4) capOk = false;
      const R = s.buses.filter((x) => x.st === 'board').map(rectOf).concat((st.garages || []).map(garageRect));
      for (let i = 0; i < R.length; i++) { if (R[i].x < 0 || R[i].y < 0 || R[i].x + R[i].w > st.w || R[i].y + R[i].h > st.h) geo = false; for (let q = i + 1; q < R.length; q++) if (hit(R[i], R[q])) geo = false; }
      sigs.add(JSON.stringify(st.buses.map((x) => [x.x, x.y, x.d, x.l]))); near++;
      W *= playerWinRate(st, SLOTS, makeRng(n * 31 + k + 5), 500);
    });
    const se = 3 * Math.sqrt(Math.max(0.02, b * (1 - b)) / 500); if (W < a - se || W > b + se) off.push(`${n}:${W.toFixed(2)}`);
  }
  t(`Hazır ${PREBUILT_COUNT} bölümün hepsi gerçek motorda, 4 park yeri ve yardımsız kazanılıyor`, ok && PREBUILT_COUNT === 120);
  t('Standart oyuncu kazanma oranı 120 bölümde hedef aralıkta (500 benzetim, örnekleme payıyla)', off.length === 0, off.join(' '));
  t('Her renkte koltuk = yolcu', bal); t('Araçlar ve tüneller çakışmıyor', geo); t('Motor bant kapasitesi = bölüm kapasitesi, 4 açık park yeri', capOk && four); t('Her tahta farklı dizilimde', sigs.size === near);
}
{ let ok = true; for (const n of [121, 125, 140, 237, 500]) for (const st of fallbackStages(n)) ok &&= replay(st, SLOTS, st.par).ok; t('121+ yedek bölümler (ayna/renk) motorda kazanılıyor', ok);
  const t0 = Date.now(); let g = true; for (const n of [121, 130, 140]) { const r = makeLevel(n, { runs: 400, tries: 200 }); const [a, b] = targetFor(n); const W = r ? r.reduce((x, st, i) => x * playerWinRate(st, SLOTS, makeRng(n + i), 800), 1) : 9; if (!r || !r.every((st) => replay(st, SLOTS, st.par).ok) || W < a - 0.04 || W > b + 0.04) { g = false; console.log('  ', n, W); } } t('121+ üretici aynı zorluk algoritmasıyla hedefte bölüm veriyor', g, `${Math.round((Date.now() - t0) / 3)} ms/bölüm`); }

// ---- Çözücünün özet modeli motorla birebir aynı
{
  let same = true, moves = 0;
  for (const n of [4, 9, 17, 26, 42, 60, 85]) for (let k = 0; k < 8; k++) {
    const rng = makeRng(n * 100 + k); const s = makeState(ST(n)[0], { slotsOpen: 5 }); const sim = new Sim(clone(s)); let q = sim.root; settle(s);
    for (;;) {
      const a = movableBuses(s).map((b) => b.id).sort((x, y) => x - y), b = sim.moves(q).sort((x, y) => x - y); const ra = JSON.stringify(count(s.ring)), rb = JSON.stringify(Object.fromEntries([...q.cnt].map((c, i) => [i, c]).filter((e) => e[1])));
      if (a.join() !== b.join() || ra !== rb || (s.done >= s.total) !== sim.won(q)) { same = false; break; }
      if (!a.length || !freeSlotCount(s)) break; const id = a[rng.int(a.length)]; tap(s, id); settle(s); q = sim.play(q, id); moves++;
    }
  }
  t('Çözücü modeli = gerçek motor (rastgele oyunlar, tüm bant kapasiteleri)', same, moves + ' hamle karşılaştırıldı');
}
{ // ipucu: 80 rastgele durumdan önerilen hamle gerçekten kazandırıyor
  let good = 0, tot = 0, unsolv = 0, maxMs = 0; for (const n of [7, 15, 26, 45, 80, 110]) for (let k = 0; k < 14; k++) { const rng = makeRng(n * 9 + k), s = makeState(ST(n)[0], SLOTS); settle(s); const o = ST(n)[0].par; for (let i = 0; i < 3 + k; i++) { const id = rng() < 0.85 ? o.find((x) => s.buses[x].st === 'board' && movableBuses(s).some((b) => b.id === x)) : rng.pick(movableBuses(s))?.id; if (id === undefined || !freeSlotCount(s)) break; tap(s, id); settle(s); } if (evaluate(s).status !== 'playing') continue; const t0 = performance.now(); let r = solve(s, { maxNodes: 1500, known: o }); if (!r.solved && r.aborted) r = solve(s, { maxNodes: 12000 }); maxMs = Math.max(maxMs, performance.now() - t0); if (!r.solved) { unsolv++; continue; } tot++; const c = clone(s); let ok = true; for (const id of r.order) { ok &&= tap(c, id).ok; settle(c); } if (ok && evaluate(c).status === 'won') good++; }
  t('İpucu: çözücünün her önerisi gerçek motorda kazandırıyor', good === tot && tot > 30, `${good}/${tot}, kazanılamaz/bilinmiyor ${unsolv}, en uzun ${Math.round(maxMs)} ms`);
}
{ // ekstra VIP
  let bal = true, solv = 0, all = 0, noEmpty = true, slotSame = true, full = true;
  for (const n of [6, 10, 23, 40, 75]) { const s0 = makeState(ST(n)[0], SLOTS); settle(s0); for (const id of ST(n)[0].par.slice(0, 4)) { if (freeSlotCount(s0) > 1) { tap(s0, id); settle(s0); } }
    if (!solve(s0, { maxNodes: 6000 }).solved) continue;
    for (const c of Object.keys(remaining(s0)).map(Number)) { all++; let any = false; for (const id of vipExtraTargets(s0, c)) { const s = clone(s0); const free = freeSlotCount(s); const parkedT = s.buses[id].st === 'parked'; const r = vipExtra(s, c, id); if (!r.ok) { bal = false; continue; } if (!vipExtra(s, c).ok) full &&= true; else full = false; if (!parkedT && freeSlotCount(s) !== free) slotSame = false;
        const need = {}; for (const b of s.buses) if (b.st !== 'gone') need[b.color] = (need[b.color] || 0) + b.seats - b.boarded; for (const k of Object.keys(need)) if (!need[k]) delete need[k]; if (JSON.stringify(Object.entries(need).sort()) !== JSON.stringify(Object.entries(remaining(s)).sort())) bal = false;
        settle(s); if (s.vipSlot !== null) bal = false; const q = solve(s, { maxNodes: 6000 }); if (q.solved && !any) { any = true; for (const m of q.order) { tap(s, m); settle(s); } if (evaluate(s).status !== 'won' || s.buses.some((b) => b.st !== 'gone')) noEmpty = false; } } if (any) solv++; } }
  t('Ekstra VIP: kalan koltuk = kalan yolcu (her renk, her eşdeğer)', bal); t('Ekstra VIP normal park yeri harcamıyor; pist doluyken ikincisi engelleniyor; dolunca pist boşalıyor', slotSame && full); t('Ekstra VIP sonrası bölüm çözülebilir kalıyor, sonda boş araç kalmıyor', solv === all && noEmpty, `${solv}/${all} renk`);
}
{ // gizli araçlar
  const n = 10, s = makeState(ST(n)[0], SLOTS); const h = s.buses.filter((b) => b.hidden); let leak = h.some((b) => movableBuses(s).includes(b)); settle(s); for (const id of ST(n)[0].par) { tap(s, id); settle(s); if (s.buses.some((b) => b.hidden && (b.st !== 'board' || movableBuses(s).includes(b)))) leak = true; } t('Gizli araçlar yalnızca önü kapalıyken gizli', h.length > 0 && !leak && s.buses.every((b) => !b.hidden), h.length + ' gizli araç'); }
{ // kayıt: ilk VIP hakkı
  const d = defaults(); const fresh = sanitize(JSON.parse(JSON.stringify(d))); const old = sanitize({ level: 40, coins: 777, powerups: { vip: 3, hint: 5 }, perm: { slots: 2 }, ads: { removed: true }, premium: { owned: { prem_vip: true } } }); const old0 = sanitize({ level: 12, powerups: { vip: 0 } });
  t('Yeni oyuncu 0 VIP ile başlar, hediye bekler', fresh.powerups.vip === 0 && fresh.gifts.vip6 === false); t('Eski oyuncunun VIP hakkı korunur, ikinci hediye yok', old.powerups.vip === 3 && old.gifts.vip6 === true && old0.powerups.vip === 0 && old0.gifts.vip6 === true); t('Eski kayıtta jeton, seviye, kalıcı park, reklamsız ve premium korunur', old.coins === 777 && old.level === 40 && old.perm.slots === 2 && old.ads.removed && old.premium.owned.prem_vip === true && old.powerups.hint === 5); t('Hediye işareti kaydedilip geri okunuyor', sanitize({ ...fresh, gifts: { vip6: true } }).gifts.vip6 === true && sanitize(fresh).gifts.vip6 === false);
}
// ---- Kurallar
{
  const st = { w: 12, h: 8, buses: [{ c: 0, l: 3, d: 'L', x: 4, y: 0 }, { c: 1, l: 3, d: 'L', x: 0, y: 0 }, { c: 2, l: 4, d: 'R', x: 0, y: 4, g: 0 }, { c: 3, l: 3, d: 'R', x: 0, y: 4, g: 0 }], flow: [[0, 32], [1, 32], [2, 48], [3, 32]] };
  st.garages = [{ x: -4, y: 4, d: 'R' }];
  const s = makeState(st, { slotsOpen: 1 });
  t('Önü kapalı araç çıkamaz, engel bildirilir', !tap(s, 0).ok && blockers(s, s.buses[0]).join() === '1');
  t('Tünelde sıradaki araç bekler', s.buses[2].st === 'board' && s.buses[3].st === 'garage' && s.garages[0].queue.length === 1);
  const r = tap(s, 2); t('Tünelden araç çıkınca sıradaki gelir', r.ok && r.released[0].id === 3 && s.buses[3].st === 'board');
  t('Park yeri doluyken çıkış yok', tap(s, 1).reason === 'noslot'); settle(s);
  t('Yalnızca aynı renk biner; dolan araç gider', s.buses[2].st === 'gone' && s.done === 48 && !s.ring.includes(2) && freeSlotCount(s) === 1);
}
{ const s = makeState({ w: 12, h: 8, buses: [{ c: 0, l: 3, d: 'L', x: 0, y: 0 }, { c: 1, l: 3, d: 'L', x: 0, y: 3 }], flow: [[1, 32], [0, 32]] }, { slotsOpen: 4 }); t('Park etmeden yolcu inmez', (settle(s), s.done === 0) && evaluate(s).status === 'playing'); }
{ // kayıp: bantta karşılığı olmayan araç tek yeri kaplar
  const s = makeState({ w: 12, h: 8, buses: [{ c: 5, l: 3, d: 'L', x: 0, y: 0 }, { c: 1, l: 5, d: 'L', x: 0, y: 2 }, { c: 1, l: 5, d: 'L', x: 0, y: 4 }, { c: 1, l: 5, d: 'L', x: 0, y: 6 }], flow: [[1, 192], [5, 32]] }, { slotsOpen: 1 });
  tap(s, 0); settle(s); t('Yer dolu ve kimse binemiyorsa kayıp', evaluate(s).status === 'lost');
  const v = clone(s); vipSend(v, 1); settle(v); t('VIP kayıptan kurtarır: park yeri harcamaz, her yerden yolcu alır', evaluate(v).status === 'playing' && v.buses[1].st === 'gone' && freeSlotCount(v) === 1);
  const c = clone(s); let n = 0; while (takeAnywhere(c, 0)) n++; settle(c); t('Kurtarma: araç eksik yolcularıyla dolup gider', n === 32 && c.buses[0].st === 'gone' && evaluate(c).status === 'playing');
  const b0 = count(s.ring.concat(s.feedL.slice(s.li), s.feedR.slice(s.ri))); const h = clone(s); shufflePassengers(h, makeRng(3)); const b1 = count(h.ring.concat(h.feedL, h.feedR));
  t('Karıştır: yolcu sayıları aynı, park etmiş aracın yolcusu banda gelir', JSON.stringify(b0) === JSON.stringify(b1) && count(h.ring)[5] === 32); settle(h); t('Karıştır sonrası oyun devam eder', evaluate(h).status === 'playing');
}
{ const s = makeState(getLevel(21).stages[0], { slotsOpen: 4 }); const b = s.buses.find((x) => x.st === 'board' && blockers(s, x).length); const r = callBus(s, b.id); t('Çağır: yolu kapalı araç park yerine gelir', r.ok && s.slots[r.slot] === b.id); }


{ // yıldızlar hamle sayısına göre
  const a = starsForMoves(10, 10), b = starsForMoves(11, 10), c = starsForMoves(14, 10), d = starsForMoves(20, 10), e = starsForMoves(7, 5), f = starsForMoves(9, 5);
  t('Yıldız: gereken hamleyle bitiren 3 yıldız', a.stars === 3 && a.extra === 0);
  t('Yıldız: 1 fazla hamle hâlâ 3 yıldız, 4 fazla 2 yıldız, 10 fazla 1 yıldız (10 otobüs)', b.stars === 3 && c.stars === 2 && d.stars === 1, JSON.stringify([b, c, d].map((x) => x.stars)));
  t('Yıldız: küçük seviyede (5 otobüs) 2 fazla hamle 2 yıldız, 4 fazla 1 yıldız', e.stars === 2 && f.stars === 1 && starsForMoves(6, 5).stars === 3 && starsForMoves(10, 5).stars === 1, JSON.stringify([e, f]));
  t('Puan: 3 yıldız hatasız > 2 yıldız > 1 yıldız', levelScore({ stars: 3, extra: 0 }) > levelScore({ stars: 2, extra: 3 }) && levelScore({ stars: 2, extra: 3 }) > levelScore({ stars: 1, extra: 9 }));
}
t('VIP hakkı bedeli 100 jeton, en çok 3 geri alma', VIP_CALL_PRICE === 100 && MAX_REVIVES === 3);

// ---- Gün/hafta hesapları ve saat güvenliği
{
  const D = (iso) => Date.parse(iso);
  t('Gün anahtarı Türkiye saatine (UTC+3) göre değişir', dayKeyOf(D('2026-10-26T20:59:59Z')) === '2026-10-26' && dayKeyOf(D('2026-10-26T21:00:00Z')) === '2026-10-27');
  t('Hafta Pazartesi başlar (27 Ekim 2026 Salı → 26 Ekim)', weekKeyOf(D('2026-10-27T10:00:00Z')) === '2026-10-26' && weekKeyOf(D('2026-11-01T10:00:00Z')) === '2026-10-26' && weekKeyOf(D('2026-11-02T10:00:00Z')) === '2026-11-02' && weekdayOf(D('2026-10-26T10:00:00Z')) === 0 && weekdayOf(D('2026-11-01T10:00:00Z')) === 6);
  t('Gün farkı yıl/ay sınırında doğru', dayDiffKeys('2026-12-31', '2027-01-01') === 1 && dayDiffKeys('2026-02-28', '2026-03-01') === 1);
  // Clock: yerel modda saat geri alma tespiti
  const fakeSave = { data: defaults(), save() {} };
  Clock.offset = null; Clock.init(fakeSave);
  const realNow = Date.now; let fake = Date.now();
  Date.now = () => fake;
  Clock.tick(); const ok1 = Clock.trusted();
  fake += 3 * 86400000; Clock.tick(); const ok2 = Clock.trusted();       // ileri atlama (uyku/gerçek zaman geçişi ayırt edilemez) → izinli
  fake -= 2 * 86400000; Clock.tick(); const bad = !Clock.trusted();       // geri alma → güvenilmez
  fake += 2 * 86400000 + 1000; Clock.tick(); const back = Clock.trusted(); // gerçek zamana dönünce yeniden güvenilir
  Date.now = realNow;
  t('Yerel saat: ileri sarma kaydedilir, geri alma güvensiz sayılır, düzelince açılır', ok1 && ok2 && bad && back, JSON.stringify({ ok1, ok2, bad, back }));
  // sunucu saati cihaz saatini geçersiz kılar
  Clock.setServerTime(D('2026-10-27T10:00:00Z')); const k1 = Clock.dayKey();
  Date.now = () => D('2030-01-01T00:00:00Z'); const k2 = Clock.dayKey(); Date.now = realNow;
  t('Sunucu saati varsa cihaz saati yok sayılır', k1 === '2026-10-27' && k2 === '2026-10-27' && Clock.synced);
  Clock.offset = null;
}
{ // kayıt doğrulaması (yeni alanlar bozuk veriye dayanıklı)
  const bad = sanitize({ time: { lastSeen: 'x' }, weekly: { week: 5, days: [9, -1, 2], claimed: 1 }, account: { uid: 7 }, best: { a: 1, 3: 'z' }, lb: { levels: { 4: 'q' } } });
  t('Kayıt: bozuk zaman/haftalık/hesap verisi güvenle temizlenir', bad.time.lastSeen === 0 && bad.weekly.days.join() === '2' && bad.weekly.claimed === true && bad.account.uid === '' && Object.keys(bad.best).join() === '3' && bad.lb.levels[4] === 0);
}
{ // yerel arka uç: haftalık puan yalnızca en iyi seviye sonucunu sayar
  const sv = { data: defaults(), save() {} }; Clock.offset = null;
  const lb = new LocalBackend(sv);
  await lb.submitScore({ level: 3, stars: 2, extra: 3 }); await lb.submitScore({ level: 3, stars: 3, extra: 0 }); await lb.submitScore({ level: 3, stars: 1, extra: 9 }); await lb.submitScore({ level: 4, stars: 3, extra: 0 });
  const r = await lb.leaderboard();
  t('Yerel sıralama: aynı seviyenin en iyisi sayılır (şişirme yok)', r.me.score === 2 * levelScore({ stars: 3, extra: 0 }) && r.local === true && r.simulated === true, String(r.me.score));
}

console.log(`\n${pass} geçti, ${fail} kaldı`); process.exit(fail ? 1 : 0);

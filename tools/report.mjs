// Zorluk raporu: eski ve yeni bölümleri AYNI oyuncu tipleriyle ölçer. Kullanım: node tools/report.mjs eski-levels.json > ZORLUK_RAPORU.md
import fs from 'node:fs';
import { playerWinRate, analyze, replay, solve, PLAYERS } from '../src/solver.js';
import { makeState } from '../src/engine.js';
import { targetFor, SLOTS, SCENARIOS } from '../src/levelgen.js';
import { makeRng } from '../src/rng.js';
const rd = (f) => JSON.parse(fs.readFileSync(f)).map((e) => e.stages || [e]); const N = rd(new URL('../src/levels.json', import.meta.url)), O = rd(process.argv[2]);
const RUNS = { random: 200, novice: 200, average: 500, strategic: 200, expert: 100 }; const pc = (x) => '%' + Math.round(x * 100);
const rate = (L, n, k) => L.reduce((a, s, i) => a * playerWinRate(s, SLOTS, makeRng(n * 53 + i * 7 + k.length), RUNS[k], k), 1);
const rows = [], M = [];
for (let n = 1; n <= 120; n++) {
  const o = rate(O[n - 1], n, 'average'), or = rate(O[n - 1], n, 'random'), w = {}; for (const k of Object.keys(PLAYERS)) w[k] = rate(N[n - 1], n, k);
  const m = N[n - 1].map((s, i) => analyze(s, SLOTS, s.par, makeRng(n * 11 + i), { maxNodes: 1200 })); const S = (f) => m.reduce((a, x) => a + x[f], 0), A = (f) => S(f) / m.length;
  if (!N[n - 1].every((s) => replay(s, SLOTS, s.par).ok && solve(makeState(s, SLOTS), { maxNodes: 20000 }).solved)) throw new Error('doğrulama ' + n);
  const r = { n, o, or, w, win: S('win'), lose: S('lose'), unk: S('unknown'), crit: S('critical'), occ: A('occupancy'), max: Math.max(...m.map((x) => x.maxOcc)), plan: A('plan'), acc: A('access'), chain: A('chain'), b2: A('blocked2'), wb: A('wrongBefore'), wa: A('wrongAfter') }; M.push(r);
  const [a, b] = targetFor(n); const L = N[n - 1];
  rows.push(`| ${n} | ${SCENARIOS[L[0].sc]?.name || 'Isınma'}${L.length > 1 ? ' (2 aşama)' : ''} | ${L.map((s) => s.buses.length).join('+')} | ${L[0].cap} | ${pc(a)}–${pc(b).slice(1)} | ${pc(o)} | **${pc(w.average)}** | ${pc(or)}→${pc(w.random)} | ${pc(w.novice)} | ${pc(w.strategic)} | ${pc(w.expert)} | ${r.lose}/${r.win + r.lose} | ${r.crit} | ${r.max} | ${r.plan.toFixed(1)} | ${r.chain.toFixed(1)} |`);
}
const G = [[1, 2], [3, 5], [6, 9], [10, 10], [11, 14], [15, 15], [16, 19], [20, 20], [21, 49], [50, 120]]; const av = (l, f) => l.reduce((a, r) => a + f(r), 0) / l.length;
const c = av; console.log(`# Zorluk Raporu: eski (v8) ve yeni (v9) bölümler

Bütün oranlar **yardımcı özellik kullanmadan**, 4 park yeriyle, bilgisayar benzetimiyle ölçüldü. Eski ve yeni bölümler aynı oyuncu tipleriyle ölçüldüğü için sütunlar birebir karşılaştırılabilir. Gerçek oyuncu oranları farklı olabilir; bu sayılar bir tahmindir.

- Bölüm başına ${Object.values(RUNS).reduce((a, b) => a + b, 0)} benzetim: ${Object.entries(RUNS).map(([k, v]) => `${PLAYERS[k].name} ${v}`).join(', ')}. "Ortalama" = hedeflerin tanımlandığı standart oyuncu.
- Seçim ayrıca bağımsız 2000 benzetimle yapıldı; aşağıdaki 500'lük yeni ölçümde ±4 puan oynama normaldir.
- 120 bölümün tamamı: çözücüyle çözüldü, çözüm sırası gerçek oyun motorunda oynatılıp kazanıldı.

## Özet

| Bölümler | Hedef | Eski ortalama | Yeni ortalama | Yeni aralık | Uzman |
|---|---|---|---|---|---|
${G.map(([a, b]) => { const l = M.filter((r) => r.n >= a && r.n <= b), q = l.map((r) => r.w.average), T = l.map((r) => targetFor(r.n)); return `| ${a === b ? a : a + '–' + b} | ${pc(Math.min(...T.map((x) => x[0])))}–${pc(Math.max(...T.map((x) => x[1]))).slice(1)} | ${pc(c(l, (r) => r.o))} | **${pc(c(l, (r) => r.w.average))}** | ${pc(Math.min(...q))}–${pc(Math.max(...q)).slice(1)} | ${pc(c(l, (r) => r.w.expert))} |`; }).join('\n')}

## Kazanma oranı dışındaki ölçüler (ortalama)

| Bölümler | Kaybettiren hamle payı | Kritik karar / bölüm | Hata kaç hamle sonra kaybettiriyor | Yanlış hamleden önce → sonra kazanma | Ortalama dolu park yeri | Hemen dolabilen açık araç payı | Önünde ≥2 araç olan | Zincir uzunluğu |
|---|---|---|---|---|---|---|---|---|
${[[1, 5], [6, 9], [10, 20], [21, 49], [50, 120]].map(([a, b]) => { const l = M.filter((r) => r.n >= a && r.n <= b), wl = l.filter((r) => r.lose); return `| ${a}–${b} | ${pc(c(l, (r) => r.lose / (r.lose + r.win)))} | ${c(l, (r) => r.crit).toFixed(1)} | ${wl.length ? c(wl, (r) => r.plan).toFixed(1) : '–'} | ${wl.length ? pc(c(wl, (r) => r.wb)) + ' → ' + pc(c(wl, (r) => r.wa)) : '–'} | ${c(l, (r) => r.occ).toFixed(1)} | ${pc(c(l, (r) => r.acc))} | ${pc(c(l, (r) => r.b2))} | ${c(l, (r) => r.chain).toFixed(1)} |`; }).join('\n')}

Çözümünde 3 park yeri doluyken son yere doğru aracı koymak gereken bölüm: **${M.filter((r) => r.max >= 3).length}/120**. Çözücünün bütçe içinde karar veremediği seçenek: ${M.reduce((a, r) => a + r.unk, 0)} (kazandıran/kaybettiren sayımına katılmadı).

## Bölüm bölüm

| Bölüm | Senaryo | Araç | Bant | Hedef | Eski | Yeni | Rastgele eski→yeni | Yeni başlayan | Stratejik | Uzman | Kaybettiren seçenek | Kritik karar | En çok dolu yer | Plan derinliği | Zincir |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}`);

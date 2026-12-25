// 120 bölümü üretir. Her bölüm: (1) çözücüyle çözülür, (2) gerçek motorda replay ile oynatılır, (3) 500 standart oyuncu benzetimiyle seçilir,
// (4) BAĞIMSIZ 2000 benzetimle yeniden ölçülür. Hedef aralığın dışında kalan bölüm atılır ve yenisi üretilir. Kullanım: npm run levels [adet] · iki çekirdekte: node tools/gen-levels.mjs 120 0/2 & … 1/2, sonra: node tools/gen-levels.mjs merge 2
import fs from 'node:fs';
import { makeLevel, targetFor, SLOTS } from '../src/levelgen.js';
import { replay, playerWinRate, solve } from '../src/solver.js';
import { makeState } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
const F = (k) => new URL(`../.levels-part${k}.json`, import.meta.url); const OUT = new URL('../src/levels.json', import.meta.url);
const write = (f, a) => fs.writeFileSync(f, '[\n' + a.map((s) => JSON.stringify(s)).join(',\n') + '\n]\n');
if (process.argv[2] === 'merge') { const k = +process.argv[3], P = Array.from({ length: k }, (_, i) => JSON.parse(fs.readFileSync(F(i)))); const all = []; for (let i = 0; i < P.reduce((a, p) => a + p.length, 0); i++) all.push(P[i % k][Math.floor(i / k)]); write(OUT, all); for (let i = 0; i < k; i++) fs.unlinkSync(F(i)); process.exit(0); }
const N = +process.argv[2] || 120, [part, of] = (process.argv[3] || '0/1').split('/').map(Number); const out = []; const seen = new Set();
for (let n = 1 + part; n <= N; n += of) {
  const [a, b] = targetFor(n); let ok = null, why = '';
  for (let salt = 0; salt < 60 && !ok; salt++) {
    const st = makeLevel(n, { runs: 500, salt }); if (!st) { why = 'aday yok'; continue; }
    if (!st.every((s) => replay(s, SLOTS, s.par).ok)) { why = 'replay'; continue; }
    if (!st.every((s) => solve(makeState(s, SLOTS), { maxNodes: 20000 }).solved)) { why = 'ipucu çözücüsü yetersiz'; continue; }      // cihazdaki ipucu da baştan çözebilmeli
    const w = st.map((s, i) => playerWinRate(s, SLOTS, makeRng(n * 977 + i + salt * 13), 2000)); const W = w.reduce((x, y) => x * y, 1);
    if (W < a || W > b) { why = 'bağımsız ölçüm ' + W.toFixed(3); continue; }
    const sig = JSON.stringify(st.map((s) => s.buses.map((x) => [x.x, x.y, x.d, x.l]))); if (seen.has(sig)) { why = 'aynı dizilim'; continue; } seen.add(sig);
    st.forEach((s, i) => { s.ease = +w[i].toFixed(3); }); ok = st; console.log(`#${n} ${st[0].sc || '-'} araç=${st.map((s) => s.buses.length).join('+')} bant=${st[0].cap} tünel=${st.map((s) => s.garages?.length || 0).join('+')} oran=${W.toFixed(3)} hedef=${a}-${b} deneme=${salt + 1}`);
  }
  if (!ok) throw new Error(`Bölüm ${n} hedefte üretilemedi (${why})`);
  out.push(ok.length > 1 ? { stages: ok } : ok[0]);
}
write(of > 1 ? F(part) : OUT, out);

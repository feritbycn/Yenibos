// Çözücü ve oyuncu benzetimi. "Hangi aracı sırada çıkarayım" aramasını bandın özet modeli üzerinde yapar.
// Bant durulduğunda sonuç yalnızca renk sayılarına bağlıdır; bu yüzden yerler değil sayılar izlenir (motorla birebir aynı sonuç, testte doğrulanır).
import { rectOf, lane, hit, tap, settle, evaluate, makeState } from './engine.js';

const NC = 12;
export class Sim {
  constructor(s) {
    this.s = s; const n = this.n = s.buses.length; this.ringCap = s.ring.length;
    this.blk = s.buses.map((b) => { if (b.st !== 'board' && b.st !== 'garage') return []; const l = lane(b); return s.buses.filter((o) => o.id !== b.id && !o.extra && hit(l, rectOf(o))).map((o) => o.id); });
    this.stream = [...s.feedL.slice(s.li), ...s.feedR.slice(s.ri)];
    this.cap = s.slotOpen.filter(Boolean).length;
    const cnt = new Int16Array(NC); let fill = 0; for (const c of s.ring) if (c >= 0) { cnt[c]++; fill++; }
    const st = new Uint8Array(n);                                   // 0 tahtada, 1 tünelde, 2 gitti/park
    for (const b of s.buses) st[b.id] = b.st === 'board' ? 0 : b.st === 'garage' ? 1 : 2;
    const parked = s.buses.filter((b) => b.st === 'parked' && b.slot !== 'V').sort((a, b) => a.order - b.order).map((b) => [b.color, b.seats - b.boarded]);
    if (s.vipSlot !== null) {                                       // VIP araç yolcusunu her yerden alır
      const v = s.buses[s.vipSlot]; let need = v.seats - v.boarded; const t = Math.min(need, cnt[v.color]); cnt[v.color] -= t; fill -= t; need -= t;
      this.stream = this.stream.filter((c) => !(c === v.color && need > 0 && need--));
    }
    this.root = { st, cnt, fill, p: 0, parked, gq: s.garages.map((g) => g.queue.slice()) };
    this.settle(this.root);
  }
  settle(q) {
    const S = this.stream, C = this.ringCap;
    for (;;) {
      let ch = false;
      for (const v of q.parked) if (v[1] > 0 && q.cnt[v[0]] > 0) { const t = Math.min(v[1], q.cnt[v[0]]); v[1] -= t; q.cnt[v[0]] -= t; q.fill -= t; ch = true; }
      while (q.fill < C && q.p < S.length) { q.cnt[S[q.p++]]++; q.fill++; ch = true; }
      if (!ch) break;
    }
    q.parked = q.parked.filter((v) => v[1] > 0);
  }
  free(q, i) { if (q.st[i] !== 0) return false; for (const o of this.blk[i]) if (q.st[o] === 0) return false; return true; }
  moves(q) { const out = []; for (let i = 0; i < this.n; i++) if (this.free(q, i)) out.push(i); return out; }
  play(q, i) {
    const b = this.s.buses[i];
    const r = { st: q.st.slice(), cnt: q.cnt.slice(), fill: q.fill, p: q.p, parked: q.parked.map((v) => v.slice()), gq: q.gq.length ? q.gq.map((g) => g.slice()) : q.gq };
    r.st[i] = 2; if (b.garage >= 0 && r.gq[b.garage].length) r.st[r.gq[b.garage].shift()] = 0;
    r.parked.push([b.color, b.seats]); this.settle(r); return r;
  }
  won(q) { return q.fill === 0 && q.p >= this.stream.length; }
  lost(q) { return !this.won(q) && q.parked.length >= this.cap; }
  key(q) { return String.fromCharCode(...q.st) + '|' + q.parked.map((v) => v[0] + ':' + v[1]).sort().join(); }
  /** Eldeki sıra bu durumdan kazandırıyor mu? */
  wins(q, order) { for (const i of order) { if (q.st[i] === 2) continue; if (this.lost(q) || !this.free(q, i)) return false; q = this.play(q, i); } return this.won(q); }
}

/** Kazandıran sıra arar. aborted=true: bütçe doldu, sonuç BİLİNMİYOR (çözülemez demek değildir).
 *  @returns {{solved:boolean, order:number[], nodes:number, aborted:boolean}} */
export function solveFrom(sim, root, maxNodes = 6000, failed = new Set()) {
  const order = []; let nodes = 0, aborted = false;
  const rec = (q) => {
    if (sim.won(q)) return true;
    if (q.parked.length >= sim.cap) return false;
    const k = sim.key(q); if (failed.has(k)) return false;
    if (++nodes > maxNodes) { aborted = true; return false; }
    const kids = sim.moves(q).map((i) => {
      const r = sim.play(q, i); let rem = 0; for (const v of r.parked) rem += v[1];
      return { i, r, sc: r.parked.length * 1000 + rem - sim.moves(r).length * 6 };
    }).sort((a, b) => a.sc - b.sc);
    for (const c of kids) { order.push(c.i); if (rec(c.r)) return true; order.pop(); if (aborted) return false; }
    failed.add(k); return false;
  };
  const solved = rec(root); return { solved, order: solved ? order.slice() : [], nodes, aborted };
}
export function solve(state, { maxNodes = 6000, known = null } = {}) {
  const sim = new Sim(state);
  if (known && sim.wins(sim.root, known)) return { solved: true, order: known.filter((i) => sim.root.st[i] !== 2), nodes: 0, aborted: false };
  return solveFrom(sim, sim.root, maxNodes);
}

// ------------------------------------------------------------------ oyuncu tipleri
/** slip: düşünmeden rastgele oynama olasılığı; depth: kaç hamle sonrasını hesaplar (0 = yalnızca banda bakar). */
export const PLAYERS = {
  random: { name: 'Rastgele', slip: 1, depth: 0 },
  novice: { name: 'Yeni başlayan', slip: 0.35, depth: 0 },
  average: { name: 'Ortalama', slip: 0.05, depth: 0 },
  strategic: { name: 'Stratejik', slip: 0.03, depth: 2, beam: 4, noise: 25 },
  expert: { name: 'Uzman', slip: 0.01, depth: 4, beam: 4, noise: 12 },
};
function greedy(sim, q, mv, rng) {
  const res = new Int16Array(NC); for (const v of q.parked) res[v[0]] += v[1];
  let bi = mv[0], best = -1;
  for (const m of mv) { const b = sim.s.buses[m]; const sc = Math.min(1, Math.max(0, q.cnt[b.color] - res[b.color]) / b.seats) + rng() * 0.15; if (sc > best) { best = sc; bi = m; } }
  return bi;
}
function worth(sim, r) { if (sim.won(r)) return 1e6; if (r.parked.length >= sim.cap) return -1e6; let rem = 0; for (const v of r.parked) rem += v[1]; return -r.parked.length * 100 - rem + sim.moves(r).length * 3; }
/** En umut verici `beam` dalda `depth` hamle ileriyi hesaplar. */
function look(sim, q, depth, beam) {
  let k = sim.moves(q).map((i) => { const r = sim.play(q, i); return { r, w: worth(sim, r) }; }); if (!k.length) return -1e6; k.sort((a, b) => b.w - a.w);
  if (depth <= 1 || Math.abs(k[0].w) >= 1e5) return k[0].w; let best = -1e7; for (const c of k.slice(0, beam)) best = Math.max(best, Math.abs(c.w) >= 1e5 ? c.w : c.w * 0.3 + look(sim, c.r, depth - 1, beam) * 0.7); return best;
}
function choose(sim, q, mv, P, rng) {
  if (mv.length === 1) return mv[0]; if (rng() < P.slip) return mv[Math.floor(rng() * mv.length)]; if (!P.depth) return greedy(sim, q, mv, rng);
  const kids = mv.map((i) => { const r = sim.play(q, i); return { i, r, w: worth(sim, r) }; }).sort((a, b) => b.w - a.w).slice(0, P.beam + 2);
  let bi = kids[0].i, best = -1e9; for (const k of kids) { const w = (Math.abs(k.w) >= 1e5 ? k.w : k.w * 0.3 + look(sim, k.r, P.depth - 1, P.beam) * 0.7) + rng() * P.noise; if (w > best) { best = w; bi = k.i; } } return bi;
}
export function playOnce(sim, P, rng, q = sim.root) { for (;;) { if (sim.won(q)) return true; if (q.parked.length >= sim.cap) return false; const mv = sim.moves(q); if (!mv.length) return false; q = sim.play(q, choose(sim, q, mv, P, rng)); } }
/** Yardımsız kazanma oranı. type: PLAYERS anahtarı. Zorluk hedefleri 'average' (standart oyuncu) içindir. */
export function playerWinRate(stage, opts, rng, runs = 300, type = 'average') {
  const sim = new Sim(makeState(stage, opts)); const P = PLAYERS[type]; let w = 0; for (let r = 0; r < runs; r++) if (playOnce(sim, P, rng)) w++; return w / runs;
}

/** Kazanma oranı dışındaki zorluk ölçüleri. Çözüm yolu üzerindeki her kararda bütün seçenekler çözücüye sorulur. */
export function analyze(stage, opts, order, rng, { maxNodes = 1500 } = {}) {
  const s = makeState(stage, opts), sim = new Sim(s); let q = sim.root; const failed = new Set();
  let win = 0, lose = 0, unknown = 0, critical = 0, occ = 0, maxOcc = 0, planSum = 0, planN = 0, access = 0, before = 0, after = 0, wrongN = 0;
  const P = PLAYERS.average;
  order.forEach((id, step) => {
    const mv = sim.moves(q); occ += q.parked.length; maxOcc = Math.max(maxOcc, q.parked.length); let w = 0, l = 0;
    access += mv.filter((m) => q.cnt[s.buses[m].color] >= s.buses[m].seats).length / mv.length;
    for (const m of mv) {
      if (m === id) { w++; continue; }
      const r = sim.play(q, m); if (sim.won(r)) { w++; continue; }
      const a = sim.lost(r) ? { solved: false, aborted: false } : solveFrom(sim, r, maxNodes, failed);
      if (a.solved) w++; else if (a.aborted) unknown++; else {
        l++; let d = 1, z = r; while (!sim.lost(z)) { const k = sim.moves(z).map((i) => sim.play(z, i)).sort((x, y) => worth(sim, y) - worth(sim, x)); if (!k.length) break; z = k[0]; d++; } planSum += d; planN++;       // hatanın kayba dönüşmesi kaç hamle sürüyor
        if (step < order.length * 0.4 && wrongN < 6) { wrongN++; for (let i = 0; i < 20; i++) { if (playOnce(sim, P, rng, q)) before++; if (playOnce(sim, P, rng, r)) after++; } }
      }
    }
    win += w; lose += l; if (l > 0 && l >= w) critical++;
    q = sim.play(q, id);
  });
  const n = s.buses.length; const dep = s.buses.map((b) => { const seen = new Set(); const st = [...sim.blk[b.id]]; while (st.length) { const x = st.pop(); if (seen.has(x) || x === b.id) continue; seen.add(x); st.push(...sim.blk[x]); } return seen.size; });
  return {
    win, lose, unknown, critical, occupancy: +(occ / order.length).toFixed(2), maxOcc, plan: planN ? +(planSum / planN).toFixed(1) : 0, access: +(access / order.length).toFixed(2),
    chain: +(dep.reduce((a, b) => a + b, 0) / n).toFixed(1), blocked2: +(dep.filter((d) => d >= 2).length / n).toFixed(2), wrongBefore: wrongN ? +(before / (wrongN * 20)).toFixed(2) : null, wrongAfter: wrongN ? +(after / (wrongN * 20)).toFixed(2) : null,
  };
}

/** Çözüm yolunda aynı anda en çok kaç park yeri dolu kalıyor (hızlı ölçü). */
export function pressure(stage, opts, order) { const sim = new Sim(makeState(stage, opts)); let q = sim.root, max = 0, sum = 0; for (const i of order) { q = sim.play(q, i); max = Math.max(max, q.parked.length); sum += q.parked.length; } return { max, avg: sum / order.length }; }

/** Verilen sırayı gerçek motorda oynatır. */
export function replay(stage, opts, order) {
  const s = makeState(stage, opts); settle(s);
  for (const id of order) { const r = tap(s, id); if (!r.ok) return { ok: false, at: id, reason: r.reason }; settle(s); }
  return { ok: evaluate(s).status === 'won', state: s };
}

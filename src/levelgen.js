// Seviye üretici (v9). Üç ayrı adım vardır:
//  1) YERLEŞİM: araçlar çıkış sırasının tersine konur (tahta asla kilitlenmez) ve yeni araç özellikle önceden konanların önünü keser → zincirler.
//  2) YOLCU AKIŞI: küçük, karışık renk blokları. Bant kapasitesi (cap) düştükçe yanlış araç dolmaz ve park yerini kapatır.
//  3) AYAR: karışıklık (spread), "standart oyuncu"nun kazanma oranı hedef aralığa düşene kadar ayarlanır.
// Kural: çözülemeyen, doğrulanamayan ya da hedef aralığın dışında kalan bölüm KABUL EDİLMEZ.
import { makeRng } from './rng.js';
import { rectOf, lane, hit, makeState, seatsOf } from './engine.js';
import { solve, playerWinRate, pressure, Sim } from './solver.js';

const inside = (r, W, H) => r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H;
const GL = 4;                                                  // tünel derinliği (hücre)
const lerp = (a, b, k) => a + (b - a) * Math.min(1, Math.max(0, k));
export const SLOTS = { slotsOpen: 4 };                         // bütün bölümler yalnızca 4 standart park yeriyle doğrulanır

/** Tünel gövdesi: ağzından `dir` yönünde araç çıkar. */
export function garageRect(g) { return g.dir === 'L' || g.dir === 'R' || g.d === 'L' || g.d === 'R' ? { x: g.x, y: g.y, w: GL, h: 2 } : { x: g.x, y: g.y, w: 2, h: GL }; }

// ------------------------------------------------------------------ hedefler ve senaryolar
/** Standart oyuncunun yardımsız kazanma oranı hedefi. */
export function targetFor(n) {
  if (n <= 2) return [0.95, 1]; if (n <= 5) return [0.8, 0.95]; if (n <= 9) return [0.45, 0.65];
  if (n === 10) return [0.15, 0.25]; if (n <= 14) return [0.3, 0.5]; if (n === 15) return [0.1, 0.2]; if (n <= 19) return [0.25, 0.4]; if (n === 20) return [0.1, 0.15];
  if (n < 50) return n % 5 === 0 ? [0.15, 0.25] : [0.2, 0.35]; return n % 5 === 0 ? [0.1, 0.18] : [0.13, 0.25];
}
export const isHard = (n) => n >= 10 && n % 5 === 0;
export const difficultyOf = (n) => (n <= 2 ? 'tutorial' : n <= 5 ? 'easy' : n >= 20 && n % 10 === 0 ? 'super' : isHard(n) ? 'hard' : n <= 20 ? 'normal' : n <= 50 ? 'expert' : n <= 100 ? 'master' : 'endless');

export const SCENARIOS = {
  cross: { name: 'Çapraz Sıkışıklık', cross: 1.6 },
  mouth: { name: 'Kapalı Tünel', garages: 1, mouth: 3 },
  giants: { name: 'Dev Otobüsler', outerBus: 1 },
  colors: { name: 'Renk Cümbüşü', colors: 2, count: 1 },
  tunnels: { name: 'Çifte Tünel', garages: 2 },
  core: { name: 'Kuşatılmış Merkez', center: 1.7, inward: 1 },
  coaches: { name: 'Otobüs Konvoyu', bus: 0.55, count: -4 },
  narrow: { name: 'Dar Koridor', narrow: 1 },
  chain: { name: 'Zincirleme Çıkış', chain: 1.8 },
};
const ROT = ['cross', 'mouth', 'giants', 'colors', 'core', 'tunnels', 'chain', 'coaches', 'narrow'];
export function scenarioFor(n) { if (n <= 5) return null; if (isHard(n)) return ['tunnels', 'core', 'mouth', 'giants', 'chain'][(n / 5) % 5]; return ROT[(n - 6 + Math.floor((n - 6) / 9) * 2) % 9]; }
/** Çok aşamalı özel bölümler: 20, 40, 60… */
export const stagesFor = (n) => (n >= 20 && n % 20 === 0 ? 2 : 1);

/** Seviye numarasına göre yerleşim ayarları. */
export function levelParams(n, stage = 0) {
  const hard = isHard(n), sc = scenarioFor(n), S = SCENARIOS[sc] || {}; const multi = stagesFor(n) > 1;
  let count = n === 1 ? 5 : n === 2 ? 8 : n <= 5 ? 10 + n : Math.round(lerp(16, 34, Math.pow((n - 6) / 44, 0.75))) + (hard ? 4 : 0) + (S.count || 0);
  if (multi) count = Math.round(count * 0.58);
  const colors = Math.min(9, n === 1 ? 3 : n === 2 ? 4 : n <= 5 ? 6 : 6 + Math.floor((n - 6) / 5) + (hard ? 1 : 0) + (S.colors || 0));
  const area = count * (S.bus || S.outerBus ? 9 : 7.7) * 1.18; let W = 2 * Math.round(Math.sqrt(area * 0.92) / 2); if (S.narrow) W -= count > 26 ? 2 : 4;
  W = Math.min(20, Math.max(n <= 2 ? 10 : 11, W)); const H = Math.min(24, Math.max(9, Math.ceil(area / W)));
  let garages = n === 3 ? 1 : n <= 5 ? 0 : Math.max(S.garages || 0, hard ? 2 : n >= 13 && n % 2 ? 1 : 0); if (hard && n >= 50 && !multi) garages = 3; if (multi) garages = 1 + (stage || n > 60 ? 1 : 0);
  const capBase = n <= 2 ? 176 : n <= 5 ? 132 : n <= 10 ? 126 : n <= 20 ? 120 : n <= 40 ? 108 : 96;
  return {
    n, W, H, count, colors, garages, garageCars: garages ? (multi ? 3 : Math.min(5, 3 + Math.floor(n / 25))) : 0,
    van: lerp(0.25, 0.38, n / 20), bus: S.bus || (n < 3 ? 0 : lerp(0.08, 0.2, n / 30)),
    cross: S.cross || 0.6, mouth: S.mouth || 1, outerBus: S.outerBus || 0, center: S.center || 1, inward: S.inward || 0, chain: (n <= 2 ? 0.3 : n <= 5 ? 0.6 : 1.2) * (S.chain || 1),
    cap: capBase, block: n <= 2 ? 8 : 4, blockMul: n <= 2 ? 3 : 2,
    // gizli (?) araçlar: 10. seviyeden itibaren zor bölümlerde, 16+ her üç bölümden birinde
    hidden: n >= 10 && hard ? Math.min(8, 3 + Math.floor(n / 20)) : n >= 16 && n % 3 === 1 ? 3 : 0,
    scenario: sc,
  };
}

// ------------------------------------------------------------------ 1) yerleşim
function pickLen(rng, p, k) { const bus = p.outerBus ? (k > 0.55 ? 0.6 : 0) : p.bus, van = p.outerBus ? (k > 0.55 ? 0.3 : 0.15) : p.van; const r = rng(); return r < bus ? 5 : r < bus + van ? 4 : 3; }
function layout(rng, p) {
  const { W, H } = p; const items = [], statics = [], garages = [], rev = [];                        // rev: ters çıkış sırası
  const okPlace = (b) => { const r = rectOf(b); if (!inside(r, W, H)) return false; for (const o of items) if (hit(r, rectOf(o))) return false; for (const q of statics) if (hit(r, q)) return false; const l = lane(b); for (const o of items) if (hit(l, rectOf(o))) return false; for (const q of statics) if (hit(l, q)) return false; return true; };
  for (let gi = 0; gi < p.garages; gi++) for (let t = 0; t < 80; t++) {
    const d = rng.pick(['L', 'R']), y = rng.int(Math.max(1, H - 1)), g = { x: d === 'L' ? W - GL : 0, y, d }, gr = garageRect(g);
    if (statics.some((q) => hit(q, gr)) || items.some((o) => hit(gr, rectOf(o)) || hit(lane(o), gr))) continue;
    const cars = Array.from({ length: p.garageCars }, () => { const l = rng() < 0.4 ? 4 : 3; return { l, d, len: l, dir: d, x: d === 'L' ? g.x - l : g.x + GL, y, g: gi }; });
    statics.push(gr); if (!cars.every(okPlace)) { statics.pop(); continue; }
    garages.push(g); items.push({ ...cars.reduce((a, b) => (b.l > a.l ? b : a)), ghost: true, deps: 0 }); rev.push({ garage: gi, cars }); break;
  }
  if (garages.length < p.garages) return null;
  const need = p.count - rev.reduce((a, r) => a + r.cars.length, 0);
  for (let k = 0; k < need; k++) {
    let best = null, bs = -1e9;
    for (let t = 0; t < 240; t++) {
      const l = pickLen(rng, p, k / need), d = rng.pick(['L', 'R', 'U', 'D']), hz = d === 'L' || d === 'R';
      const b = { l, d, len: l, dir: d, x: rng.int(W - (hz ? l : 2) + 1), y: rng.int(H - (hz ? 2 : l) + 1), deps: 0 }; if (!okPlace(b)) continue;
      const r = rectOf(b), grow = { x: r.x - 0.5, y: r.y - 0.5, w: r.w + 1, h: r.h + 1 }; let touch = 0, chain = 0, cross = 0;
      for (const o of items) {
        const q = rectOf(o); if (hit(grow, q)) { touch++; if ((o.dir === 'L' || o.dir === 'R') !== hz) cross++; }
        if (hit(lane(o), r)) chain += (o.deps === 0 ? 2.4 : o.deps < 4 ? 1 : 0.1) * (o.ghost ? p.mouth : 1);      // önü açık olanı kapatmak en değerlisi
      }
      const cx = Math.abs(r.x + r.w / 2 - W / 2) / W, cy = Math.abs(r.y + r.h / 2 - H / 2) / H;
      const out = p.inward && k > need * 0.4 ? (cx + cy) * 2 : 0;
      const sc = touch * 1.0 + Math.min(chain, 5) * p.chain + cross * p.cross - (cx + cy) * 5 * p.center + out + rng() * 1.5;
      if (sc > bs) { bs = sc; best = b; }
    }
    if (!best) return null;
    const r = rectOf(best); for (const o of items) if (hit(lane(o), r)) o.deps++;
    items.push(best); rev.push({ cars: [best] });
  }
  const order = []; for (const r of rev.slice().reverse()) if (r.garage === undefined) order.push(r.cars[0]);
  for (const r of rev) if (r.garage !== undefined) {           // tünel ağzını kapatan araçlar çıkınca başlayabilir
    let from = 0; order.forEach((b, i) => { if (r.cars.some((c) => hit(lane(c), rectOf(b)))) from = i + 1; });
    let at = Math.max(from, rng.int(Math.max(1, Math.floor(order.length * 0.4)))); for (const c of r.cars) { at = Math.min(order.length, at); order.splice(at, 0, c); at += 1 + rng.int(4); }
  }
  return { order, garages };
}
/** Geçerli bir çıkış sırasını rastgele yeniden kurar: sıra, yerleşimden tahmin edilemesin (kenardan içeri kuralı bozulur). */
function reorder(rng, stage) {
  const s = makeState(stage, { slotsOpen: 7 }), sim = new Sim(s), st = sim.root.st.slice(), gq = sim.root.gq.map((g) => g.slice()), out = []; let fresh = [];
  for (;;) {
    const mv = []; for (let i = 0; i < sim.n; i++) if (st[i] === 0 && sim.blk[i].every((o) => st[o] !== 0)) mv.push(i); if (!mv.length) break;
    const deep = mv.filter((m) => fresh.includes(m)); const i = deep.length && rng() < 0.55 ? rng.pick(deep) : rng.pick(mv);           // yeni açılanı tercih: derin zincirler çözümün parçası olur
    st[i] = 2; const g = s.buses[i].garage; if (g >= 0 && gq[g].length) st[gq[g].shift()] = 0; out.push(i);
    fresh = []; for (let k = 0; k < sim.n; k++) if (st[k] === 0 && !mv.includes(k) && sim.blk[k].every((o) => st[o] !== 0)) fresh.push(k);
  }
  return out.length === sim.n ? out : null;
}

// ------------------------------------------------------------------ 2) renkler ve yolcu akışı
function colorize(rng, stage, order, p) {
  const cols = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]).slice(0, p.colors); const used = {}; for (const c of cols) used[c] = []; const last = [];
  const C = (b) => { const r = rectOf({ x: b.x, y: b.y, len: b.l, dir: b.d }); return [r.x + r.w / 2, r.y + r.h / 2]; };
  for (const id of order) {
    const b = stage.buses[id], [x, y] = C(b); let best = cols[0], bs = -1e9;
    for (const c of cols) { let near = 99; for (const [u, v] of used[c]) near = Math.min(near, Math.hypot(u - x, v - y)); const sc = -used[c].length * 3 + Math.min(near, 9) * 0.35 - (last.includes(c) ? 5 : 0) + rng() * 2; if (sc > bs) { bs = sc; best = c; } }     // aynı renkler farklı bölgelere
    b.c = best; used[best].push([x, y]); last.push(best); if (last.length > Math.min(2, p.colors - 2)) last.shift();
  }
}
function buildFlow(rng, stage, order, p, spread) {
  const blocks = []; order.forEach((id, i) => { const b = stage.buses[id]; let n = seatsOf(b.l); while (n > 0) { const k = Math.min(n, p.block * (1 + rng.int(p.blockMul))); blocks.push({ c: b.c, n: k, key: i + rng() * spread }); n -= k; } });
  blocks.sort((a, b) => a.key - b.key); const runs = []; for (const b of blocks) { const l = runs[runs.length - 1]; if (l && l[0] === b.c) l[1] += b.n; else runs.push([b.c, b.n]); } return runs;
}
function board(rng, p) {
  const L = layout(rng, p); if (!L) return null;
  const free = rng.shuffle(L.order.filter((b) => b.g === undefined)), all = [...free, ...L.order.filter((b) => b.g !== undefined)];
  const R = all.map(rectOf).concat(L.garages.map(garageRect)); const x0 = Math.min(...R.map((r) => r.x)), y0 = Math.min(...R.map((r) => r.y)), w = Math.max(...R.map((r) => r.x + r.w)) - x0, h = Math.max(...R.map((r) => r.y + r.h)) - y0;
  for (const q of [...all, ...L.garages]) { q.x -= x0; q.y -= y0; }
  return { w, h, buses: all.map((b) => ({ c: 0, l: b.l, d: b.d, x: b.x, y: b.y, ...(b.g !== undefined ? { g: b.g } : {}) })), flow: [], ...(L.garages.length ? { garages: L.garages } : {}) };
}

// ------------------------------------------------------------------ 3) hedefe ayarlama
/** Bir tahtayı hedef kazanma aralığına ayarlar. Aralığa oturmazsa null. Son ölçüm bağımsız tohumla ve `runs` benzetimle yapılır. */
function tune(seed, p, want, { runs, quick = 60, steps = 16, nodes = 4000 }) {
  const rng = makeRng(seed); const base = board(rng, p); if (!base) return null; const order = reorder(rng, base); if (!order) return null;
  if (p.n > 5) { const sim = new Sim(makeState({ ...base, flow: [[0, 4]] }, SLOTS)); const open = sim.moves(sim.root).length; if (open < 3 || open > Math.max(6, base.buses.length * 0.42)) return null; }  // başta az sayıda açık araç
  colorize(rng, base, order, p);
  let lo = 0.4, hi = 12, sp = p.n <= 2 ? 1 : lerp(1.6, 4, p.n / 40); const mid = (want[0] + want[1]) / 2, pad = Math.min(0.02, (want[1] - want[0]) * 0.2);
  for (let i = 0; i < steps; i++) {
    const stage = { ...base, buses: base.buses.map((b) => ({ ...b })), cap: p.cap, flow: buildFlow(rng, base, order, p, sp) };
    const st = makeState(stage, SLOTS); let r = solve(st, { known: order }); if (!r.solved) r = solve(st, { maxNodes: nodes });
    if (!r.solved) { hi = sp; sp = (lo + hi) / 2 + (rng() - 0.5) * 0.4; continue; }                // çözülemedi YA DA süre doldu: kabul etme
    let w = playerWinRate(stage, SLOTS, rng, quick);
    if (w < want[0] - 0.06) { hi = sp; sp = (lo + hi) / 2; if (hi - lo < 0.15) { lo = Math.max(0.3, lo - 1); hi += 0.6; } continue; }
    if (w > want[1] + 0.06) { lo = sp; sp = (lo + hi) / 2; if (hi - lo < 0.15) { hi += 1.5; lo = Math.max(0.3, lo - 0.3); } continue; }
    w = playerWinRate(stage, SLOTS, makeRng(seed ^ 0x5bd1e995), runs); if (w < want[0] + (want[0] > 0.9 ? 0 : pad) || w > want[1] - (want[1] === 1 ? 0 : pad)) { sp += w > mid ? 0.25 : -0.25; continue; }
    // yapı şartı: zorluk dalgınlıktan değil park yeri baskısından gelsin; ama ileriyi düşünen oyuncu kazanabilsin
    if (p.n >= 6) { const pr = pressure(stage, SLOTS, r.order); if (pr.max < (p.n >= 10 ? 3 : 2) || pr.avg < (p.n >= 10 ? 0.9 : 0.6)) { sp += 0.2; continue; } if (playerWinRate(stage, SLOTS, makeRng(seed ^ 77), 40, 'expert') < 0.6) { sp -= 0.2; continue; } }
    stage.par = r.order; stage.ease = +w.toFixed(3); hide(rng, stage, p); if (p.scenario) stage.sc = p.scenario; return stage;
  }
  return null;
}
/** Zor bölümlerde önü kapalı araçların bir kısmının rengi gizlenir (önü açılınca görünür). */
function hide(rng, stage, p) { if (!p.hidden) return; const s = makeState(stage, SLOTS), sim = new Sim(s); const deep = rng.shuffle(stage.buses.map((b, i) => i).filter((i) => stage.buses[i].g === undefined && sim.blk[i].length > 0)); for (const i of deep.slice(0, p.hidden)) stage.buses[i].q = 1; }

/** Bölümün bütün aşamalarını üretir; bulunamazsa null. İki aşamalı bölümde aşama hedefleri çarpımı bölüm hedefini verir. */
export function makeLevel(n, { tries = 400, runs = 500, quick = 60, deadline = 0, salt = 0 } = {}) {
  const t = targetFor(n), k = stagesFor(n), want = k === 1 ? t : [Math.pow(t[0] * 1.06, 1 / k), Math.pow(t[1] * 0.94, 1 / k)]; const out = [];
  for (let s = 0; s < k; s++) {
    const p = levelParams(n, s); let st = null;
    for (let i = 0; i < tries && !st; i++) { if (deadline && Date.now() > deadline) return null; st = tune((n * 1000003 + s * 7919 + salt * 65537 + i * 104729) >>> 0, p, want, { runs, quick }); }
    if (!st) return null; out.push(st);
  }
  return out;
}

/** Doğrulanmış bir bölümün eşdeğeri: ayna + renk değişimi. Kurallar simetrik olduğundan çözüm ve zorluk birebir aynı kalır. */
export function transformStage(stage, rng) {
  const perm = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]), fx = rng() < 0.5; const D = { L: 'R', R: 'L', U: 'U', D: 'D' };
  const mir = (o, w) => (fx ? { ...o, x: stage.w - o.x - w, d: D[o.d] } : { ...o });
  return { ...stage, buses: stage.buses.map((b) => ({ ...mir(b, b.d === 'L' || b.d === 'R' ? b.l : 2), c: perm[b.c] })), flow: stage.flow.map(([c, k]) => [perm[c], k]), ...(stage.garages ? { garages: stage.garages.map((g) => mir(g, GL)) } : {}) };
}

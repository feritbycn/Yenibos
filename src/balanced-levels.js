// Deterministic candidate selection. Verify every level without any paid/advertising item.
import { genStage, levelParams, difficultyOf } from './levelgen.js';
import { makeState, clone, tap, settle, evaluate, movableBuses, freeSlotCount } from './engine.js';
import { replay } from './solver.js';
import { decorateStage } from './mechanics.js';
import { makeRng } from './rng.js';

export function heuristicWinRate(stage, opts, rng, runs = 12) {
  let wins = 0;
  for (let k = 0; k < runs; k++) {
    let s = makeState(stage, opts); settle(s);
    while (evaluate(s).status === 'playing') {
      let best = null, score = -Infinity;
      for (const b of movableBuses(s)) {
        if (b.vip) continue;
        const t = clone(s); if (!tap(t,b.id).ok) continue; settle(t);
        const gain = (t.qi - s.qi) * 4 + (t.buses[b.id].st === 'gone' ? 8 : 0) + freeSlotCount(t) * 2;
        const v = gain + (evaluate(t).status === 'lost' ? -10000 : 0) + rng();
        if (v > score) { best = t; score = v; }
      }
      if (!best) break;
      s = best;
    }
    if (evaluate(s).status === 'won') wins++;
  }
  return wins / runs;
}

export function balancedStage(n, si, p, attempts = 10) {
  let best = null;
  for (let k = 0; k < attempts; k++) {
    const seed = (n * 1000003 + si * 7919 + k * 104729) >>> 0;
    const st = genStage(seed, p);
    if (st.buses.length !== p.count) continue;
    st.slots = p.slots; decorateStage(st,n,si);
    const opts = { slotsOpen: p.slots };
    if (!replay(st, opts, st.par).ok) continue;
    const wr = heuristicWinRate(st, opts, makeRng(seed ^ 0x9e3779b1), 10);
    const err = Math.abs(wr - p.target);
    if (!best || err < best.err) best = {st, err, wr};
    if (err <= .08) break;
  }
  // Structural fallback: group width 1 always works with a valid exit order.
  // This fallback still requires the exact bus count, and is never an unsolvable paywall.
  if (!best) {
    for (let k = 0; k < 22 && !best; k++) {
      const seed = (n * 1000003 + si * 7919 + (k + attempts) * 104729) >>> 0;
      const st = genStage(seed, {...p, window: Math.min(p.slots, 2)});
      st.slots = p.slots; decorateStage(st,n,si);
      if (st.buses.length !== p.count || !replay(st, {slotsOpen:p.slots}, st.par).ok) continue;
      best = {st, wr: heuristicWinRate(st, {slotsOpen:p.slots}, makeRng(seed), 10)};
    }
  }
  if (!best) throw new Error('Dengeli aşama üretilemedi: ' + n + '/' + si);
  best.st.wr = best.wr;
  best.st.solution = best.st.par.slice(); // witness replayed with actual engine rules
  return best.st;
}

export function generateBalancedLevel(n, attempts = 10) {
  const { stages: ps, extra } = levelParams(n);
  return {n, difficulty: difficultyOf(n), special: extra.special, slotsBase: ps[0].slots,
    stages: ps.map((p,i)=>balancedStage(n,i,p,attempts))};
}

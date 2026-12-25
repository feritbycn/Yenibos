import data from './levels.json';
import { difficultyOf, transformStage, scenarioFor, stagesFor } from './levelgen.js';
import { makeRng } from './rng.js';

const norm = (e) => (e.stages ? e.stages : [e]);
const wrap = (n, stages) => ({ n, stages, slotsBase: 4, difficulty: difficultyOf(n), scenario: stages[0].sc || scenarioFor(n) });
export const PREBUILT_COUNT = data.length;

// ---- 120'den sonrası: aynı üretici ayrı iş parçacığında (worker) çalışır; oyun takılmaz. Üretilen bölüm hedef aralıkta VE motorda doğrulanmış olmadan gelmez.
const KEY = 'bpd.gen.v9'; let cache = null, worker = null; const asked = new Set();
function store() { if (cache) return cache; try { cache = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { cache = {}; } return cache; }
export function prefetchLevel(n) {
  if (n <= PREBUILT_COUNT || asked.has(n) || store()[n] || typeof Worker === 'undefined') return; asked.add(n);
  try {
    worker ||= new Worker('dist/levelworker.js'); worker.onerror = () => { worker = null; };
    worker.addEventListener('message', (e) => { if (e.data.n !== n || !e.data.stages) return; const c = store(); c[n] = e.data.stages; for (const k of Object.keys(c)) if (+k < n - 3) delete c[k]; try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* kota */ } });
    worker.postMessage({ n });
  } catch { worker = null; }
}
/** Üretim hazır değilse: hazır bölümlerden aynı türde (zor/çok aşamalı) olanın ayna + renk değişimli eşdeğeri. Zorluğu ve çözümü birebir korunur. */
export function fallbackStages(n) {
  const same = []; for (let k = 50; k <= PREBUILT_COUNT; k++) if (stagesFor(k) === stagesFor(n) && (k % 5 === 0) === (n % 5 === 0)) same.push(k);
  const rng = makeRng(n * 7919 + 11); return norm(data[same[rng.int(same.length)] - 1]).map((s) => transformStage(s, rng));
}
/** 1..120 hazır (doğrulanmış) bölümler; sonrası üretilen, o yoksa doğrulanmış eşdeğer. */
export function getLevel(n) { return wrap(n, n <= PREBUILT_COUNT ? norm(data[n - 1]) : store()[n] || fallbackStages(n)); }

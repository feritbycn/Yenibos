// 120+ bölümleri arka planda üretir. Sonuç gerçek motorda replay ile doğrulanmadan gönderilmez.
import { makeLevel, SLOTS } from './levelgen.js';
import { replay } from './solver.js';
self.onmessage = (e) => { const { n } = e.data; let st = null; for (let salt = 0; salt < 6 && !st; salt++) { const r = makeLevel(n, { runs: 400, tries: 60, salt }); if (r && r.every((s) => replay(s, SLOTS, s.par).ok)) st = r; } self.postMessage({ n, stages: st }); };

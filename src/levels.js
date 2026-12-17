import data from './levels.json' with { type: 'json' };
import { difficultyOf } from './levelgen.js';
import { generateBalancedLevel } from './balanced-levels.js';
export function getLevel(n) {
  const pre = data.find(l => l.n === n);
  if (pre) { const {moveLimit,timeLimit,...rest}=pre; void moveLimit;void timeLimit;return {...rest,difficulty:difficultyOf(n)}; }
  return generateBalancedLevel(n, 8);
}
export const PREBUILT_COUNT = data.length;

// Additional level balance/geometry tests, no ads or boosts.
import assert from 'node:assert/strict';
import {getLevel,PREBUILT_COUNT} from '../src/levels.js';
import {levelParams} from '../src/levelgen.js';
import {makeState,cellsOf} from '../src/engine.js';
import {replay} from '../src/solver.js';
import {UNLOCKS,VIP_CALL_PRICE,PRICES} from '../src/config.js';
import {heuristicWinRate} from '../src/balanced-levels.js';
import {makeRng} from '../src/rng.js';
assert.equal(PREBUILT_COUNT,100);
assert.equal(UNLOCKS.vipcall,5);
assert.equal(VIP_CALL_PRICE,100); assert.equal(PRICES.vip,100);
let stages=0;
function check(n) {
 const l=getLevel(n),p=levelParams(n);
 assert.equal(l.special,n>=5&&n%5===0);
 if(n>=4)assert.equal(l.stages.reduce((a,s)=>a+s.buses.length,0),p.extra.total);
 assert.equal(l.stages.length,p.stages.length);
 for(const [i,st] of l.stages.entries()){
   stages++;
   const state=makeState(st,{slotsOpen:st.slots??l.slotsBase});
   if(n>=4){
     assert.equal(state.win,p.stages[i].boardingWindow);
     assert.equal(state.slotOpen.filter(Boolean).length,p.stages[i].slots);
     assert.equal(state.buses.length,p.stages[i].count);
   }
   assert.ok(state.buses.length<=22);
   const occ=new Set();
   for(const b of state.buses)for(const [x,y] of cellsOf(b)){
     assert.ok(x>=0&&x<state.w&&y>=0&&y<state.h);
     const k=x+','+y;assert.ok(!occ.has(k));occ.add(k);
   }
   const result=replay(st,{slotsOpen:st.slots??l.slotsBase},st.solution??st.par);
   assert.ok(result.ok,`L${n}/${i} witness`);
   assert.ok(result.state.buses.every(b=>b.st==='gone'&&b.boarded===b.seats));
 }
}
for(let n=1;n<=100;n++)check(n);
for(const n of [101,105,110,130,500,100000])check(n);
console.log('PASS 106 levels / '+stages+' stages: count, bounds, collision, park, boarding, VIP unlock, solution without ads');
for(const n of [4,5,6,8,10,15,20,25,30,50,75,100]){
  const l=getLevel(n);
  let prob=1;
  for(const [i,s] of l.stages.entries())prob*=heuristicWinRate(s,{slotsOpen:s.slots??l.slotsBase},makeRng(1000000+n*100+i),60);
  console.log('L'+n+' independent heuristic estimate '+Math.round(100*prob)+'%');
}

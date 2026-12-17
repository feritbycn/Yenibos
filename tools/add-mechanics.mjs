import fs from 'node:fs';
import {decorateStage} from '../src/mechanics.js';
import {replay} from '../src/solver.js';
const file=new URL('../src/levels.json',import.meta.url);
const levels=JSON.parse(fs.readFileSync(file,'utf8'));
const counts={};
for(const lv of levels) for(const [i,s] of lv.stages.entries()) {
 if(s.mechanics)continue;
 decorateStage(s,lv.n,i);
 if(!replay(s,{slotsOpen:s.slots},s.par).ok)throw Error('Unsolvable '+lv.n+'/'+i);
 for(const m of s.mechanics||[])counts[m]=(counts[m]||0)+1;
}
fs.writeFileSync(file,JSON.stringify(levels));console.log(counts);

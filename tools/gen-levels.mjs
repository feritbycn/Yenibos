import fs from 'node:fs';

import {generateBalancedLevel} from '../src/balanced-levels.js';
import {replay} from '../src/solver.js';
const START=+(process.argv[2]||1),MAX=+(process.argv[3]||100);
const FILE=new URL('../src/levels.json',import.meta.url);
const tutorials=JSON.parse(fs.readFileSync(new URL('../src/tutorial-levels.json',import.meta.url),'utf8'));
const out=START>1?JSON.parse(fs.readFileSync(FILE,'utf8')).filter(l=>l.n<START):[];
for(let n=START;n<=MAX;n++){
  let lvl;
  if(n<=3){lvl=tutorials[n-1];for(const st of lvl.stages)if(!replay(st,{slotsOpen:st.slots},st.par).ok)throw Error('Tutorial');}
  else lvl=generateBalancedLevel(n,12);
  out.push(lvl);
  console.log(n,lvl.stages.map(s=>s.buses.length+'b/'+s.slots+'p/'+s.boardingWindow+'w/'+s.wr).join(' | '));
}
fs.writeFileSync(FILE,JSON.stringify(out));

// Deterministic mechanics: dependencies always point to a preceding bus in a verified solution.
import { makeState, blockers, pathCells } from './engine.js';
import { replay } from './solver.js';
export function decorateStage(st,n,si=0) {
  const order=st.par.filter(id=>!st.buses[id].v);
  const base=st.slots; const opts={slotsOpen:base};
  const original=makeState(st,opts);
  const chosen=new Set(), sources=new Set(); let active=[];
  const kinds=[['lockAfter',6],['mysteryAfter',10],['tunnelAfter',15],['keyAfter',25]];
  for (const [kind,level] of kinds) {
    if(n<level || order.length<4)continue;
    const options=[];
    for(let i=1;i<order.length;i++){
      const id=order[i],b=original.buses[id]; if(chosen.has(id)||sources.has(id))continue;
      const physical=blockers(original,b);
      for(let j=0;j<i;j++){
        const trigger=order[j]; if(chosen.has(trigger)||sources.has(trigger))continue;
        // Mystery is covered by a real obstructing bus; tunnels occupy reserved grid cells.
        if(kind==='mysteryAfter'&&!physical.includes(trigger))continue;
        if(kind==='tunnelAfter'&&j>i-1)continue;
        const score=(kind==='tunnelAfter' ? (pathCells(original,b).length===0?8:0) : kind==='mysteryAfter'?8:physical.includes(trigger)?0:3) + ((id*13+trigger*7+n*3+si*11)%19)/19;
        options.push({id,trigger,score});
      }
    }
    options.sort((a,b)=>b.score-a.score);
    // If every valid source is already used, allow shared sources to retain real mechanisms.
    if(!options.length && kind==='mysteryAfter') for(let i=1;i<order.length;i++) {
      const id=order[i];if(chosen.has(id))continue;
      for(const trigger of blockers(original,original.buses[id])) if(order.slice(0,i).includes(trigger))options.push({id,trigger,score:0});
    }
    for(const {id,trigger} of options){
      st.buses[id][kind]=trigger;
      if(replay(st,opts,st.par).ok){chosen.add(id);sources.add(trigger);active.push(kind);break;}
      delete st.buses[id][kind];
    }
  }
  if(n>=20) {
    const colors=[...new Set(order.map(id=>st.buses[id].c))];
    outer: for(let k=0;k<base;k++) for(let j=0;j<colors.length;j++) {
      st.slotColors=Array(base).fill(null);
      st.slotColors[(k+n+si)%base]=colors[(j+n+si)%colors.length];
      if(replay(st,opts,st.par).ok){active.push('colorSlot');break outer;}
      delete st.slotColors;
    }
  }
  st.mechanics=active.length?active:undefined;
  return st;
}

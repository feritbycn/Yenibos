import assert from 'node:assert/strict';
import {makeState,tap,settle,slotFor,isMystery,isFree,clone,occupancy,callBus,vipSend,colorShuffleMap,applyColorMap} from '../src/engine.js';
import {getLevel} from '../src/levels.js';
import {replay,solve} from '../src/solver.js';
import {sanitize,defaults} from '../src/save.js';
import {makeRng} from '../src/rng.js';

function stage(props={},triggerProps={},extra={}) {
 return {w:3,h:2,buses:[{x:0,y:0,l:2,d:'L',c:0,...triggerProps},{x:0,y:1,l:2,d:'R',c:1,...props}],queue:[0,0,0,0,1,1,1,1],par:[0,1],...extra};
}
for(const kind of ['lockAfter','keyAfter','mysteryAfter','tunnelAfter']){
 const s=makeState(stage({[kind]:0}),{slotsOpen:2});
 assert.equal(isFree(s,s.buses[1]),false);
 assert.equal(tap(s,1).ok,false);
 if(kind==='mysteryAfter')assert.ok(isMystery(s,s.buses[1]));
 if(kind==='tunnelAfter'){assert.equal(s.buses[1].st,'tunnel');assert.equal(occupancy(s).get('0,1'),1);}
 const backup=clone(s);
 assert.ok(tap(s,0).ok);settle(s);
 assert.equal(s.buses[1].st,'board');assert.ok(isFree(s,s.buses[1]));assert.ok(!isMystery(s,s.buses[1]));
 assert.ok(tap(s,1).ok);settle(s);assert.equal(s.qi,s.queue.length);
 assert.equal(tap(backup,1).ok,false);
 console.log('PASS '+kind+' blocked until correct trigger; undo snapshot restores lock');
}
{
 const s=makeState(stage({}, {},{slotColors:[1,null]}),{slotsOpen:2});
 assert.equal(slotFor(s,s.buses[0]),1);assert.equal(slotFor(s,s.buses[1]),0);
 const only=makeState(stage({}, {},{slotColors:[1]}),{slotsOpen:1});
 assert.equal(tap(only,0).reason,'noslot'); assert.equal(tap(only,1).ok,true);
 const shuffled=clone(s);applyColorMap(shuffled,colorShuffleMap(shuffled,makeRng(1)));
 assert.equal(slotFor(shuffled,shuffled.buses[1]),0);assert.equal(slotFor(shuffled,shuffled.buses[0]),1);
 console.log('PASS color-specific parking rejects incorrect colors; shuffle preserves restriction');
}
for(const fn of [callBus,vipSend]){
 const s=makeState(stage({tunnelAfter:0}),{slotsOpen:2});assert.ok(fn(s,0).ok);assert.equal(s.buses[1].st,'board');
}
console.log('PASS existing call/VIP boost releases tunnel trigger');
const legacy=defaults();legacy.temp={level:20,slots:[3,4],conv:1,vipCalls:2};legacy.perm.slots=2;
const migrated=sanitize(legacy);assert.deepEqual(migrated.temp.slots,[]);assert.equal(migrated.perm.slots,2);assert.equal(migrated.temp.conv,1);
migrated.temp.slots=[4];assert.deepEqual(sanitize(migrated).temp.slots,[4]);
console.log('PASS legacy temporary-slot reset; permanent and new non-ad slots preserved');
const intros={6:'lockAfter',10:'mysteryAfter',15:'tunnelAfter',20:'colorSlot',25:'keyAfter'};
for(const [n,k] of Object.entries(intros))assert.ok(getLevel(+n).stages.some(st=>st.mechanics?.includes(k)),k);
for(let n=1;n<=100;n++)for(const st of getLevel(n).stages){
 assert.ok(replay(st,{slotsOpen:st.slots},st.par).ok);
 const s=makeState(st,{slotsOpen:st.slots});assert.ok(solve(s).solved);
}
console.log('PASS mechanic introduction levels and all 100 built-in levels');

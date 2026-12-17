import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildMysteryCover,disposeMysteryCover} from '../src/mystery-cover.js';
import {GameScene} from '../src/scene.js';
const texture=new THREE.Texture();
for(const len of [1,2,3,4]){
 const dims={W:.76,Lz:len-.12,roofTop:.9};
 const c=buildMysteryCover(dims,texture),geo=c.children[0].geometry;
 assert.ok(geo.attributes.position.count>500);
 assert.ok(geo.attributes.color.count===geo.attributes.position.count);
 assert.ok(geo.attributes.normal.array.every(Number.isFinite));
 geo.computeBoundingBox();
 assert.ok(geo.boundingBox.max.x-geo.boundingBox.min.x<1);
 assert.ok(geo.boundingBox.max.z-geo.boundingBox.min.z<len+.08);
 assert.ok(geo.boundingBox.min.y>=0);
 disposeMysteryCover(c);
}
const scene=Object.create(GameScene.prototype);
scene.mysteryMarkTexture=()=>texture;
scene.busCenter=()=>({x:0,z:0});
scene.fx={ring(){}};
let step,done;
scene.tween=(dur,fn,end)=>{step=fn;done=end;assert.equal(dur,.74)};
const g=new THREE.Group(),body=new THREE.Mesh(),hidden=new THREE.Mesh();hidden.visible=false;g.add(body,hidden);
const vis={g,dims:{W:.76,Lz:1.88,roofTop:.85}};
scene.attachMysteryCover(vis);
assert.ok(vis.cover&&!body.visible&&!hidden.visible);
scene.revealMysteryCover(vis,{st:'board'});
assert.ok(vis.cover&&body.visible&&!hidden.visible);
step(.5);assert.ok(vis.cover.position.z>0&&vis.cover.scale.z<1);
step(1);done();assert.equal(vis.cover,null);assert.ok(body.visible&&!hidden.visible);
scene.attachMysteryCover(vis);scene.revealMysteryCover(vis,{st:'parked'});
assert.equal(vis.cover,null);assert.ok(body.visible&&!hidden.visible);
// Mid-reveal tap/reload cleanup does not restore the wrong parts or access a disposed object.
scene.attachMysteryCover(vis);scene.revealMysteryCover(vis,{st:'board'});scene.removeMysteryCover(vis);step(.7);done();
assert.equal(vis.cover,null);assert.ok(body.visible&&!hidden.visible);
console.log('PASS tarp mesh 1–4 cells; all real model parts hidden and restored, animated reveal, bypass and early cleanup');

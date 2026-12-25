// Kalabalık: tek InstancedMesh ile yüzlerce koşan yolcu. Bacak/zıplama hareketi köşe gölgelendiricisindedir.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function prep(g, shade, leg = 0) {
  g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); const n = g.attributes.position.count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(shade), 3));
  g.setAttribute('leg', new THREE.BufferAttribute(new Float32Array(n).fill(leg), 1)); return g;
}
function personGeo(low) {
  const a = low ? 9 : 13, b = low ? 6 : 9;
  const ps = [prep(new THREE.SphereGeometry(0.232, a, b).translate(0, 0.56, 0), 1), prep(new THREE.CapsuleGeometry(0.115, 0.1, 2, 7).translate(0, 0.28, 0), 0.92)];
  for (const s of [-1, 1]) {
    ps.push(prep(new THREE.CapsuleGeometry(0.045, 0.1, 1, 5).translate(s * 0.065, 0.09, 0), 0.72, s));
    ps.push(prep(new THREE.CapsuleGeometry(0.036, 0.09, 1, 4).rotateZ(s * 0.45).translate(s * 0.145, 0.27, 0), 0.8, -s * 0.8));
    ps.push(prep(new THREE.SphereGeometry(0.04, 6, 4).scale(1, 1.4, 0.6).translate(s * 0.082, 0.6, 0.205), 0.03));      // gözler
  }
  return mergeVertices(mergeGeometries(ps));      // ortak köşeler tek kez hesaplanır: aynı görüntü, çok daha az GPU işi
}

export class Crowd {
  constructor(scene, max, low = false) {
    this.max = max; this.n = 0;
    const geo = personGeo(low);
    this.ph = new THREE.InstancedBufferAttribute(new Float32Array(max), 1); this.mv = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    this.ph.setUsage(THREE.DynamicDrawUsage); this.mv.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPh', this.ph); geo.setAttribute('aMv', this.mv);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float leg; attribute float aPh; attribute float aMv;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          if (abs(leg) > 0.01) { float an = sin(aPh) * leg * 0.95 * aMv; float py = position.y < 0.18 ? 0.17 : 0.34; float yy = transformed.y - py; float zz = transformed.z;
            transformed.y = py + yy * cos(an) - zz * sin(an); transformed.z = yy * sin(an) + zz * cos(an); }
          transformed.y += abs(sin(aPh)) * 0.045 * aMv;`);
    };
    const m = this.mesh = new THREE.InstancedMesh(geo, mat, max);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.receiveShadow = false; scene.add(m);
  }
  begin() { this.n = 0; }
  /** yaw: bakış yönü (0 = kameraya/+Z), s: ölçek, sy: dikey esneme */
  add(x, y, z, yaw, s, rgb, phase, move, sy = 1) {
    const i = this.n; if (i >= this.max) return; this.n++;
    const a = this.mesh.instanceMatrix.array, o = i * 16, c = Math.cos(yaw) * s, q = Math.sin(yaw) * s;
    a[o] = c; a[o + 1] = 0; a[o + 2] = -q; a[o + 3] = 0; a[o + 4] = 0; a[o + 5] = s * sy; a[o + 6] = 0; a[o + 7] = 0; a[o + 8] = q; a[o + 9] = 0; a[o + 10] = c; a[o + 11] = 0; a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
    const k = this.mesh.instanceColor.array; k[i * 3] = rgb[0]; k[i * 3 + 1] = rgb[1]; k[i * 3 + 2] = rgb[2];
    this.ph.array[i] = phase; this.mv.array[i] = move;
  }
  end() { const m = this.mesh; m.count = this.n; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; this.ph.needsUpdate = true; this.mv.needsUpdate = true; }
}

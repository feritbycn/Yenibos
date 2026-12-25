// Prosedürel araç modelleri. Her araç 2-3 çizim çağrısıdır: boya (renkli) + detay (köşe renkli, birleştirilmiş) + ok.
// Yerel eksen: uzunluk Z, ön = -Z, yukarı = +Y. En 1 birim (2 ince hücre).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RIMS, VIP_SKINS, glowTexture } from './models.js';
import { drawEmblem } from './emblems.js';

export const CELL = 0.5;
export const vehLength = (len) => len * CELL - 0.07;
const W = 0.93;
const cache = new Map();
const cached = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };

const GLASS = 0x1b2338, TIRE = 0x1a1c24, LIGHT = 0xfff6cf, TAIL = 0xff3040, WHITE = 0xffffff, CHROME = 0xe9eef7;

/** Parça: geometri + konum + köşe rengi. */
function part(geo, x, y, z, hex, rot) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
  g.translate(x, y, z);
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
const rb = (w, h, l, r = 0.08, seg = 2) => new RoundedBoxGeometry(w, h, l, seg, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, l / 2 - 0.001));
const bx = (w, h, l) => new THREE.BoxGeometry(w, h, l);

const DIM = {
  3: { h: 0.4, top: 0.78 },
  4: { h: 0.8, top: 0.94 },
  5: { h: 0.98, top: 1.12 },
};
export const roofY = (len) => DIM[len].top;

/** Ön camı eğimli gövde (yan profil ekstrüzyonu). */
function profile(L, h, slope, nose, r = 0.1) {
  const s = new THREE.Shape(); const f = -L / 2, b = L / 2;      // x ekseni = z, y = yükseklik
  const pts = [[f, 0], [b, 0], [b, h], [f + slope, h], [f, nose]];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], c = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lc = Math.hypot(c[0] - p[0], c[1] - p[1]); const rr = Math.min(r, la / 2.2, lc / 2.2);
    const p1 = [p[0] + (a[0] - p[0]) / la * rr, p[1] + (a[1] - p[1]) / la * rr], p2 = [p[0] + (c[0] - p[0]) / lc * rr, p[1] + (c[1] - p[1]) / lc * rr];
    if (!i) s.moveTo(...p1); else s.lineTo(...p1); s.quadraticCurveTo(p[0], p[1], ...p2);
  }
  const bev = 0.06; const g = new THREE.ExtrudeGeometry(s, { depth: W - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.8, bevelOffset: -bev * 0.8, bevelSegments: 3, curveSegments: 4 });
  g.translate(0, 0, -(W - bev * 2) / 2); g.rotateY(-Math.PI / 2);     // (x→z, z→-x): uzunluk Z'ye, en X'e
  return g;
}

function paintGeo(len) {
  return cached('paint' + len, () => {
    const L = vehLength(len), y0 = 0.14; const ps = [];
    if (len === 3) {
      ps.push(part(rb(W, 0.36, L, 0.13, 3), 0, y0 + 0.18, 0, WHITE));
      ps.push(part(rb(W * 0.8, 0.1, L * 0.4, 0.05), 0, 0.75, L * 0.06, WHITE));               // tavan
      for (const x of [-1, 1]) for (const z of [-0.2, 0.33]) ps.push(part(bx(0.05, 0.26, 0.05), x * W * 0.37, 0.6, z * L * 0.9 * 0.75 + L * 0.02, WHITE)); // direkler
    } else {
      const d = DIM[len]; ps.push(part(profile(L, d.h, len === 4 ? 0.26 : 0.08, len === 4 ? 0.42 : 0.6, len === 4 ? 0.13 : 0.11), 0, y0, 0, WHITE));
      if (len === 5) ps.push(part(rb(0.46, 0.08, 0.5, 0.04), 0, y0 + d.h + 0.02, L * 0.27, WHITE));  // klima
    }
    return mergeVertices(mergeGeometries(ps));
  });
}

function detailGeo(len, style, rim) {
  return cached(`det${len}|${style}|${rim}`, () => {
    const L = vehLength(len), y0 = 0.14, d = DIM[len], ps = []; const hw = W / 2;
    const add = (g, x, y, z, c, r) => ps.push(part(g, x, y, z, c, r));
    const wheelZ = len === 3 ? [-0.28, 0.29] : len === 4 ? [-0.3, 0.3] : [-0.31, 0.3]; const R = len === 3 ? 0.165 : 0.185;
    const rc = (RIMS[rim] || RIMS.steel).color;
    for (const z of wheelZ) for (const x of [-1, 1]) {
      add(new THREE.CylinderGeometry(R, R, 0.16, 14), x * (hw - 0.055), R, z * L, TIRE, [0, 0, Math.PI / 2]);
      add(new THREE.CylinderGeometry(R * 0.55, R * 0.55, 0.17, 10), x * (hw - 0.05), R, z * L, rc, [0, 0, Math.PI / 2]);
    }
    const glass = style === 'luxury' ? 0x0d1020 : style === 'modern' ? 0x22365c : GLASS;
    if (len === 3) {
      add(rb(W * 0.77, 0.3, L * 0.56, 0.08, 2), 0, 0.6, L * 0.05, glass);
      for (const x of [-0.3, 0.3]) { add(rb(0.17, 0.09, 0.06, 0.03, 1), x, 0.34, -L / 2 + 0.01, LIGHT); add(rb(0.17, 0.08, 0.06, 0.03, 1), x, 0.36, L / 2 - 0.01, TAIL); }
      add(rb(W * 0.7, 0.07, 0.05, 0.02, 1), 0, 0.22, -L / 2, 0x3a4258);
      add(rb(W * 0.7, 0.07, 0.05, 0.02, 1), 0, 0.22, L / 2, 0x3a4258);
    } else {
      const wy = y0 + d.h * 0.63, wh = d.h * 0.34;
      if (len === 4) { const a = Math.atan2(0.26, d.h - 0.42); add(rb(W * 0.84, Math.hypot(0.26, d.h - 0.42) * 0.86, 0.03, 0.012, 1), 0, y0 + 0.42 + (d.h - 0.42) / 2, -L / 2 + 0.125, glass, [a, 0, 0]); }
      else add(rb(W * 0.86, d.h * 0.42, 0.04, 0.015, 1), 0, y0 + d.h * 0.62, -L / 2 + 0.012, glass, [0.1, 0, 0]);
      add(rb(W * 0.72, d.h * 0.3, 0.03, 0.012, 1), 0, y0 + d.h * 0.66, L / 2, glass);
      const n = len === 4 ? 3 : 4, a0 = -L / 2 + (len === 4 ? 0.36 : 0.2), a1 = L / 2 - 0.12, step = (a1 - a0) / n;
      for (let i = 0; i < n; i++) for (const x of [-1, 1]) add(rb(0.024, wh, step - (style === 'modern' || style === 'luxury' ? 0.015 : 0.07), 0.01, 1), x * hw, wy, a0 + step * (i + 0.5), glass);
      for (const x of [-0.32, 0.32]) { add(rb(0.15, 0.1, 0.05, 0.02, 1), x, y0 + 0.17, -L / 2 + 0.005, LIGHT); add(rb(0.1, 0.13, 0.05, 0.02, 1), x * 1.12, y0 + 0.2, L / 2, TAIL); }
      add(rb(W * 0.94, 0.09, 0.06, 0.03, 1), 0, y0 + 0.05, -L / 2, 0x3a4258); add(rb(W * 0.94, 0.09, 0.06, 0.03, 1), 0, y0 + 0.05, L / 2, 0x3a4258);
      for (const x of [-1, 1]) add(rb(0.05, 0.13, 0.08, 0.02, 1), x * (hw + 0.03), y0 + d.h * 0.7, -L / 2 + 0.06, 0x2a3044);   // ayna
    }
    // ---- stil farkları (mağaza)
    const top = len === 3 ? 0.8 : y0 + d.h; const band = (y, h, c) => { for (const x of [-1, 1]) add(bx(0.022, h, L * 0.9), x * hw, y, 0, c); };
    const stripe = (x, w, c) => add(bx(w, 0.014, L * (len === 3 ? 0.36 : 0.8)), x, top + 0.004, len === 3 ? L * 0.06 : 0.06, c);
    if (style === 'mini') band(0.3, 0.1, WHITE);
    if (style === 'school') { band(0.3, 0.04, TIRE); band(0.4, 0.04, TIRE); }
    if (style === 'coach') band(0.24, 0.13, CHROME);
    if (style === 'modern') { band(0.24, 0.04, 0x7df3ff); for (const x of [-0.41, 0.41]) stripe(x, 0.035, 0x7df3ff); }
    if (style === 'express') { stripe(0, W * 0.86, 0xf4f7fb); band(0.32, 0.05, WHITE); }
    if (style === 'tourist') { stripe(0, W * 0.8, 0x2c4a78); band(0.26, 0.05, 0xffd23f); }
    if (style === 'sport') { for (const x of [-0.11, 0.11]) { stripe(x, 0.13, WHITE); } add(bx(W * 0.9, 0.04, 0.14), 0, top + 0.13, L / 2 - 0.1, 0x20232c); for (const x of [-0.3, 0.3]) add(bx(0.04, 0.13, 0.08), x, top + 0.06, L / 2 - 0.1, 0x20232c); }
    if (style === 'luxury') { band(0.2, 0.035, CHROME); band(0.44, 0.025, CHROME); for (const x of [-0.42, 0.42]) stripe(x, 0.03, CHROME); }
    return mergeVertices(mergeGeometries(ps));
  });
}

function arrowGeo(len) {
  return cached('arrow' + len, () => {
    const mk = (g, y, c) => { const s = new THREE.Shape(); const hl = len === 3 ? 0.36 : 0.44, hw = 0.235 + g, sw = 0.085 + g;
      s.moveTo(0, hl + g * 1.5); s.lineTo(hw + g * 0.4, hl - 0.27 - g * 0.6); s.lineTo(sw, hl - 0.27 - g * 0.6); s.lineTo(sw, -hl - g); s.lineTo(-sw, -hl - g); s.lineTo(-sw, hl - 0.27 - g * 0.6); s.lineTo(-hw - g * 0.4, hl - 0.27 - g * 0.6); s.closePath();
      const q = new THREE.ExtrudeGeometry(s, { depth: 0.015, bevelEnabled: true, bevelSize: 0.016, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 2 }); return part(q, 0, y, len === 3 ? 0.04 : 0, c, [-Math.PI / 2, 0, 0]); };
    return mergeVertices(mergeGeometries([mk(0.035, 0, 0x26304f), mk(0, 0.022, WHITE)]));
  });
}
const vmat = () => cached('vmat', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.05 }));
const amat = () => cached('amat', () => new THREE.MeshBasicMaterial({ vertexColors: true }));
export function paintMat(hex, style) {
  const lux = style === 'luxury';
  return new THREE.MeshStandardMaterial({ color: hex, roughness: lux ? 0.18 : 0.34, metalness: lux ? 0.35 : 0.0, emissive: hex, emissiveIntensity: 0.12 });
}
function emblemMat(id) {
  return cached('emb' + id, () => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.scale(0.5, 0.5); drawEmblem(g, id, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }); });
}

/** @returns {THREE.Group} userData: { body, arrow, mat, len } */
export function buildVehicle({ len, hex, style = 'city', rim = 'steel', emblem = null, arrow = true }) {
  const g = new THREE.Group(); const rig = new THREE.Group(); g.add(rig);
  const mat = paintMat(hex, style);
  const body = new THREE.Mesh(paintGeo(len), mat); body.castShadow = true; rig.add(body);
  const det = new THREE.Mesh(detailGeo(len, style, rim), vmat()); det.castShadow = true; rig.add(det);
  let ar = null;
  if (arrow) { ar = new THREE.Mesh(arrowGeo(len), amat()); ar.position.y = roofY(len) + 0.03; rig.add(ar); }
  if (emblem && emblem !== 'none') { const e = new THREE.Mesh(cached('embg', () => new THREE.PlaneGeometry(0.4, 0.4).rotateX(-Math.PI / 2)), emblemMat(emblem)); e.position.set(0, (len === 3 ? 0.505 : roofY(len)) + 0.012, len === 3 ? -vehLength(3) * 0.35 : vehLength(len) / 2 - (len === 5 ? 0.18 : 0.26)); if (len === 5) e.scale.setScalar(0.75); rig.add(e); }
  g.userData = { rig, body, det, arrow: ar, mat, len, style };
  return g;
}
export function recolorVehicle(g, hex) { g.userData.mat.color.setHex(hex); g.userData.mat.emissive.setHex(hex); }

/** VIP süsü: tavanda taç + altın ışık (vipSkin görünümüyle). */
export function addVip(g, skin = 'gold') {
  const s = VIP_SKINS[skin] || VIP_SKINS.gold; const len = g.userData.len; const grp = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: s.body, metalness: 0.85, roughness: 0.2, emissive: s.glow, emissiveIntensity: 0.35 });
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.14, 18, 1, true), m); m.side = THREE.DoubleSide; grp.add(ring);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; const c = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.2, 8), m); c.position.set(Math.cos(a) * 0.22, 0.14, Math.sin(a) * 0.22); grp.add(c); const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: s.trim })); b.position.set(Math.cos(a) * 0.22, 0.26, Math.sin(a) * 0.22); grp.add(b); }
  // altın yan bant + alt ışık: VIP araç kalabalıkta hemen ayırt edilir
  const L = vehLength(len), band = new THREE.MeshStandardMaterial({ color: s.body, metalness: 0.6, roughness: 0.25, emissive: s.glow, emissiveIntensity: 0.4 }); for (const x of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, L * 0.94), band); b.position.set(x * 0.47, 0.27, 0); g.userData.rig.add(b); }
  const under = new THREE.Mesh(new THREE.PlaneGeometry(1.9, L + 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTexture(), color: s.glow, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })); under.position.y = 0.06; g.userData.rig.add(under);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: s.glow, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending })); halo.scale.set(1.5, 1.5, 1); grp.add(halo);
  grp.position.y = roofY(len) + 0.1; g.userData.rig.add(grp); g.userData.crown = grp; return grp;
}

/** Tünel: ağzı -Z yönünde (aracın çıktığı yön). Boy = 2 birim. */
export function buildTunnel() {
  const g = new THREE.Group(); const L = 1.96, R = 0.58, H = 0.55;
  const arch = (r, d, t) => { const s = new THREE.Shape(); s.moveTo(-r, 0); s.lineTo(-r, H); s.absarc(0, H, r, Math.PI, 0, true); s.lineTo(r, 0); s.lineTo(r - t, 0); s.lineTo(r - t, H); s.absarc(0, H, r - t, 0, Math.PI, false); s.lineTo(-r + t, 0); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 16 }); };
  const shell = new THREE.Mesh(cached('tshell', () => arch(R, L - 0.2, 0.07).translate(0, 0, -L / 2 + 0.15)), cached('tmat', () => new THREE.MeshStandardMaterial({ color: 0x5b63c9, roughness: 0.4, side: THREE.DoubleSide }))); shell.castShadow = true; g.add(shell);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, H + R).translate(0, (H + R) / 2 - 0.05, L / 2 - 0.12), new THREE.MeshStandardMaterial({ color: 0x343a80, side: THREE.DoubleSide })); back.scale.set(0.92, 0.92, 1); g.add(back);
  const rimM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 0.12 });
  const rim = new THREE.Mesh(cached('trim', () => arch(R + 0.06, 0.13, 0.15).translate(0, 0, -L / 2)), rimM); rim.castShadow = true; g.add(rim);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(R * 1.9, L).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1d2350 })); floor.position.y = 0.03; g.add(floor);
  g.userData = { rimM, height: H + R }; return g;
}

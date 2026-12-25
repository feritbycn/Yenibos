// 3D sahne: dönen yolcu bandı, park yerleri, araç tahtası, animasyonlar, emoji balonları ve dokunma.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { hexFor, glowTexture } from './models.js';
import { buildVehicle, recolorVehicle, addVip, buildTunnel, vehLength, roofY, CELL } from './vehicles.js';
import { Crowd } from './crowd.js';
import * as E from './engine.js';
import { FX } from './fx.js';
import { SLOTS_TOTAL, RING_LANES } from './config.js';

// ---- Yerleşim (dünya birimi; araç eni = 1) ----
const HALF_W = 5.95;                                         // ekranda görünen yarı genişlik
const SLOT_SP = 1.62, SLOT_Z = -2.86, SLOT_YAW = 0.7, SLOT_SCALE = 0.94;
const ROAD_Z = -0.45, BOARD_Z0 = 0.85;
const LANE_W = 0.455, BAND = RING_LANES * LANE_W, HALF_BAND = BAND / 2 + 0.17;
const RING_B = -6.35, RING_T = -10.75;                        // bandın alt/üst orta çizgisi
const ISLAND = { x: 0, z: (RING_B + RING_T) / 2 - 0.14 }, ISLAND_R = 0.86;
const GATE = 1.12;                                            // kapının yarı genişliği
const BELT_V = 2.7;                                           // bant hızı (birim/sn, x1)
const slotX = (i) => (i - (SLOTS_TOTAL - 1) / 2) * SLOT_SP;
const YAW = { U: 0, D: Math.PI, L: Math.PI / 2, R: -Math.PI / 2 };
const C_GROUND = 0xaab6dc, C_STRIP = 0x59658f, C_BELT = 0x4a5480, C_RAIL = 0xc9d2f7;
const ease = { out: (k) => 1 - Math.pow(1 - k, 3), inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2), back: (k) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); } };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
const V2 = (x, z) => new THREE.Vector2(x, z);

/** Köşeleri yuvarlatılmış yol. */
function roundedPath(pts, radius, closed = false, seg = 12) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) { out.push(pts[i].clone()); continue; }
    const A = pts[(i + n - 1) % n], P = pts[i], B = pts[(i + 1) % n]; const d1 = A.clone().sub(P), d2 = B.clone().sub(P); const l1 = d1.length(), l2 = d2.length();
    if (l1 < 1e-4 || l2 < 1e-4) { out.push(P.clone()); continue; }
    d1.normalize(); d2.normalize(); const r = Math.min(radius, l1 * 0.5, l2 * 0.5); const T1 = P.clone().addScaledVector(d1, r), T2 = P.clone().addScaledVector(d2, r);
    for (let k = 0; k <= seg; k++) { const t = k / seg, a = 1 - t; out.push(V2(a * a * T1.x + 2 * a * t * P.x + t * t * T2.x, a * a * T1.y + 2 * a * t * P.y + t * t * T2.y)); }
  }
  return out;
}
/** Eşit aralıklı örneklenmiş eğri: konum + dışa bakan normal + yön. */
class Track {
  constructor(poly, closed, step = 0.06) {
    const P = closed ? [...poly, poly[0]] : poly; const L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + P[i].distanceTo(P[i - 1]));
    this.len = L[L.length - 1]; this.closed = closed; const n = this.n = Math.ceil(this.len / step); this.step = this.len / n;
    this.x = new Float32Array(n + 1); this.z = new Float32Array(n + 1); this.tx = new Float32Array(n + 1); this.tz = new Float32Array(n + 1);
    let j = 1; for (let i = 0; i <= n; i++) { const s = i * this.step; while (j < L.length - 1 && L[j] < s) j++; const t = (s - L[j - 1]) / Math.max(1e-6, L[j] - L[j - 1]); this.x[i] = P[j - 1].x + (P[j].x - P[j - 1].x) * t; this.z[i] = P[j - 1].y + (P[j].y - P[j - 1].y) * t; }
    for (let i = 0; i <= n; i++) { let a = i - 2, b = i + 2; if (closed) { a = (a + n) % n; b %= n; } else { a = Math.max(0, a); b = Math.min(n, b); } const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], l = Math.hypot(dx, dz) || 1; this.tx[i] = dx / l; this.tz[i] = dz / l; }
  }
  /** s konumunda, sağa (off>0 → yönün solu/dış taraf) kaydırılmış nokta */
  at(s, off, out) {
    if (this.closed) s = ((s % this.len) + this.len) % this.len; const f = clamp(s / this.step, 0, this.n - 1e-3); const i = f | 0, t = f - i;
    const tx = this.tx[i] + (this.tx[i + 1] - this.tx[i]) * t, tz = this.tz[i] + (this.tz[i + 1] - this.tz[i]) * t;
    out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * t - tz * off; out.z = this.z[i] + (this.z[i + 1] - this.z[i]) * t + tx * off; out.tx = tx; out.tz = tz; return out;
  }
  dist(x, z) { let m = 1e9; for (let i = 0; i <= this.n; i += 2) m = Math.min(m, Math.hypot(this.x[i] - x, this.z[i] - z)); return m; }
  nearest(x, z) { let m = 1e9, b = 0; for (let i = 0; i <= this.n; i++) { const d = Math.hypot(this.x[i] - x, this.z[i] - z); if (d < m) { m = d; b = i; } } return b * this.step; }
}
function polyLen(poly) { const L = [0]; for (let i = 1; i < poly.length; i++) L.push(L[i - 1] + poly[i].distanceTo(poly[i - 1])); return L; }
function samplePath(poly, L, s) { s = clamp(s, 0, L[L.length - 1]); let i = 1; while (i < L.length - 1 && L[i] < s) i++; const t = (s - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]); const a = poly[i - 1], b = poly[i]; return { x: a.x + (b.x - a.x) * t, z: a.y + (b.y - a.y) * t, dx: b.x - a.x, dz: b.y - a.y }; }
/** Düz zeminler için hafif malzeme: ortam ışığı sabit olduğundan emissive ile verilir. Görünüm aynı, piksel başına maliyet çok daha düşük. */
const FLAT_ENV = [0.735, 0.73, 0.705];
function flatMat({ color = 0xffffff, map = null }) { const m = new THREE.MeshLambertMaterial({ color, map, emissive: color }); m.emissive.r *= FLAT_ENV[0]; m.emissive.g *= FLAT_ENV[1]; m.emissive.b *= FLAT_ENV[2]; if (map) m.emissiveMap = map; return m; }
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

export class GameScene {
  constructor(container, opts = {}) {
    this.container = container; this.quality = opts.quality || 'high';
    this.cos = { style: 'city', rim: 'steel', trail: 'dust', palette: 'vivid', vipSkin: 'gold', emblem: 'none' };
    this.hexOf = hexFor('vivid'); this.state = null; this.speed = 1; this.time = 0;
    this.tweens = []; this.vis = new Map(); this.glows = new Map(); this.badges = new Map(); this.emotes = new Map(); this.flyers = []; this.slotMeshes = []; this.party = [];
    this.idleFired = true; this.alertSlot = -1; this.alertEnabled = false; this.trauma = 0; this.combo = 0; this.comboT = 0;
    this.sfx = () => {}; this.tapFilter = null;
    this.phase = 0; this.fed = { L: 0, R: 0 }; this.offX = new Float32Array(E.RING_MAX); this.offZ = new Float32Array(E.RING_MAX); this.wave = 0;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: this.quality !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserve });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = this.quality !== 'low'; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true;
    container.appendChild(r.domElement); r.domElement.style.touchAction = 'none';
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(C_GROUND);
    this.camera = new THREE.PerspectiveCamera(17, 1, 5, 200); this.camBase = new THREE.Vector3();
    this.scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.42;
    this.setupLights(); this.buildTracks(); this.buildStatic(); this.buildSlots();
    this.crowd = new Crowd(this.scene, 640, this.quality === 'low');
    this.boardGroup = new THREE.Group(); this.busGroup = new THREE.Group(); this.scene.add(this.boardGroup, this.busGroup);
    this.fx = new FX(this.scene, this.quality);
    this.labelLayer = document.createElement('div'); this.labelLayer.className = 'label-layer'; container.appendChild(this.labelLayer);
    this.vipLocked = true; this.padInfo = { level: 6, count: 0 }; this.refreshPad(); this.raycaster = new THREE.Raycaster(); this.bindInput();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(container); this.resize();
  }
  setQuality(q) { this.quality = q; this.renderer.shadowMap.enabled = q !== 'low'; this.dirLight.castShadow = q !== 'low'; this.shadowSig = NaN; this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); this.resize(); }
  setCosmetics(c) { Object.assign(this.cos, c); this.hexOf = hexFor(this.cos.palette); this.rgb = []; const k = new THREE.Color(); for (let i = 0; i < 9; i++) { k.setHex(this.hexOf(i)); this.rgb.push([k.r, k.g, k.b]); } }
  setSpeed(v) { this.speed = v; }

  setupLights() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x7f8bc4, 0.8));
    const d = this.dirLight = new THREE.DirectionalLight(0xfff4e2, 1.75); d.position.set(-5, 15, 6); d.target.position.set(0, 0, 1); d.castShadow = this.quality !== 'low';
    d.shadow.mapSize.setScalar(this.quality === 'high' ? 2048 : 1024); const c = d.shadow.camera; c.left = -8; c.right = 8; c.top = 15; c.bottom = -14; c.near = 1; c.far = 40; d.shadow.bias = -0.0005; d.shadow.normalBias = 0.03; d.shadow.radius = 3; this.scene.add(d, d.target);
  }

  // ------------------------------------------------------------------ bant ve kuyruk yolları
  buildTracks() {
    // alt ortadan başlar, sola gider, sol kenardan yukarı, üstten sağa, sağdan aşağı döner
    const pts = roundedPath([V2(-3.55, RING_B), V2(-2.35, RING_T), V2(2.35, RING_T), V2(3.55, RING_B)], 1.6, true);
    // başlangıcı (0, RING_B) noktasına kaydır
    let k = 0; for (let i = 0; i < pts.length; i++) if (pts[i].y > RING_B - 0.02 && pts[i].x < 0 && (pts[(i + 1) % pts.length].x < pts[i].x)) { k = i; break; }
    this.ring = new Track([V2(0, RING_B), ...pts.slice(k), ...pts.slice(0, k)], true);
    this.setCapacity(E.RING_MAX, RING_LANES);
    const jl = V2(-2.95, -8.7), jr = V2(2.95, -8.7);
    this.feed = {
      L: new Track(roundedPath([V2(-9.6, -19), V2(-5.6, -11.1), jl.clone().add(V2(-1.25, -0.42)), jl], 2.4), false),
      R: new Track(roundedPath([V2(9.6, -19), V2(5.6, -11.1), jr.clone().add(V2(1.25, -0.42)), jr], 2.4), false),
    };
    this.join = { L: this.ring.nearest(jl.x, jl.y), R: this.ring.nearest(jr.x, jr.y) };
    this.front = {}; for (const s of ['L', 'R']) this.front[s] = this.feed[s].len - HALF_BAND - 0.3;     // kuyruğun ön sırası
  }
  /** Bandı bölümün kapasitesine göre kurar: sıra/şerit sayısı motorla aynıdır, az yolcuda yolcular irileşir. */
  setCapacity(cap, lanes) { this.cap = cap; this.lanes = lanes; this.laneW = BAND / lanes; this.pitch = this.ring.len / Math.ceil(cap / lanes); this.pScale = lanes === 4 ? 1 : 1.22; }
  ribbon(tr, half, y, mat, uvLen = 1) {
    const n = tr.n, pos = [], uv = [], idx = [], p = {};
    for (let i = 0; i <= n; i++) { const s = i * tr.step; tr.at(i === n ? s - 1e-4 : s, half, p); pos.push(p.x, y, p.z); tr.at(i === n ? s - 1e-4 : s, -half, p); pos.push(p.x, y, p.z); const v = s / tr.len * Math.round(tr.len / uvLen); uv.push(0, v, 1, v); if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.material.side = THREE.DoubleSide; m.receiveShadow = true; this.scene.add(m); return m;
  }
  rail(points, mat, r = 0.13) {
    if (points.length < 3) return; const pts = points.filter((_, i) => i % 3 === 0 || i === points.length - 1).map((p) => new THREE.Vector3(p.x, 0.26, p.z));
    const c = new THREE.CatmullRomCurve3(pts); const m = new THREE.Mesh(new THREE.TubeGeometry(c, pts.length * 2, r, 10, false), mat); m.scale.y = 1; m.castShadow = true; this.scene.add(m);
    const wall = []; const idx = []; pts.forEach((p, i) => { wall.push(p.x, 0, p.z, p.x, 0.26, p.z); if (i) { const a = i * 2; idx.push(a - 2, a - 1, a, a - 1, a + 1, a); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3)); g.setIndex(idx); g.computeVertexNormals(); this.scene.add(new THREE.Mesh(g, this.wallMat));
    for (const p of [pts[0], pts[pts.length - 1]]) { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), mat); s.position.copy(p); this.scene.add(s); }
  }
  buildStatic() {
    const s = this.scene;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), flatMat({ color: 0x8f9cca })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; s.add(ground);
    // üst bölge (durak) biraz koyu: üstten geçişli
    const upper = new THREE.Mesh(new THREE.PlaneGeometry(40, 20), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTex(8, 256, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, 'rgba(58,66,120,.75)'); q.addColorStop(1, 'rgba(84,96,150,.32)'); g.fillStyle = q; g.fillRect(0, 0, w, h); }) })); upper.rotation.x = -Math.PI / 2; upper.position.set(0, 0.005, -14.55); s.add(upper);
    // park şeridi
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(40, 3.2), flatMat({ color: C_STRIP })); strip.rotation.x = -Math.PI / 2; strip.position.set(0, 0.012, SLOT_Z); strip.receiveShadow = true; s.add(strip);
    const curbM = new THREE.MeshStandardMaterial({ color: C_RAIL, roughness: 0.45, emissive: 0x8fa0ff, emissiveIntensity: 0.12 });
    const led = new THREE.MeshBasicMaterial({ color: 0x79e7ff }); this.led = led;
    for (const [z, o] of [[SLOT_Z - 1.67, 1], [SLOT_Z + 1.67, -1]]) { const c = new THREE.Mesh(new THREE.BoxGeometry(40, 0.12, 0.16), curbM); c.position.set(0, 0.06, z); c.receiveShadow = true; s.add(c); const l = new THREE.Mesh(new THREE.BoxGeometry(40, 0.03, 0.035), led); l.position.set(0, 0.1, z + o * 0.1); s.add(l); }
    // bant zemini (akan oklar) ve kuyruklar
    const chev = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#4a5480'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(150,170,235,.38)'; g.lineWidth = 13; g.lineJoin = 'round'; g.beginPath(); g.moveTo(40, 92); g.lineTo(w / 2, 34); g.lineTo(w - 40, 92); g.stroke(); });
    chev.wrapS = chev.wrapT = THREE.RepeatWrapping; this.chev = chev;
    const feedM = flatMat({ color: C_BELT });
    this.ribbon(this.feed.L, HALF_BAND, 0.018, feedM); this.ribbon(this.feed.R, HALF_BAND, 0.018, feedM);
    this.ribbon(this.ring, HALF_BAND, 0.024, flatMat({ map: chev }), 0.9);
    // kapı: aydınlık çıkış yolu
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(GATE * 2, 1.1), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTex(128, 64, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, 'rgba(125,243,255,.0)'); q.addColorStop(1, 'rgba(125,243,255,.75)'); g.fillStyle = q; g.fillRect(0, 0, w, h); }) })); gate.rotation.x = -Math.PI / 2; gate.position.set(0, 0.03, RING_B + HALF_BAND + 0.1); s.add(gate); this.gateMesh = gate;
    // korkuluklar
    const railM = new THREE.MeshStandardMaterial({ color: C_RAIL, roughness: 0.28, metalness: 0.05 }); this.wallMat = new THREE.MeshStandardMaterial({ color: 0x8c98cf, roughness: 0.6, side: THREE.DoubleSide });
    const runs = (tr, off, cut) => { const out = []; let cur = []; const p = {}; for (let i = 0; i <= tr.n; i++) { tr.at(i === tr.n ? i * tr.step - 1e-4 : i * tr.step, off, p); if (cut(p.x, p.z, i * tr.step)) { if (cur.length) out.push(cur); cur = []; } else cur.push({ x: p.x, z: p.z }); } if (cur.length) out.push(cur); return out; };
    const HR = HALF_BAND + 0.1; const nearFeed = (x, z) => this.feed.L.dist(x, z) < HR || this.feed.R.dist(x, z) < HR;
    for (const sg of [1, -1]) {
      const outer = Math.hypot(this.ring.at(0, HR, {}).x, this.ring.at(0, HR, {}).z - RING_B) && this.ring.at(0, sg * HR, {}).z > RING_B;
      for (const q of runs(this.ring, sg * HR, (x, z, d) => outer && (Math.min(d, this.ring.len - d) < GATE || nearFeed(x, z)))) this.rail(outer ? q : [...q, q[0]], railM);
      for (const f of ['L', 'R']) for (const q of runs(this.feed[f], sg * HR, (x, z) => this.ring.dist(x, z) < HR)) this.rail(q, railM);
    }
    // ada: VIP pisti (her bölümde görünür)
    const pad = this.padGroup = new THREE.Group(); pad.position.set(ISLAND.x, 0, ISLAND.z); s.add(pad);
    this.padBase = new THREE.Mesh(new THREE.CylinderGeometry(ISLAND_R, ISLAND_R + 0.06, 0.07, 48), new THREE.MeshStandardMaterial({ color: 0x4b3a86, roughness: 0.5 })); this.padBase.position.y = 0.035; this.padBase.receiveShadow = true; pad.add(this.padBase);
    this.padRing = new THREE.Mesh(new THREE.TorusGeometry(ISLAND_R, 0.065, 12, 56).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffc93c, roughness: 0.25, metalness: 0.35, emissive: 0xffa800, emissiveIntensity: 0.4 })); this.padRing.position.y = 0.08; pad.add(this.padRing);
    this.padDash = new THREE.Mesh(new THREE.CircleGeometry(ISLAND_R * 0.9, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTex(256, 256, (g, w) => { g.strokeStyle = '#ffd95e'; g.lineWidth = 9; g.setLineDash([26, 20]); g.beginPath(); g.arc(w / 2, w / 2, 112, 0, 7); g.stroke(); }) })); this.padDash.position.y = 0.075; pad.add(this.padDash);
    this.padGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffc23a, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending })); this.padGlow.position.y = 0.09; pad.add(this.padGlow);
  }
  /** Kilitliyken soluk + kilit + "Seviye N'da açılır"; açıkken parlak altın, taç, VIP yazısı ve hak sayısı. */
  setVipPad({ locked, level = 6, count = 0 }) { this.vipLocked = locked; this.padInfo = { level, count }; this.refreshPad(); }
  refreshPad() {
    const L = this.vipLocked, busy = this.state?.vipSlot !== null && this.state?.vipSlot !== undefined; this.padRing.material.color.setHex(L ? 0xb9a262 : 0xffc93c); this.padBase.material.color.setHex(L ? 0x5a5f86 : 0x4b3a86); this.padGlow.visible = !L; this.padDash.material.opacity = L ? 0.4 : 1;
    if (!this.labelLayer) return; const el = this.padEl ||= this.labelLayer.appendChild(Object.assign(document.createElement('div'), { className: 'vip-pad' })); const i = this.padInfo || {};
    const h = L ? `<div class="vp locked"><i>🔒</i><b>VIP</b><small>Seviye ${i.level}'da açılır</small></div>` : `<div class="vp"><i>👑</i><b>VIP</b><em class="${i.count ? '' : 'zero'}">${i.count || '+'}</em></div>`; if (el._h !== h) { el._h = h; el.innerHTML = h; } el.hidden = busy;
  }

  // ------------------------------------------------------------------ park yerleri
  slotTexture(kind) {
    return canvasTex(128, 300, (g, w, h) => {
      const rr = (p) => { g.beginPath(); g.roundRect(p, p, w - p * 2, h - p * 2, 24); };
      rr(6); g.fillStyle = kind === 'locked' ? 'rgba(90,214,150,.34)' : 'rgba(38,46,86,.55)'; g.fill();
      g.lineWidth = 6; g.strokeStyle = kind === 'locked' ? 'rgba(170,255,205,.75)' : kind === 'temp' ? '#7dffb0' : 'rgba(205,216,255,.75)'; g.stroke();
      if (kind === 'locked') { g.translate(w / 2, h / 2); g.rotate(-SLOT_YAW); g.fillStyle = '#8dff5c'; g.shadowColor = 'rgba(0,60,20,.55)'; g.shadowOffsetY = 4; g.beginPath(); g.roundRect(-30, -9, 60, 18, 7); g.roundRect(-9, -30, 18, 60, 7); g.fill(); }
    });
  }
  buildSlots() {
    this.slotTex = { open: this.slotTexture('open'), locked: this.slotTexture('locked'), temp: this.slotTexture('temp') };
    for (let i = 0; i < SLOTS_TOTAL; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 2.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.slotTex.open, transparent: true, depthWrite: false })); m.rotation.y = SLOT_YAW; m.position.set(slotX(i), 0.03, SLOT_Z); m.renderOrder = 1; this.scene.add(m); this.slotMeshes.push(m);
    }
    this.alertGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xff2a3c, transparent: true, opacity: 0, depthWrite: false })); this.alertGlow.rotation.y = SLOT_YAW; this.alertGlow.position.set(0, 0.04, SLOT_Z); this.alertGlow.renderOrder = 2; this.alertGlow.visible = false; this.scene.add(this.alertGlow);
  }
  refreshSlots(state, temp = []) { for (let i = 0; i < SLOTS_TOTAL; i++) { const m = this.slotMeshes[i].material; m.map = state.slotOpen[i] ? (temp.includes(i) ? this.slotTex.temp : this.slotTex.open) : this.slotTex.locked; m.needsUpdate = true; } }
  updateAlert(dt) {
    const s = this.state; let idx = -1;
    if (this.alertEnabled && s.buses.some((b) => b.st === 'board')) { const free = []; for (let i = 0; i < SLOTS_TOTAL; i++) if (s.slotOpen[i] && s.slots[i] === null) free.push(i); if (free.length === 1) idx = free[0]; }
    if (idx !== this.alertSlot) { if (this.alertSlot >= 0) this.slotMeshes[this.alertSlot].material.color.setRGB(1, 1, 1); this.alertSlot = idx; const el = document.getElementById('lastSlot'); if (el) el.hidden = idx < 0; if (idx >= 0) this.sfx('alarm'); this.alertGlow.visible = idx >= 0; }
    if (idx >= 0) { const p = 0.5 + 0.5 * Math.sin(this.time * 6); this.slotMeshes[idx].material.color.setRGB(1, 0.35 + 0.4 * (1 - p), 0.4 + 0.4 * (1 - p)); this.alertGlow.position.x = slotX(idx); this.alertGlow.material.opacity = 0.2 + 0.5 * p; }
    void dt;
  }

  // ------------------------------------------------------------------ kamera
  resize() {
    const w = this.vw = this.container.clientWidth || 360, h = this.vh = this.container.clientHeight || 640; const dpr = Math.min(window.devicePixelRatio || 1, this.quality === 'high' ? 2 : this.quality === 'medium' ? 1.5 : 1);
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false); this.renderer.domElement.style.width = w + 'px'; this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h; this.fitCamera(); this.fx?.setScale(h * dpr * 1.6);
  }
  fitCamera() {
    const cam = this.camera, H = this.container.clientHeight || 640; const cs = getComputedStyle(this.container); const pad = (k) => parseFloat(cs.getPropertyValue(k)) || 0;
    const top = pad('padding-top') || 12, bot = pad('padding-bottom') || 100;
    const zTop = RING_T - HALF_BAND - 0.75, zBot = BOARD_Z0 + (this.state ? this.state.h * CELL * this.K : 8) + 0.95; const pitch = THREE.MathUtils.degToRad(61);
    const yHi = 1 - 2 * top / H, yLo = -1 + 2 * bot / H; const pts = [[-HALF_W, 0, SLOT_Z], [HALF_W, 0, SLOT_Z], [-HALF_W, 0, zBot], [HALF_W, 0, zBot], [0, 0.8, zTop]].map((p) => new THREE.Vector3(...p));
    let zc = (zTop + zBot) / 2, d = 60; const place = (dist, z) => { cam.position.set(0, Math.sin(pitch) * dist, z + Math.cos(pitch) * dist); cam.lookAt(0, 0, z); cam.updateMatrixWorld(true); cam.updateProjectionMatrix(); };
    const box = () => { let mx = 0, lo = 9, hi = -9; for (const p of pts) { const v = p.clone().project(cam); mx = Math.max(mx, Math.abs(v.x)); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); } return { mx, lo, hi }; };
    for (let it = 0; it < 8; it++) {
      let a = 15, b = 190; for (let k = 0; k < 24; k++) { const m = (a + b) / 2; place(m, zc); const q = box(); if (q.mx <= 1 && q.hi - q.lo <= yHi - yLo) b = m; else a = m; }
      d = b; place(d, zc); const q = box(); const slack = (yHi - yLo) - (q.hi - q.lo); const want = yHi - slack * 0.45; const p1 = new THREE.Vector3(0, 0, zc).project(cam).y, p2 = new THREE.Vector3(0, 0, zc + 1).project(cam).y; zc += (want - q.hi) / (p1 - p2);
    }
    place(d, zc); this.camBase.copy(cam.position);
  }

  // ------------------------------------------------------------------ aşama
  loadStage(state, temp = []) {
    this.warmUp();
    for (const v of this.vis.values()) v.g.userData.mat.dispose(); for (const o of this.boardGroup.children) if (o.isMesh) { o.material.map?.dispose(); o.material.dispose(); o.geometry.dispose(); }
    for (const g of [this.boardGroup, this.busGroup]) g.clear(); this.vis.clear(); this.shadowSig = NaN; this.tweens.length = 0; this.flyers.length = 0; this.party.length = 0; this.clearGlows();
    for (const m of [this.badges, this.emotes]) { m.forEach((e) => (e.el || e).remove()); m.clear(); }
    this.state = state; this.setCapacity(E.capOf(state), state.lanes); this.tunnels = []; this.combo = 0; this.offX.fill(0); this.offZ.fill(0); this.fed = { L: state.li, R: state.ri }; this.refreshPad();
    this.K = clamp(Math.min(10.9 / (state.w * CELL), 11.2 / (state.h * CELL)), 0.9, 1.65); const K = this.K;
    // tahta zemini: hafif park çizgileri
    const bw = state.w * CELL * K + 0.5, bh = state.h * CELL * K + 0.5;
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTex(512, Math.round(512 * bh / bw), (g, w, h) => { g.beginPath(); g.roundRect(6, 6, w - 12, h - 12, 44); g.fillStyle = 'rgba(255,255,255,.17)'; g.fill(); g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,.4)'; g.stroke(); }) })); pad.position.set(0, 0.008, BOARD_Z0 + state.h * CELL * K / 2); this.boardGroup.add(pad);
    for (const g of state.garages) {
      const t = buildTunnel(); const hz = g.dir === 'L' || g.dir === 'R'; t.position.set((g.x + (hz ? 2 : 1) - state.w / 2) * CELL * K, 0, BOARD_Z0 + (g.y + (hz ? 1 : 2)) * CELL * K); t.scale.setScalar(K); t.rotation.y = YAW[g.dir]; this.boardGroup.add(t);
      const el = document.createElement('div'); el.className = 'tunnel-n'; el.innerHTML = '<b></b>'; this.labelLayer.appendChild(el); this.badges.set('g' + g.id, el); this.tunnels.push({ g, t, el, n: -1 });
    }
    for (const b of state.buses) if (b.st === 'board' || b.st === 'parked') this.makeVis(b);
    this.refreshTunnels(); this.refreshSlots(state, temp); this.fitCamera(); this.idleFired = false; this.settleT = 0;
  }
  /** Efekt/VIP gölgelendiricilerini baştan derler: ilk kanat, taç ya da halkada takılma olmaz. */
  warmUp() {
    if (this._warm || this.noRender) return; const w = this._warm = new THREE.Group(); const v = buildVehicle({ len: 4, hex: 0xffffff, style: this.cos.style, rim: this.cos.rim, emblem: this.cos.emblem }); addVip(v, this.cos.vipSkin); w.add(v, this.makeWings(), this.makeWings(0xffe39a), buildTunnel());
    w.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })), new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    this.scene.add(w); try { this.renderer.compile(this.scene, this.camera); } catch { /* yok say */ } this.scene.remove(w);
  }
  /** Gölge haritası yalnızca bir araç gerçekten kıpırdadığında yeniden çizilir. */
  shadowTick() {
    let h = this.vis.size; for (const v of this.vis.values()) { const g = v.g, r = g.userData.rig; h = (h * 1.0000371 + g.position.x * 3.1 + g.position.y * 7.7 + g.position.z * 5.3 + g.rotation.y * 11.9 + g.rotation.z * 13.3 + g.scale.y * 17.1 + r.scale.y * 19.7 + r.rotation.z * 23.3 + r.position.x * 29.9 + (g.visible ? 1.7 : 0)) % 1e6; }
    if (h !== this.shadowSig) { this.shadowSig = h; this.renderer.shadowMap.needsUpdate = true; }
  }
  refreshTunnels() { for (const q of this.tunnels) { const n = q.g.queue.length; if (q.n !== n) { if (q.n >= 0) { const e = q.el.firstChild; e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); } q.n = n; q.el.firstChild.textContent = n; q.el.hidden = n === 0; q.t.userData.rimM.color.setHex(n ? this.hexOf(this.state.buses[q.g.queue[0]].color) : 0xc9d0ee); q.t.userData.rimM.emissive.copy(q.t.userData.rimM.color); } } }
  center(b) { const r = E.rectOf(b), c = CELL * this.K; return { x: (r.x + r.w / 2 - this.state.w / 2) * c, z: BOARD_Z0 + (r.y + r.h / 2) * c }; }
  makeVis(b) {
    const g = buildVehicle({ len: b.len, hex: b.hidden ? 0x8f98bd : this.hexOf(b.color), style: this.cos.style, rim: this.cos.rim, emblem: this.cos.emblem });
    const v = { id: b.id, g, len: b.len, count: b.boarded, mode: 'board', squash: 0, trailT: 0, waitT: 0, hue: b.color }; if (b.hidden) { v.q = this.makeQ(b, g); g.userData.arrow.visible = true; } this.busGroup.add(g); this.vis.set(b.id, v);
    if (b.st === 'board') { const c = this.center(b); v.bx = c.x; v.bz = c.z; g.scale.setScalar(this.K); g.position.set(c.x, 0, c.z); g.rotation.y = YAW[b.dir]; } else { b.arrived = true; v.mode = 'parked'; this.pose(v, b); }
    return v;
  }
  makeQ(b, g) { const m = this.qMat ||= new THREE.MeshBasicMaterial({ transparent: true, map: canvasTex(96, 96, (c, w) => { c.beginPath(); c.arc(w / 2, w / 2, 42, 0, 7); c.fillStyle = '#3b2f7a'; c.fill(); c.lineWidth = 6; c.strokeStyle = '#ffd95e'; c.stroke(); c.fillStyle = '#ffe27a'; c.font = '900 66px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', w / 2, w / 2 + 5); }) }); const q = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5).rotateX(-Math.PI / 2), m); q.position.set(0, roofY(b.len) + 0.09, vehLength(b.len) / 2 - 0.24); q.rotation.y = -YAW[b.dir]; g.userData.rig.add(q); return q; }
  /** Önü açılan gizli araçların rengi parıltıyla ortaya çıkar. */
  reveal(ids) { for (const id of ids || []) { const v = this.vis.get(id), b = this.state.buses[id]; if (!v) continue; if (v.q) { v.q.parent.remove(v.q); v.q = null; } const hex = this.hexOf(b.color); recolorVehicle(v.g, hex); v.squash = 1; this.fx.burst(v.g.position.x, 1, v.g.position.z, hex, 18, 3, true, 0.7); this.fx.ring(v.g.position.x, v.g.position.z, hex, 0.3, 1.8, 0.5); this.emote(id, '✨', 0.9); this.sfx('reveal'); } }
  pose(v, b) { const g = v.g; if (g.userData.arrow) g.userData.arrow.visible = false; g.scale.setScalar(b.slot === 'V' ? 0.86 : SLOT_SCALE); if (b.slot === 'V') { g.position.set(ISLAND.x, 0, ISLAND.z); g.rotation.y = Math.PI / 2; if (!g.userData.crown) addVip(g, this.cos.vipSkin); } else { g.position.set(slotX(b.slot), 0, SLOT_Z); g.rotation.y = SLOT_YAW; } }
  release(list) {
    for (const r of list || []) {
      const b = this.state.buses[r.id]; const v = this.makeVis(b); const d = E.DIRS[b.dir]; const back = 1.75 * this.K; v.g.position.set(v.bx - d.x * back, 0, v.bz - d.y * back); v.mode = 'emerge'; v.g.visible = false;
      this.after(0.22, () => { v.g.visible = true; if (v.mode !== 'emerge') return; this.sfx('tunnel'); this.tween(0.42, (k) => { if (v.mode !== 'emerge') return; const e = ease.back(k); v.g.position.set(v.bx - d.x * back * (1 - e), 0, v.bz - d.y * back * (1 - e)); }, () => { if (v.mode === 'emerge') { v.mode = 'board'; this.idleFired = false; } }); this.fx.puff(v.bx - d.x * 0.9, v.bz - d.y * 0.9, 0xffffff, 5, 0.7); });
    }
    if (list?.length) this.refreshTunnels();
  }

  // ------------------------------------------------------------------ araç hareketleri
  startDriveToSlot(id, slot, released) {
    const s = this.state, b = s.buses[id], v = this.vis.get(id), g = v.g; const hw = s.w * CELL * this.K / 2; const side = Math.min(HALF_W - 0.3, hw + 0.7), bottom = BOARD_Z0 + s.h * CELL * this.K + 0.7; const c = { x: v.bx, z: v.bz };
    g.position.set(c.x, 0, c.z); const pts = [V2(c.x, c.z)];
    if (b.dir === 'U') pts.push(V2(c.x, ROAD_Z)); else if (b.dir === 'L') pts.push(V2(-side, c.z), V2(-side, ROAD_Z)); else if (b.dir === 'R') pts.push(V2(side, c.z), V2(side, ROAD_Z)); else { const q = c.x < 0 ? -side : side; pts.push(V2(c.x, bottom), V2(q, bottom), V2(q, ROAD_Z)); }
    const sx = slotX(slot); pts.push(V2(Math.min(sx + 1.9, HALF_W - 0.3), ROAD_Z), V2(sx, SLOT_Z)); const poly = roundedPath(pts, 0.95, false, 8); const L = polyLen(poly);
    g.visible = true; v.mode = 'drive'; v.path = { poly, L, s: 0, v: 3, total: L[L.length - 1] }; v.squash = 0.6; this.setGlow(id, null); this.sfx('engine'); this.release(released);
    this.fx.puff(c.x - E.DIRS[b.dir].x * 0.8, c.z - E.DIRS[b.dir].y * 0.8, 0xffffff, 5, 0.6);
  }
  updateDrive(v, dt, out) {
    const p = v.path, g = v.g; const rem = p.total - p.s; const vmax = out ? 13 : 15; let tgt = out ? vmax : Math.min(vmax, Math.sqrt(2 * 34 * Math.max(0, rem)) + 1.2);
    // öndeki araca çarpma: takip mesafesi
    if (!out && p.dx !== undefined) for (const o of this.vis.values()) { if (o === v || o.mode !== 'drive') continue; const ex = o.g.position.x - g.position.x, ez = o.g.position.z - g.position.z, d = Math.hypot(ex, ez); if (d < 2.7 && d > 0.01 && (ex * p.dx + ez * p.dz) / d > 0.6 && o.path.dx * p.dx + o.path.dz * p.dz > 0.3) tgt = Math.min(tgt, Math.max(0.5, o.path.v * 0.75)); }
    p.v += clamp(tgt - p.v, -60 * dt, 30 * dt); const ds = p.v * dt; p.s = Math.min(p.total, p.s + ds); const q = samplePath(p.poly, p.L, p.s); const l = Math.hypot(q.dx, q.dz) || 1; p.dx = q.dx / l; p.dz = q.dz / l; g.position.x = q.x; g.position.z = q.z;
    const turn = angDiff(g.rotation.y, Math.atan2(-q.dx, -q.dz)); g.rotation.y += turn * Math.min(1, dt * 16); g.userData.rig.rotation.z = clamp(turn * 0.25, -0.16, 0.16);      // virajda yatma
    if (!out) { const k = clamp(1 - rem / 2.4, 0, 1); g.scale.setScalar(this.K + (SLOT_SCALE - this.K) * k); }
    v.trailT -= dt; if (v.trailT <= 0 && p.v > 4) { v.trailT = 0.05; this.trail(g, v.len); }
    if (p.s >= p.total - 1e-3) { if (out) { this.busGroup.remove(g); this.vis.delete(v.id); this.idleFired = false; } else this.arrive(v); }
  }
  trail(g, len) {
    const y = g.rotation.y, L = vehLength(len) / 2; const x = g.position.x + Math.sin(y) * L, z = g.position.z + Math.cos(y) * L; const t = this.cos.trail, R = () => Math.random() - 0.5;
    if (t === 'sparkle') this.fx.stars.emit(x, 0.25, z, R(), 0.8, R(), 0xffe28a, 0.7, 0.24, 0, 1, 0.5); else if (t === 'stars') this.fx.stars.emit(x, 0.3, z, R(), 0.8, R(), [0x7dd3ff, 0xff7de0, 0xfff27d][(Math.random() * 3) | 0], 0.8, 0.3, 0.02, 1.5, 0.5); else if (t === 'bubbles') this.fx.dots.emit(x, 0.25, z, R() * 0.5, 0.9, R() * 0.5, 0xbfeaff, 0.9, 0.14, 0.4, -0.8, 0.5); else this.fx.puff(x, z, 0xffffff, 1, 0.55);
  }
  arrive(v) {
    const b = this.state.buses[v.id]; v.mode = 'parked'; v.path = null; v.waitT = 0; v.g.userData.rig.rotation.z = 0; this.pose(v, b); v.squash = 1; E.markArrived(this.state, v.id); this.sfx('park'); this.fx.puff(v.g.position.x, v.g.position.z + 0.9, 0xffffff, 6, 0.8);
    if (b.slot === 'V') { this.goldFlash(ISLAND.x, ISLAND.z, true); this.shake(0.35); this.sfx('vip'); this.emote(v.id, '😎', 1.6); }
    else this.emote(v.id, ['😀', '😉', '🙂', '😄'][(Math.random() * 4) | 0], 1.3);
    this.onBusArrive?.(b); this.idleFired = false;
  }
  startDeparture(v) {
    const b = this.state.buses[v.id], g = v.g, x = g.position.x, z = g.position.z; const vip = b.slot === 'V'; const slot = b.slot; const hex = this.hexOf(b.color);
    this.dropBadge(v.id); this.dropEmote(v.id); v.mode = 'leave'; E.depart(this.state, v.id);
    this.combo = this.comboT > 0 ? this.combo + 1 : 1; this.comboT = 6; const wi = Math.min(4, this.combo - 1 + (Math.random() < 0.3 ? 1 : 0));
    this.word(x, 1.2, z - 1.35, ['Güzel!', 'Harika!', 'Süper!', 'Mükemmel!', 'Efsane!'][wi], wi); this.sfx('full', this.combo);
    this.fx.burst(x, 1, z, hex, 26, 4.2, true, 0.9); this.fx.burst(x, 1.1, z, 0xffffff, 12, 3, false, 0.6); this.fx.ring(x, z, hex, 0.4, 2.3, 0.55); this.shake(b.len === 5 ? 0.3 : 0.18);
    this.confettiAt(x, z, b.len * 7);
    // sevinç zıplaması, sonra yola çık
    const y0 = g.rotation.y, side = x <= 0.1 ? -1 : 1;
    this.tween(0.34, (k) => { g.position.y = Math.sin(k * Math.PI) * 0.75; const q = Math.sin(k * Math.PI); g.scale.set(SLOT_SCALE * (1 - q * 0.05), SLOT_SCALE * (1 + q * 0.12), SLOT_SCALE); g.rotation.y = y0 + (vip ? 0 : angDiff(y0, side < 0 ? 1.95 : -1.95) * ease.inOut(k)); }, () => {
      g.position.y = 0; g.scale.setScalar(SLOT_SCALE); this.sfx('depart'); if (!vip) this.thumb(slot);
      if (vip) { this.wingsOut(v); return; }
      const poly = roundedPath([V2(x, z), V2(x + side * 1.3, ROAD_Z), V2(side * 9.5, ROAD_Z)], 1.0, false, 8); const L = polyLen(poly); v.mode = 'out'; v.path = { poly, L, s: 0, v: 4, total: L[L.length - 1] };
    });
    this.onBusDepart?.(b);
  }
  goldTrail(g, n = 1) { for (let i = 0; i < n; i++) this.fx.stars.emit(g.position.x + (Math.random() - 0.5) * 1.2, g.position.y + 0.3, g.position.z + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, -0.6, 0, Math.random() < 0.6 ? 0xffd45a : 0xfff3c0, 0.85, 0.34, 0.02, 0.5, 0.4); }
  goldFlash(x, z, big = false) { this.fx.ring(x, z, 0xffd45a, 0.3, big ? 4 : 2.6, 0.8); this.fx.ring(x, z, 0xffffff, 0.2, big ? 2.8 : 1.8, 0.5); this.fx.burst(x, 0.9, z, 0xffd45a, big ? 46 : 28, big ? 5 : 3.6, true, 1); }
  /** VIP araç dolunca: kanatlar açılır, altın ışıkla dikey havalanıp uçar; pist boşalır. */
  wingsOut(v) {
    const g = v.g, x = g.position.x, z = g.position.z, w = this.makeWings(0xffe39a); g.add(w); this.goldFlash(x, z, true); this.sfx('vipOut');
    this.tween(1.55, (k) => { const a = Math.min(1, k / 0.22), f = Math.max(0, (k - 0.18) / 0.82), e = f * f; w.scale.setScalar(ease.back(a)); g.position.set(x + e * 10, Math.sin(Math.min(1, f * 1.4) * Math.PI / 2) * 3.4 + e * 2, z - e * 2.2); g.rotation.y = Math.PI / 2 + angDiff(Math.PI / 2, -Math.PI / 2) * ease.inOut(Math.min(1, f * 2)); g.rotation.z = -Math.sin(f * Math.PI) * 0.18; this.flap(w, k); this.goldTrail(g, 2); }, () => { this.busGroup.remove(g); this.vis.delete(v.id); this.idleFired = false; this.refreshPad(); this.fx.ring(ISLAND.x, ISLAND.z, 0xffd45a, 0.3, 1.6, 0.5); });
  }
  makeWings(hex = 0xffffff) { const m = (this.wingM ||= {})[hex] ||= new THREE.MeshStandardMaterial({ color: hex, emissive: hex === 0xffffff ? 0xbfe6ff : 0xffb52e, emissiveIntensity: 0.5, roughness: 0.4 }); const g = new THREE.Group(); g.userData.w = []; for (const sd of [-1, 1]) { const p = new THREE.Group(); p.position.set(sd * 0.42, 0.7, 0.05); for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.95 - i * 0.13, 0.05, 0.24), m); f.position.set(sd * (0.5 - i * 0.05), 0, -0.3 + i * 0.23); f.rotation.y = sd * 0.16 * i; p.add(f); } g.add(p); g.userData.w.push([p, sd]); } return g; }
  flap(w, k) { for (const [p, sd] of w.userData.w) p.rotation.z = sd * (0.25 + Math.sin(k * 42) * 0.6); }
  /** Yolu kapalı aracı havadan taşır (Çağır / VIP). */
  startFlyToSlot(id, slot, released) {
    if (slot === 'V') { this.flyVip(id, released); return; }
    const v = this.vis.get(id), g = v.g; const w = this.makeWings(); g.add(w); g.visible = true; v.mode = 'fly'; this.setGlow(id, null); if (g.userData.arrow) g.userData.arrow.visible = false; const x0 = v.bx, z0 = v.bz, y0 = g.rotation.y, tx = slotX(slot);
    this.fx.ring(x0, z0, 0x9fe8ff, 0.3, 2.2, 0.6); this.sfx('whoosh'); this.release(released);
    this.tween(0.95, (k) => { const e = ease.inOut(k); g.position.set(x0 + (tx - x0) * e, Math.sin(k * Math.PI) * 4, z0 + (SLOT_Z - z0) * e); g.scale.setScalar(this.K + (SLOT_SCALE - this.K) * e); g.rotation.y = y0 + angDiff(y0, SLOT_YAW) * e; this.flap(w, k); if (Math.random() < 0.6) this.fx.stars.emit(g.position.x, g.position.y + 0.2, g.position.z, 0, -0.5, 0, 0xbfeaff, 0.6, 0.3, 0.02, 0, 0); }, () => { g.remove(w); g.position.y = 0; this.arrive(v); });
  }
  /** VIP uçuşu: ışık patlaması → kanat açma → havalanma → piste yumuşak iniş. */
  flyVip(id, released, from = null) {
    const v = this.vis.get(id), g = v.g, w = this.makeWings(0xffe39a); g.add(w); w.scale.setScalar(0.01); g.visible = true; v.mode = 'fly'; this.setGlow(id, null); if (g.userData.arrow) g.userData.arrow.visible = false; if (!g.userData.crown) addVip(g, this.cos.vipSkin);
    const x0 = from ? from.x : v.bx, z0 = from ? from.z : v.bz, h0 = from ? from.y : 0, y0 = from ? -Math.PI / 2 : g.rotation.y, k0 = from ? 1 : this.K; g.position.set(x0, h0, z0); g.rotation.y = y0; if (!from) this.goldFlash(x0, z0); this.sfx('vipFly'); this.release(released);
    this.tween(1.5, (k) => {
      const a = Math.min(1, k / 0.2); w.scale.setScalar(Math.max(0.01, from ? 1 : ease.back(a))); const f = from ? k : Math.max(0, (k - 0.16) / 0.84), e = ease.inOut(f); const top = 3.6; const y = from ? h0 * (1 - ease.inOut(k)) + Math.sin(k * Math.PI) * 0.8 : f < 0.35 ? ease.out(f / 0.35) * top : top * (1 - ease.inOut((f - 0.35) / 0.65));
      g.position.set(x0 + (ISLAND.x - x0) * e, y + 0.07 * e, z0 + (ISLAND.z - z0) * e); g.scale.setScalar(k0 + (0.86 - k0) * e); g.rotation.y = y0 + angDiff(y0, Math.PI / 2) * e; g.rotation.z = Math.sin(f * Math.PI) * 0.12; this.flap(w, k); if (f > 0) this.goldTrail(g);
    }, () => { this.tween(0.25, (k) => w.scale.setScalar(Math.max(0.01, 1 - k)), () => g.remove(w)); g.rotation.z = 0; g.position.y = 0; this.arrive(v); });
  }
  /** Ekstra VIP araç: dışarıdan uçarak gelir. Eşdeğeri tahtadaysa parıltıyla kaybolur. */
  startVipExtra(r) {
    const s = this.state, b = s.buses[r.id], t = s.buses[r.target], tv = this.vis.get(r.target);
    if (t.st === 'gone' && tv) { const x = tv.g.position.x, z = tv.g.position.z; tv.mode = 'gone'; this.dropBadge(r.target); this.setGlow(r.target, null); this.fx.burst(x, 0.8, z, this.hexOf(b.color), 26, 3.4, true, 0.8); this.fx.puff(x, z, 0xffffff, 10, 1); this.fx.ring(x, z, 0xffd45a, 0.3, 2, 0.6); const k0 = tv.g.scale.x; this.tween(0.3, (k) => tv.g.scale.setScalar(Math.max(0.01, k0 * (1 - k))), () => { this.busGroup.remove(tv.g); this.vis.delete(r.target); }); }
    const v = this.makeVis(b); b.arrived = false; this.flyVip(b.id, r.released, { x: -9, y: 5, z: -4 }); this.goldFlash(ISLAND.x, ISLAND.z); this.refreshTunnels();
  }

  // ------------------------------------------------------------------ bant
  ringPos(i, out) { const r = (i / this.lanes) | 0, l = i % this.lanes; const s = this.phase + r * this.pitch + (l & 1 ? this.pitch / 2 : 0); return this.ring.at(s, this.outSign * (l - (this.lanes - 1) / 2) * this.laneW, out); }
  ringS(i) { const r = (i / this.lanes) | 0, l = i % this.lanes; const L = this.ring.len; return (((this.phase + r * this.pitch + (l & 1 ? this.pitch / 2 : 0)) % L) + L) % L; }
  feedPos(side, j, out) { const f = this.fed[side]; const l = j % this.lanes; const d = (j - f) / this.lanes; const s = this.front[side] - d * this.pitch - (l & 1 ? this.pitch * 0.5 : 0) + 0.25; if (s < 0.2) return null; return this.feed[side].at(s, (l - (this.lanes - 1) / 2) * this.laneW, out); }
  stepBelt(dt) {
    const s = this.state, L = this.ring.len; const p = {}, q = {};
    this.outSign ??= this.ring.at(0, 1, {}).z > RING_B ? 1 : -1;
    this.phase = (this.phase + BELT_V * dt) % L; this.chev.offset.y -= BELT_V * dt / 0.9;
    for (let i = 0; i < s.ring.length; i++) {
      const c = s.ring[i]; const at = this.ringS(i); const l = i % this.lanes;
      if (c >= 0) {
        const d = at > L / 2 ? at - L : at; if (d < -GATE * 0.75 + (this.lanes - 1 - l) * 0.2 || d > GATE * 0.85) continue;
        const b = E.boardAt(s, i); if (!b) continue; this.ringPos(i, p); this.launch(p.x + this.offX[i], p.z + this.offZ[i], b, c);
      } else for (const side of ['L', 'R']) {
        let d = at - this.join[side]; if (d < 0) d += L; if (d > 2.2) continue; const j = side === 'L' ? s.li : s.ri; const from = this.feedPos(side, j, q);
        if (E.fillAt(s, i, side)) { this.ringPos(i, p); if (from) { this.offX[i] = q.x - p.x; this.offZ[i] = q.z - p.z; } break; }
      }
    }
    if (s.vipSlot !== null && s.buses[s.vipSlot].arrived) {          // VIP: her yerden yolcu
      this.vipT = (this.vipT || 0) - dt; const b = s.buses[s.vipSlot];
      while (this.vipT <= 0) { this.vipT += 0.028; const c = b.color; const r0 = E.takeAnywhere(s, b.id); if (!r0) { this.vipT = 0.2; break; } if (r0.from === 'ring') { this.ringPos(r0.at, p); this.launch(p.x, p.z, b, c, true); } else { this.feed[r0.from].at(Math.max(0.3, this.front[r0.from] - 3), 0, p); this.launch(p.x, p.z, b, c, true); } }
    }
    const k = Math.exp(-dt * 7); for (let i = 0; i < s.ring.length; i++) { this.offX[i] *= k; this.offZ[i] *= k; }
    this.fed.L += (s.li - this.fed.L) * (1 - Math.exp(-dt * 9)); this.fed.R += (s.ri - this.fed.R) * (1 - Math.exp(-dt * 9));
  }
  /** Yolcu banttan inip araca koşar ve atlar. */
  launch(x, z, b, color, direct = false) {
    const v = this.vis.get(b.id); const tx = v.g.position.x, tz = v.g.position.z; const gx = clamp(x, -GATE * 0.7, GATE * 0.7); const cx = gx + (tx - gx) * 0.12 + (Math.random() - 0.5) * 0.7, cz = -4.8 + (Math.random() - 0.5) * 0.35; const d = Math.hypot(tx - x, tz - z);
    this.flyers.push({ x, z, cx: direct ? (x + tx) / 2 : cx, cz: direct ? (z + tz) / 2 : cz, id: b.id, color, t: 0, dur: direct ? 0.5 : (0.3 + d * 0.085) * (0.9 + Math.random() * 0.25), ph: Math.random() * 6, direct, jx: (Math.random() - 0.5) * 0.4, jz: (Math.random() - 0.5) * 0.7 }); this.sfx('step'); this.idleFired = false;
  }
  boarded(f) {
    const v = this.vis.get(f.id); if (!v) return; const b = this.state.buses[f.id]; v.count++; v.waitT = 0; v.squash = Math.max(v.squash, 0.55); v.streak = (v.streak || 0) + 1; const hex = this.hexOf(f.color); const x = v.g.position.x, z = v.g.position.z;
    if (v.count % 3 === 0) this.fx.stars.emit(x + f.jx, roofY(v.len) + 0.3, z + f.jz, (Math.random() - 0.5) * 2, 2.2, (Math.random() - 0.5) * 2, Math.random() < 0.5 ? hex : 0xffffff, 0.5, 0.26, 0.02, 4, 0.5);
    this.sfx('board', v.count / b.seats); const el = this.badges.get(v.id); if (el && v.count % 2 === 0) { const q = el.firstChild; q.animate?.([{ scale: 1 }, { scale: 1.22, offset: 0.4 }, { scale: 1 }], 160); }
    if (v.count === b.seats >> 1) this.emote(v.id, ['🤩', '😍', '😆'][(Math.random() * 3) | 0], 1.1);
    this.onBoarded?.(f.color, b);
  }
  drawCrowd(dt) {
    const s = this.state, C = this.crowd, p = {}; C.begin(); const S = this.pScale, T = this.time * 13; const wv = this.wave;
    for (let i = 0; i < s.ring.length; i++) { const c = s.ring[i]; if (c < 0) continue; this.ringPos(i, p); const w = wv > 0 ? Math.max(0, Math.sin(this.time * 14 - p.x * 1.2)) * 0.35 * Math.min(1, wv) : 0; C.add(p.x + this.offX[i], w, p.z + this.offZ[i], Math.atan2(p.tx, p.tz) * 0.55, S, this.rgb[c], T + i * 1.7, 1); }
    for (const side of ['L', 'R']) {
      const F = side === 'L' ? s.feedL : s.feedR, i0 = side === 'L' ? s.li : s.ri; const mv = clamp(Math.abs(i0 - this.fed[side]) * 0.6, 0, 1); const n = Math.min(F.length, i0 + 110);
      for (let j = i0; j < n; j++) { if (!this.feedPos(side, j, p)) continue; if (p.z < -17.5) continue; const idle = Math.sin(this.time * 2.6 + j * 2.1) * 0.03; C.add(p.x, 0, p.z, side === 'L' ? 0.5 : -0.5, S, this.rgb[F[j]], T + j, mv, 1 + idle); }
    }
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i]; f.t += dt / f.dur; const v = this.vis.get(f.id); if (f.t >= 1 || !v) { this.flyers.splice(i, 1); this.boarded(f); continue; }
      const k = Math.max(0, f.t), a = 1 - k; const tx = v.g.position.x + f.jx * 0.5, tz = v.g.position.z + f.jz * 0.4; const x = a * a * f.x + 2 * a * k * f.cx + k * k * tx, z = a * a * f.z + 2 * a * k * f.cz + k * k * tz; const dx = 2 * a * (f.cx - f.x) + 2 * k * (tx - f.cx), dz = 2 * a * (f.cz - f.z) + 2 * k * (tz - f.cz);
      const J = 0.68; const top = roofY(v.len); let y, sy = 1, sc = 1; if (f.direct) y = Math.sin(k * Math.PI) * 1.6 + k * top; else if (k < J) { y = Math.abs(Math.sin(k / J * Math.PI * 2)) * 0.2; } else { const u = (k - J) / (1 - J); y = Math.sin(u * Math.PI * 0.72) * (top + 0.75); sy = 1 + Math.sin(u * Math.PI) * 0.25; } if (k > 0.86) sc = 1 - (k - 0.86) / 0.14 * 0.55;
      C.add(x, y, z, Math.atan2(dx, dz), sc * S, this.rgb[f.color], T * 1.5 + f.ph, 1.15, sy);
    }
    for (const q of this.party) { q.t += dt; if (q.t < 0) continue; const j = Math.abs(Math.sin(q.t * 6 + q.x)) * 0.5; C.add(q.x, j, q.z, Math.sin(q.t * 3) * 0.4, Math.min(1.15, ease.back(Math.min(1, q.t * 3)) * 1.15), this.rgb[q.c], T + q.x * 3, 0.8); }
    C.end(); if (this.wave > 0) this.wave -= dt;
  }

  // ------------------------------------------------------------------ yönetmen
  step(dt) {
    const s = this.state; this.stepBelt(dt);
    for (const v of [...this.vis.values()]) {
      if (v.mode === 'drive') this.updateDrive(v, dt, false); else if (v.mode === 'out') this.updateDrive(v, dt, true);
      else if (v.mode === 'parked') { const b = s.buses[v.id]; v.waitT += dt; if (v.count >= b.seats && b.boarded >= b.seats) this.startDeparture(v); }
    }
    if (!this.idleFired) { const quiet = !this.isBusy() && !E.pending(s); this.settleT = quiet ? (this.settleT || 0) + dt : 0; if (this.settleT > 0.25) { this.idleFired = true; this.settleT = 0; this.onIdle?.(); } }
  }
  isBusy() { if (!this.state) return false; if (this.flyers.length) return true; for (const v of this.vis.values()) if (v.mode !== 'board' && v.mode !== 'parked' && v.mode !== 'gone') return true; return false; }
  isTraveling() { for (const v of this.vis.values()) if (v.mode === 'drive' || v.mode === 'fly') return true; return false; }

  // ------------------------------------------------------------------ efektler
  tween(dur, fn, done) { this.tweens.push({ t: 0, dur, fn, done }); }
  after(d, fn) { this.tween(d, () => {}, fn); }
  shake(t) { if (!this.noShake) this.trauma = Math.min(1, this.trauma + t); }
  confettiAt(x, z, n) { const cols = [0xff4d6d, 0xffc93c, 0x4dd0ff, 0x7bff6a, 0xc58bff, 0xffffff]; for (let i = 0; i < n; i++) this.fx.dots.emit(x + (Math.random() - 0.5), 1.2, z + (Math.random() - 0.5), (Math.random() - 0.5) * 5, 3.5 + Math.random() * 3.5, (Math.random() - 0.5) * 5 - 1, cols[(Math.random() * 6) | 0], 0.9 + Math.random() * 0.5, 0.17, 0.1, 9, 0.6); }
  bump(id, blockers = []) {
    const v = this.vis.get(id); if (!v || v.mode !== 'board' || v.bumping) return; v.bumping = true; const s = this.state, b = s.buses[id], o = s.buses[blockers[0]], d = E.DIRS[b.dir], g = v.g; const reach = Math.max(0.09, E.gapTo(b, o) * CELL * this.K + 0.03); const T1 = 0.1 + Math.min(0.22, reach * 0.05), T2 = 0.36, T = T1 + T2; let hitDone = false; this.sfx('engine');
    this.tween(T, (k) => { if (v.mode !== 'board') return; const t = k * T; let q; if (t < T1) { const u = t / T1; q = reach * u * u; } else { if (!hitDone) { hitDone = true; this.bumpHit(v, o.id, d, v.bx + d.x * (reach + vehLength(b.len) * this.K / 2), v.bz + d.y * (reach + vehLength(b.len) * this.K / 2)); } q = reach * (1 - ease.out((t - T1) / T2)); } g.position.x = v.bx + d.x * q; g.position.z = v.bz + d.y * q; }, () => { if (v.mode === 'board') g.position.set(v.bx, 0, v.bz); v.bumping = false; });
  }
  bumpHit(v, oid, d, x, z) {
    this.sfx('bump'); this.fx.burst(x, 0.6, z, 0xffc94a, 16, 4, true, 0.6); this.fx.ring(x, z, 0xffffff, 0.2, 1.3, 0.35); this.shake(0.42); this.emote(v.id, ['😵', '🤕', '😖'][(Math.random() * 3) | 0], 1.2); v.squash = 1;
    const ov = this.vis.get(oid); if (!ov) return; this.emote(oid, ['😠', '😤', '😡'][(Math.random() * 3) | 0], 1.2); this.flashBus(oid);
    this.tween(0.4, (k) => { const q = Math.sin(k * Math.PI * 3) * 0.13 * (1 - k); if (ov.mode === 'board') { ov.g.position.x = ov.bx + d.x * q; ov.g.position.z = ov.bz + d.y * q; } ov.g.userData.rig.rotation.z = Math.sin(k * 34) * 0.07 * (1 - k); }, () => { ov.g.userData.rig.rotation.z = 0; });
  }
  flashBus(id, color = 0xff5a5a, dur = 0.5) { const v = this.vis.get(id); if (!v) return; const m = v.g.userData.mat; this.tween(dur, (k) => { m.emissive.setHex(color); m.emissiveIntensity = 0.12 + Math.sin(k * Math.PI) * 0.6; }, () => { m.emissive.copy(m.color); m.emissiveIntensity = 0.12; }); }
  shakeBus(id) { const v = this.vis.get(id); if (!v || v.mode !== 'board') return; this.tween(0.32, (k) => { v.g.userData.rig.position.x = Math.sin(k * 30) * 0.08 * (1 - k); }, () => { v.g.userData.rig.position.x = 0; }); }
  setGlow(id, color = 0xffe066) {
    let q = this.glows.get(id); if (color === null) { if (q) { this.scene.remove(q); this.glows.delete(id); } return; } const v = this.vis.get(id); if (!v) return;
    if (!q) { q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); q.renderOrder = 3; this.scene.add(q); this.glows.set(id, q); } q.material.color.setHex(color);
  }
  clearGlows() { for (const id of [...this.glows.keys()]) this.setGlow(id, null); }
  unlockSlotFx(i, temp = false) { const m = this.slotMeshes[i]; m.material.map = temp ? this.slotTex.temp : this.slotTex.open; m.material.needsUpdate = true; const x = slotX(i); this.fx.ring(x, SLOT_Z, 0x8cffb4, 0.3, 2.4, 0.8); this.fx.burst(x, 0.3, SLOT_Z, 0xffe28a, 28, 4, true, 1); this.tween(0.45, (k) => m.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.2), () => m.scale.setScalar(1)); this.sfx('unlock'); this.idleFired = false; }
  /** Kurtarma: aracın eksik yolcuları nerede olursa olsun koşup biner, araç dolar ve gider. */
  rescueFill(id) { const s = this.state, b = s.buses[id], p = {}; let n = 0; for (;;) { const r = E.takeAnywhere(s, id); if (!r) break; if (r.from === 'ring') this.ringPos(r.at, p); else this.feed[r.from].at(this.front[r.from] - 2, 0, p); this.launch(p.x, p.z, b, b.color, true); this.flyers[this.flyers.length - 1].t = -0.03 * n++; } this.emote(id, '🥳', 1.5); this.idleFired = false; }
  /** Yolcular karıştırıldı: bantta dalga + parıltı */
  shuffleFx() { const p = {}; for (let i = 0; i < this.state.ring.length; i++) { this.offX[i] = (Math.random() - 0.5) * 3; this.offZ[i] = (Math.random() - 0.5) * 2.4; if (i % 5 === 0) { this.ringPos(i, p); this.fx.stars.emit(p.x, 0.9, p.z, 0, 2, 0, [0xffe27a, 0x9fe8ff, 0xff9de8][i % 3], 0.9, 0.34, 0.02, 2, 0.5); } } this.fed = { L: this.state.li, R: this.state.ri }; this.wave = 1.4; this.shake(0.25); this.idleFired = false; }
  celebrate() { this.fx.confetti(0, -4, 130); this.fx.confetti(0, 4, 90); this.sfx('win'); this.wave = 3; for (let i = 0; i < 22; i++) this.party.push({ x: -5 + (i % 11), z: 2.4 + Math.floor(i / 11) * 1.2, c: i % 9, t: -i * 0.03 }); }

  // ------------------------------------------------------------------ DOM etiketleri: koltuk sayacı, emoji, övgü
  dropBadge(id) { const e = this.badges.get(id); if (e) { e.remove(); this.badges.delete(id); } }
  dropEmote(id) { const e = this.emotes.get(id); if (e) { e.el.remove(); this.emotes.delete(id); } }
  /** Aracın üstünde konuşma balonu içinde emoji. */
  emote(id, ch, dur = 1.4) { this.dropEmote(id); const el = document.createElement('div'); el.className = 'emote'; el.innerHTML = `<i>${ch}</i>`; this.labelLayer.appendChild(el); this.emotes.set(id, { el, t: dur }); }
  word(x, y, z, text, tier = 0) { const p = this.project(x, y, z); const el = document.createElement('div'); el.className = 'pop-word t' + tier; el.innerHTML = `<b>${text}</b>`; const w = this.container.clientWidth; el.style.left = clamp(p.x, 78, w - 78) + 'px'; el.style.top = p.y + 'px'; this.labelLayer.appendChild(el); setTimeout(() => el.remove(), 1250); }
  thumb(slot) { const p = this.project(slotX(slot), 0.3, SLOT_Z); const el = document.createElement('div'); el.className = 'thumb'; el.innerHTML = `<i>${['👍', '🎉', '💖', '👏'][(Math.random() * 4) | 0]}</i>`; el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; this.labelLayer.appendChild(el); setTimeout(() => el.remove(), 900); }
  moodTick(dt) {                                                     // bekleyen araçların ruh hâli
    for (const [id, e] of this.emotes) { e.t -= dt; if (e.t <= 0) this.dropEmote(id); }
    this.moodT = (this.moodT || 0) - dt; if (this.moodT > 0 || !this.alertEnabled) return; this.moodT = 2.2 + Math.random() * 1.6;
    const wait = [...this.vis.values()].filter((v) => v.mode === 'parked' && v.waitT > 3.5 && !this.emotes.has(v.id)); if (!wait.length) return; const v = wait[(Math.random() * wait.length) | 0]; const free = E.freeSlotCount(this.state);
    const set = free === 0 ? ['😱', '😰', '🆘'] : v.waitT > 26 ? ['😡', '🤬', '💢'] : v.waitT > 14 ? ['😴', '😒', '🙄'] : ['🥱', '😅', '⏳']; this.emote(v.id, set[(Math.random() * set.length) | 0], 1.7);
  }
  updateLabels() {
    const s = this.state; const put = (el, p, ax = '-50%', ay = '-50%') => { el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(${ax},${ay})`; };
    for (const v of this.vis.values()) {
      const b = s.buses[v.id]; if (v.mode !== 'parked') { this.dropBadge(v.id); continue; } let el = this.badges.get(v.id); if (!el) { el = document.createElement('div'); el.className = 'seat-badge'; el.innerHTML = '<b></b>'; const h = this.hexOf(b.color); el.firstChild.style.background = '#' + h.toString(16).padStart(6, '0'); this.labelLayer.appendChild(el); this.badges.set(v.id, el); }
      const left = b.seats - v.count; if (el._v !== left) { el.firstChild.textContent = left; el._v = left; } put(el, b.slot === 'V' ? this.project(ISLAND.x, 0, ISLAND.z + 0.8) : this.project(v.g.position.x + 0.42, 0, SLOT_Z + 1.12));
    }
    for (const [id, e] of this.emotes) { const v = this.vis.get(id); if (!v) { this.dropEmote(id); continue; } put(e.el, this.project(v.g.position.x + (v.mode === 'parked' ? -0.35 : 0), roofY(v.len) + v.g.position.y, v.g.position.z - (v.mode === 'parked' ? 0.75 : 0.3)), '-50%', '-100%'); }
    if (this.padEl && !this.padEl.hidden) put(this.padEl, this.project(ISLAND.x, 0.1, ISLAND.z));
    for (const q of this.tunnels || []) if (q.n > 0) put(q.el, this.project(q.t.position.x, 1.12 * this.K, q.t.position.z));
  }
  project(x, y, z) { const v = (this._pv ||= new THREE.Vector3()).set(x, y, z).project(this.camera); return { x: (v.x * 0.5 + 0.5) * this.vw, y: (-v.y * 0.5 + 0.5) * this.vh }; }
  busScreenPos(id) { const v = this.vis.get(id); return v ? this.project(v.g.position.x, 0.6, v.g.position.z) : null; }
  slotScreenPos(i) { return this.project(slotX(i), 0.1, SLOT_Z); }
  queueScreenPos() { return this.project(0, 0.5, RING_B); }

  // ------------------------------------------------------------------ dokunma
  bindInput() {
    const el = this.renderer.domElement; const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const ground = (e, y) => { const r = el.getBoundingClientRect(); this.raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera); plane.constant = -y; const v = new THREE.Vector3(); return this.raycaster.ray.intersectPlane(plane, v) ? v : null; };
    const pick = (e) => { const h = ground(e, 0.45); if (!h || !this.state) return -1; let best = -1, bd = 1.35; for (const b of this.state.buses) { if (b.st !== 'board') continue; const c = this.center(b), r = E.rectOf(b); const d = Math.max(Math.abs(h.x - c.x) / (r.w * CELL * this.K / 2), Math.abs(h.z - c.z) / (r.h * CELL * this.K / 2)); if (d < bd) { bd = d; best = b.id; } } return best; };
    let down = null; const end = () => { if (down) { const v = this.vis.get(down.id); if (v) v.press = false; } down = null; };
    el.addEventListener('pointerdown', (e) => {
      if (this.inputLocked) return; const id = pick(e); if (id >= 0) { down = { id, x: e.clientX, y: e.clientY }; const v = this.vis.get(id); if (v) v.press = true; try { el.setPointerCapture(e.pointerId); } catch { /* yapay olay */ } const g = ground(e, 0.4); if (g) this.fx.ring(g.x, g.z, 0xffffff, 0.1, 0.7, 0.3); return; }
      const h = ground(e, 0); if (h && Math.abs(h.z - SLOT_Z) < 1.6) { const i = clamp(Math.round(h.x / SLOT_SP + (SLOTS_TOTAL - 1) / 2), 0, SLOTS_TOTAL - 1); this.onSlotTap?.(i); } else if (h && Math.hypot(h.x - ISLAND.x, h.z - ISLAND.z) < 1.25) this.onSlotTap?.('V');
    });
    el.addEventListener('pointerup', (e) => { const d = down; end(); if (d && !this.inputLocked && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 90) this.fireTap(d.id); }); el.addEventListener('pointercancel', end);
  }
  fireTap(id) { if (this.tapFilter && !this.tapFilter(id)) { this.onTapRejected?.(id); return; } this.onBusTap?.(id); }

  // ------------------------------------------------------------------ döngü
  update(dt0) {
    dt0 = Math.min(dt0, 0.1); this.time += dt0; const s = this.state; let left = dt0 * this.speed;
    if (s && left > 0) while (left > 1e-5) { const dt = Math.min(0.034, left); left -= dt; for (let i = this.tweens.length - 1; i >= 0; i--) { const t = this.tweens[i]; if (!t) continue; t.t += dt; const k = Math.min(1, t.t / t.dur); t.fn(k); if (k >= 1) { const q = this.tweens.indexOf(t); if (q >= 0) this.tweens.splice(q, 1); t.done?.(); } } if (this.state !== s) break; this.step(dt); if (this.state !== s) break; }
    if (this.state) {
      const st = this.state; this.comboT -= dt0;
      for (const v of this.vis.values()) {
        const rig = v.g.userData.rig; v.squash = Math.max(0, v.squash - dt0 * 3.4); const q = v.squash ? Math.sin(v.squash * 11) * 0.11 * v.squash : 0; const pr = v.press ? 0.93 : 1; rig.scale.set((1 + q) * pr, (1 - q) * pr, (1 + q) * pr); if (v.g.userData.crown) { v.g.userData.crown.rotation.y = this.time * 1.6; }
      }
      for (const [id, q] of this.glows) { const v = this.vis.get(id); if (!v) { this.setGlow(id, null); continue; } const b = st.buses[id], hz = E.DIRS[b.dir].horiz, k = 1 + Math.sin(this.time * 6) * 0.1, L = vehLength(b.len) * this.K + 1.4; q.position.set(v.g.position.x, 0.05, v.g.position.z); q.scale.set((hz ? L : 2.3) * k, 1, (hz ? 2.3 : L) * k); q.material.opacity = 0.75 + Math.sin(this.time * 6) * 0.25; v.g.position.y = v.mode === 'board' ? Math.abs(Math.sin(this.time * 5)) * 0.1 : v.g.position.y; }
      this.drawCrowd(dt0 * this.speed); this.moodTick(dt0); this.updateAlert(dt0);
    }
    // kamera sarsıntısı (travma²) — her zaman taban konuma döner
    if (this.trauma > 0) { this.trauma = Math.max(0, this.trauma - dt0 * 1.8); const k = this.trauma * this.trauma * 0.35, t = this.time * 38; this.camera.position.set(this.camBase.x + Math.sin(t * 1.7) * k, this.camBase.y, this.camBase.z + Math.sin(t * 2.3) * k); }
    const glow = 0.75 + 0.25 * Math.sin(this.time * 2.4); this.led.color.setRGB(0.32 * glow, 0.82 * glow, 1 * glow); this.gateMesh.material.opacity = 0.55 + 0.45 * Math.sin(this.time * 4); const pg = this.vipLocked ? 0.08 : 0.45 + 0.3 * Math.sin(this.time * 3); this.padRing.material.emissiveIntensity = pg; this.padGlow.material.opacity = 0.3 + pg * 0.45; this.padDash.rotation.y = this.vipLocked ? 0 : this.time * 0.5; const pb = this.state && this.state.vipSlot !== null; if (this.padEl && this.padEl.hidden !== !!pb) this.padEl.hidden = !!pb;
    this.fx.update(dt0); if (this.state) this.updateLabels(); if (!this.noRender) { this.shadowTick(); this.renderer.render(this.scene, this.camera); }
  }
  dispose() { this.ro.disconnect(); this.renderer.dispose(); this.renderer.domElement.remove(); this.labelLayer.remove(); }
}

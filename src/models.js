// Renk paletleri, jant/VIP görünümleri ve ortak dokular.
import * as THREE from 'three';
import { COLORS, VIP_COLOR } from './config.js';

export const PALETTES = {
  vivid:  COLORS.map((c) => c.hex),
  pastel: [0x6fa8ff, 0xff7f8c, 0xffe47a, 0x4fb873, 0xb58cff, 0x7fe6f5, 0xffa3dd, 0xffb066, 0xa8f0a0],
  neon:   [0x1f6bff, 0xff1f3d, 0xfff200, 0x00a03a, 0x9a00ff, 0x00f0ff, 0xff2fd0, 0xff7a00, 0x4dff4d],
  retro:  [0x3d6fb4, 0xb83a34, 0xe8c24a, 0x3a7a48, 0x71509c, 0x4fb8c4, 0xd9779d, 0xd97a2e, 0x9cc46a],
};
export const RIMS = {
  steel:  { color: 0xcfd6de, metal: 0.9, rough: 0.25 },
  gold:   { color: 0xffc83a, metal: 1.0, rough: 0.2 },
  neon:   { color: 0x35f0ff, metal: 0.4, rough: 0.3, emissive: 0x0a9fb0 },
  chrome: { color: 0xf5f8ff, metal: 1.0, rough: 0.08 },
};
export const VIP_SKINS = {
  gold:     { body: 0xf5b72a, trim: 0xfff0b0, glow: 0xffd45a, label: 'Altın' },
  platinum: { body: 0xd9e1ec, trim: 0xffffff, glow: 0xbfe6ff, label: 'Platin' },
  royal:    { body: 0x6a2cff, trim: 0xffd65a, glow: 0xb58bff, label: 'Kraliyet' },
};

export const BUS_STYLES = {
  city:   { label: 'Şehir Otobüsü', price: 0 },
  mini:   { label: 'Minibüs', price: 250 },
  modern: { label: 'Modern Otobüs', price: 1200 },
  luxury: { label: 'Lüks Otobüs', price: 2500 },
  school: { label: 'Okul Servisi', price: 450 },
  coach:  { label: 'Konfor Otobüsü', price: 800 },
  express: { label: 'Ekspres', price: 1500 },
  tourist: { label: 'Panoramik Turist', price: 1800 },
  sport:  { label: 'Yarış Otobüsü', price: 2000 },
};

let _glowTex = null;
export function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c); return _glowTex;
}

export const hexFor = (palette) => (idx) => (idx === VIP_COLOR ? 0xf5b72a : (PALETTES[palette] || PALETTES.vivid)[idx]);

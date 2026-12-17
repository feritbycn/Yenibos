// Çözülebilirliği yapı gereği garanti eden seviye üretici + parametre tablosu.
import { DIRS, cellsOf, pathCells, seatsOf, capOf } from './engine.js';
import { makeRng } from './rng.js';
import { VIP_LEN } from './config.js';

function leadOf(b) {
  switch (b.d) { case 'R': return [b.x + b.l - 1, b.y]; case 'L': return [b.x, b.y]; case 'D': return [b.x, b.y + b.l - 1]; default: return [b.x, b.y]; }
}
const asEng = (b, w, h) => ({ len: b.l, dir: b.d, x: b.x, y: b.y, w, h });
function cells(b) { return cellsOf({ len: b.l, dir: b.d, x: b.x, y: b.y }); }
function path(b, w, h) { return pathCells({ w, h }, { len: b.l, dir: b.d, x: b.x, y: b.y }); }
void asEng; void leadOf; void DIRS;

/** Tek aşamanın araç yerleşimini üretir. Dönüş: kaldırma sırasıyla (ilk = ilk çıkacak) araç listesi. */
function genBuses(rng, p) {
  const { w, h } = p;
  const placed = [];                    // ters sırada: ilk yerleşen en son çıkar
  const occ = new Set();
  const reserved = new Set();
  const keyOf = (x, y) => x + ',' + y;

  const tryPlace = (len, vip, wantEdgeVip) => {
    let best = null, bestScore = -1e9;
    for (let t = 0; t < 55; t++) {
      const d = rng.pick(['U', 'D', 'L', 'R']);
      const horiz = DIRS[d].horiz;
      const x = rng.int(w - (horiz ? len - 1 : 0));
      const y = rng.int(h - (horiz ? 0 : len - 1));
      const cand = { l: len, d, x, y };
      const cs = cells(cand);
      if (cs.some(([cx, cy]) => occ.has(keyOf(cx, cy)) || reserved.has(keyOf(cx, cy)))) continue;
      const pc = path(cand, w, h);
      if (pc.some(([cx, cy]) => occ.has(keyOf(cx, cy)))) continue;     // sonra çıkacak araçlar yolu kapatmamalı
      if (wantEdgeVip && pc.length > 0) continue;                        // VIP: doğrudan kenarda ve açık
      // Puan: daha önce yerleşenlerin yolunu kapatma sayısı (bağımlılık derinliği) + komşuluk
      let blocks = 0;
      const mine = new Set(cs.map(([cx, cy]) => keyOf(cx, cy)));
      for (const o of placed) {
        if (o.v) continue;
        for (const [px, py] of path(o, w, h)) if (mine.has(keyOf(px, py))) { blocks++; break; }
      }
      let adj = 0;
      for (const [cx, cy] of cs) for (const dd of Object.values(DIRS)) if (occ.has(keyOf(cx + dd.x, cy + dd.y))) adj++;
      const score = blocks * 3 + adj * 0.6 + rng() * 2 + (pc.length > 0 ? 0.5 : 0);
      if (score > bestScore) { bestScore = score; best = cand; }
    }
    if (!best) return false;
    best.v = vip;
    placed.push(best);
    for (const [cx, cy] of cells(best)) occ.add(keyOf(cx, cy));
    if (vip) for (const [px, py] of path(best, w, h)) reserved.add(keyOf(px, py));
    return true;
  };

  if (p.vip) {
    for (let k = 0; k < p.vip; k++) tryPlace(VIP_LEN, true, true);
  }
  let guard = 0, misses = 0;
  while (placed.filter((b) => !b.v).length < p.count && guard++ < 220 && misses < 12) {
    if (tryPlace(rng.weighted(p.lens), false, false)) misses = 0;
    else if (tryPlace(1, false, false)) misses = 0;
    else misses++;
  }
  const vips = placed.filter((b) => b.v);
  const normal = placed.filter((b) => !b.v).reverse();   // ilk çıkacak = en son yerleşen
  return { normal, vips };
}

/**
 * Karıştır: verilen otobüsleri (uzunlukları sabit) tahtaya yeniden yerleştirir. Yerleştirme çıkış sırasının tersine yapılır,
 * böylece yapı gereği bir "yolu açık sırası" vardır. Sığmazsa null.
 * @param {{id:number,len:number}[]} items
 */
export function shuffleLayout(items, w, h, rng) {
  const occ = new Set(); const out = []; const keyOf = (x, y) => x + ',' + y;
  const order = rng.shuffle(items.slice());
  const placed = [];
  for (const it of order) {
    let best = null, bestScore = -1e9;
    for (let t = 0; t < 140; t++) {
      const d = rng.pick(['U', 'D', 'L', 'R']); const horiz = DIRS[d].horiz;
      const x = rng.int(w - (horiz ? it.len - 1 : 0)); const y = rng.int(h - (horiz ? 0 : it.len - 1));
      const cand = { l: it.len, d, x, y };
      const cs = cells(cand);
      if (cs.some(([cx, cy]) => occ.has(keyOf(cx, cy)))) continue;
      if (path(cand, w, h).some(([cx, cy]) => occ.has(keyOf(cx, cy)))) continue;
      let blocks = 0; const mine = new Set(cs.map(([cx, cy]) => keyOf(cx, cy)));
      for (const o of placed) for (const [px, py] of path(o, w, h)) if (mine.has(keyOf(px, py))) { blocks++; break; }
      let adj = 0; for (const [cx, cy] of cs) for (const dd of Object.values(DIRS)) if (occ.has(keyOf(cx + dd.x, cy + dd.y))) adj++;
      const score = blocks * 3 + adj * 0.6 + rng() * 2;
      if (score > bestScore) { bestScore = score; best = cand; }
    }
    if (!best) return null;
    placed.push(best); for (const [cx, cy] of cells(best)) occ.add(keyOf(cx, cy));
    out.push({ id: it.id, x: best.x, y: best.y, d: best.d });
  }
  return out;
}

function buildQueue(rng, normal, p) {
  const n = normal.length;
  // renk atama
  const colors = [];
  const pool = [];
  for (let c = 0; c < p.colors; c++) pool.push(c);
  rng.shuffle(pool);
  for (let i = 0; i < n; i++) {
    let c = i < pool.length ? pool[i] : rng.pick(pool);
    if (i > 0 && c === colors[i - 1] && p.colors > 1 && rng() < 0.7) c = (c + 1 + rng.int(p.colors - 1)) % p.colors;
    colors.push(c);
  }
  rng.shuffle(colors);
  normal.forEach((b, i) => { b.c = colors[i]; });
  // Grup boyutu açık park kapasitesini aşmaz: bütün grup çıkış sırasıyla
  // park ederse yolcuların tamamı binebilir. Karışık sıra, kısa vadeli
  // doğru renk seçimini her zaman en iyi hamle olmaktan çıkarır.
  const queue = [];
  let i = 0;
  while (i < n) {
    const max = Math.min(n - i, p.slots, p.window);
    const width = max <= 1 ? 1 : rng.range(p.mixed ? Math.max(2, max - 1) : 1, max);
    const group = normal.slice(i, i + width).map(b => ({ c: b.c, left: b.s ?? seatsOf(b.l, false) }));
    if (width === 1) {
      for (let k = 0; k < group[0].left; k++) queue.push(group[0].c);
    } else {
      // Önce grubun sonlarına doğru bulunan araçların yolcularını gösterebilir.
      // Küçük parçalı geçişler, park alanı üzerinde gerçek planlama gerektirir.
      if (p.mixed) group.reverse();
      while (group.some(g => g.left)) {
        for (const g of group) {
          if (!g.left) continue;
          const chunk = Math.min(g.left, rng.range(1, p.mixed ? 2 : 3));
          for (let k = 0; k < chunk; k++) queue.push(g.c);
          g.left -= chunk;
        }
        if (p.mixed && rng() < 0.45) rng.shuffle(group);
      }
    }
    i += width;
  }
  return queue;
}

export function genStage(seed, p) {
  const rng = makeRng(seed);
  const { normal, vips } = genBuses(rng, p);
  // Minibüs kapasitesini kuyruk üretiminden önce belirle: her renk için
  // yolcu/koltuk sayısı ve karışık grupların çözüm garantisi korunur.
  if (p.mini) for (const b of normal) if (rng() < p.mini) b.s = capOf(b.l) - 1;
  const queue = buildQueue(rng, normal, p);
  const buses = [...normal, ...vips];
  // id'leri karıştır (çözüm sırası ipucu vermesin); par = çözüm sırası (id listesi)
  const idxs = buses.map((_, i) => i);
  rng.shuffle(idxs);
  const outBuses = idxs.map((orig) => ({ ...buses[orig] }));
  const par = normal.map((_, i) => idxs.indexOf(i));
  const clean = outBuses.map((b) => (b.v ? { v: 1, l: b.l, d: b.d, x: b.x, y: b.y } : { c: b.c, l: b.l, d: b.d, x: b.x, y: b.y, ...(b.s ? { s: b.s } : {}) }));
  return { w: p.w, h: p.h, buses: clean, queue, par, boardingWindow: p.boardingWindow ?? 3 };
}

// ------------------------ Seviye tablosu ------------------------
export function levelParams(n) {
  // Toplam araç hedefi, tek sahnede telefon ekranını aşırı küçültmemek için
  // gerektiğinde 2/3 aşamaya bölünür. Tek aşama en çok 22 araç (DFS maskesi güvenli).
  const special = n >= 5 && n % 5 === 0;
  let total, colors, slots, boardingWindow, target;
  if (n <= 3) { total = [3, 6, 5][n - 1] || 3; colors = 3; slots = n === 2 ? 3 : 4; boardingWindow = 3; target = .95; }
  else if (n <= 10) { total = 10 + Math.floor((n - 4) * 6 / 6); colors = n >= 7 ? 4 : 3; slots = special ? 3 : 4; boardingWindow = 3; target = special ? .65 : .88; }
  else if (n <= 20) { total = 16 + Math.floor((n - 11) * 6 / 9); colors = n >= 15 ? 5 : 4; slots = special ? 3 : 4; boardingWindow = 2; target = special ? .50 : .72; }
  else if (n <= 40) { total = 22 + Math.floor((n - 21) * 8 / 19); colors = n >= 30 ? 6 : 5; slots = 3; boardingWindow = special ? 1 : 2; target = special ? .38 : .63; }
  else if (n <= 60) { total = 28 + Math.floor((n - 41) * 8 / 19); colors = n >= 50 ? 7 : 6; slots = 3; boardingWindow = special ? 1 : 2; target = special ? .32 : .58; }
  else if (n <= 100) { total = 35 + Math.floor((n - 61) * 10 / 39); colors = 7; slots = n >= 76 && special ? 2 : 3; boardingWindow = special ? 1 : 2; target = special ? .30 : .55; }
  else { total = 40 + Math.min(20, Math.floor((n - 101) / 4)); colors = 7; slots = special && n % 10 === 0 ? 2 : 3; boardingWindow = special ? 1 : 2; target = special ? .30 : .52; }
  // 21+ aşamalar arasında doğal mola; 45+ üç aşama.
  const numStages = n <= 20 ? 1 : Math.max(2, Math.ceil(total / 22));
  const stages = Array.from({length:numStages}, (_, i) => {
    const count = Math.floor(total / numStages) + (i < total % numStages ? 1 : 0);
    const w = count <= 7 ? 5 : count <= 12 ? 6 : count <= 19 ? 7 : 8;
    const h = count <= 7 ? 5 : count <= 10 ? 6 : count <= 15 ? 7 : 8;
    return { w, h, count, colors: Math.min(colors, count), slots, boardingWindow,
      lens: {1: 2, 2: 4, 3: 3, 4: 1}, vip: 0, window: slots, mixed: n >= 4,
      mini: n >= 6 ? Math.min(.30, .12 + n * .006) : 0,
      target: Math.pow(target, 1 / numStages), special };
  });
  return { stages, extra: { special, total } };
}

export const difficultyOf = n => n <= 3 ? 'tutorial' : n <= 10 ? 'easy' : n <= 20 ? 'normal' : n <= 40 ? 'hard' : n <= 75 ? 'expert' : n <= 100 ? 'master' : 'endless';

/** Elle tasarlanan eğitim seviyesi 1 */
export function tutorialLevel1() {
  const stage = {
    w: 4, h: 4,
    buses: [
      { c: 1, l: 2, d: 'L', x: 0, y: 0 },   // kırmızı: yolu açık
      { c: 0, l: 3, d: 'U', x: 1, y: 1 },   // mavi: kırmızı engelliyor
      { c: 3, l: 2, d: 'R', x: 2, y: 3 },   // yeşil: yolu açık
    ],
    queue: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 3, 3, 3, 3],
  };
  stage.par = [0, 1, 2];
  return { stages: [stage], slotsBase: 4 };
}

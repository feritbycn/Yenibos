// Saf oyun motoru (çizimden bağımsız). Oyun, çözücü ve testler aynı kuralları kullanır.
//
//  * Yolcular kapalı bir BANTTA (ring) döner. Kapasite bölüme göre değişir (stage.cap, en çok 176).
//  * Bant alt ortadaki KAPI'dan geçerken, rengi park etmiş bir araçla eşleşen yolcu iner ve araca biner.
//  * Boşalan yerler önce SOL, sol bitince SAĞ kuyruktan dolar.
//  * Tahtadaki araç yalnızca oku yönünde, önü boşsa çıkar ve boş bir park yerine geçer. Dolan araç gider, yer açılır.
//  * Tüneller sırayla araç çıkarır: öndeki araç gitmeden arkadaki görünmez.
import { VEHICLES, SLOTS_TOTAL, SLOTS_BASE, RING_ROWS, RING_LANES, lanesFor } from './config.js';

export const RING_MAX = RING_ROWS * RING_LANES;
export const capOf = (s) => s.ring.length;
export const DIRS = {
  U: { x: 0, y: -1, horiz: false }, D: { x: 0, y: 1, horiz: false },
  L: { x: -1, y: 0, horiz: true }, R: { x: 1, y: 0, horiz: true },
};
export const seatsOf = (len) => VEHICLES[len].seats;
export const clone = (s) => JSON.parse(JSON.stringify(s));

/** Kısaltılmış yolcu akışını ([renk, adet] çiftleri) açar. */
export function expand(runs) { const out = []; for (const [c, n] of runs) for (let i = 0; i < n; i++) out.push(c); return out; }

export function makeState(stage, opts = {}) {
  const buses = stage.buses.map((b, i) => ({
    id: i, color: b.c, len: b.l, dir: b.d, x: b.x, y: b.y, seats: seatsOf(b.l), boarded: 0,
    st: b.g === undefined ? 'board' : 'garage', garage: b.g ?? -1, slot: -1, arrived: false, order: 0, hidden: !!b.q,
  }));
  const garages = (stage.garages || []).map((g, i) => ({ id: i, x: g.x, y: g.y, dir: g.d, queue: buses.filter((b) => b.garage === i).map((b) => b.id) }));
  const stream = expand(stage.flow);
  const cap = stage.cap || RING_MAX, lanes = lanesFor(cap); const ring = new Array(cap).fill(-1);
  const n0 = Math.min(cap, stream.length); for (let i = 0; i < n0; i++) ring[i] = stream[i];
  const rest = stream.slice(n0);
  // sağ kuyruk: sonda gelecek yolcular (sol bitince devreye girer)
  const cut = Math.max(0, Math.ceil((rest.length * 0.6) / lanes) * lanes);
  const open = opts.slotsOpen ?? SLOTS_BASE;
  const s = {
    w: stage.w, h: stage.h, lanes, buses, garages, ring, feedL: rest.slice(0, cut), feedR: rest.slice(cut), li: 0, ri: 0,
    slotOpen: Array.from({ length: SLOTS_TOTAL }, (_, i) => i < open), slots: new Array(SLOTS_TOTAL).fill(null), vipSlot: null,
    total: stream.length, done: 0, moves: 0, seq: 1,
  };
  releaseGarages(s); reveal(s);
  return s;
}
/** Gizli (?) araçların rengi, önü açıldığı an ortaya çıkar. Yeni açılanları döndürür. */
export function reveal(s) { const out = []; for (const b of s.buses) if (b.hidden && (b.st === 'parked' || b.st === 'gone' || isFree(s, b))) { b.hidden = false; out.push(b.id); } return out; }

// ------------------------------------------------------------------ tahta geometrisi (ince ızgara: araç eni = 2 hücre)
export function rectOf(b) { const hz = DIRS[b.dir].horiz; return { x: b.x, y: b.y, w: hz ? b.len : 2, h: hz ? 2 : b.len }; }
/** Aracın çıkış koridoru (tahtanın dışına kadar). */
export function lane(b, W = 1e4, H = 1e4) {
  const r = rectOf(b);
  switch (b.dir) {
    case 'L': return { x: -99, y: r.y, w: r.x + 99, h: 2 };
    case 'R': return { x: r.x + r.w, y: r.y, w: W, h: 2 };
    case 'U': return { x: r.x, y: -99, w: 2, h: r.y + 99 };
    default: return { x: r.x, y: r.y + r.h, w: 2, h: H };
  }
}
export const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** b aracının önündeki boşluk (o aracına kadar, hücre). */
export function gapTo(b, o) {
  const r = rectOf(b), q = rectOf(o);
  return b.dir === 'L' ? r.x - (q.x + q.w) : b.dir === 'R' ? q.x - (r.x + r.w) : b.dir === 'U' ? r.y - (q.y + q.h) : q.y - (r.y + r.h);
}
/** Yolu kesen araçlar, en yakından uzağa. */
export function blockers(s, b) {
  const l = lane(b); const out = [];
  for (const o of s.buses) if (o.id !== b.id && o.st === 'board' && hit(l, rectOf(o))) out.push(o);
  return out.sort((p, q) => gapTo(b, p) - gapTo(b, q)).map((o) => o.id);
}
export const isFree = (s, b) => b.st === 'board' && blockers(s, b).length === 0;
export const movableBuses = (s) => s.buses.filter((b) => isFree(s, b));
export function freeSlotCount(s) { let n = 0; for (let i = 0; i < SLOTS_TOTAL; i++) if (s.slotOpen[i] && s.slots[i] === null) n++; return n; }
export function slotFor(s) { for (let i = 0; i < SLOTS_TOTAL; i++) if (s.slotOpen[i] && s.slots[i] === null) return i; return -1; }

/** Ağzı boşalan tünellerden sıradaki aracı çıkarır. Çıkan araçların listesini döndürür. */
export function releaseGarages(s) {
  const out = [];
  for (const g of s.garages) {
    if (!g.queue.length) continue;
    if (s.buses.some((b) => b.garage === g.id && b.st === 'board')) continue;
    const b = s.buses[g.queue[0]];
    if (s.buses.some((o) => o.st === 'board' && hit(rectOf(o), rectOf(b)))) continue;
    g.queue.shift(); b.st = 'board'; out.push({ garage: g.id, id: b.id });
  }
  return out;
}

function park(s, b, slot) { b.st = 'parked'; b.slot = slot; b.arrived = false; b.order = s.seq++; if (slot === 'V') s.vipSlot = b.id; else s.slots[slot] = b.id; s.moves++; }

/** Araca dokunma. */
export function tap(s, id) {
  const b = s.buses[id];
  if (!b || b.st !== 'board') return { ok: false, reason: 'invalid' };
  const bl = blockers(s, b);
  if (bl.length) return { ok: false, reason: 'blocked', blockers: bl };
  const slot = slotFor(s);
  if (slot < 0) return { ok: false, reason: 'noslot' };
  park(s, b, slot);
  const released = releaseGarages(s); return { ok: true, slot, released, revealed: reveal(s) };
}
/** Çağır: yolu kapalı olsa bile araç park yerine gelir. */
export function callBus(s, id) {
  const b = s.buses[id]; if (!b || b.st !== 'board') return { ok: false, reason: 'invalid' };
  const slot = slotFor(s); if (slot < 0) return { ok: false, reason: 'noslot' };
  park(s, b, slot); const released = releaseGarages(s); return { ok: true, id, slot, released, revealed: reveal(s) };
}
/** VIP: araç bandın ortasındaki adaya iner; rengindeki yolcuyu her yerden alır. */
export function vipSend(s, id) {
  const b = s.buses[id]; if (!b || b.st !== 'board') return { ok: false, reason: 'invalid' };
  if (s.vipSlot !== null) return { ok: false, reason: 'vipfull' };
  park(s, b, 'V'); const released = releaseGarages(s); return { ok: true, id, released, revealed: reveal(s) };
}
/** Kalan yolcu sayısı (renk → adet): bant + kuyruklar. */
export function remaining(s) { const c = {}; const add = (x) => { if (x >= 0) c[x] = (c[x] || 0) + 1; }; s.ring.forEach(add); for (let i = s.li; i < s.feedL.length; i++) add(s.feedL[i]); for (let i = s.ri; i < s.feedR.length; i++) add(s.feedR[i]); return c; }
/**
 * Ekstra VIP araç: dışarıdan gelir, seçilen renkten yolcu toplar. Koltuk = yolcu dengesi için aynı renkten bir aracın
 * KALAN koltuk ihtiyacını devralır ve o aracı sistemden çıkarır (eşdeğer). Park etmiş, kısmen dolu eşdeğer o anki yolcularıyla kalkar.
 */
export function vipExtraTargets(s, color) { return s.buses.filter((b) => b.color === color && !b.extra && (b.st === 'board' || b.st === 'garage' || (b.st === 'parked' && b.slot !== 'V' && b.boarded < b.seats))).map((b) => b.id); }
export function vipExtra(s, color, targetId) {
  if (s.vipSlot !== null) return { ok: false, reason: 'vipfull' };
  const c = vipExtraTargets(s, color); const id = targetId ?? c[0]; if (!c.includes(id)) return { ok: false, reason: 'nocolor' };
  const t = s.buses[id], was = t.st, wasSlot = t.slot, need = t.seats - t.boarded;
  const v = { id: s.buses.length, color, len: need > 48 ? 5 : need > 32 ? 4 : 3, dir: 'L', x: 0, y: 0, seats: need, boarded: 0, st: 'parked', garage: -1, slot: 'V', arrived: false, order: 0, hidden: false, extra: true };
  if (was === 'parked') { if (t.boarded > 0) t.seats = t.boarded; else { s.slots[t.slot] = null; t.st = 'gone'; t.slot = -1; } }
  else { if (was === 'garage') { const q = s.garages[t.garage].queue; q.splice(q.indexOf(id), 1); } t.st = 'gone'; }
  s.buses.push(v); v.order = s.seq++; s.vipSlot = v.id; s.moves++;
  const released = releaseGarages(s); return { ok: true, id: v.id, target: id, was, wasSlot, released, revealed: reveal(s) };
}
export function markArrived(s, id) { s.buses[id].arrived = true; }

/** Bu renkten yolcu alabilecek araç (önce VIP, sonra en önce park eden). */
export function busFor(s, color) {
  let best = null;
  for (const id of [s.vipSlot, ...s.slots]) {
    if (id === null) continue; const b = s.buses[id];
    if (b.color === color && b.arrived && b.boarded < b.seats && (!best || (best.slot !== 'V' && b.order < best.order))) best = b;
  }
  return best;
}
/** Banttaki i. yerdeki yolcu inebiliyorsa bindirir. */
export function boardAt(s, i) {
  const c = s.ring[i]; if (c < 0) return null;
  const b = busFor(s, c); if (!b) return null;
  s.ring[i] = -1; b.boarded++; s.done++;
  return b;
}
export const leftCount = (s) => s.feedL.length - s.li;
export const rightCount = (s) => s.feedR.length - s.ri;
/** Boş yeri kuyruktan doldurur. side: 'L' | 'R'. Sağ kuyruk yalnızca sol bitince çalışır. */
export function fillAt(s, i, side) {
  if (s.ring[i] >= 0) return false;
  if (side === 'L') { if (!leftCount(s)) return false; s.ring[i] = s.feedL[s.li++]; return true; }
  if (leftCount(s) || !rightCount(s)) return false;
  s.ring[i] = s.feedR[s.ri++]; return true;
}
/** VIP ya da kurtarma: verilen araca bandın/kuyruğun herhangi bir yerinden bir yolcu alır. */
export function takeAnywhere(s, id) {
  const b = s.buses[id]; if (b.boarded >= b.seats) return null;
  let at = s.ring.indexOf(b.color), from = 'ring';
  if (at >= 0) s.ring[at] = -1;
  else {
    at = s.feedL.indexOf(b.color, s.li); from = 'L';
    if (at >= 0) s.feedL.splice(at, 1);
    else { at = s.feedR.indexOf(b.color, s.ri); from = 'R'; if (at < 0) return null; s.feedR.splice(at, 1); }
  }
  b.boarded++; s.done++;
  return { from, at };
}
export function depart(s, id) {
  const b = s.buses[id]; if (b.st !== 'parked') return;
  if (b.slot === 'V') s.vipSlot = null; else s.slots[b.slot] = null;
  b.st = 'gone'; b.slot = -1;
}
export function unlockSlot(s) { const i = s.slotOpen.indexOf(false); if (i >= 0) s.slotOpen[i] = true; return i; }

/** Bant dönmeye devam ederse kendiliğinden bir şey olacak mı? (binecek yolcu ya da dolacak boşluk) */
export function pending(s) {
  const cols = new Set(); let empty = false;
  for (const c of s.ring) if (c < 0) empty = true; else cols.add(c);
  if (empty && (leftCount(s) || rightCount(s))) return true;
  for (const id of [s.vipSlot, ...s.slots]) { if (id === null) continue; const b = s.buses[id]; if (!b.arrived || b.boarded >= b.seats || cols.has(b.color)) return true; }
  return false;
}
/** Animasyonsuz: bant durulana kadar oynatır (test ve çözücü için). */
export function settle(s) {
  for (const b of s.buses) if (b.st === 'parked') b.arrived = true;
  for (let guard = 0; guard < 5000; guard++) {
    let ch = false;
    if (s.vipSlot !== null) while (takeAnywhere(s, s.vipSlot)) ch = true;
    const N = s.ring.length; for (let i = 0; i < N; i++) if (boardAt(s, i)) ch = true;
    for (let i = 0; i < N; i++) if (fillAt(s, i, 'L') || fillAt(s, i, 'R')) ch = true;
    for (const b of s.buses) if (b.st === 'parked' && b.boarded >= b.seats) { depart(s, b.id); ch = true; }
    if (!ch) return s;
  }
  return s;
}
/** Bant durulduktan sonra sonucu değerlendirir. */
export function evaluate(s) {
  if (s.done >= s.total) return { status: 'won' };
  if (pending(s)) return { status: 'playing' };
  if (freeSlotCount(s) === 0) return { status: 'lost', reason: 'noslot' };
  if (!movableBuses(s).length) return { status: 'lost', reason: 'stuck' };
  return { status: 'playing' };
}

/** Karıştır: kalan yolcuları yeniden dizer. Önce park etmiş araçların, sonra yolu açık araçların yolcuları banda gelir. Sayılar değişmez. */
export function shufflePassengers(s, rng) {
  const all = [...s.ring.filter((c) => c >= 0), ...s.feedL.slice(s.li), ...s.feedR.slice(s.ri)];
  const cnt = {}; for (const c of all) cnt[c] = (cnt[c] || 0) + 1;
  const front = [], CAP = s.ring.length, LN = s.lanes;
  const want = (c, n) => { n = Math.min(n, cnt[c] || 0, CAP - front.length); for (let i = 0; i < n; i++) front.push(c); if (n > 0) cnt[c] -= n; };
  for (const id of s.slots) if (id !== null) want(s.buses[id].color, s.buses[id].seats - s.buses[id].boarded);
  for (const b of rng.shuffle(movableBuses(s))) want(b.color, b.seats);
  const rest = []; const c2 = { ...cnt };                       // geri kalanlar eski sırasını korur (sondan alınarak)
  for (let i = all.length - 1; i >= 0; i--) if (c2[all[i]] > 0) { c2[all[i]]--; rest.unshift(all[i]); }
  // bandın içi: dörderli sıralar hâlinde karışık
  const need = Math.min(CAP, all.length) - front.length; const ringList = front.concat(rest.splice(0, need)).sort((a, b) => a - b);
  const rows = []; for (let i = 0; i < ringList.length; i += LN) rows.push(ringList.slice(i, i + LN));
  const mixed = rng.shuffle(rows).flat();
  s.ring = Array.from({ length: CAP }, (_, i) => mixed[i] ?? -1);
  const cut = Math.ceil((rest.length * 0.6) / LN) * LN;
  s.feedL = rest.slice(0, cut); s.feedR = rest.slice(cut); s.li = 0; s.ri = 0;
}

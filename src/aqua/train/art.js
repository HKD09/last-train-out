// Everything on the train that is drawn rather than modelled, on canvas: the driving car's livery panel (champagne
// beige with the teal fish-scale fade and the teal bar), the front face (teal shell round a black face, grilles),
// car numbers, the screen-glass print, the stickers-and-maps atlas, and the live displays (the line display over
// each door, the destination displays). Marathi above English, as in the stations. Operator: our own "MBR".
import * as THREE from 'three';
import { LINE3, PALETTE } from '../theme.js';
import { MR, EN, drawMark, tex } from '../signs.js';

export const TEAL = '#2bb7b3', TEAL_IN = '#36b4aa', BEIGE = '#d8c4a4', BLACK = '#0b0c0d';

export function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rr(x, X, Y, w, h, r) { x.beginPath(); x.roundRect(X, Y, w, h, r); }
function text(ctx, s, X, Y, { font = EN, size = 40, weight = 600, color = '#fff', align = 'left', base = 'alphabetic', maxW } = {}) {
  ctx.font = `${weight} ${size}px ${font}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base;
  if (maxW) { const w = ctx.measureText(s).width; if (w > maxW) { ctx.save(); ctx.translate(X, Y); ctx.scale(maxW / w, 1); ctx.fillText(s, 0, 0); ctx.restore(); return; } }
  ctx.fillText(s, X, Y);
}

// Fish scales (seigaiha): rows of discs drawn back to front, each ringed by a thin gap, so the lower row covers the
// lower half of the row above and only scale-shaped tops show. size(u, v) in 0..1 gives the disc radius as a share
// of the full size, so the pattern fades out into separate dots and then nothing.
function scales(x, X0, Y0, W, H, pitch, color, size, gap = 0.16) {
  const rows = Math.ceil(H / (pitch * 0.5)) + 2, cols = Math.ceil(W / pitch) + 2;
  for (let j = 0; j < rows; j++) {
    const yy = Y0 + j * pitch * 0.5, off = j % 2 ? pitch * 0.5 : 0;
    for (let i = -1; i < cols; i++) {
      const xx = X0 + i * pitch + off, k = size((xx - X0) / W, (yy - Y0) / H); if (k <= 0.02) continue;
      const r = pitch * 0.62 * k;
      x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(xx, yy, r + pitch * gap * k, 0, Math.PI * 2); x.fill();
      x.globalCompositeOperation = 'source-over'; x.fillStyle = color; x.beginPath(); x.arc(xx, yy, r, 0, Math.PI * 2); x.fill();
    }
  }
  x.globalCompositeOperation = 'source-over';
}

// The driving car's beige panel, cab to the right. Covers u: zA..zB (metres along the side), v: 0.16..1.98 m.
// Alpha is 0 outside the panel. Returns { texture, w, h } in metres.
// W: panel length (m); hole: the cab window in panel metres { u0, u1, v0, v1, r } (cleared to transparent)
export function liveryPanel(W = 1.62, hole = null) {
  const H = 1.82, ppm = 600, c = cv(Math.round(W * ppm), Math.round(H * ppm)), x = c.getContext('2d');
  const X = (m) => m * ppm, Y = (m) => (H - m) * ppm; // m measured from the panel bottom (y = 0.16 on the car)
  // panel outline: vertical left edge low down, slanting right above the bar, full height at the nose end
  const barY0 = 0.2, barY1 = 0.6; // bar 0.36..0.76 m above the floor
  const path = () => { x.beginPath(); x.moveTo(X(0), Y(0)); x.lineTo(X(W), Y(0)); x.lineTo(X(W), Y(H)); x.lineTo(X(0.62), Y(H)); x.lineTo(X(0.05), Y(barY1 + 0.05)); x.lineTo(X(0), Y(barY1)); x.closePath(); };
  path(); x.fillStyle = BEIGE; x.fill();
  // a soft sheen gradient in the paint (it is a metallic champagne)
  const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, 'rgba(255,250,240,0.10)'); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(60,40,20,0.10)');
  path(); x.fillStyle = g; x.fill();
  // teal scales fading from the panel's left edge into the beige, above and below the bar
  x.save(); path(); x.clip();
  const fade = (u) => Math.max(0, 1 - Math.pow(u / 0.5, 1.15));
  scales(x, X(0), Y(H), X(W), (H - barY1) * ppm, 34, TEAL, (u, v) => fade(u - Math.max(0, (1 - v) * 0.05)), 0.12);
  scales(x, X(0), Y(barY0), X(W), barY0 * ppm, 34, TEAL, (u) => fade(u), 0.12);
  x.restore();
  // the teal bar with a black outline, its nose end cut on a slant, our mark on it
  const bx1 = W - 0.12, sl = 0.16;
  const bar = (inset) => { x.beginPath(); x.moveTo(X(-0.01), Y(barY1 - inset)); x.lineTo(X(bx1 - inset), Y(barY1 - inset)); x.lineTo(X(bx1 - sl - inset * 0.3), Y(barY0 + inset)); x.lineTo(X(-0.01), Y(barY0 + inset)); x.closePath(); };
  bar(0); x.fillStyle = '#101214'; x.fill(); bar(0.022); x.fillStyle = TEAL; x.fill();
  const ms = 0.24 * ppm; x.save(); x.translate(X(bx1 - 0.58), Y(barY1 - 0.08)); drawMark(x, 0, 0, ms, { label: false, bg: '#ffffff' }); x.restore();
  // recolour the mark's waves teal (drawMark draws them white): redraw on top
  { const s = ms, cx = X(bx1 - 0.58) + s / 2, top = Y(barY1 - 0.08) + s * 0.3; x.strokeStyle = TEAL; x.lineWidth = s * 0.07; x.lineCap = 'round'; for (let i = 0; i < 3; i++) { const yy = top + i * s * 0.18; x.beginPath(); for (let k = 0; k <= 40; k++) { const t = k / 40, xx = cx - s * 0.3 + t * s * 0.6; const v = yy + Math.sin(t * Math.PI * 3 + i * 0.6) * s * 0.06; k ? x.lineTo(xx, v) : x.moveTo(xx, v); } x.stroke(); } }
  if (hole) { x.globalCompositeOperation = 'destination-out'; rr(x, X(hole.u0), Y(hole.v1), (hole.u1 - hole.u0) * ppm, (hole.v1 - hole.v0) * ppm, hole.r * ppm); x.fill(); x.globalCompositeOperation = 'source-over'; }
  const t = tex(c); t.anisotropy = 8;
  return { texture: t, w: W, h: H };
}

// Front face, seen head-on: u across (x from -1.6 to 1.6 m), v up (y from -0.6 to 3.0 m). Teal shell, black face
// with the windscreen opening, headlight rings, lower grilles and the coupler pocket.
export const NOSE_UV = { x0: -1.6, x1: 1.6, y0: -0.6, y1: 3.0 };
export function noseFace() {
  const W = 1024, H = 1152, c = cv(W, H), x = c.getContext('2d');
  const U = NOSE_UV, X = (m) => (m - U.x0) / (U.x1 - U.x0) * W, Y = (m) => (U.y1 - m) / (U.y1 - U.y0) * H, S = W / (U.x1 - U.x0);
  x.fillStyle = TEAL; x.fillRect(0, 0, W, H);
  // black face: nearly the full width at the top (destination band, windscreen, the corner windows), teal wings down the
  // sides that widen to hold the headlights, black again down the middle to the coupler
  x.fillStyle = BLACK; x.beginPath();
  x.moveTo(X(-1.36), Y(2.3)); x.quadraticCurveTo(X(-1.3), Y(2.95), X(-0.7), Y(3.0)); x.lineTo(X(0.7), Y(3.0)); x.quadraticCurveTo(X(1.3), Y(2.95), X(1.36), Y(2.3));
  x.lineTo(X(1.18), Y(1.15)); x.quadraticCurveTo(X(1.1), Y(0.86), X(0.86), Y(0.72)); x.lineTo(X(0.7), Y(0.2)); x.quadraticCurveTo(X(0.66), Y(-0.05), X(0.52), Y(-0.1)); x.lineTo(X(0.46), Y(-0.62));
  x.lineTo(X(-0.46), Y(-0.62)); x.lineTo(X(-0.52), Y(-0.1)); x.quadraticCurveTo(X(-0.66), Y(-0.05), X(-0.7), Y(0.2)); x.lineTo(X(-0.86), Y(0.72)); x.quadraticCurveTo(X(-1.1), Y(0.86), X(-1.18), Y(1.15)); x.closePath(); x.fill();
  // the black of the windscreen frame and of the corner windows is a little glossier and greyer than the face
  x.fillStyle = '#15191b'; rr(x, X(-0.7), Y(2.32), 1.4 * S, 1.16 * S, 0.08 * S); x.fill();
  for (const s of [-1, 1]) { x.beginPath(); x.moveTo(X(s * 0.8), Y(2.3)); x.lineTo(X(s * 1.3), Y(2.25)); x.lineTo(X(s * 1.12), Y(1.3)); x.lineTo(X(s * 0.8), Y(1.25)); x.closePath(); x.fillStyle = '#101416'; x.fill(); }
  // our mark under the windscreen (the real train carries its operator's logo here)
  { const ms = 0.26 * S; drawMark(x, X(0) - ms / 2, Y(0.95), ms, { label: false, bg: TEAL }); }
  // two small white marker lamps at the ends of the destination band
  for (const s of [-1, 1]) { x.fillStyle = '#e8eef0'; x.beginPath(); x.arc(X(s * 0.78), Y(2.55), 0.035 * S, 0, 7); x.fill(); }
  // a fine light edge where the black meets the teal (the panel joint)
  x.strokeStyle = 'rgba(255,255,255,0.12)'; x.lineWidth = 2; x.stroke();
  // headlight bezels: dark rings with a chrome lip (the lamps themselves are geometry)
  for (const s of [-1, 1]) {
    const cx = X(s * 1.12), cy = Y(0.42), r = 0.15 * S;
    x.fillStyle = '#0d1a1a'; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#9fb3b2'; x.lineWidth = 0.012 * S; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
  }
  // lower grilles, black with horizontal louvres
  for (const s of [-1, 1]) {
    const gx0 = X(s > 0 ? 0.74 : -1.2), gw = 0.46 * S, gy = Y(-0.16), gh = 0.34 * S;
    x.fillStyle = '#060707'; rr(x, gx0, gy, gw, gh, 0.04 * S); x.fill();
    x.fillStyle = '#2a2e30'; for (let k = 0; k < 7; k++) x.fillRect(gx0 + 0.02 * S, gy + 0.035 * S + k * 0.047 * S, gw - 0.04 * S, 0.012 * S);
  }
  // panel joints in the teal shell
  x.strokeStyle = 'rgba(0,40,40,0.35)'; x.lineWidth = 2;
  x.beginPath(); x.moveTo(X(-1.6), Y(-0.14)); x.lineTo(X(1.6), Y(-0.14)); x.stroke();
  // small marker lamps and a horn grille in the brow
  x.fillStyle = '#1c2324'; rr(x, X(-0.12), Y(2.92), 0.24 * S, 0.06 * S, 0.02 * S); x.fill();
  const t = tex(c); t.anisotropy = 8; return t;
}

// Car numbers on the teal band (black), one cell per car: like "04D1" on the real train, ours read "03A1" etc.
export function carNumbers(labels) {
  const cw = 512, ch = 128, c = cv(cw, ch * labels.length), x = c.getContext('2d');
  labels.forEach((s, i) => { text(x, s, cw / 2, i * ch + ch * 0.78, { size: 104, weight: 700, color: '#0c0d0e', align: 'center' }); });
  const t = tex(c); return { texture: t, rows: labels.length };
}

// Screen glass at the bench ends: dark fish scales dense at the bottom, fading out upwards. Alpha = print.
export function screenPrint() {
  const W = 512, H = 1024, c = cv(W, H), x = c.getContext('2d');
  scales(x, 0, H * 0.22, W, H * 0.8, 62, '#26292c', (u, v) => Math.min(1, Math.max(0, (v - 0.02) / 0.62)) ** 0.8, 0.11);
  const t = tex(c); return t;
}

// ------------------------------------------------------------------ the atlas of stickers, maps and labels
// Cells (in a 2048 x 2048 canvas): name -> [u0, v0, u1, v1] for geometry UVs.
export function interiorAtlas(stops) {
  const S = 2048, c = cv(S, S), x = c.getContext('2d'); const cells = {};
  x.fillStyle = '#e9e6df'; x.fillRect(0, 0, S, S);
  const cell = (name, X0, Y0, w, h, draw) => { x.save(); x.beginPath(); x.rect(X0, Y0, w, h); x.clip(); x.translate(X0, Y0); draw(w, h); x.restore(); cells[name] = [X0 / S, 1 - (Y0 + h) / S, (X0 + w) / S, 1 - Y0 / S]; };
  // route map strip (above the windows): the whole line, teal dotted, Marathi above English, our stops marked
  cell('route', 0, 0, 2048, 256, (w, h) => {
    x.fillStyle = '#f4f2ec'; x.fillRect(0, 0, w, h);
    x.fillStyle = PALETTE.signBlack; x.fillRect(0, 0, 190, h); drawMark(x, 22, 46, 146, { label: true });
    text(x, 'मार्ग नकाशा · Route map', 216, 44, { font: MR, size: 30, weight: 600, color: '#1f2326' });
    text(x, 'अ‍ॅक्वा लाईन ३ · Aqua Line 3', 1840, 44, { font: MR, size: 28, weight: 600, color: PALETTE.aqua, align: 'right' });
    const x0 = 250, x1 = 1990, ly = 150, n = LINE3.length;
    x.fillStyle = PALETTE.aqua; for (let xx = x0; xx <= x1; xx += 9) { x.beginPath(); x.arc(xx, ly, 3.2, 0, 7); x.fill(); }
    LINE3.forEach((s, i) => {
      const xx = x0 + (x1 - x0) * i / (n - 1), big = stops.includes(i);
      x.fillStyle = big ? '#ffffff' : PALETTE.aqua; x.strokeStyle = big ? PALETTE.aqua : '#ffffff'; x.lineWidth = big ? 5 : 2;
      x.beginPath(); x.arc(xx, ly, big ? 10 : 7, 0, 7); x.fill(); x.stroke();
      x.save(); x.translate(xx - 4, ly - 18); x.rotate(-Math.PI * 0.3);
      text(x, s[0], 0, -2, { font: MR, size: 17, weight: 600, color: '#1f2326' }); text(x, s[1], 0, 16, { size: 13, weight: 500, color: '#3b4044' });
      x.restore();
    });
    text(x, 'आपण या मार्गावर आहात · This train runs the whole line', 250, 236, { font: MR, size: 22, weight: 500, color: '#555' });
  });
  // emergency intercom label (green, two languages) and the instruction sticker under it
  cell('intercomTop', 0, 260, 256, 96, (w, h) => { x.fillStyle = '#1f8f4d'; x.fillRect(0, 0, w, h); text(x, 'आपत्कालीन आंतर संवाद', w / 2, 40, { font: MR, size: 22, weight: 600, align: 'center' }); text(x, 'Emergency Intercom', w / 2, 76, { size: 22, weight: 600, align: 'center' }); });
  cell('intercomInfo', 260, 260, 128, 320, (w, h) => {
    x.fillStyle = '#1f8f4d'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff';
    for (let k = 0; k < 6; k++) { x.fillStyle = k % 2 ? '#ffd23a' : '#fff'; x.fillRect(10, 18 + k * 48, 18, 18); x.fillStyle = 'rgba(255,255,255,0.85)'; for (let l = 0; l < 3; l++) x.fillRect(36, 18 + k * 48 + l * 9, 76 - l * 14, 4); }
  });
  cell('emergency', 392, 260, 160, 96, (w, h) => { x.fillStyle = '#f2b31b'; x.fillRect(0, 0, w, h); text(x, 'आपत्कालीन', w / 2, 40, { font: MR, size: 24, weight: 700, color: '#1a1a1a', align: 'center' }); text(x, 'EMERGENCY', w / 2, 78, { size: 26, weight: 800, color: '#c0201b', align: 'center' }); });
  // door: do not lean (teal sticker at the top of the door window), mind the gap, door warning
  cell('noLean', 560, 260, 384, 96, (w, h) => {
    x.fillStyle = PALETTE.aqua; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.beginPath(); x.arc(50, 48, 34, 0, 7); x.fill();
    x.strokeStyle = '#d0201b'; x.lineWidth = 7; x.beginPath(); x.arc(50, 48, 30, 0, 7); x.moveTo(29, 27); x.lineTo(71, 69); x.stroke();
    x.fillStyle = '#222'; x.fillRect(45, 30, 10, 36); x.beginPath(); x.arc(50, 24, 7, 0, 7); x.fill();
    text(x, 'दरवाजावर टेकू नका', 96, 42, { font: MR, size: 26, weight: 600 }); text(x, 'Please do not lean on the door', 96, 78, { size: 22, weight: 500 });
  });
  cell('mindGap', 950, 260, 384, 96, (w, h) => { x.fillStyle = '#f2c21b'; x.fillRect(0, 0, w, h); text(x, 'फट लक्षात ठेवा', w / 2, 42, { font: MR, size: 28, weight: 700, color: '#111', align: 'center' }); text(x, 'MIND THE GAP', w / 2, 80, { size: 30, weight: 800, color: '#111', align: 'center' }); });
  // priority seats (senior citizens, women, people with disabilities)
  cell('priority', 1340, 260, 704, 160, (w, h) => {
    x.fillStyle = '#5b2a86'; x.fillRect(0, 0, w, h);
    text(x, 'ज्येष्ठ नागरिक, महिला व दिव्यांगांसाठी राखीव', w / 2, 56, { font: MR, size: 34, weight: 600, align: 'center', maxW: w - 30 });
    text(x, 'Reserved: senior citizens, women, persons with disabilities', w / 2, 100, { size: 26, weight: 500, align: 'center', maxW: w - 30 });
    x.fillStyle = '#fff'; for (let k = 0; k < 3; k++) { const cx = w / 2 - 120 + k * 120; x.beginPath(); x.arc(cx, 124, 9, 0, 7); x.fill(); x.fillRect(cx - 7, 134, 14, 22); }
  });
  // fire extinguisher label, CCTV notice, no smoking, wheelchair
  cell('fire', 0, 600, 256, 256, (w, h) => { x.fillStyle = '#c0201b'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.fillRect(96, 70, 40, 120); x.beginPath(); x.arc(116, 70, 20, Math.PI, 0); x.fill(); x.fillRect(136, 62, 40, 10); text(x, 'अग्निशामक', w / 2, 220, { font: MR, size: 30, weight: 600, align: 'center' }); text(x, 'FIRE EXTINGUISHER', w / 2, 248, { size: 20, weight: 700, align: 'center' }); });
  cell('cctv', 260, 600, 256, 256, (w, h) => { x.fillStyle = '#f2c21b'; x.fillRect(0, 0, w, h); x.fillStyle = '#111'; x.fillRect(70, 80, 90, 44); x.fillRect(160, 92, 26, 20); x.fillRect(100, 124, 14, 30); text(x, 'सीसीटीव्ही निगराणी', w / 2, 200, { font: MR, size: 26, weight: 600, color: '#111', align: 'center' }); text(x, 'CCTV IN OPERATION', w / 2, 236, { size: 22, weight: 800, color: '#111', align: 'center' }); });
  cell('noSmoke', 520, 600, 256, 256, (w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.strokeStyle = '#d0201b'; x.lineWidth = 16; x.beginPath(); x.arc(128, 110, 80, 0, 7); x.moveTo(72, 54); x.lineTo(184, 166); x.stroke(); x.fillStyle = '#222'; x.fillRect(70, 104, 100, 16); text(x, 'धूम्रपान निषिद्ध', w / 2, 226, { font: MR, size: 26, weight: 600, color: '#111', align: 'center' }); });
  cell('wheel', 780, 600, 256, 256, (w, h) => { x.fillStyle = '#1f4fa8'; x.fillRect(0, 0, w, h); x.strokeStyle = '#fff'; x.lineWidth = 12; x.beginPath(); x.arc(118, 150, 52, 0.3, 5.5); x.stroke(); x.fillStyle = '#fff'; x.beginPath(); x.arc(122, 46, 16, 0, 7); x.fill(); x.fillRect(114, 64, 14, 70); x.fillRect(114, 120, 60, 12); x.fillRect(162, 120, 12, 62); });
  // the gangway warning (yellow chevrons) for the floor plate edge
  cell('chevron', 1040, 600, 512, 64, (w, h) => { x.fillStyle = '#f2c21b'; x.fillRect(0, 0, w, h); x.fillStyle = '#111'; for (let k = -2; k < 20; k++) { x.beginPath(); x.moveTo(k * 40, 0); x.lineTo(k * 40 + 20, 0); x.lineTo(k * 40 - 12, h); x.lineTo(k * 40 - 32, h); x.fill(); } });
  // cab door: "Crew only"
  cell('crew', 1560, 600, 384, 128, (w, h) => { x.fillStyle = PALETTE.signBlack; x.fillRect(0, 0, w, h); text(x, 'फक्त कर्मचारी', w / 2, 56, { font: MR, size: 34, weight: 600, align: 'center' }); text(x, 'CREW ONLY', w / 2, 104, { size: 32, weight: 700, align: 'center' }); });
  // speaker grille, CCTV dome base and a plain white patch (for flat bits that should take the panel colour)
  cell('white', 1960, 1960, 64, 64, (w, h) => { x.fillStyle = '#ece9e2'; x.fillRect(0, 0, w, h); });
  const t = tex(c); t.anisotropy = 8;
  return { texture: t, cells };
}

// ------------------------------------------------------------------ live displays
// The wide display over each door: the line as a dotted diagram, the stations already passed greyed, the next station
// large in both languages, and which side the doors open. Drawn into an atlas of three rows: doors open on this side,
// on the other side, and dark (broken or unpowered). setNext() redraws.
export class DoorDisplay {
  constructor() {
    this.W = 1536; this.RH = 256; this.c = cv(this.W, this.RH * 4); this.x = this.c.getContext('2d'); this.texture = tex(this.c, { mips: true, keep: true });
    this.state = { next: 23, here: 22, dir: -1, side: 1, terminus: 0, msg: '' };
    this.draw();
  }
  set(o) { Object.assign(this.state, o); this.draw(); }
  // v offsets of the rows in the atlas: [this side, other side, dark]
  row(i) { return [1 - (i + 1) * this.RH / this.c.height, 1 - i * this.RH / this.c.height]; }
  draw() {
    const x = this.x, W = this.W, H = this.RH, s = this.state;
    for (let r = 0; r < 4; r++) {
      const Y0 = r * H; x.save(); x.translate(0, Y0); x.beginPath(); x.rect(0, 0, W, H); x.clip();
      // LCD: deep blue-black, a pale panel along the top for the line
      x.fillStyle = r >= 2 ? '#050607' : '#d9e8f3'; x.fillRect(0, 0, W, H);
      if (r >= 2) { // dark: a faint dead-panel sheen, and on row 3 a cracked look
        if (r === 3) { x.strokeStyle = 'rgba(180,200,210,0.25)'; x.lineWidth = 2; for (let k = 0; k < 9; k++) { x.beginPath(); x.moveTo(W * 0.45, H * 0.5); x.lineTo(W * (0.1 + Math.random() * 0.8), H * Math.random()); x.stroke(); } }
        x.restore(); continue;
      }
      const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#eef5fa'); g.addColorStop(1, '#c5dcee'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      x.fillStyle = '#0f3a5c'; x.fillRect(0, 126, W, 6);
      // the line: dotted teal, a window of stations around the next one
      const n = LINE3.length, x0 = 70, x1 = W - 70, ly = 70, span = 12;
      const a = Math.max(0, Math.min(n - span, s.next - (s.dir > 0 ? 3 : span - 4))), idx = []; for (let i = a; i < a + span; i++) idx.push(i);
      const order = s.dir > 0 ? idx : idx.slice().reverse();
      x.fillStyle = PALETTE.aqua; for (let xx = x0; xx <= x1; xx += 10) { x.beginPath(); x.arc(xx, ly, 3.6, 0, 7); x.fill(); }
      order.forEach((si, k) => {
        const xx = x0 + (x1 - x0) * k / (span - 1), past = s.dir > 0 ? si < s.next : si > s.next, nxt = si === s.next;
        x.fillStyle = nxt ? '#e23b3b' : past ? '#9aa4aa' : PALETTE.aqua; x.strokeStyle = '#fff'; x.lineWidth = 3;
        x.beginPath(); x.arc(xx, ly, nxt ? 13 : 8, 0, 7); x.fill(); x.stroke();
        const col = past ? '#8b959b' : '#14202a';
        text(x, LINE3[si][0], xx, 34, { font: MR, size: 19, weight: 600, color: col, align: 'center', maxW: 112 });
        text(x, LINE3[si][1], xx, 106, { size: 15, weight: 600, color: col, align: 'center', maxW: 116 });
      });
      // next station, both languages
      text(x, 'पुढील स्थानक', 40, 172, { font: MR, size: 30, weight: 500, color: '#2a6a8e' });
      text(x, 'Next station', 40, 208, { size: 26, weight: 500, color: '#2a6a8e' });
      text(x, LINE3[s.next][0], 290, 176, { font: MR, size: 52, weight: 700, color: '#0f2f4a', maxW: 560 });
      text(x, LINE3[s.next][1], 290, 234, { size: 44, weight: 700, color: '#0f2f4a', maxW: 560 });
      // which side the doors open: an arrow towards this door (row 0) or away from it (row 1)
      const here = r === 0, ax = W - 300;
      x.fillStyle = here ? '#14904a' : '#c0362b';
      text(x, here ? 'दरवाजे या बाजूने उघडतील' : 'दरवाजे दुसऱ्या बाजूने उघडतील', W - 30, 164, { font: MR, size: 24, weight: 600, color: x.fillStyle, align: 'right', maxW: 470 });
      text(x, here ? 'Doors will open on this side' : 'Doors will open on the other side', W - 30, 200, { size: 22, weight: 600, color: x.fillStyle, align: 'right', maxW: 470 });
      x.beginPath(); const ay = 232; x.moveTo(ax - 120, ay); x.lineTo(ax + 120, ay); x.lineWidth = 6; x.strokeStyle = x.fillStyle; x.stroke();
      if (here) { x.beginPath(); x.moveTo(ax - 150, ay); x.lineTo(ax - 118, ay - 14); x.lineTo(ax - 118, ay + 14); x.fill(); x.beginPath(); x.moveTo(ax + 150, ay); x.lineTo(ax + 118, ay - 14); x.lineTo(ax + 118, ay + 14); x.fill(); }
      else { x.fillRect(ax - 4, ay - 18, 8, 36); }
      if (s.msg) { x.fillStyle = 'rgba(0,0,0,0.7)'; x.fillRect(0, 128, W, H - 128); text(x, s.msg, W / 2, 205, { size: 40, weight: 700, color: '#ffcf3a', align: 'center', maxW: W - 80 }); }
      x.restore();
    }
    this.texture.needsUpdate = true;
  }
}

// Dot-matrix destination display (inside over the gangway, outside in the front brow): amber LEDs, Marathi and English.
// Two rows in its canvas: row 0 Marathi, row 1 English (the front display alternates between them).
export class DestDisplay {
  constructor({ cols = 160, rows = 18, pitch = 8, color = '#ffb020' } = {}) {
    this.cols = cols; this.rowsN = rows; this.pitch = pitch; this.color = color;
    this.c = cv(cols * pitch, rows * pitch * 2); this.x = this.c.getContext('2d'); this.texture = tex(this.c, { mips: true, keep: true });
    this.lo = cv(cols, rows); this.lx = this.lo.getContext('2d', { willReadFrequently: true });
    this.set('कफ परेड', 'Cuffe Parade', '3');
  }
  set(mr, en, letter = '3') {
    this.mr = mr; this.en = en; const x = this.x, P = this.pitch, C = this.cols, R = this.rowsN;
    x.fillStyle = '#030303'; x.fillRect(0, 0, this.c.width, this.c.height);
    [[mr, true], [en, false]].forEach(([s, isMr], li) => {
      const lx = this.lx; lx.fillStyle = '#000'; lx.fillRect(0, 0, C, R); lx.fillStyle = '#fff'; lx.textBaseline = 'middle';
      lx.font = `700 ${isMr ? 15 : 13}px ${isMr ? MR : EN}`; lx.textAlign = 'left'; lx.fillText(letter, 2, R / 2 + 1);
      lx.textAlign = 'center'; const tw = lx.measureText(s).width; if (tw > C - 22) { lx.save(); lx.translate(C / 2 + 8, R / 2 + (isMr ? 1 : 0)); lx.scale((C - 22) / tw, 1); lx.fillText(s, 0, 0); lx.restore(); } else lx.fillText(s, C / 2 + 8, R / 2 + (isMr ? 1 : 0));
      const d = lx.getImageData(0, 0, C, R).data;
      for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const on = d[(j * C + i) * 4] > 100; x.fillStyle = on ? this.color : '#1a1208'; x.beginPath(); x.arc(i * P + P / 2, li * R * P + j * P + P / 2, P * (on ? 0.44 : 0.3), 0, 7); x.fill(); }
    });
    this.texture.needsUpdate = true;
  }
}

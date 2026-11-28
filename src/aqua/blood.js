// Blood, drawn on canvas: an atlas of 4 x 4 cells (colour with alpha, and a matching roughness map).
//   row 0  fresh pools: deep red, a darker clotting rim, a wet glossy centre
//   row 1  old pools: brown-black and matt, crusted and cracked at the rim
//   row 2  drag smears (two fresh, two old): a smear that starts heavy and trails off in streaks
//   row 3  shoe print (fresh), hand smear dragged down (fresh), fine directional spatter (fresh, old)
// The floor pools take the floor mirror where they are wet (patchMaterial mirror: 'floor').
// hitAtlas(): the game's decal atlas with its blood rows (2 splats, 3 pools) replaced by these, so hits and
// corpse pools in play use the same blood.
import * as THREE from 'three';
import { RNG } from '../util.js';
import { drawImpactRows } from './impacts.js';

const N = 512;
function cvs(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
// a noisy closed blob round (cx, cy): radius r(theta) with a few harmonics
function blob(x, cx, cy, R, rng, lumpy = 0.22, n = 90, stretch = 1) {
  const h = []; for (let k = 2; k < 9; k++) h.push([k, rng.f(0, lumpy / k * 2.2), rng.f(0, 6.28)]);
  x.beginPath();
  for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; let r = 1; for (const [k, amp, ph] of h) r += amp * Math.sin(k * a + ph); const rr = R * r; const px = cx + Math.cos(a) * rr * stretch, py = cy + Math.sin(a) * rr; i ? x.lineTo(px, py) : x.moveTo(px, py); }
  x.closePath();
}
// one pool into (ox, oy) of colour context c and roughness context r
function pool(c, r, ox, oy, rng, fresh) {
  const cx = ox + N / 2, cy = oy + N / 2, R = N * rng.f(0.26, 0.33);
  c.save(); r.save();
  // satellite drops round the edge
  for (let i = 0; i < 10; i++) { const a = rng.f(0, 6.28), d = R * rng.f(1.05, 1.45), s = rng.f(4, 16); c.fillStyle = fresh ? 'rgba(92,6,8,0.9)' : 'rgba(40,20,14,0.85)'; c.beginPath(); c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, s, 0, 7); c.fill(); r.fillStyle = fresh ? '#383838' : '#c8c8c8'; r.beginPath(); r.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, s, 0, 7); r.fill(); }
  // body, then rim, then the wet centre
  blob(c, cx, cy, R, rng); const g = c.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.15);
  if (fresh) { g.addColorStop(0, 'rgba(118,8,10,0.97)'); g.addColorStop(0.7, 'rgba(96,6,8,0.97)'); g.addColorStop(1, 'rgba(52,4,6,0.98)'); }
  else { g.addColorStop(0, 'rgba(58,26,18,0.9)'); g.addColorStop(0.75, 'rgba(44,20,14,0.92)'); g.addColorStop(1, 'rgba(26,14,10,0.95)'); }
  c.fillStyle = g; c.fill();
  c.lineWidth = rng.f(6, 14); c.strokeStyle = fresh ? 'rgba(40,2,4,0.85)' : 'rgba(18,10,8,0.9)'; c.stroke();
  blob(r, cx, cy, R, rng); const gr = r.createRadialGradient(cx, cy, R * 0.15, cx, cy, R * 1.05);
  if (fresh) { gr.addColorStop(0, '#0a0a0a'); gr.addColorStop(0.72, '#161616'); gr.addColorStop(1, '#6a6a6a'); } else { gr.addColorStop(0, '#9a9a9a'); gr.addColorStop(1, '#dadada'); }
  r.fillStyle = gr; r.fill();
  if (!fresh) { // dried: cracks and a lighter crust
    c.strokeStyle = 'rgba(14,8,6,0.7)'; c.lineWidth = 1.5;
    for (let i = 0; i < 26; i++) { let px = cx + rng.f(-R, R) * 0.8, py = cy + rng.f(-R, R) * 0.8; c.beginPath(); c.moveTo(px, py); for (let k = 0; k < 4; k++) { px += rng.f(-22, 22); py += rng.f(-22, 22); c.lineTo(px, py); } c.stroke(); }
    c.fillStyle = 'rgba(90,52,40,0.18)'; for (let i = 0; i < 40; i++) { c.beginPath(); c.arc(cx + rng.f(-R, R) * 0.7, cy + rng.f(-R, R) * 0.7, rng.f(6, 24), 0, 7); c.fill(); }
  }
  c.restore(); r.restore();
}
function drag(c, r, ox, oy, rng, fresh) {
  // heavy at the left, trailing to the right in streaks (placed so the cell's +u runs along the drag)
  const col = fresh ? [100, 7, 9] : [44, 21, 15];
  for (let s = 0; s < 9; s++) {
    const y0 = oy + N / 2 + rng.f(-N * 0.16, N * 0.16), w = rng.f(6, 26), len = N * rng.f(0.55, 0.92);
    const g = c.createLinearGradient(ox + 30, 0, ox + 30 + len, 0); g.addColorStop(0, `rgba(${col},0.92)`); g.addColorStop(0.6, `rgba(${col},0.55)`); g.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = g; c.beginPath(); c.moveTo(ox + 30, y0 - w / 2);
    for (let k = 0; k <= 20; k++) { const t = k / 20, x = ox + 30 + len * t; c.lineTo(x, y0 - w / 2 * (1 - t * 0.7) + Math.sin(t * 9 + s) * 3); }
    for (let k = 20; k >= 0; k--) { const t = k / 20, x = ox + 30 + len * t; c.lineTo(x, y0 + w / 2 * (1 - t * 0.7) + Math.sin(t * 7 + s * 2) * 3); }
    c.closePath(); c.fill();
    r.fillStyle = fresh ? 'rgba(40,40,40,0.9)' : 'rgba(200,200,200,0.9)'; r.fill();
  }
  blob(c, ox + 70, oy + N / 2, N * 0.12, rng, 0.25); c.fillStyle = `rgba(${col},0.95)`; c.fill(); blob(r, ox + 70, oy + N / 2, N * 0.12, rng, 0.25); r.fillStyle = fresh ? '#141414' : '#bdbdbd'; r.fill();
}
function shoe(c, r, ox, oy, rng) { // a trainer's tread, heel at the bottom
  const cx = ox + N / 2, top = oy + N * 0.12, h = N * 0.76, w = N * 0.28;
  c.save(); c.translate(cx, top); c.fillStyle = 'rgba(92,8,8,0.9)';
  for (let row = 0; row < 18; row++) { const t = row / 17, y = t * h, ww = (t < 0.55 ? 1 - Math.pow((t - 0.3) / 0.3, 2) * 0.25 : t < 0.68 ? 0.62 : 0.82) * w; if (t > 0.55 && t < 0.68) continue; for (let k = -3; k <= 3; k++) { if (rng.r() < 0.18) continue; c.fillRect(k * ww / 7 - ww / 16, y, ww / 9, h / 30); } }
  c.restore(); r.fillStyle = '#5a5a5a'; r.fillRect(ox + N * 0.3, oy + N * 0.1, N * 0.4, N * 0.8);
}
function hand(c, r, ox, oy, rng) { // a hand print dragged downwards
  const cx = ox + N / 2, cy = oy + N * 0.3;
  c.fillStyle = 'rgba(96,8,9,0.85)'; c.beginPath(); c.ellipse(cx, cy + 40, 62, 74, 0, 0, 7); c.fill();
  for (let f = 0; f < 4; f++) { const a = -0.5 + f * 0.33; c.beginPath(); c.ellipse(cx + Math.sin(a) * 92, cy - 52 + Math.abs(f - 1.5) * 14, 15, 44, a, 0, 7); c.fill(); }
  c.beginPath(); c.ellipse(cx - 84, cy + 40, 14, 36, -0.9, 0, 7); c.fill();
  for (let f = 0; f < 5; f++) { const x = cx - 60 + f * 30 + rng.f(-6, 6), len = rng.f(120, 230); const g = c.createLinearGradient(0, cy + 60, 0, cy + 60 + len); g.addColorStop(0, 'rgba(90,8,9,0.75)'); g.addColorStop(1, 'rgba(90,8,9,0)'); c.fillStyle = g; c.fillRect(x - 6, cy + 60, 12 + rng.f(0, 8), len); }
  r.fillStyle = '#303030'; r.fillRect(ox + 60, oy + 40, N - 120, N - 60);
}
function spatter(c, r, ox, oy, rng, fresh) { // fine drops thrown one way: elongated, tails pointing along +u
  const col = fresh ? '110,8,10' : '46,22,16';
  for (let i = 0; i < 160; i++) {
    const d = Math.pow(rng.r(), 0.7), x = ox + 40 + d * (N - 80), y = oy + N / 2 + rng.f(-1, 1) * (30 + d * 150), s = (1 - d) * 10 + rng.f(1, 4), el = 1 + d * 3;
    c.fillStyle = `rgba(${col},${0.95 - d * 0.3})`; c.beginPath(); c.ellipse(x, y, s * el, s, rng.f(-0.12, 0.12), 0, 7); c.fill();
    if (d > 0.4 && rng.r() < 0.5) { c.beginPath(); c.ellipse(x + s * el * 1.8, y, s * 0.5, s * 0.35, 0, 0, 7); c.fill(); }
  }
  r.fillStyle = fresh ? '#2a2a2a' : '#c0c0c0'; r.fillRect(ox + 20, oy + 40, N - 40, N - 80);
}

// A normal map for blood: the liquid stands a millimetre or two proud of the floor and its edge rounds down to it (the
// meniscus), so the rim catches light up close. Height is the blurred coverage of each cell, steepest where the edge is;
// strength per row of cells (fresh pools strongest, old crusts and prints flatter). Canvas rows run down, texture v up.
function normalsFrom(src, size, rowK) {
  const h = cvs(size, size), x = h.getContext('2d', { willReadFrequently: true }); x.filter = `blur(${Math.max(2, size / 512)}px)`; x.drawImage(src, 0, 0);
  const a = x.getImageData(0, 0, size, size).data, out = cvs(size, size), o = out.getContext('2d'), img = o.createImageData(size, size), d = img.data, cell = size / 4;
  const H = (i, j) => a[((Math.min(size - 1, Math.max(0, j))) * size + Math.min(size - 1, Math.max(0, i))) * 4 + 3] / 255;
  for (let j = 0; j < size; j++) {
    const k = rowK[Math.min(3, Math.floor(j / cell))] * (size / 512);
    for (let i = 0; i < size; i++) {
      // a soft shoulder: height rises fast off the floor and levels out, so the slope sits in a thin band at the rim
      const f = (v) => Math.sqrt(v); let nx = -(f(H(i + 1, j)) - f(H(i - 1, j))) * k, ny = (f(H(i, j + 1)) - f(H(i, j - 1))) * k; const l = Math.hypot(nx, ny, 1);
      const q = (j * size + i) * 4; d[q] = (nx / l * 0.5 + 0.5) * 255; d[q + 1] = (ny / l * 0.5 + 0.5) * 255; d[q + 2] = (1 / l * 0.5 + 0.5) * 255; d[q + 3] = 255;
    }
  }
  o.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(out); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return { tex: t, canvas: out };
}
const ROW_K = [1.0, 0.45, 0.35, 0.3]; // fresh pools, old pools, drags, prints and spatter

let _atlas = null;
// { map, rough, normal } textures, made once per session
export function bloodAtlas() {
  if (_atlas) return _atlas;
  const col = cvs(4 * N, 4 * N), rough = cvs(4 * N, 4 * N), c = col.getContext('2d'), r = rough.getContext('2d'), rng = new RNG(4127);
  r.fillStyle = '#e0e0e0'; r.fillRect(0, 0, 4 * N, 4 * N);
  for (let i = 0; i < 4; i++) { pool(c, r, i * N, 0, rng, true); pool(c, r, i * N, N, rng, false); drag(c, r, i * N, 2 * N, rng, i < 2); }
  shoe(c, r, 0, 3 * N, rng); hand(c, r, N, 3 * N, rng); spatter(c, r, 2 * N, 3 * N, rng, true); spatter(c, r, 3 * N, 3 * N, rng, false);
  const map = new THREE.CanvasTexture(col); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const rm = new THREE.CanvasTexture(rough); rm.colorSpace = THREE.NoColorSpace; rm.anisotropy = 8;
  const nm = normalsFrom(col, 4 * N, ROW_K);
  _atlas = { map, rough: rm, normal: nm.tex, canvas: col, roughCanvas: rough, normalCanvas: nm.canvas };
  return _atlas;
}
// the game's hit atlas: bullet marks (impacts.js) in rows 0 and 1, this blood in rows 2 and 3
let _hit = null;
export function hitAtlas() {
  if (_hit) return _hit;
  const B = bloodAtlas(), S = 1024, k = S / (4 * N);
  const col = cvs(S, S), c = col.getContext('2d');
  // row 2 (splats on walls, the floor near hits): fresh spatter and the hand smear; row 3 (pools under bodies): fresh pools
  const cell = (sx, sy, dx, dy) => c.drawImage(B.canvas, sx * N, sy * N, N, N, dx * S / 4, dy * S / 4, S / 4, S / 4);
  cell(2, 3, 0, 2); cell(2, 3, 1, 2); cell(1, 3, 2, 2); cell(3, 3, 3, 2);
  for (let i = 0; i < 4; i++) cell(i, 0, i, 3);
  const rough = cvs(S, S), r = rough.getContext('2d'); r.fillStyle = '#e6e6e6'; r.fillRect(0, 0, S, S);
  const rcell = (sx, sy, dx, dy) => r.drawImage(B.roughCanvas, sx * N, sy * N, N, N, dx * S / 4, dy * S / 4, S / 4, S / 4);
  rcell(2, 3, 0, 2); rcell(2, 3, 1, 2); rcell(1, 3, 2, 2); rcell(3, 3, 3, 2); for (let i = 0; i < 4; i++) rcell(i, 0, i, 3);
  void k;
  const nrm = cvs(S, S), nn = nrm.getContext('2d'); nn.fillStyle = 'rgb(128,128,255)'; nn.fillRect(0, 0, S, S); // flat, except the marks and the blood
  drawImpactRows(c, r, nn, S); // rows 0 and 1: what a round leaves in stone, steel, paint, glass, plastic
  const ncell = (sx, sy, dx, dy) => nn.drawImage(B.normalCanvas, sx * N, sy * N, N, N, dx * S / 4, dy * S / 4, S / 4, S / 4);
  ncell(2, 3, 0, 2); ncell(2, 3, 1, 2); ncell(1, 3, 2, 2); ncell(3, 3, 3, 2); for (let i = 0; i < 4; i++) ncell(i, 0, i, 3);
  const map = new THREE.CanvasTexture(col); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const rm = new THREE.CanvasTexture(rough); rm.colorSpace = THREE.NoColorSpace;
  const nt = new THREE.CanvasTexture(nrm); nt.colorSpace = THREE.NoColorSpace; nt.anisotropy = 8;
  _hit = { map, rough: rm, normal: nt };
  return _hit;
}
export const BCELL = (i, j) => [i / 4, 1 - (j + 1) / 4, (i + 1) / 4, 1 - j / 4];

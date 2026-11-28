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
import { letCanvasGo } from './signs.js';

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
  for (const t of [map, rm, nm.tex]) { t.userData.shared = true; t.onUpdate = (t) => { if (_hit) letCanvasGo(t); else t.onUpdate = null; }; } // (made once for the run: a stop's dispose leaves them; once on the GPU, and once the hit atlas has copied from them, their canvases go)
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
  // rows 2 and 3 drawn again for play: exit spatter thrown one way, and pools that spread from a body
  hitBlood(c, r, nn, S, new RNG(9157));
  const map = new THREE.CanvasTexture(col); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const rm = new THREE.CanvasTexture(rough); rm.colorSpace = THREE.NoColorSpace;
  const nt = new THREE.CanvasTexture(nrm); nt.colorSpace = THREE.NoColorSpace; nt.anisotropy = 8;
  _hit = { map, rough: rm, normal: nt }; for (const t of [map, rm, nt]) { t.userData.shared = true; t.onUpdate = letCanvasGo; }
  return _hit;
}
// Blood as it leaves a wound and lands (hit atlas rows 2 and 3; cells S/4 square; canvas x is the cell's +u).
//  row 2, cells 0-2: exit spatter thrown one way along +u: a dense, wet, nearly black mass at the strike, then drops in a
//         narrow cone, larger and rounder near the strike and finer and more drawn out further on, their tails pointing
//         the way they flew, satellites thrown off them and a little fine mist; never a ring of spikes round a centre
//  row 2, cell 3: runs: from a heavy strike at the left, a few drips running along +u (the game turns it to run down a
//         wall), thin, each ending in a bead
//  Colour: deep red-brown, nearly black where thick; a little glossier than the stone it lands on (roughness about 0.55-0.6:
//  the torch sits at the eye, so its highlight lands exactly where the shot went, and glossier blood turned pale in it)
//  row 3: pools under a body: a dark, glossy, irregular sheet with soft, feathered edges and a darker rim, a few drops
//         round it (the game grows the decal over a few seconds from the wound)
const BLOODC = [[48, 9, 7], [60, 12, 9], [70, 15, 10], [40, 7, 6], [78, 18, 12]];
function hitBlood(c, r, nn, S, rng) {
  const s = S / 4, rgba = (k, a) => { const q = BLOODC[k % BLOODC.length]; return `rgba(${q[0]},${q[1]},${q[2]},${a.toFixed(3)})`; };
  const rgr = (g, a) => `rgba(${g},${g},${g},${a.toFixed(2)})`; // roughness paint
  for (let j = 2; j <= 3; j++) { c.clearRect(0, j * s, S, s); r.fillStyle = '#e6e6e6'; r.fillRect(0, j * s, S, s); }
  const drop = (x, y, rad, el, ang, a, k) => { // a drop and its tail ahead of it (it flew along ang)
    c.fillStyle = rgba(k, a); c.beginPath(); c.ellipse(x, y, rad * el, rad, ang, 0, 7); c.fill();
    r.fillStyle = rgr(150, a); r.beginPath(); r.ellipse(x, y, rad * el, rad, ang, 0, 7); r.fill();
    if (el > 1.5) { const tx = Math.cos(ang), ty = Math.sin(ang), L = rad * el * (1.2 + rng.r() * 1.4); c.strokeStyle = rgba(k, a * 0.7); c.lineWidth = Math.max(0.6, rad * 0.45); c.lineCap = 'round'; c.beginPath(); c.moveTo(x + tx * rad * el * 0.7, y + ty * rad * el * 0.7); c.lineTo(x + tx * L, y + ty * L); c.stroke(); }
  };
  const inCell = (x, y, ox, oy, m) => x > ox + m && x < ox + s - m && y > oy + m && y < oy + s - m;
  for (let i = 0; i < 3; i++) { // row 2: exit spatter
    const ox = i * s, oy = 2 * s, x0 = ox + s * rng.f(0.15, 0.2), y0 = oy + s * rng.f(0.46, 0.54), fan = rng.f(0.2, 0.32), tilt = rng.f(-0.08, 0.08);
    // the mass: overlapping lumps drawn out along +u, the thickest nearly black, a thinner red-brown margin round them
    const lumps = []; for (let b = 0; b < 5 + (rng.r() * 4 | 0); b++) { const t = rng.f(-0.02, 0.12); lumps.push([x0 + t * s, y0 + (rng.f(-0.035, 0.035) + Math.sin(tilt) * t) * s, s * rng.f(0.04, 0.08) * (1 - t * 2.2), rng.f(1.3, 2.1)]); }
    for (const [x, y, R, st] of lumps) { blob(c, x, y, R * 1.25, rng, 0.4, 40, st); c.fillStyle = rgba(rng.r() * 5 | 0, 0.9); c.fill(); blob(r, x, y, R * 1.25, rng, 0.4, 40, st); r.fillStyle = rgr(146, 0.95); r.fill(); }
    for (const [x, y, R, st] of lumps) { blob(c, x, y, R * 0.85, rng, 0.3, 40, st); c.fillStyle = `rgba(24,4,4,${rng.f(0.85, 0.95).toFixed(2)})`; c.fill(); blob(r, x, y, R * 0.85, rng, 0.3, 40, st); r.fillStyle = rgr(140, 0.95); r.fill(); }
    // a few short drawn-out streaks inside the cone (the heaviest drops dragged along the surface)
    for (let k = 0; k < 2 + (rng.r() * 3 | 0); k++) {
      const a = tilt + rng.f(-fan, fan) * 0.5, len = s * rng.f(0.12, 0.3), w0 = s * rng.f(0.008, 0.016), sx = x0 + s * 0.06, sy = y0 + rng.f(-0.02, 0.02) * s; c.fillStyle = rgba(rng.r() * 5 | 0, rng.f(0.75, 0.9));
      c.beginPath(); c.moveTo(sx - Math.sin(a) * w0, sy + Math.cos(a) * w0); for (let t = 0; t <= 1.0001; t += 0.1) { const w = w0 * (1 - t * 0.8); c.lineTo(sx + Math.cos(a) * len * t - Math.sin(a) * w, sy + Math.sin(a) * len * t + Math.cos(a) * w); }
      for (let t = 1; t >= -0.0001; t -= 0.1) { const w = w0 * (1 - t * 0.8); c.lineTo(sx + Math.cos(a) * len * t + Math.sin(a) * w, sy + Math.sin(a) * len * t - Math.cos(a) * w); } c.closePath(); c.fill();
      c.beginPath(); c.arc(sx + Math.cos(a) * len, sy + Math.sin(a) * len, w0 * 0.55, 0, 7); c.fill(); // a bead where it stopped
    }
    // drops: many near the mass, fewer and finer further on, all in the cone, drawn out the further they flew
    for (let k = 0; k < 110; k++) {
      const d = Math.pow(rng.r(), 1.15), a = tilt + (rng.r() + rng.r() + rng.r() - 1.5) / 1.5 * fan * (0.6 + d * 0.6), dist = s * (0.06 + d * 0.7), x = x0 + Math.cos(a) * dist, y = y0 + Math.sin(a) * dist;
      if (!inCell(x, y, ox, oy, 6)) continue;
      const round = rng.r() < 0.3 - d * 0.2, rad = s * (0.016 * (1 - d) + 0.003 + rng.f(0, 0.005));
      drop(x, y, round ? rad * 0.85 : rad, round ? rng.f(1, 1.2) : 1.3 + d * 2.4, a + rng.f(-0.06, 0.06), rng.f(0.8, 0.96), rng.r() * 5 | 0);
      if (rng.r() < 0.35) { const q = rad * rng.f(2.2, 4); c.fillStyle = rgba(rng.r() * 5 | 0, rng.f(0.65, 0.9)); c.beginPath(); c.arc(x + Math.cos(a + rng.f(-0.25, 0.25)) * q, y + Math.sin(a + rng.f(-0.25, 0.25)) * q, rad * rng.f(0.2, 0.4), 0, 7); c.fill(); } // a satellite thrown off it
    }
    for (let k = 0; k < 90; k++) { // fine mist, in the same cone, furthest out and faint
      const d = rng.r(), a = tilt + (rng.r() + rng.r() - 1) * fan * 1.1, dist = s * (0.12 + d * 0.72), x = x0 + Math.cos(a) * dist, y = y0 + Math.sin(a) * dist;
      if (!inCell(x, y, ox, oy, 3)) continue; c.fillStyle = rgba(rng.r() * 5 | 0, rng.f(0.35, 0.7)); c.beginPath(); c.arc(x, y, rng.f(0.5, 1.4), 0, 7); c.fill();
    }
  }
  { // row 2, cell 3: runs from a heavy strike, running along +u
    const ox = 3 * s, oy = 2 * s, x0 = ox + s * 0.17, y0 = oy + s * 0.5;
    blob(c, x0, y0, s * 0.055, rng, 0.35, 40, 1.2); c.fillStyle = rgba(1, 0.92); c.fill(); blob(r, x0, y0, s * 0.055, rng, 0.35, 40, 1.2); r.fillStyle = rgr(142, 0.95); r.fill();
    blob(c, x0 - s * 0.005, y0, s * 0.035, rng, 0.3, 40, 1.1); c.fillStyle = 'rgba(26,4,4,0.92)'; c.fill();
    for (let k = 0; k < 5; k++) {
      const yy = y0 + rng.f(-0.045, 0.045) * s, len = s * rng.f(0.18, 0.72) * (k === 0 ? 1.15 : 1), w0 = s * rng.f(0.006, 0.013), col = rng.r() * 5 | 0;
      c.fillStyle = rgba(col, rng.f(0.82, 0.94)); c.beginPath(); c.moveTo(x0, yy - w0);
      for (let t = 0; t <= 1.0001; t += 0.05) { const w = w0 * (1 - t * 0.35), wob = Math.sin(t * 11 + k * 2) * s * 0.0025; c.lineTo(x0 + len * t, yy - w + wob); }
      for (let t = 1; t >= -0.0001; t -= 0.05) { const w = w0 * (1 - t * 0.35), wob = Math.sin(t * 11 + k * 2) * s * 0.0025; c.lineTo(x0 + len * t, yy + w + wob); } c.closePath(); c.fill();
      c.beginPath(); c.ellipse(x0 + len, yy + Math.sin(11 + k * 2) * s * 0.0025, w0 * 1.6, w0 * 1.25, 0, 0, 7); c.fill(); // the bead at its foot
      r.fillStyle = rgr(146, 0.9); r.fillRect(x0, yy - w0 * 1.6, len + w0 * 2, w0 * 3.2);
    }
  }
  for (let i = 0; i < 4; i++) { // row 3: pools
    const cx = i * s + s / 2, cy = 3 * s + s / 2, R = s * rng.f(0.25, 0.31), lobes = [];
    for (let k = 0; k < 4; k++) { const a = rng.f(0, 6.28), d = R * rng.f(0.1, 0.45); lobes.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d, R * rng.f(0.55, 0.85)]); }
    for (const [f, al] of [[1.1, 0.22], [1.05, 0.5], [1.0, 0.93]]) for (const [x, y, rr] of lobes) { blob(c, x, y, rr * f, rng, 0.18, 60); c.fillStyle = `rgba(40,5,4,${al})`; c.fill(); } // feathered: soft edge to a full sheet
    for (const [x, y, rr] of lobes) { blob(c, x, y, rr * 0.8, rng, 0.15, 60); const g = c.createRadialGradient(x, y, 0, x, y, rr); g.addColorStop(0, 'rgba(20,2,2,0.75)'); g.addColorStop(1, 'rgba(30,3,3,0)'); c.fillStyle = g; c.fill(); } // nearly black where it is deep
    for (const [x, y, rr] of lobes) { blob(r, x, y, rr * 1.02, rng, 0.18, 60); r.fillStyle = 'rgba(10,10,10,0.95)'; r.fill(); } // wet all over: it takes the strips like a mirror
    for (let k = 0; k < 9; k++) { const a = rng.f(0, 6.28), d = R * rng.f(1.15, 1.6); c.fillStyle = rgba(rng.r() * 4 | 0, rng.f(0.7, 0.92)); c.beginPath(); c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, s * rng.f(0.006, 0.018), 0, 7); c.fill(); }
  }
  // normals from the blood's own thickness (alpha): drops and the pool's rim stand a little proud, so they catch the light
  const img = c.getImageData(0, 2 * s, S, 2 * s).data, out = nn.getImageData(0, 2 * s, S, 2 * s), o = out.data, W = S, H = 2 * s, hgt = (x, y) => img[(Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4 + 3] / 255;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const q = (y * W + x) * 4, hx = (Math.sqrt(hgt(x + 1, y)) - Math.sqrt(hgt(x - 1, y))) * 2.2, hy = (Math.sqrt(hgt(x, y + 1)) - Math.sqrt(hgt(x, y - 1))) * 2.2, l = Math.hypot(hx, hy, 1); o[q] = (-hx / l * 0.5 + 0.5) * 255; o[q + 1] = (hy / l * 0.5 + 0.5) * 255; o[q + 2] = (1 / l * 0.5 + 0.5) * 255; o[q + 3] = 255; }
  nn.putImageData(out, 0, 2 * s);
}
export const BCELL = (i, j) => [i / 4, 1 - (j + 1) / 4, (i + 1) / 4, 1 - j / 4];

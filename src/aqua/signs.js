// Everything with lettering, drawn on canvas: the station sign on the fascia, platform squares, the line
// diagram on the door header, name discs, the hanging direction sign, the departure display (dot matrix),
// door decals and safety labels. Marathi sits above English. Operator identity is invented ("MBR").
import * as THREE from 'three';
import { LINE3, PALETTE } from './theme.js';

export const MR = '"Kohinoor Devanagari", "Noto Sans Devanagari", "Nirmala UI", sans-serif';
export const EN = '"Helvetica Neue", "Avenir Next", Helvetica, Arial, sans-serif';

export async function loadFonts() {
  if (!document.fonts) return;
  await Promise.all([
    document.fonts.load(`600 64px ${MR}`, 'मरोळ नाका'), document.fonts.load(`500 64px ${MR}`, 'प्लॅटफॉर्म'),
    document.fonts.load(`500 64px ${EN}`, 'Marol Naka'), document.fonts.load(`700 64px ${EN}`, 'Platform 1'),
  ]).catch(() => {});
}

function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function tex(c, { srgb = true, aniso = 8, mips = true, keep = false } = {}) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso;
  if (!mips) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  if (!keep) t.onUpdate = letCanvasGo;
  return t;
}
// A sign is drawn once; once it is on the GPU, its canvas only takes memory (Chrome keeps a GPU copy of every large
// canvas besides the texture): shrink it to nothing and leave its size behind. A face that changes gets a new texture;
// the train's redrawn displays ask to keep theirs (keep: true).
export function letCanvasGo(t) { t.onUpdate = null; const c = t.image; if (c && c.getContext) { t.source.data = { width: c.width, height: c.height }; c.width = c.height = 1; } }
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function text(ctx, s, x, y, { font = EN, size = 40, weight = 500, color = '#fff', align = 'left', base = 'alphabetic', maxW } = {}) {
  ctx.font = `${weight} ${size}px ${font}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base;
  if (maxW) { const w = ctx.measureText(s).width; if (w > maxW) { ctx.save(); ctx.translate(x, y); ctx.scale(maxW / w, 1); ctx.fillText(s, align === 'center' ? 0 : 0, 0); ctx.restore(); return; } }
  ctx.fillText(s, x, y);
}
function arrow(ctx, x, y, s, dir, color = '#fff', lw = 0.16) { // dir: 'left' | 'right' | 'up'
  ctx.save(); ctx.translate(x, y); ctx.rotate(dir === 'left' ? Math.PI : dir === 'up' ? -Math.PI / 2 : 0);
  ctx.strokeStyle = color; ctx.lineWidth = s * lw; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  ctx.beginPath(); ctx.moveTo(-s * 0.5, 0); ctx.lineTo(s * 0.42, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(s * 0.05, -s * 0.4); ctx.lineTo(s * 0.48, 0); ctx.lineTo(s * 0.05, s * 0.4); ctx.stroke();
  ctx.restore();
}

// Operator mark: three stacked wave lines in a teal rounded square, "MBR" under them.
export function drawMark(ctx, x, y, s, { label = true, bg = PALETTE.aqua } = {}) {
  ctx.fillStyle = bg; rr(ctx, x, y, s, s, s * 0.14); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = s * 0.055; ctx.lineCap = 'round';
  const cx = x + s / 2, top = y + s * (label ? 0.24 : 0.3), amp = s * 0.05, wl = s * 0.5;
  for (let i = 0; i < 3; i++) {
    const yy = top + i * s * 0.12; ctx.beginPath();
    for (let k = 0; k <= 40; k++) { const t = k / 40, xx = cx - wl / 2 + t * wl; const v = yy + Math.sin(t * Math.PI * 2 * 1.5 + i * 0.6) * amp; k ? ctx.lineTo(xx, v) : ctx.moveTo(xx, v); }
    ctx.stroke();
  }
  if (label) text(ctx, 'MBR', cx, y + s * 0.84, { size: s * 0.2, weight: 700, align: 'center' });
}

// Station sign on the door fascia: teal mark square + charcoal name panel. Aspect 2.4 : 1.
export function stationSign(theme) {
  const c = cv(1440, 600), x = c.getContext('2d');
  x.fillStyle = PALETTE.signCharcoal; x.fillRect(0, 0, 1440, 600);
  x.fillStyle = PALETTE.aqua; x.fillRect(0, 0, 600, 600); drawMark(x, 90, 90, 420, { bg: PALETTE.aqua });
  text(x, theme.name.mr, 1020, 290, { font: MR, size: 132, weight: 600, align: 'center' });
  text(x, theme.name.en, 1020, 450, { size: 104, weight: 500, align: 'center' });
  return tex(c);
}
export function platformSquare(n) {
  const c = cv(320, 400), x = c.getContext('2d');
  x.fillStyle = PALETTE.aqua; x.fillRect(0, 0, 320, 400);
  text(x, 'प्लॅटफॉर्म', 160, 66, { font: MR, size: 46, weight: 500, align: 'center' });
  text(x, 'Platform', 160, 112, { size: 40, weight: 500, align: 'center' });
  text(x, String(n), 160, 350, { size: 250, weight: 600, align: 'center' });
  return tex(c);
}
// The long header strip: every station of the line, names slanted, on a teal dotted line. dir: +1 if the
// train on this side runs towards the end of the list (north), -1 towards the start.
export function lineDiagram(theme, dir, n) {
  const W = 8192, H = 300, c = cv(W, H), x = c.getContext('2d');
  x.fillStyle = PALETTE.signBlack; x.fillRect(0, 0, W, H);
  const order = dir > 0 ? LINE3.map((s, i) => i) : LINE3.map((s, i) => LINE3.length - 1 - i);
  const x0 = 520, x1 = W - 520, ly = 236;
  // teal dotted line
  x.fillStyle = PALETTE.aqua;
  for (let xx = x0; xx <= x1; xx += 22) { x.beginPath(); x.arc(xx, ly, 6, 0, Math.PI * 2); x.fill(); }
  const here = theme.lineIndex;
  order.forEach((si, k) => {
    const xx = x0 + (x1 - x0) * k / (order.length - 1);
    const past = dir > 0 ? si < here : si > here;
    x.fillStyle = si === here ? '#e23b3b' : (past ? '#6b7072' : PALETTE.aqua);
    x.beginPath(); x.arc(xx, ly, si === here ? 20 : 15, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 4; x.stroke();
    x.save(); x.translate(xx - 6, ly - 34); x.rotate(-Math.PI * 0.36);
    const col = past ? '#8d9294' : '#ffffff';
    text(x, LINE3[si][0], 0, -6, { font: MR, size: 40, weight: 500, color: col });
    text(x, LINE3[si][1], 0, 34, { size: 30, weight: 500, color: col });
    x.restore();
  });
  // ends: towards / from
  const to = LINE3[dir > 0 ? LINE3.length - 1 : 0];
  text(x, to[0], W - 300, 120, { font: MR, size: 44, weight: 600, align: 'center' });
  text(x, to[1], W - 300, 170, { size: 36, weight: 500, align: 'center' });
  arrow(x, W - 300, 240, 120, 'right');
  const pc = platformSquare(n).image; x.drawImage(pc, 40, 30, 192, 240);
  return tex(c);
}
// Round name plaque for columns: black, teal lower segment, white names. Alpha outside the circle.
export function nameDisc(theme) {
  const S = 1024, c = cv(S, S), x = c.getContext('2d'), r = S / 2 - 4;
  x.save(); x.beginPath(); x.arc(S / 2, S / 2, r, 0, Math.PI * 2); x.clip();
  x.fillStyle = '#121416'; x.fillRect(0, 0, S, S);
  x.fillStyle = PALETTE.aqua; x.fillRect(0, S * 0.73, S, S * 0.27);
  x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(0, S * 0.725, S, 5);
  text(x, theme.name.mr, S / 2, S * 0.44, { font: MR, size: 132, weight: 600, align: 'center', maxW: S * 0.8 });
  text(x, theme.name.en, S / 2, S * 0.6, { size: 102, weight: 600, align: 'center', maxW: S * 0.8 });
  x.restore();
  return tex(c);
}
// Hanging direction sign, one face. face: +1 seen looking towards -z (platform 1 on the right), -1 the back.
export function directionSign(theme, face) {
  const W = 4096, H = 420, c = cv(W, H), x = c.getContext('2d');
  x.fillStyle = PALETTE.signBlack; x.fillRect(0, 0, W, H);
  const R = theme.sides.right, L = theme.sides.left;
  const right = face > 0 ? R : L, left = face > 0 ? L : R;
  // exit block on the far left
  x.fillStyle = PALETTE.exit; x.fillRect(0, 0, 560, H);
  text(x, 'बाहेर', 280, 175, { font: MR, size: 132, weight: 600, align: 'center' });
  text(x, 'Exit', 280, 320, { size: 116, weight: 600, align: 'center' });
  arrow(x, 700, 210, 210, 'up');
  // left platform: arrow, destination, platform block
  const blk = (bx, p) => { x.fillStyle = PALETTE.aqua; x.fillRect(bx, 0, 420, H); text(x, 'प्लॅटफॉर्म', bx + 210, 70, { font: MR, size: 50, weight: 500, align: 'center' }); text(x, 'Platform', bx + 210, 118, { size: 44, weight: 500, align: 'center' }); text(x, String(p.n), bx + 210, 360, { size: 250, weight: 600, align: 'center' }); };
  arrow(x, 1050, 200, 190, 'left');
  text(x, LINE3[left.to][0], 1200, 185, { font: MR, size: 92, weight: 600 });
  text(x, LINE3[left.to][1], 1200, 290, { size: 80, weight: 500 });
  blk(1960, left);
  blk(2500, right);
  text(x, LINE3[right.to][0], 3000, 185, { font: MR, size: 92, weight: 600 });
  text(x, LINE3[right.to][1], 3000, 290, { size: 80, weight: 500 });
  arrow(x, 3880, 200, 190, 'right');
  // little train pictograms and lines under the names, as on the real signs
  x.strokeStyle = PALETTE.aqua; x.lineWidth = 8;
  x.beginPath(); x.moveTo(1200, 360); x.lineTo(1900, 360); x.moveTo(3000, 360); x.lineTo(3800, 360); x.stroke();
  return tex(c);
}
// Departure display face: dot-matrix text drawn once into a texture (swap textures to change what it shows).
export function departureDisplay(lines) {
  const W = 2048, H = 512, c = cv(W, H), x = c.getContext('2d');
  const cols = 192, rows = 30, lo = cv(cols, rows), lx = lo.getContext('2d', { willReadFrequently: true });
  const t = tex(c);
  const draw = () => {
    x.fillStyle = '#050607'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#16191b'; x.fillRect(0, 0, W, 84);
    text(x, 'गंतव्य / Destination', 40, 60, { font: MR, size: 40, weight: 500, color: '#e8eaea' });
    text(x, 'डबे / Coaches', 1390, 60, { font: MR, size: 36, weight: 500, color: '#e8eaea', align: 'center' });
    text(x, 'वेळ / Time', 1830, 60, { font: MR, size: 36, weight: 500, color: '#e8eaea', align: 'center' });
    lines.forEach((ln, li) => {
      lx.fillStyle = '#000'; lx.fillRect(0, 0, cols, rows); lx.fillStyle = '#fff';
      lx.font = `600 ${ln.mr ? 13 : 12}px ${ln.mr ? MR : EN}`; lx.textBaseline = 'middle'; lx.textAlign = 'left';
      lx.fillText(ln.dest, 2, rows / 2 + (ln.mr ? 1 : 0)); lx.textAlign = 'center'; lx.font = `600 12px ${EN}`;
      if (!ln.msg) { lx.fillText(String(ln.cars), 129, rows / 2); lx.textAlign = 'right'; lx.fillText(ln.time, 190, rows / 2); }
      const d = lx.getImageData(0, 0, cols, rows).data;
      const pitch = W / cols, y0 = 100 + li * 206, py = 200 / rows;
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const on = d[(j * cols + i) * 4] > 90;
        x.fillStyle = on ? ln.color : '#14110c';
        x.beginPath(); x.arc(i * pitch + pitch / 2, y0 + j * py + py / 2, pitch * (on ? 0.42 : 0.3), 0, Math.PI * 2); x.fill();
      }
    });
    t.needsUpdate = true;
  };
  draw();
  return t;
}
export function ladiesSign() {
  const c = cv(960, 420), x = c.getContext('2d');
  x.fillStyle = PALETTE.magenta; x.fillRect(0, 0, 960, 420);
  arrow(x, 130, 200, 150, 'left'); arrow(x, 830, 200, 150, 'right');
  text(x, 'महिला डबा', 480, 150, { font: MR, size: 78, weight: 600, align: 'center' });
  text(x, 'Ladies Coach', 480, 230, { size: 60, weight: 500, align: 'center' });
  x.fillStyle = '#fff';
  for (let i = 0; i < 4; i++) { const cx = 360 + i * 80; x.beginPath(); x.arc(cx, 280, 14, 0, 7); x.fill(); x.beginPath(); x.moveTo(cx, 298); x.lineTo(cx - 26, 372); x.lineTo(cx + 26, 372); x.closePath(); x.fill(); }
  x.fillRect(330, 380, 300, 6);
  return tex(c);
}
// Door leaf decals (transparent elsewhere): white ring with a double arrow, yellow and red stickers.
// The canvas covers the whole leaf (w x h metres); flip mirrors the layout for the other leaf.
export function leafDecals(w, h, flip) {
  const ppm = 600, W = Math.round(w * ppm), H = Math.round(h * ppm), c = cv(W, H), x = c.getContext('2d');
  const X = (m) => (flip ? w - m : m) * ppm, Y = (m) => (h - m) * ppm;
  // ring and double arrow, centred on the leaf
  const cx = X(w * 0.5), cy = Y(1.15), r = 0.105 * ppm;
  x.strokeStyle = '#f2f2f0'; x.lineWidth = 0.014 * ppm; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
  x.fillStyle = '#f2f2f0';
  for (const s of [-1, 1]) { x.beginPath(); x.moveTo(cx + s * 0.012 * ppm, cy - 0.07 * ppm); x.lineTo(cx + s * 0.075 * ppm, cy); x.lineTo(cx + s * 0.012 * ppm, cy + 0.07 * ppm); x.closePath(); x.fill(); }
  // yellow pictogram stickers near both edges, a red no-leaning sticker
  const sticker = (mx, my, sw, shh, kind) => {
    const px = X(mx) - (flip ? sw * ppm : 0), py = Y(my);
    x.fillStyle = kind === 'red' ? '#f4f2ee' : '#f2c21b'; x.fillRect(px, py, sw * ppm, shh * ppm);
    x.strokeStyle = '#1b1b1b'; x.lineWidth = 2; x.strokeRect(px + 5, py + 5, sw * ppm - 10, shh * ppm - 10);
    if (kind === 'red') { x.strokeStyle = '#d0201b'; x.lineWidth = 6; x.beginPath(); x.arc(px + sw * ppm / 2, py + shh * ppm * 0.58, sw * ppm * 0.32, 0, 7); x.moveTo(px + sw * ppm * 0.28, py + shh * ppm * 0.38); x.lineTo(px + sw * ppm * 0.72, py + shh * ppm * 0.78); x.stroke(); x.fillStyle = '#1b1b1b'; x.fillRect(px + 8, py + 8, sw * ppm - 16, shh * ppm * 0.16); }
    else { x.fillStyle = '#1b1b1b'; x.fillRect(px + 10, py + 10, sw * ppm - 20, shh * ppm * 0.14); x.fillStyle = '#e9e7e1'; x.fillRect(px + 10, py + shh * ppm * 0.32, sw * ppm - 20, shh * ppm * 0.56); x.fillStyle = '#2a2a2a'; for (let k = 0; k < 3; k++) { x.beginPath(); x.arc(px + sw * ppm * (0.3 + k * 0.2), py + shh * ppm * 0.55, 6, 0, 7); x.fill(); x.fillRect(px + sw * ppm * (0.3 + k * 0.2) - 4, py + shh * ppm * 0.6, 8, shh * ppm * 0.22); } }
  };
  sticker(0.035, 1.33, 0.09, 0.105, 'yellow');
  sticker(w - 0.13, 1.33, 0.09, 0.105, flip ? 'red' : 'yellow');
  return tex(c);
}
// Fixed panel decals: thin red line at 1.1 m, small blue panel number; EED panels also get their label.
export function fixedDecals(w, h, eed, num, { smear = false } = {}) {
  const ppm = 400, W = Math.round(w * ppm), H = Math.round(h * ppm), c = cv(W, H), x = c.getContext('2d');
  x.fillStyle = '#c71f1f'; x.fillRect(0.06 * ppm, (h - 1.1) * ppm, (w - 0.12) * ppm, 0.024 * ppm);
  x.fillStyle = '#1f4fa8'; x.fillRect((w - 0.12) * ppm, (h - 2.02) * ppm, 0.06 * ppm, 0.05 * ppm);
  text(x, eed ? 'EED' : 'FP', (w - 0.09) * ppm, (h - 2.0) * ppm, { size: 8, weight: 700, align: 'center' });
  text(x, String(num), (w - 0.09) * ppm, (h - 1.982) * ppm, { size: 8, weight: 700, align: 'center' });
  if (eed) {
    x.fillStyle = '#f4f2ee'; x.fillRect(0.12 * ppm, (h - 1.30) * ppm, 0.16 * ppm, 0.11 * ppm);
    x.fillStyle = '#1f8f4d'; x.fillRect(0.13 * ppm, (h - 1.29) * ppm, 0.14 * ppm, 0.045 * ppm);
    text(x, 'आपत्कालीन', 0.2 * ppm, (h - 1.255) * ppm, { font: MR, size: 11, weight: 600, color: '#111', align: 'center' });
    text(x, 'PUSH BAR', 0.2 * ppm, (h - 1.21) * ppm, { size: 10, weight: 700, color: '#111', align: 'center' });
  }
  if (smear) { // hand and face smears at body height, dragged downwards, and a grime haze low on the glass
    let sd = 7 + num * 13; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (let i = 0; i < 9; i++) {
      const cx = (0.15 + rnd() * (w - 0.3)) * ppm, cy = (h - 1.0 - rnd() * 0.8) * ppm, len = (0.15 + rnd() * 0.6) * ppm;
      const g = x.createLinearGradient(cx, cy, cx, cy + len); g.addColorStop(0, 'rgba(70,58,50,0.34)'); g.addColorStop(1, 'rgba(70,58,50,0)');
      x.fillStyle = g; for (let f = 0; f < 4; f++) { x.beginPath(); x.ellipse(cx + (f - 1.5) * 0.022 * ppm, cy + len * 0.45, 0.008 * ppm, len * 0.5, 0.05 * (f - 1.5), 0, Math.PI * 2); x.fill(); }
      x.fillStyle = 'rgba(80,66,56,0.22)'; x.beginPath(); x.ellipse(cx, cy - 0.03 * ppm, 0.045 * ppm, 0.055 * ppm, 0, 0, Math.PI * 2); x.fill();
    }
    const gr = x.createLinearGradient(0, (h - 0.5) * ppm, 0, h * ppm); gr.addColorStop(0, 'rgba(60,54,48,0)'); gr.addColorStop(1, 'rgba(60,54,48,0.28)'); x.fillStyle = gr; x.fillRect(0, (h - 0.5) * ppm, w * ppm, 0.5 * ppm);
  }
  return tex(c);
}
export function labelPanel(lines, w, h, bg, fg = '#fff') { // simple two-language label
  const c = cv(w, h), x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, w, h);
  lines.forEach((l, i) => text(x, l.t, w / 2, l.y, { font: l.mr ? MR : EN, size: l.s, weight: 600, align: 'center', color: fg }));
  return tex(c);
}

// ---------------------------------------------------------------- round 2: separate hanging signs, posters, map board
// Hanging exit sign: green block, then an arrow and an escalator-and-stairs pictogram on black (as at Mahalaxmi).
export function exitSign(face = 1) {
  const W = 1680, H = 440, c = cv(W, H), x = c.getContext('2d');
  x.fillStyle = PALETTE.signBlack; x.fillRect(0, 0, W, H);
  x.fillStyle = PALETTE.exit; x.fillRect(0, 0, 600, H);
  text(x, 'बाहेर', 300, 190, { font: MR, size: 140, weight: 600, align: 'center' });
  text(x, 'Exit', 300, 340, { size: 124, weight: 600, align: 'center' });
  // pictogram: stairs with an escalator handrail and two walking figures
  x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.lineWidth = 12; x.lineJoin = 'miter';
  x.beginPath(); x.moveTo(700, 360); for (let i = 0; i < 5; i++) { x.lineTo(760 + i * 60, 360 - i * 45); x.lineTo(760 + i * 60, 315 - i * 45); } x.lineTo(1060, 135); x.stroke();
  x.beginPath(); x.moveTo(720, 290); x.lineTo(1000, 80); x.stroke();
  for (const [px, py, s] of [[690, 250, 1], [770, 230, 0.9]]) { x.beginPath(); x.arc(px, py - 70 * s, 16 * s, 0, 7); x.fill(); x.fillRect(px - 12 * s, py - 50 * s, 24 * s, 60 * s); x.fillRect(px - 12 * s, py + 10 * s, 9 * s, 50 * s); x.fillRect(px + 3 * s, py + 10 * s, 9 * s, 50 * s); }
  arrow(x, 1180, 120, 120, 'up'); // straight up: the exit is up the escalators
  arrow(x, 1460, 230, 230, face > 0 ? 'right' : 'left');
  return tex(c);
}
// Hanging two-platform sign: <- destination [2]  [1] destination ->, with the little train pictograms under the names.
export function platformSign(theme, face) {
  const W = 3600, H = 440, c = cv(W, H), x = c.getContext('2d');
  x.fillStyle = PALETTE.signBlack; x.fillRect(0, 0, W, H);
  const R = theme.sides.right, L = theme.sides.left, right = face > 0 ? R : L, left = face > 0 ? L : R;
  const blk = (bx, p) => { x.fillStyle = PALETTE.aqua; x.fillRect(bx, 0, 440, H); text(x, 'प्लॅटफॉर्म', bx + 220, 78, { font: MR, size: 54, weight: 500, align: 'center' }); text(x, 'Platform', bx + 220, 128, { size: 46, weight: 500, align: 'center' }); text(x, String(p.n), bx + 220, 380, { size: 260, weight: 600, align: 'center' }); };
  const train = (tx, ty, dir) => { x.strokeStyle = PALETTE.aqua; x.lineWidth = 7; x.beginPath(); x.moveTo(tx - 320, ty); x.lineTo(tx + 320, ty); x.stroke(); x.fillStyle = PALETTE.aqua; x.beginPath(); x.arc(dir < 0 ? tx - 320 : tx + 320, ty, 14, 0, 7); x.fill(); x.strokeRect(tx + (dir < 0 ? 60 : -230), ty - 58, 170, 46); for (let k = 0; k < 4; k++) x.strokeRect(tx + (dir < 0 ? 72 : -218) + k * 38, ty - 50, 24, 20); };
  arrow(x, 170, 210, 200, 'left');
  text(x, LINE3[left.to][0], 360, 190, { font: MR, size: 96, weight: 600 }); text(x, LINE3[left.to][1], 360, 296, { size: 82, weight: 500 }); train(700, 380, -1);
  blk(1300, left); blk(1860, right);
  text(x, LINE3[right.to][0], 2420, 190, { font: MR, size: 96, weight: 600 }); text(x, LINE3[right.to][1], 2420, 296, { size: 82, weight: 500 }); train(2800, 380, 1);
  arrow(x, 3430, 210, 200, 'right');
  return tex(c);
}
// Advertising posters for fixed door panels. All brands and artwork are invented here.
export function poster(i) {
  const W = 640, H = 920, c = cv(W, H), x = c.getContext('2d');
  const grad = (a, b, y0 = 0, y1 = H) => { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; };
  const d = i % 4;
  if (d === 0) { // tea
    x.fillStyle = grad('#f6a21a', '#b8400c'); x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,255,255,0.16)'; for (let k = 0; k < 6; k++) { x.beginPath(); x.arc(520 - k * 60, 180 + k * 30, 140 - k * 18, 0, 7); x.fill(); }
    x.fillStyle = '#fff7e8'; x.beginPath(); x.ellipse(320, 560, 170, 60, 0, 0, 7); x.fill(); x.fillRect(150, 420, 340, 140); x.fillStyle = '#7a2e0a'; x.beginPath(); x.ellipse(320, 420, 170, 50, 0, 0, 7); x.fill();
    x.strokeStyle = '#fff7e8'; x.lineWidth = 26; x.beginPath(); x.arc(505, 490, 55, -1.2, 1.2); x.stroke();
    x.strokeStyle = 'rgba(255,255,255,0.7)'; x.lineWidth = 8; for (const k of [0, 1, 2]) { x.beginPath(); x.moveTo(260 + k * 60, 360); x.bezierCurveTo(230 + k * 60, 310, 290 + k * 60, 280, 260 + k * 60, 230); x.stroke(); }
    text(x, 'KESAR CHAI', 320, 130, { size: 74, weight: 800, align: 'center', color: '#fff' });
    text(x, 'सकाळची पहिली घोट', 320, 720, { font: MR, size: 46, weight: 600, align: 'center', color: '#fff' });
    text(x, 'The first sip of the morning', 320, 780, { size: 32, weight: 500, align: 'center', color: '#ffe9c8' });
  } else if (d === 1) { // telecom
    x.fillStyle = grad('#2a1b6e', '#0d6fb8'); x.fillRect(0, 0, W, H);
    for (let k = 0; k < 9; k++) { x.strokeStyle = `rgba(120,220,255,${0.08 + k * 0.03})`; x.lineWidth = 6; x.beginPath(); x.arc(320, 470, 60 + k * 34, -2.4, -0.7); x.stroke(); }
    x.fillStyle = '#0b0d18'; rr(x, 220, 380, 200, 360, 30); x.fill(); x.fillStyle = grad('#59d8ff', '#a85cff', 400, 720); rr(x, 234, 400, 172, 320, 18); x.fill();
    text(x, 'MONSOON', 320, 150, { size: 82, weight: 800, align: 'center', color: '#fff' });
    text(x, 'MOBILE', 320, 222, { size: 56, weight: 300, align: 'center', color: '#9fe7ff' });
    text(x, 'पूर्ण शहर, एकच नेटवर्क', 320, 805, { font: MR, size: 40, weight: 600, align: 'center', color: '#fff' });
    text(x, 'One city. One network.', 320, 855, { size: 30, weight: 500, align: 'center', color: '#bfe8ff' });
  } else if (d === 2) { // insurance
    x.fillStyle = '#f3f1ec'; x.fillRect(0, 0, W, H); x.fillStyle = '#0f7c7a'; x.fillRect(0, 0, W, 250);
    x.fillStyle = '#e0573c'; for (const [cx, cy, r] of [[230, 520, 70], [400, 500, 86], [320, 640, 50]]) { x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); x.fillStyle = x.fillStyle === '#e0573c' ? '#f2a33a' : '#e0573c'; }
    x.fillStyle = '#0f7c7a'; x.beginPath(); x.arc(320, 900, 300, Math.PI, 0); x.fill();
    text(x, 'SAHYADRI', 320, 120, { size: 70, weight: 800, align: 'center', color: '#fff' });
    text(x, 'LIFE COVER', 320, 190, { size: 42, weight: 400, align: 'center', color: '#c9f1ee' });
    text(x, '30 years of', 320, 320, { size: 44, weight: 600, align: 'center', color: '#1d2b2b' });
    text(x, 'standing by you', 320, 372, { size: 44, weight: 600, align: 'center', color: '#1d2b2b' });
    text(x, 'तुमच्या सोबत, ३० वर्षे', 320, 800, { font: MR, size: 38, weight: 600, align: 'center', color: '#fff' });
  } else { // travel
    x.fillStyle = grad('#ff8a5c', '#5b2a7a', 0, 560); x.fillRect(0, 0, W, 560); x.fillStyle = grad('#2c6f9e', '#0d2a45', 560, H); x.fillRect(0, 560, W, H - 560);
    x.fillStyle = '#ffd27a'; x.beginPath(); x.arc(320, 520, 110, Math.PI, 0); x.fill();
    x.fillStyle = 'rgba(255,210,122,0.35)'; for (let k = 0; k < 6; k++) x.fillRect(220 + k * 8, 580 + k * 26, 200 - k * 16, 8);
    x.fillStyle = '#1b0f1f'; x.fillRect(470, 300, 14, 270); for (let k = 0; k < 6; k++) { x.save(); x.translate(477, 300); x.rotate(-2.6 + k * 0.55); x.beginPath(); x.ellipse(70, 0, 80, 16, 0, 0, 7); x.fill(); x.restore(); }
    text(x, 'KONKAN', 320, 130, { size: 84, weight: 800, align: 'center', color: '#fff' });
    text(x, 'COAST TRAILS', 320, 196, { size: 40, weight: 400, align: 'center', color: '#ffe4cf' });
    text(x, 'समुद्राकडे चला', 320, 790, { font: MR, size: 48, weight: 600, align: 'center', color: '#fff' });
    text(x, 'Weekend trips from ₹2,999', 320, 848, { size: 30, weight: 500, align: 'center', color: '#cfe6ff' });
  }
  return tex(c);
}
// Station-area map board for a stand: invented streets, a creek and a park around the station marker.
export function areaMap(theme) {
  const W = 800, H = 1040, c = cv(W, H), x = c.getContext('2d');
  x.fillStyle = '#f6f5f1'; x.fillRect(0, 0, W, H);
  x.fillStyle = PALETTE.signBlack; x.fillRect(0, 0, W, 150); drawMark(x, 24, 22, 106, { label: true });
  text(x, 'परिसर नकाशा', 160, 70, { font: MR, size: 48, weight: 600 }); text(x, 'Station area map · ' + theme.name.en, 160, 118, { size: 32, weight: 500 });
  const mx = 30, my = 180, mw = 740, mh = 700;
  x.fillStyle = '#e9e6dc'; x.fillRect(mx, my, mw, mh);
  x.fillStyle = '#bcd7a8'; x.beginPath(); x.ellipse(mx + 560, my + 520, 140, 90, 0.4, 0, 7); x.fill();
  x.strokeStyle = '#9cc7e6'; x.lineWidth = 34; x.beginPath(); x.moveTo(mx, my + 120); x.bezierCurveTo(mx + 300, my + 60, mx + 400, my + 300, mx + mw, my + 240); x.stroke();
  x.strokeStyle = '#ffffff'; for (const [a, b, c2, d2, w] of [[0, 380, mw, 330, 26], [0, 600, mw, 640, 18], [250, 0, 310, mh, 24], [520, 0, 470, mh, 18], [120, 0, 90, mh, 12], [0, 480, mw, 500, 10], [650, 0, 690, mh, 10]]) { x.lineWidth = w; x.beginPath(); x.moveTo(mx + a, my + b); x.lineTo(mx + c2, my + d2); x.stroke(); }
  x.fillStyle = '#d8d3c4'; for (let k = 0; k < 26; k++) { const bx = mx + 20 + (k * 137) % 690, by = my + 20 + ((k * 211) % 640); x.fillRect(bx, by, 50 + (k % 3) * 20, 34 + (k % 4) * 10); }
  x.fillStyle = PALETTE.aqua; x.beginPath(); x.arc(mx + 290, my + 360, 26, 0, 7); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 6; x.stroke();
  for (const [lx, ly, t] of [[mx + 330, my + 330, theme.name.en], [mx + 60, my + 560, 'A1'], [mx + 600, my + 360, 'A2'], [mx + 330, my + 680, 'B1']]) { x.fillStyle = t.length < 3 ? PALETTE.exit : PALETTE.signBlack; x.fillRect(lx, ly - 30, t.length < 3 ? 56 : 230, 40); text(x, t, lx + 8, ly, { size: 28, weight: 700 }); }
  text(x, 'आपण येथे आहात / You are here', 40, 930, { font: MR, size: 30, weight: 600, color: PALETTE.signBlack });
  text(x, 'Exits A1 A2 B1 · lifts at both ends of the concourse', 40, 980, { size: 26, weight: 500, color: '#444' });
  return tex(c);
}
export function warnPlate() {
  const c = cv(512, 256), x = c.getContext('2d'); x.fillStyle = '#f2c21b'; x.fillRect(0, 0, 512, 256);
  x.fillStyle = '#111'; for (let k = -4; k < 12; k++) { x.beginPath(); x.moveTo(k * 64, 0); x.lineTo(k * 64 + 32, 0); x.lineTo(k * 64 - 32, 60); x.lineTo(k * 64 - 64, 60); x.fill(); }
  text(x, 'काम सुरू आहे', 256, 140, { font: MR, size: 54, weight: 700, color: '#111', align: 'center' });
  text(x, 'MAINTENANCE IN PROGRESS', 256, 205, { size: 34, weight: 800, color: '#111', align: 'center' });
  return tex(c);
}

// Procedural surface textures, all drawn in code on 2D canvases.
// Each surface gets three maps: colour, a normal map made from a height drawing, and roughness.
import * as THREE from 'three';
import { RNG, clamp, hexToRgb, shade, mixHex, rgbCss } from './util.js';

export function cv(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
const g = (v) => `rgb(${v | 0},${v | 0},${v | 0})`;

// ---------- tileable value noise ----------
const NS = 256; let noiseTile = null;
function buildNoise() {
  const out = new Float32Array(NS * NS); const rng = new RNG(1337);
  let amp = 0.5, total = 0;
  for (let period = 4; period <= 128; period *= 2) {
    const lat = new Float32Array(period * period); for (let i = 0; i < lat.length; i++) lat[i] = rng.r();
    const cell = NS / period;
    for (let y = 0; y < NS; y++) {
      const gy = y / cell, y0 = Math.floor(gy), fy = gy - y0, sy = fy * fy * (3 - 2 * fy);
      const ya = (y0 % period) * period, yb = ((y0 + 1) % period) * period;
      for (let x = 0; x < NS; x++) {
        const gx = x / cell, x0 = Math.floor(gx), fx = gx - x0, sx = fx * fx * (3 - 2 * fx);
        const xa = x0 % period, xb = (x0 + 1) % period;
        out[y * NS + x] += ((lat[ya + xa] * (1 - sx) + lat[ya + xb] * sx) * (1 - sy) + (lat[yb + xa] * (1 - sx) + lat[yb + xb] * sx) * sy) * amp;
      }
    }
    total += amp; amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
export function noise(u, v) {
  if (!noiseTile) noiseTile = buildNoise();
  u = ((u % 1) + 1) % 1 * NS; v = ((v % 1) + 1) % 1 * NS;
  const x0 = Math.floor(u) % NS, y0 = Math.floor(v) % NS, fx = u - Math.floor(u), fy = v - Math.floor(v);
  const x1 = (x0 + 1) % NS, y1 = (y0 + 1) % NS;
  return (noiseTile[y0 * NS + x0] * (1 - fx) + noiseTile[y0 * NS + x1] * fx) * (1 - fy) + (noiseTile[y1 * NS + x0] * (1 - fx) + noiseTile[y1 * NS + x1] * fx) * fy;
}

// add fbm noise + grain to a canvas; optional "stain" darkens where the noise is high
export function addNoise(ctx, w, h, { freq = 4, amount = 16, grain = 0, stain = 0, stainAt = 0.55, stainCol = [40, 34, 26], ox = 0, oy = 0 } = {}) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data; let s = 9781 + w;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const nv = noise(x / w * freq + ox, y / h * freq + oy);
    let n = (nv - 0.5) * 2 * amount;
    if (grain) { s = (s * 1664525 + 1013904223) | 0; n += ((s >>> 8) / 16777216 - 0.5) * 2 * grain; }
    let r = d[i] + n, gg = d[i + 1] + n, b = d[i + 2] + n;
    if (stain) {
      const k = clamp((nv - stainAt) / 0.18, 0, 1) * stain;
      r += (stainCol[0] - r) * k; gg += (stainCol[1] - gg) * k; b += (stainCol[2] - b) * k;
    }
    d[i] = r; d[i + 1] = gg; d[i + 2] = b;
  }
  ctx.putImageData(img, 0, 0);
}

export function normalFromHeight(hc, strength = 2) {
  const w = hc.width, h = hc.height; const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = cv(w, h), octx = out.getContext('2d'), img = octx.createImageData(w, h), d = img.data;
  for (let y = 0, i = 0; y < h; y++) {
    const yu = ((y - 1 + h) % h) * w, yd = ((y + 1) % h) * w, yy = y * w;
    for (let x = 0; x < w; x++, i += 4) {
      const xl = (x - 1 + w) % w, xr = (x + 1) % w;
      const dx = (src[(yy + xr) * 4] - src[(yy + xl) * 4]) / 255 * strength;
      const dy = (src[(yd + x) * 4] - src[(yu + x) * 4]) / 255 * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      d[i] = (-dx * inv * 0.5 + 0.5) * 255; d[i + 1] = (dy * inv * 0.5 + 0.5) * 255; d[i + 2] = (inv * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

// Three canvases drawn together: albedo (a), height (h), roughness (r)
export class L3 {
  constructor(w, h, base, hBase = 128, rBase = 200) {
    this.w = w; this.h = h;
    this.ca = cv(w, h); this.chh = cv(w, h); this.cr = cv(w, h);
    this.a = this.ca.getContext('2d'); this.hc = this.chh.getContext('2d', { willReadFrequently: true }); this.r = this.cr.getContext('2d');
    this.a.fillStyle = base; this.a.fillRect(0, 0, w, h);
    this.hc.fillStyle = g(hBase); this.hc.fillRect(0, 0, w, h);
    this.r.fillStyle = g(rBase); this.r.fillRect(0, 0, w, h);
  }
  rect(x, y, w, h, col, hv, rv) {
    if (col != null) { this.a.fillStyle = col; this.a.fillRect(x, y, w, h); }
    if (hv != null) { this.hc.fillStyle = g(hv); this.hc.fillRect(x, y, w, h); }
    if (rv != null) { this.r.fillStyle = g(rv); this.r.fillRect(x, y, w, h); }
  }
  // call fn(ctx, kind) for each layer with a style chosen per layer
  each(col, hv, rv, fn) {
    if (col != null) { this.a.fillStyle = this.a.strokeStyle = col; fn(this.a); }
    if (hv != null) { this.hc.fillStyle = this.hc.strokeStyle = g(hv); fn(this.hc); }
    if (rv != null) { this.r.fillStyle = this.r.strokeStyle = g(rv); fn(this.r); }
  }
}

export class TexLib {
  constructor(renderer) {
    this.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.cache = new Map(); this.epoch = 0;
  }
  tex(canvas, { srgb = true, repeat = true, aniso = true } = {}) {
    const t = new THREE.CanvasTexture(canvas);
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = aniso === true ? this.aniso : aniso ? Math.min(aniso, this.aniso) : 1;
    t.userData.lib = true; // (the library's: an Aqua stop's dispose leaves it to the library)
    return t;
  }
  // cached entry: build() returns any object whose values may be textures
  get(key, build, perm = false) {
    let e = this.cache.get(key);
    if (!e) { e = { v: build(), perm, used: this.epoch }; this.cache.set(key, e); }
    e.used = this.epoch;
    return e.v;
  }
  fromL3(l, { nStrength = 2, noRough = false } = {}) {
    return {
      map: this.tex(l.ca),
      normalMap: this.tex(normalFromHeight(l.chh, nStrength), { srgb: false, aniso: 4 }),
      roughnessMap: noRough ? null : this.tex(l.cr, { srgb: false, aniso: 2 }),
    };
  }
  nextEpoch() { this.epoch++; }
  gc() { // dispose textures not used in the current epoch
    for (const [k, e] of this.cache) {
      if (e.perm || e.used >= this.epoch) continue;
      for (const v of Object.values(e.v || {})) if (v && v.isTexture) v.dispose();
      if (e.v && e.v.isTexture) e.v.dispose();
      this.cache.delete(k);
    }
  }
}

// ---------- surface generators (return L3) ----------

// Glazed rectangular wall tiles. cols x rows tiles across the canvas.
export function drawTiles({ size = 1024, cols = 8, rows = 16, color = 0xe8e6dc, grout = 0x5a554c, bond = 'running', vary = 0.07, gloss = 45, chips = 0.05, dirt = 0.35, seed = 1, accentEvery = 0, accent = 0x224488, crackle = 0.03 }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(grout, 1), 88, 225);
  const tw = size / cols, th = size / rows, gap = Math.max(2, Math.round(tw * 0.022));
  for (let j = 0; j < rows; j++) {
    const off = bond === 'running' && (j & 1) ? tw / 2 : 0;
    for (let i = -1; i < cols; i++) {
      const x = i * tw + off, y = j * th;
      if (x + tw <= 0) continue;
      const k = 1 + rng.f(-vary, vary);
      const base = accentEvery && (j % accentEvery === 0) ? accent : color;
      const col = shade(base, k);
      const draw = (xx) => {
        l.rect(xx + gap, y + gap, tw - 2 * gap, th - 2 * gap, col, 150, gloss + rng.f(-12, 18));
        l.rect(xx + gap + 2, y + gap + 2, tw - 2 * gap - 4, th - 2 * gap - 4, null, 185, null);
        l.rect(xx + gap + 4, y + gap + 4, tw - 2 * gap - 8, th - 2 * gap - 8, null, 200, null);
        // glaze: soft light top edge, darker bottom edge
        l.a.fillStyle = 'rgba(255,255,255,0.10)'; l.a.fillRect(xx + gap, y + gap, tw - 2 * gap, 2);
        l.a.fillStyle = 'rgba(0,0,0,0.12)'; l.a.fillRect(xx + gap, y + th - gap - 2, tw - 2 * gap, 2);
        if (rng.chance(chips)) { // chipped corner showing the clay body
          const cx = xx + (rng.chance(0.5) ? gap : tw - gap), cy = y + (rng.chance(0.5) ? gap : th - gap), cr = rng.f(4, 13);
          l.each('rgba(150,120,95,0.9)', 110, 235, (c) => { c.beginPath(); c.arc(cx, cy, cr, 0, 7); c.fill(); });
        }
        if (rng.chance(crackle)) { // hairline crack
          l.a.strokeStyle = 'rgba(40,36,30,0.55)'; l.a.lineWidth = 1; l.a.beginPath();
          let px = xx + gap + rng.f(0, tw - 2 * gap), py = y + gap; l.a.moveTo(px, py);
          while (py < y + th - gap) { px += rng.f(-9, 9); py += rng.f(4, 12); l.a.lineTo(clamp(px, xx + gap, xx + tw - gap), Math.min(py, y + th - gap)); }
          l.a.stroke();
        }
      };
      draw(x); if (x + tw > size) draw(x - size);
    }
  }
  addNoise(l.a, size, size, { freq: 3, amount: 6, grain: 3, stain: dirt, stainAt: 0.56, stainCol: [70, 60, 44] });
  addNoise(l.r, size, size, { freq: 5, amount: 26, grain: 6 });
  return l;
}

// Large stone or terrazzo floor slabs with joints.
export function drawSlabs({ size = 1024, n = 2, color = 0x6c6a66, joint = 0x2a2826, speck = 1, speckCols = [0x222222, 0xb0aca4, 0x8a7f72], rough = 120, seed = 2, chipsBig = false, wear = 0.4 }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(color, 1), 170, rough);
  // speckle / aggregate
  const count = (chipsBig ? 2600 : 9000) * speck;
  for (let i = 0; i < count; i++) {
    const x = rng.f(size), y = rng.f(size), r = chipsBig ? rng.f(2, 9) : rng.f(0.6, 2.2);
    l.a.fillStyle = shade(rng.pick(speckCols), rng.f(0.7, 1.2), chipsBig ? 0.9 : 0.6);
    l.a.beginPath();
    if (chipsBig) { const a0 = rng.f(7); l.a.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r); for (let k = 1; k < 5; k++) { const a = a0 + k * 1.26, rr = r * rng.f(0.5, 1.1); l.a.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } }
    else l.a.arc(x, y, r, 0, 7);
    l.a.fill();
  }
  const s = size / n, jw = Math.max(3, size / 250);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = rng.f(-0.05, 0.05);
    l.a.fillStyle = k > 0 ? `rgba(255,255,255,${k})` : `rgba(0,0,0,${-k})`; l.a.fillRect(i * s, j * s, s, s);
  }
  for (let i = 0; i <= n; i++) {
    l.rect(i * s - jw / 2, 0, jw, size, shade(joint, 1), 80, 235); l.rect(0, i * s - jw / 2, size, jw, shade(joint, 1), 80, 235);
  }
  addNoise(l.a, size, size, { freq: 3, amount: 12, grain: 5, stain: wear, stainAt: 0.57, stainCol: [38, 34, 30] });
  addNoise(l.r, size, size, { freq: 4, amount: 40, grain: 8 });
  addNoise(l.hc, size, size, { freq: 16, amount: 8, grain: 4 });
  return l;
}

export function drawConcrete({ size = 512, color = 0x7d7a74, boards = 0, seed = 3, stain = 0.45, pores = 1, holes = false, vertical = true }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(color, 1), 150, 218);
  if (boards) {
    const bw = size / boards;
    for (let i = 0; i < boards; i++) {
      const k = rng.f(-0.06, 0.06);
      l.a.fillStyle = k > 0 ? `rgba(255,255,255,${k})` : `rgba(0,0,0,${-k})`;
      if (vertical) l.a.fillRect(i * bw, 0, bw, size); else l.a.fillRect(0, i * bw, size, bw);
      l.each('rgba(30,28,26,0.5)', 120, 235, (c) => { if (vertical) c.fillRect(i * bw, 0, 2, size); else c.fillRect(0, i * bw, size, 2); });
      // wood-grain imprint
      l.a.strokeStyle = 'rgba(0,0,0,0.05)'; l.a.lineWidth = 1;
      for (let q = 0; q < 6; q++) { const o = i * bw + rng.f(4, bw - 4); l.a.beginPath(); if (vertical) { l.a.moveTo(o, 0); l.a.lineTo(o + rng.f(-3, 3), size); } else { l.a.moveTo(0, o); l.a.lineTo(size, o + rng.f(-3, 3)); } l.a.stroke(); }
    }
  }
  for (let i = 0; i < 500 * pores; i++) { // air pores
    const x = rng.f(size), y = rng.f(size), r = rng.f(0.6, 2.4);
    l.each('rgba(25,23,20,0.7)', 70, 240, (c) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); });
  }
  if (holes) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { // form-tie holes
    const x = (i + 0.5) * size / 2, y = (j + 0.5) * size / 2;
    l.each('rgba(20,18,16,0.85)', 30, 240, (c) => { c.beginPath(); c.arc(x, y, size / 60, 0, 7); c.fill(); });
    l.each('rgba(40,36,32,0.25)', 110, null, (c) => { c.beginPath(); c.arc(x, y, size / 34, 0, 7); c.fill(); });
  }
  addNoise(l.a, size, size, { freq: 3, amount: 20, grain: 7, stain, stainAt: 0.55, stainCol: [44, 40, 34] });
  addNoise(l.hc, size, size, { freq: 12, amount: 14, grain: 6 });
  addNoise(l.r, size, size, { freq: 6, amount: 16, grain: 5 });
  return l;
}

export function drawBrick({ size = 1024, cols = 4, rows = 12, color = 0x7a4634, mortar = 0x4a4640, seed = 4, sooty = 0.5, glazed = false }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(mortar, 1), 80, 235);
  const bw = size / cols, bh = size / rows, gap = Math.round(bh * 0.09);
  for (let j = 0; j < rows; j++) {
    const off = (j & 1) ? bw / 2 : 0;
    for (let i = -1; i < cols; i++) {
      const x = i * bw + off; if (x + bw <= 0) continue;
      const k = rng.f(0.72, 1.18); const hue = rng.chance(0.14) ? 0x4a3028 : color;
      const col = shade(hue, k), rr = glazed ? rng.f(50, 90) : rng.f(175, 225), hv = rng.f(170, 205);
      const draw = (xx) => {
        l.rect(xx + gap, j * bh + gap, bw - 2 * gap, bh - 2 * gap, col, hv, rr);
        l.a.fillStyle = 'rgba(0,0,0,0.14)'; l.a.fillRect(xx + gap, j * bh + bh - gap - 3, bw - 2 * gap, 3);
        if (rng.chance(0.1)) { const cx = xx + rng.f(gap, bw - gap), cy = j * bh + rng.f(gap, bh - gap); l.each('rgba(60,40,32,0.8)', 110, 240, (c) => { c.beginPath(); c.arc(cx, cy, rng.f(4, 12), 0, 7); c.fill(); }); }
      };
      draw(x); if (x + bw > size) draw(x - size);
    }
  }
  addNoise(l.a, size, size, { freq: 4, amount: 16, grain: 8, stain: sooty, stainAt: 0.53, stainCol: [26, 22, 20] });
  addNoise(l.hc, size, size, { freq: 24, amount: 12, grain: 8 });
  return l;
}

export function drawMetal({ size = 512, color = 0x8a8d90, brushed = true, rust = 0, paint = false, seed = 5, rough = 95, ribs = 0, rivets = 0, panel = 0 }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(color, 1), 128, rough);
  if (brushed) {
    for (let y = 0; y < size; y++) { const k = rng.f(-0.05, 0.05); l.a.fillStyle = k > 0 ? `rgba(255,255,255,${k})` : `rgba(0,0,0,${-k})`; l.a.fillRect(0, y, size, 1); if ((y & 1) === 0) { l.r.fillStyle = g(rough + rng.f(-22, 22)); l.r.fillRect(0, y, size, 2); } }
  }
  if (ribs) { const rh = size / ribs; for (let i = 0; i < ribs; i++) { const y = i * rh; const gr = l.hc.createLinearGradient(0, y, 0, y + rh); gr.addColorStop(0, g(90)); gr.addColorStop(0.5, g(200)); gr.addColorStop(1, g(90)); l.hc.fillStyle = gr; l.hc.fillRect(0, y, size, rh); l.a.fillStyle = 'rgba(0,0,0,0.10)'; l.a.fillRect(0, y, size, 2); } }
  if (panel) { const s = size / panel; for (let i = 0; i < panel; i++) { l.each('rgba(0,0,0,0.45)', 60, 200, (c) => { c.fillRect(i * s, 0, 2, size); c.fillRect(0, i * s, size, 2); }); } }
  if (rivets) { const s = size / rivets; for (let j = 0; j < rivets; j++) for (let i = 0; i < rivets; i++) { const x = i * s + s / 2, y = j * s + 10; l.each('rgba(255,255,255,0.10)', 230, null, (c) => { c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); }); l.a.fillStyle = 'rgba(0,0,0,0.3)'; l.a.beginPath(); l.a.arc(x + 1, y + 2, 4, 0, 7); l.a.fill(); } }
  if (rust > 0) {
    for (let i = 0; i < 46 * rust; i++) {
      const x = rng.f(size), y = rng.f(size), r = rng.f(3, 26);
      const gr = l.a.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(96,48,22,0.85)'); gr.addColorStop(0.6, 'rgba(120,62,26,0.5)'); gr.addColorStop(1, 'rgba(120,62,26,0)');
      l.a.fillStyle = gr; l.a.fillRect(x - r, y - r, 2 * r, 2 * r);
      l.r.fillStyle = 'rgba(235,235,235,0.7)'; l.r.beginPath(); l.r.arc(x, y, r * 0.7, 0, 7); l.r.fill();
      if (rng.chance(0.5)) { const gl = l.a.createLinearGradient(0, y, 0, y + r * 5); gl.addColorStop(0, 'rgba(100,54,24,0.35)'); gl.addColorStop(1, 'rgba(100,54,24,0)'); l.a.fillStyle = gl; l.a.fillRect(x - r * 0.3, y, r * 0.6, r * 5); }
    }
  }
  addNoise(l.a, size, size, { freq: 3, amount: paint ? 7 : 10, grain: 3, stain: 0.25 + rust * 0.2, stainAt: 0.58, stainCol: [30, 26, 22] });
  addNoise(l.r, size, size, { freq: 5, amount: 24, grain: 5 });
  return l;
}

export function drawBallast({ size = 512, seed = 6 }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, '#1c1a18', 40, 240);
  for (let i = 0; i < 2600; i++) {
    const x = rng.f(size), y = rng.f(size), r = rng.f(5, 15), v = rng.f(52, 120), tint = rng.f(-8, 8);
    const pts = []; const a0 = rng.f(7); const n = rng.int(5, 7);
    for (let k = 0; k < n; k++) { const a = a0 + k / n * 6.283, rr = r * rng.f(0.65, 1.1); pts.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
    for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]]) {
      if (x + ox < -20 || x + ox > size + 20 || y + oy < -20 || y + oy > size + 20) continue;
      l.each(rgbCss(v + tint, v, v - tint * 0.6), 60 + v, null, (c) => { c.beginPath(); pts.forEach(([px, py], q) => q ? c.lineTo(x + ox + px, y + oy + py) : c.moveTo(x + ox + px, y + oy + py)); c.closePath(); c.fill(); });
      l.a.strokeStyle = 'rgba(0,0,0,0.5)'; l.a.lineWidth = 1.2; l.a.stroke();
    }
  }
  addNoise(l.a, size, size, { freq: 3, amount: 14, grain: 8, stain: 0.5, stainAt: 0.5, stainCol: [34, 24, 16] });
  return l;
}

export function drawWood({ size = 512, color = 0x6b4a2c, planks = 4, seed = 7, worn = 0.4 }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(color, 1), 170, 170);
  const ph = size / planks;
  for (let j = 0; j < planks; j++) {
    const k = rng.f(-0.1, 0.1); l.a.fillStyle = k > 0 ? `rgba(255,220,180,${k})` : `rgba(0,0,0,${-k})`; l.a.fillRect(0, j * ph, size, ph);
    for (let q = 0; q < 26; q++) { const y = j * ph + rng.f(2, ph - 2); l.a.strokeStyle = `rgba(30,18,8,${rng.f(0.05, 0.22)})`; l.a.lineWidth = rng.f(0.5, 1.6); l.a.beginPath(); l.a.moveTo(0, y); l.a.bezierCurveTo(size * 0.3, y + rng.f(-4, 4), size * 0.6, y + rng.f(-4, 4), size, y); l.a.stroke(); }
    l.rect(0, j * ph, size, 3, 'rgba(15,10,6,0.8)', 60, 230);
  }
  addNoise(l.a, size, size, { freq: 4, amount: 12, grain: 5, stain: worn, stainAt: 0.56, stainCol: [28, 22, 18] });
  addNoise(l.hc, size, size, { freq: 30, amount: 10, grain: 5 });
  return l;
}

// Yellow warning strip with raised domes along the platform edge.
export function drawTactile({ size = 256, color = 0xd9a514, seed = 8 }) {
  const l = new L3(size, size, shade(color, 1), 110, 150);
  const n = 4, s = size / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * s, y = (j + 0.5) * s;
    const gr = l.hc.createRadialGradient(x, y, 0, x, y, s * 0.36); gr.addColorStop(0, g(240)); gr.addColorStop(0.7, g(210)); gr.addColorStop(1, g(110));
    l.hc.fillStyle = gr; l.hc.beginPath(); l.hc.arc(x, y, s * 0.36, 0, 7); l.hc.fill();
    l.a.fillStyle = 'rgba(255,240,170,0.25)'; l.a.beginPath(); l.a.arc(x - 2, y - 3, s * 0.22, 0, 7); l.a.fill();
    l.a.strokeStyle = 'rgba(60,40,0,0.35)'; l.a.lineWidth = 2; l.a.beginPath(); l.a.arc(x, y, s * 0.36, 0, 7); l.a.stroke();
  }
  addNoise(l.a, size, size, { freq: 3, amount: 16, grain: 6, stain: 0.55, stainAt: 0.52, stainCol: [50, 40, 22] });
  return l;
}

// Perforated ceiling panels or flat enamel wall panels in a grid.
export function drawPanels({ size = 512, n = 2, color = 0xcfccc2, seam = 0x2c2a28, perforated = true, seed = 9, stain = 0.3, rough = 170, inset = 0 }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(color, 1), 170, rough);
  const s = size / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = rng.f(-0.04, 0.04); l.a.fillStyle = k > 0 ? `rgba(255,255,255,${k})` : `rgba(0,0,0,${-k})`; l.a.fillRect(i * s, j * s, s, s);
    if (inset) l.rect(i * s + inset, j * s + inset, s - 2 * inset, s - 2 * inset, null, 190, null);
    if (perforated) { const step = s / 22; l.a.fillStyle = 'rgba(20,20,20,0.55)'; l.hc.fillStyle = g(100); for (let y = step * 1.5; y < s - step; y += step) for (let x = step * 1.5; x < s - step; x += step) { l.a.fillRect(i * s + x, j * s + y, 2, 2); l.hc.fillRect(i * s + x, j * s + y, 2, 2); } }
  }
  for (let i = 0; i <= n; i++) { l.rect(i * s - 2, 0, 4, size, shade(seam, 1), 70, 230); l.rect(0, i * s - 2, size, 4, shade(seam, 1), 70, 230); }
  addNoise(l.a, size, size, { freq: 2, amount: 8, grain: 3, stain, stainAt: 0.6, stainCol: [92, 74, 44] });
  addNoise(l.r, size, size, { freq: 5, amount: 14, grain: 4 });
  return l;
}

// Train exterior lower band: ribbed steel, a painted stripe, dirt rising from the bottom. v runs bottom to top (not tiled vertically).
export function drawTrainSide({ size = 512, stripe = 0xc8102e, body = 0x9a9ea2, seed = 10 }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(body, 1), 128, 90);
  for (let y = 0; y < size; y++) { const k = rng.f(-0.04, 0.04); l.a.fillStyle = k > 0 ? `rgba(255,255,255,${k})` : `rgba(0,0,0,${-k})`; l.a.fillRect(0, y, size, 1); }
  const ribs = 9, top = size * 0.30, rh = (size - top) / ribs;
  for (let i = 0; i < ribs; i++) { const y = top + i * rh; const gr = l.hc.createLinearGradient(0, y, 0, y + rh); gr.addColorStop(0, g(80)); gr.addColorStop(0.5, g(210)); gr.addColorStop(1, g(80)); l.hc.fillStyle = gr; l.hc.fillRect(0, y, size, rh); l.a.fillStyle = 'rgba(0,0,0,0.16)'; l.a.fillRect(0, y, size, 2); }
  l.rect(0, size * 0.06, size, size * 0.17, shade(stripe, 1), 140, 110);
  l.rect(0, size * 0.06, size, 3, 'rgba(255,255,255,0.5)', null, null); l.rect(0, size * 0.23 - 3, size, 3, 'rgba(0,0,0,0.3)', null, null);
  // road dirt from below
  const gd = l.a.createLinearGradient(0, size * 0.55, 0, size); gd.addColorStop(0, 'rgba(40,32,24,0)'); gd.addColorStop(1, 'rgba(34,28,22,0.75)'); l.a.fillStyle = gd; l.a.fillRect(0, size * 0.55, size, size * 0.45);
  for (let i = 0; i < 30; i++) { const x = rng.f(size), y0 = rng.f(size * 0.2, size * 0.7), len = rng.f(30, 160); const gl = l.a.createLinearGradient(0, y0, 0, y0 + len); gl.addColorStop(0, 'rgba(30,26,22,0.3)'); gl.addColorStop(1, 'rgba(30,26,22,0)'); l.a.fillStyle = gl; l.a.fillRect(x, y0, rng.f(2, 7), len); }
  addNoise(l.a, size, size, { freq: 3, amount: 9, grain: 3, stain: 0.3, stainAt: 0.58, stainCol: [36, 30, 24] });
  addNoise(l.r, size, size, { freq: 4, amount: 30, grain: 5 });
  return l;
}

export function drawFabric({ size = 256, base = 0x24386e, a = 0xc8a23c, b = 0x9c2f3a, seed = 11 }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(base, 1), 128, 235);
  const n = 4, s = size / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * s, y = j * s, t = (i + j * 2) % 4;
    l.a.fillStyle = shade(t < 2 ? a : b, rng.f(0.8, 1.05));
    if (t === 0) l.a.fillRect(x + s * 0.15, y + s * 0.15, s * 0.3, s * 0.3);
    if (t === 1) { l.a.fillRect(x + s * 0.1, y + s * 0.55, s * 0.8, s * 0.12); }
    if (t === 2) { l.a.beginPath(); l.a.moveTo(x + s * 0.5, y + s * 0.15); l.a.lineTo(x + s * 0.85, y + s * 0.5); l.a.lineTo(x + s * 0.5, y + s * 0.85); l.a.lineTo(x + s * 0.15, y + s * 0.5); l.a.fill(); }
    if (t === 3) { l.a.fillRect(x + s * 0.6, y + s * 0.1, s * 0.12, s * 0.8); }
  }
  // weave
  for (let y = 0; y < size; y += 2) { l.a.fillStyle = 'rgba(0,0,0,0.12)'; l.a.fillRect(0, y, size, 1); l.hc.fillStyle = g(100); l.hc.fillRect(0, y, size, 1); }
  for (let x = 0; x < size; x += 2) { l.a.fillStyle = 'rgba(255,255,255,0.04)'; l.a.fillRect(x, 0, 1, size); }
  addNoise(l.a, size, size, { freq: 3, amount: 10, grain: 6, stain: 0.3, stainAt: 0.6, stainCol: [20, 18, 16] });
  return l;
}

export function drawLino({ size = 512, color = 0x2b3038, seed = 12, fleck = [0x56606c, 0x8a8f96, 0x15181c] }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(color, 1), 128, 120);
  for (let i = 0; i < 7000; i++) { l.a.fillStyle = shade(rng.pick(fleck), 1, rng.f(0.3, 0.8)); l.a.fillRect(rng.f(size), rng.f(size), rng.f(1, 3), rng.f(1, 3)); }
  addNoise(l.a, size, size, { freq: 3, amount: 10, grain: 3, stain: 0.45, stainAt: 0.55, stainCol: [18, 16, 14] });
  addNoise(l.r, size, size, { freq: 4, amount: 45, grain: 6 });
  addNoise(l.hc, size, size, { freq: 20, amount: 4, grain: 2 });
  return l;
}

// Coffered vault panel: one recessed coffer per repeat.
export function drawCoffer({ size = 512, color = 0x8f8b82, seed = 13, depth = 1 }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(color, 1), 215, 215);
  const m = size * 0.12;
  for (let k = 0; k < 10; k++) { const t = k / 9; const inset = m + t * size * 0.08; l.hc.fillStyle = g(215 - t * 150 * depth); l.hc.fillRect(inset, inset, size - 2 * inset, size - 2 * inset); }
  const gr = l.a.createLinearGradient(0, m, 0, size - m); gr.addColorStop(0, 'rgba(0,0,0,0.42)'); gr.addColorStop(0.35, 'rgba(0,0,0,0.2)'); gr.addColorStop(1, 'rgba(0,0,0,0.1)');
  l.a.fillStyle = gr; l.a.fillRect(m, m, size - 2 * m, size - 2 * m);
  l.a.strokeStyle = 'rgba(0,0,0,0.35)'; l.a.lineWidth = 3; l.a.strokeRect(m, m, size - 2 * m, size - 2 * m);
  for (let i = 0; i < 160; i++) { const x = rng.f(size), y = rng.f(size); l.each('rgba(25,23,20,0.6)', 80, null, (c) => { c.beginPath(); c.arc(x, y, rng.f(0.6, 2), 0, 7); c.fill(); }); }
  addNoise(l.a, size, size, { freq: 3, amount: 18, grain: 6, stain: 0.4, stainAt: 0.56, stainCol: [40, 36, 30] });
  return l;
}

// Small square mosaic used for bands and name tablets.
export function drawMosaic({ size = 512, n = 16, colors = [0x1c3f7a, 0x234b8f, 0x183566], grout = 0x3a3832, seed = 14, gloss = 60 }) {
  const rng = new RNG(seed);
  const l = new L3(size, size, shade(grout, 1), 90, 225);
  const s = size / n, gap = Math.max(1.5, s * 0.07);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (rng.chance(0.012)) continue; // missing tessera
    l.rect(i * s + gap, j * s + gap, s - 2 * gap, s - 2 * gap, shade(rng.pick(colors), rng.f(0.85, 1.12)), 190, gloss + rng.f(-15, 25));
  }
  addNoise(l.a, size, size, { freq: 3, amount: 8, grain: 3, stain: 0.3, stainAt: 0.58, stainCol: [50, 44, 34] });
  return l;
}

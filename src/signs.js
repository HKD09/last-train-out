// Signage, posters, maps, screens, decals and effect sprites, all drawn in code.
import { cv, addNoise } from './textures.js';
import { RNG, shade, clamp, hexToRgb, rgbCss } from './util.js';

export const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const css = (hex, a = 1) => shade(hex, 1, a);

export function grunge(c, w, h, rng, amt = 0.5) {
  for (let i = 0; i < 26 * amt; i++) {
    const x = rng.f(w), y = rng.f(h), r = rng.f(w * 0.03, w * 0.22);
    const gr = c.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(30,24,16,${rng.f(0.05, 0.22) * amt})`); gr.addColorStop(1, 'rgba(30,24,16,0)');
    c.fillStyle = gr; c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < 14 * amt; i++) { // drip streaks
    const x = rng.f(w), y = rng.f(h * 0.6), len = rng.f(h * 0.1, h * 0.5);
    const gl = c.createLinearGradient(0, y, 0, y + len); gl.addColorStop(0, `rgba(36,28,18,${0.3 * amt})`); gl.addColorStop(1, 'rgba(36,28,18,0)');
    c.fillStyle = gl; c.fillRect(x, y, rng.f(1, 5), len);
  }
  c.strokeStyle = `rgba(20,16,12,${0.25 * amt})`; c.lineWidth = 1;
  for (let i = 0; i < 12 * amt; i++) { const x = rng.f(w), y = rng.f(h); c.beginPath(); c.moveTo(x, y); c.lineTo(x + rng.f(-60, 60), y + rng.f(-30, 30)); c.stroke(); }
  const ge = c.createLinearGradient(0, h * 0.8, 0, h); ge.addColorStop(0, 'rgba(20,16,12,0)'); ge.addColorStop(1, `rgba(20,16,12,${0.3 * amt})`); c.fillStyle = ge; c.fillRect(0, h * 0.8, w, h * 0.2);
}

function fitText(c, text, maxW, size, weight = 'bold') {
  let s = size; c.font = `${weight} ${s}px ${FONT}`;
  while (c.measureText(text).width > maxW && s > 8) { s -= 2; c.font = `${weight} ${s}px ${FONT}`; }
  return s;
}

// The line bullet: a filled circle with the line letter.
export function bullet(c, x, y, r, color, letter, fg = '#fff') {
  c.fillStyle = css(color); c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.fillStyle = fg; c.font = `bold ${r * 1.25}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(letter, x, y + r * 0.06);
}

// Station name plates in several house styles.
export function signName(name, { style = 'enamel', line = 0xc8102e, letter = 'A', w = 1024, h = 256, seed = 1, dirt = 0.5 } = {}) {
  const k = cv(w, h), c = k.getContext('2d'), rng = new RNG(seed);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const N = name.toUpperCase();
  if (style === 'enamel') { // white on deep blue with a white keyline
    c.fillStyle = '#12234a'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#e9e6dc'; c.lineWidth = h * 0.035; c.strokeRect(h * 0.07, h * 0.07, w - h * 0.14, h - h * 0.14);
    c.fillStyle = '#efece2'; fitText(c, N, w * 0.86, h * 0.5); c.fillText(N, w / 2, h * 0.53);
  } else if (style === 'mosaic') { // tile mosaic tablet
    c.fillStyle = css(line); c.fillRect(0, 0, w, h);
    c.fillStyle = '#e8e1cc'; c.fillRect(h * 0.1, h * 0.1, w - h * 0.2, h - h * 0.2);
    c.fillStyle = css(shade2(line, 0.55)); c.fillRect(h * 0.16, h * 0.16, w - h * 0.32, h - h * 0.32);
    c.fillStyle = '#efe8d2'; c.font = `bold ${h * 0.42}px Georgia, "Times New Roman", serif`; let s = h * 0.42; while (c.measureText(N).width > w * 0.8) { s -= 2; c.font = `bold ${s}px Georgia, "Times New Roman", serif`; } c.fillText(N, w / 2, h * 0.53);
    const t = h / 22; c.strokeStyle = 'rgba(40,36,30,0.5)'; c.lineWidth = 1.5; c.beginPath();
    for (let x = 0; x < w; x += t) { c.moveTo(x, 0); c.lineTo(x, h); } for (let y = 0; y < h; y += t) { c.moveTo(0, y); c.lineTo(w, y); } c.stroke();
  } else if (style === 'black') { // modern: white on black with line bullet and a thin white rule
    c.fillStyle = '#0c0c0d'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f3f3f3'; c.fillRect(0, h * 0.1, w, h * 0.022);
    c.textAlign = 'left'; const s = fitText(c, name, w * 0.72, h * 0.46); c.fillText(name, h * 0.22, h * 0.58);
    bullet(c, w - h * 0.42, h * 0.58, h * 0.26, line, letter);
  } else if (style === 'bar') { // lozenge emblem: coloured diamond behind a name bar
    c.fillStyle = '#e9e5d8'; c.fillRect(0, 0, w, h);
    c.fillStyle = css(line); c.beginPath(); c.moveTo(w / 2, h * 0.03); c.lineTo(w / 2 + h * 0.62, h / 2); c.lineTo(w / 2, h * 0.97); c.lineTo(w / 2 - h * 0.62, h / 2); c.fill();
    c.fillStyle = '#e9e5d8'; c.beginPath(); c.moveTo(w / 2, h * 0.2); c.lineTo(w / 2 + h * 0.38, h / 2); c.lineTo(w / 2, h * 0.8); c.lineTo(w / 2 - h * 0.38, h / 2); c.fill();
    c.fillStyle = '#14213d'; c.fillRect(w * 0.05, h * 0.33, w * 0.9, h * 0.34);
    c.fillStyle = '#f2efe6'; fitText(c, N, w * 0.84, h * 0.24); c.fillText(N, w / 2, h * 0.51);
  } else { // 'panel': brushed plate with coloured band underneath
    c.fillStyle = '#d9dadb'; c.fillRect(0, 0, w, h);
    c.fillStyle = css(line); c.fillRect(0, h * 0.78, w, h * 0.22);
    c.fillStyle = '#1b1d20'; c.textAlign = 'left'; fitText(c, name, w * 0.9, h * 0.44, '600'); c.fillText(name, h * 0.2, h * 0.42);
  }
  grunge(c, w, h, rng, dirt);
  return k;
}
function shade2(hex, k) { const [r, g, b] = hexToRgb(hex); return ((r * k) << 16) | ((g * k) << 8) | (b * k | 0); }

// Direction / information sign. arrow: 'l','r','u','d','ul','ur' or null
export function signDir(text, { arrow = null, bg = '#0c0c0d', fg = '#f1f1ee', w = 768, h = 192, sub = null, bullets = null, icon = null, seed = 2, dirt = 0.35 } = {}) {
  const k = cv(w, h), c = k.getContext('2d'), rng = new RNG(seed);
  c.fillStyle = bg; c.fillRect(0, 0, w, h);
  c.fillStyle = fg; c.textBaseline = 'middle'; c.textAlign = 'left';
  let x = h * 0.2;
  if (arrow) {
    const ang = { r: 0, d: Math.PI / 2, l: Math.PI, u: -Math.PI / 2, ur: -Math.PI / 4, ul: -Math.PI * 3 / 4 }[arrow];
    const cx = arrow === 'r' || arrow === 'ur' ? w - h * 0.5 : h * 0.5; const cy = h / 2, s = h * 0.3;
    c.save(); c.translate(cx, cy); c.rotate(ang); c.lineWidth = h * 0.1; c.strokeStyle = fg; c.lineCap = 'butt'; c.lineJoin = 'miter';
    c.beginPath(); c.moveTo(-s, 0); c.lineTo(s, 0); c.moveTo(s * 0.25, -s * 0.75); c.lineTo(s, 0); c.lineTo(s * 0.25, s * 0.75); c.stroke(); c.restore();
    if (cx < w / 2) x = h * 1.05;
  }
  if (icon === 'exit') { c.fillStyle = '#1f8a4c'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; }
  if (bullets) { for (const [col, let_] of bullets) { bullet(c, x + h * 0.26, h / 2, h * 0.26, col, let_); x += h * 0.62; } c.fillStyle = fg; c.textAlign = 'left'; x += h * 0.05; }
  const maxW = w - x - (arrow === 'r' || arrow === 'ur' ? h * 1.0 : h * 0.2);
  if (sub) { fitText(c, text, maxW, h * 0.36); c.fillText(text, x, h * 0.36); c.globalAlpha = 0.8; fitText(c, sub, maxW, h * 0.2, 'normal'); c.fillText(sub, x, h * 0.72); c.globalAlpha = 1; }
  else { fitText(c, text, maxW, h * 0.42); c.fillText(text, x, h * 0.53); }
  grunge(c, w, h, rng, dirt);
  return k;
}

// Small labels and plates
export function label(text, { bg = '#b01818', fg = '#fff', w = 256, h = 96, border = true, seed = 3, sub = null } = {}) {
  const k = cv(w, h), c = k.getContext('2d');
  c.fillStyle = bg; c.fillRect(0, 0, w, h);
  if (border) { c.strokeStyle = fg; c.lineWidth = Math.max(2, h * 0.04); c.strokeRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16); }
  c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
  if (sub) { fitText(c, text, w * 0.84, h * 0.36); c.fillText(text, w / 2, h * 0.38); fitText(c, sub, w * 0.84, h * 0.2, 'normal'); c.fillText(sub, w / 2, h * 0.72); }
  else { fitText(c, text, w * 0.84, h * 0.46); c.fillText(text, w / 2, h * 0.54); }
  grunge(c, w, h, new RNG(seed), 0.4);
  return k;
}

// Posters: fictional adverts and outbreak notices.
const BRANDS = ['FIZZ!', 'NORTHWIND', 'KITE & CO', 'LUMEN', 'BRISK', 'HALCYON', 'MOTO-9', 'PEAR TREE'];
export function poster(kind, seed = 1, { w = 512, h = 768, dirt = 0.6, torn = 0.3 } = {}) {
  const k = cv(w, h), c = k.getContext('2d'), rng = new RNG(seed * 7919 + kind);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const pal = rng.pick([[0xf2c230, 0x1a1a1a, 0xe54b2b], [0x0d3b66, 0xfaf0ca, 0xf95738], [0xe8e2d0, 0x23395b, 0xb9314f], [0x222831, 0xeeeeee, 0x00adb5], [0xf7f1e3, 0x2d2a26, 0x3d8361], [0x6a0f1a, 0xf4e9cd, 0xf2a900]]);
  const T = (txt, x, y, size, col, weight = 'bold', maxW = w * 0.86) => { c.fillStyle = col; fitText(c, txt, maxW, size, weight); c.fillText(txt, x, y); };
  switch (kind % 9) {
    case 0: { // quarantine notice
      c.fillStyle = '#e6c61c'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#111'; for (let i = -h; i < w + h; i += 64) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 32, 0); c.lineTo(i + 32 + 70, 70); c.lineTo(i + 70, 70); c.fill(); c.beginPath(); c.moveTo(i, h - 70); c.lineTo(i + 32, h - 70); c.lineTo(i + 102, h); c.lineTo(i + 70, h); c.fill(); }
      T('PUBLIC HEALTH', w / 2, h * 0.19, 44, '#111'); T('ORDER', w / 2, h * 0.27, 84, '#111');
      c.fillStyle = '#111'; c.fillRect(w * 0.1, h * 0.335, w * 0.8, 6);
      T('STATION UNDER', w / 2, h * 0.42, 46, '#111'); T('QUARANTINE', w / 2, h * 0.5, 70, '#a01414');
      T('Do not approach the infected.', w / 2, h * 0.6, 26, '#111', 'normal'); T('Report all bites to medical staff.', w / 2, h * 0.65, 26, '#111', 'normal');
      T('Board evacuation trains only.', w / 2, h * 0.7, 26, '#111', 'normal'); T('TRANSIT AUTHORITY · EMERGENCY DIRECTIVE 14', w / 2, h * 0.8, 18, '#111');
      break;
    }
    case 1: { // soft drink
      const [a, b, d] = pal; c.fillStyle = css(a); c.fillRect(0, 0, w, h);
      c.fillStyle = css(d); c.beginPath(); c.arc(w * 0.5, h * 0.48, w * 0.44, 0, 7); c.fill();
      c.fillStyle = css(b); c.save(); c.translate(w * 0.5, h * 0.5); c.rotate(-0.25); c.fillRect(-w * 0.13, -h * 0.26, w * 0.26, h * 0.46); c.fillStyle = css(a); c.fillRect(-w * 0.13, -h * 0.1, w * 0.26, h * 0.12); c.fillStyle = '#ccc'; c.fillRect(-w * 0.11, -h * 0.29, w * 0.22, h * 0.035); c.restore();
      for (let i = 0; i < 30; i++) { c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 2; c.beginPath(); c.arc(rng.f(w), rng.f(h * 0.15, h * 0.8), rng.f(3, 14), 0, 7); c.stroke(); }
      T(rng.pick(BRANDS), w / 2, h * 0.11, 92, css(b)); T('COLD. LOUD. NOW.', w / 2, h * 0.9, 40, css(b));
      break;
    }
    case 2: { // mind the gap safety
      c.fillStyle = '#f3f1ea'; c.fillRect(0, 0, w, h); c.fillStyle = '#1a1a1a'; c.fillRect(0, h * 0.55, w * 0.55, h * 0.1); c.fillRect(w * 0.66, h * 0.55, w * 0.34, h * 0.1);
      c.fillStyle = '#e3a008'; c.fillRect(0, h * 0.53, w * 0.55, h * 0.025);
      c.fillStyle = '#c8102e'; c.beginPath(); c.arc(w * 0.42, h * 0.3, 34, 0, 7); c.fill(); c.fillRect(w * 0.42 - 26, h * 0.35, 52, 110); c.save(); c.translate(w * 0.42, h * 0.5); c.rotate(0.5); c.fillRect(0, -12, 90, 24); c.restore();
      T('MIND', w / 2, h * 0.75, 96, '#1a1a1a'); T('THE GAP', w / 2, h * 0.86, 96, '#c8102e'); T('Stand behind the yellow line', w / 2, h * 0.95, 24, '#1a1a1a', 'normal');
      break;
    }
    case 3: { // geometric event poster
      const [a, b, d] = pal; c.fillStyle = css(a); c.fillRect(0, 0, w, h);
      for (let i = 0; i < 9; i++) { c.fillStyle = css(rng.pick([b, d]), rng.f(0.6, 1)); const x = rng.f(w), y = rng.f(h * 0.7); if (rng.chance(0.5)) { c.beginPath(); c.arc(x, y, rng.f(30, 120), 0, rng.pick([Math.PI, 7])); c.fill(); } else { c.save(); c.translate(x, y); c.rotate(rng.f(3)); c.fillRect(-rng.f(40, 120), -rng.f(10, 50), rng.f(80, 260), rng.f(20, 100)); c.restore(); } }
      c.fillStyle = css(a, 0.85); c.fillRect(0, h * 0.72, w, h * 0.28);
      T(rng.pick(['CITY JAZZ WEEK', 'NIGHT MARKET', 'RIVER LIGHTS', 'OPEN STUDIOS', 'THE LONG RUN']), w / 2, h * 0.8, 58, css(b)); T(rng.pick(['12 — 20 OCT', 'EVERY FRIDAY', 'ALL SUMMER', 'PIER 9 · FREE']), w / 2, h * 0.89, 30, css(d));
      break;
    }
    case 4: { // missing persons board
      c.fillStyle = '#ebe7dc'; c.fillRect(0, 0, w, h); T('MISSING', w / 2, h * 0.09, 86, '#b01212');
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const x = w * 0.08 + i * w * 0.44, y = h * 0.17 + j * h * 0.36; c.fillStyle = '#fff'; c.fillRect(x, y, w * 0.4, h * 0.33); c.fillStyle = shade(rng.pick([0x6b7f8c, 0x8c7a6b, 0x7c8c6b, 0x8c6b82]), 1); c.fillRect(x + 12, y + 12, w * 0.4 - 24, h * 0.2);
        c.fillStyle = shade(rng.pick([0xd9b18c, 0xb98a62, 0x8a5f40, 0xe8c9a8]), 1); c.beginPath(); c.arc(x + w * 0.2, y + h * 0.1, 34, 0, 7); c.fill(); c.fillRect(x + w * 0.2 - 46, y + h * 0.15, 92, 50);
        c.fillStyle = '#222'; c.fillRect(x + 16, y + h * 0.235, w * 0.3, 8); c.fillStyle = '#777'; c.fillRect(x + 16, y + h * 0.26, w * 0.22, 5); c.fillRect(x + 16, y + h * 0.28, w * 0.26, 5); c.fillRect(x + 16, y + h * 0.3, w * 0.18, 5);
      }
      T('LAST SEEN ON THE ' + rng.pick(['A', 'C', 'E', 'M', '4', '7']) + ' LINE', w / 2, h * 0.93, 26, '#222');
      break;
    }
    case 5: { // evacuation route
      c.fillStyle = '#0f5132'; c.fillRect(0, 0, w, h); T('EVACUATION', w / 2, h * 0.1, 62, '#fff'); T('ROUTE', w / 2, h * 0.18, 62, '#fff');
      c.strokeStyle = '#fff'; c.lineWidth = 26; c.lineJoin = 'round'; c.beginPath(); c.moveTo(w * 0.2, h * 0.75); c.lineTo(w * 0.2, h * 0.45); c.lineTo(w * 0.7, h * 0.45); c.lineTo(w * 0.7, h * 0.3); c.stroke();
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(w * 0.7, h * 0.24); c.lineTo(w * 0.8, h * 0.33); c.lineTo(w * 0.6, h * 0.33); c.fill();
      c.fillStyle = '#e6c61c'; c.beginPath(); c.arc(w * 0.2, h * 0.75, 22, 0, 7); c.fill(); T('YOU ARE HERE', w * 0.36, h * 0.82, 22, '#e6c61c');
      T('Follow staff to the next train out.', w / 2, h * 0.92, 24, '#fff', 'normal');
      break;
    }
    case 6: { // film poster
      const [a, b, d] = pal; const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#07070a'); gr.addColorStop(0.6, css(d)); gr.addColorStop(1, '#07070a'); c.fillStyle = gr; c.fillRect(0, 0, w, h);
      c.fillStyle = '#050506'; for (let i = 0; i < 14; i++) { const x = i * w / 13, bh = rng.f(h * 0.15, h * 0.45); c.fillRect(x - 20, h * 0.78 - bh, rng.f(24, 46), bh); }
      c.fillStyle = css(b); c.beginPath(); c.arc(w * 0.68, h * 0.27, 70, 0, 7); c.fill(); c.fillStyle = '#050506'; c.fillRect(0, h * 0.78, w, h * 0.22);
      T(rng.pick(['LAST TRAIN OUT', 'THE QUIET HOUR', 'AFTER MIDNIGHT', 'BELOW']), w / 2, h * 0.86, 60, css(b)); T('IN CINEMAS THIS WINTER', w / 2, h * 0.94, 20, '#bbb', 'normal');
      break;
    }
    case 7: { // wash hands / report bites
      c.fillStyle = '#e9f1f5'; c.fillRect(0, 0, w, h); c.fillStyle = '#0b5c8a'; c.fillRect(0, 0, w, h * 0.16); T('STAY SAFE BELOW GROUND', w / 2, h * 0.08, 34, '#fff');
      const items = ['Cover all wounds', 'Report bites at once', 'Keep to lit areas', 'Travel in groups'];
      items.forEach((s, i) => { const y = h * 0.28 + i * h * 0.16; c.fillStyle = '#0b5c8a'; c.beginPath(); c.arc(w * 0.17, y, 40, 0, 7); c.fill(); c.fillStyle = '#fff'; c.font = `bold 46px ${FONT}`; c.fillText(String(i + 1), w * 0.17, y + 3); c.textAlign = 'left'; c.fillStyle = '#123'; c.font = `bold 32px ${FONT}`; c.fillText(s, w * 0.3, y); c.textAlign = 'center'; });
      T('CITY HEALTH DEPARTMENT', w / 2, h * 0.94, 22, '#0b5c8a');
      break;
    }
    default: { // big type ad
      const [a, b, d] = pal; c.fillStyle = css(b); c.fillRect(0, 0, w, h); c.fillStyle = css(a); c.fillRect(w * 0.08, h * 0.06, w * 0.84, h * 0.6);
      c.fillStyle = css(d); c.beginPath(); c.moveTo(w * 0.08, h * 0.66); c.lineTo(w * 0.92, h * 0.36); c.lineTo(w * 0.92, h * 0.66); c.fill();
      T(rng.pick(BRANDS), w / 2, h * 0.76, 80, css(a)); T(rng.pick(['Banking that keeps up.', 'Phones for the long way home.', 'Shoes that go further.', 'Coffee, but faster.']), w / 2, h * 0.87, 28, css(a), 'normal');
    }
  }
  grunge(c, w, h, rng, dirt);
  if (rng.chance(torn)) { // torn corner showing the backing board
    c.fillStyle = '#2a2622'; c.beginPath(); const cx = rng.chance(0.5) ? 0 : w, cy = rng.chance(0.5) ? 0 : h; c.moveTo(cx, cy);
    const sx = cx ? -1 : 1, sy = cy ? -1 : 1, s = rng.f(60, 190); c.lineTo(cx + sx * s, cy); for (let i = 1; i < 6; i++) c.lineTo(cx + sx * s * (1 - i / 6) + rng.f(-12, 12), cy + sy * s * (i / 6) + rng.f(-12, 12)); c.lineTo(cx, cy + sy * s); c.fill();
  }
  if (rng.chance(0.35)) scribble(c, w, h, rng);
  return k;
}
function scribble(c, w, h, rng) {
  c.strokeStyle = rng.pick(['rgba(160,12,12,0.85)', 'rgba(10,10,10,0.85)', 'rgba(240,240,240,0.8)']); c.lineWidth = rng.f(5, 10); c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); let x = rng.f(w * 0.2, w * 0.5), y = rng.f(h * 0.3, h * 0.7); c.moveTo(x, y);
  for (let i = 0; i < 9; i++) { x += rng.f(-90, 110); y += rng.f(-80, 80); c.lineTo(clamp(x, 10, w - 10), clamp(y, 10, h - 10)); } c.stroke();
}

// Spray-paint graffiti on a transparent canvas.
export function graffiti(text, seed = 1, { w = 768, h = 256, color = null } = {}) {
  const k = cv(w, h), c = k.getContext('2d'), rng = new RNG(seed);
  const col = color || rng.pick(['#b01515', '#d8d8d2', '#111111', '#c9a227']);
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.save(); c.translate(w / 2, h / 2); c.rotate(rng.f(-0.06, 0.06));
  c.font = `italic 900 ${h * 0.5}px "Marker Felt", "Chalkduster", ${FONT}`; let s = h * 0.5; while (c.measureText(text).width > w * 0.9 && s > 10) { s -= 4; c.font = `italic 900 ${s}px "Marker Felt", "Chalkduster", ${FONT}`; }
  c.shadowColor = col; c.shadowBlur = 14; c.fillStyle = col; c.globalAlpha = 0.9; c.fillText(text, 0, 0); c.shadowBlur = 0; c.restore();
  for (let i = 0; i < 9; i++) { const x = rng.f(w * 0.1, w * 0.9), y = h * 0.6; const gl = c.createLinearGradient(0, y, 0, y + 90); gl.addColorStop(0, col); gl.addColorStop(1, 'rgba(0,0,0,0)'); c.globalAlpha = 0.55; c.fillStyle = gl; c.fillRect(x, y, rng.f(2, 5), rng.f(20, 90)); }
  c.globalAlpha = 1; c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(0,0,0,${rng.f(0.2, 0.8)})`; c.fillRect(rng.f(w), rng.f(h), rng.f(1, 3), rng.f(1, 3)); }
  return k;
}

// Stencilled floor text on a transparent canvas.
export function stencil(text, { w = 512, h = 96, color = '#e8d44a', seed = 1 } = {}) {
  const k = cv(w, h), c = k.getContext('2d'), rng = new RNG(seed);
  c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle'; fitText(c, text, w * 0.96, h * 0.8); c.fillText(text, w / 2, h * 0.54);
  c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 1600; i++) { c.fillStyle = `rgba(0,0,0,${rng.f(0.2, 0.9)})`; c.fillRect(rng.f(w), rng.f(h), rng.f(1, 5), rng.f(1, 3)); }
  for (let i = 0; i < 8; i++) { const x = rng.f(w), y = rng.f(h), r = rng.f(8, 30); const gr = c.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(0,0,0,0.9)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gr; c.fillRect(x - r, y - r, 2 * r, 2 * r); }
  return k;
}

// Network map: coloured lines with stations.
export function metroMap(seed, lines, here = 'You are here') {
  const w = 1024, h = 768, k = cv(w, h), c = k.getContext('2d'), rng = new RNG(seed);
  c.fillStyle = '#f4f2ea'; c.fillRect(0, 0, w, h); c.fillStyle = '#16233f'; c.fillRect(0, 0, w, 84);
  c.fillStyle = '#fff'; c.font = `bold 44px ${FONT}`; c.textBaseline = 'middle'; c.fillText('Metro network map', 30, 44);
  c.fillStyle = '#cfe0ea'; c.beginPath(); c.moveTo(0, 520); c.bezierCurveTo(300, 420, 600, 660, 1024, 500); c.lineTo(1024, 570); c.bezierCurveTo(600, 730, 300, 490, 0, 590); c.fill(); // river
  const G = 64; const pts = [];
  lines.forEach((ln, li) => {
    let x = rng.int(1, 3) * G, y = (2 + li * 2 + rng.int(0, 1)) * G; const path = [[x, y]]; let dir = [1, rng.pick([0, 0, 1, -1])];
    for (let i = 0; i < 13; i++) { if (rng.chance(0.3)) dir = [1, rng.pick([0, 1, -1])]; x += dir[0] * G; y = clamp(y + dir[1] * G, 150, h - 60); if (x > w - 50) break; path.push([x, y]); }
    c.strokeStyle = css(ln.color); c.lineWidth = 12; c.lineJoin = 'round'; c.lineCap = 'round'; c.beginPath(); path.forEach(([px, py], i) => i ? c.lineTo(px, py) : c.moveTo(px, py)); c.stroke();
    path.forEach(([px, py], i) => { c.fillStyle = '#fff'; c.strokeStyle = '#111'; c.lineWidth = 3; c.beginPath(); c.arc(px, py, 7, 0, 7); c.fill(); c.stroke(); if (i % 2 === 0) { c.fillStyle = '#333'; c.fillRect(px + 10, py - 16, rng.f(30, 70), 5); } });
    bullet(c, path[0][0] - 26, path[0][1], 16, ln.color, ln.letter); pts.push(path);
  });
  const p = pts[0][Math.min(4, pts[0].length - 1)]; c.strokeStyle = '#c8102e'; c.lineWidth = 5; c.beginPath(); c.arc(p[0], p[1], 18, 0, 7); c.stroke();
  c.fillStyle = '#c8102e'; c.font = `bold 20px ${FONT}`; c.fillText(here, p[0] + 26, p[1] + 24);
  c.fillStyle = '#16233f'; c.font = `bold 18px ${FONT}`; lines.forEach((ln, i) => { bullet(c, 40 + i * 170, h - 28, 13, ln.color, ln.letter); c.fillStyle = '#16233f'; c.textAlign = 'left'; c.font = `bold 18px ${FONT}`; c.fillText(ln.name, 60 + i * 170, h - 27); });
  grunge(c, w, h, rng, 0.45);
  return k;
}

// Amber dot-matrix board, redrawn when the text changes.
export function drawLed(k, lines, { color = '#ffb000', bg = '#0a0806' } = {}) {
  const w = k.width, h = k.height, c = k.getContext('2d');
  c.globalCompositeOperation = 'source-over'; c.fillStyle = bg; c.fillRect(0, 0, w, h);
  c.fillStyle = color; c.textBaseline = 'middle';
  const rows = lines.length, rh = h / rows;
  lines.forEach((ln, i) => {
    const [l, r] = Array.isArray(ln) ? ln : [ln, '']; c.font = `bold ${rh * 0.62}px Menlo, Monaco, monospace`;
    const rw = r ? c.measureText(r).width + 14 : 0;
    c.save(); c.beginPath(); c.rect(0, rh * i, w * 0.97 - rw, rh); c.clip(); c.textAlign = 'left'; c.fillText(l, w * 0.03, rh * (i + 0.54)); c.restore(); c.textAlign = 'right'; c.fillText(r, w * 0.97, rh * (i + 0.54));
  });
  c.fillStyle = bg; for (let x = 0; x < w; x += 4) c.fillRect(x, 0, 1.4, h); for (let y = 0; y < h; y += 4) c.fillRect(0, y, w, 1.4);
}

export function clockFace() {
  const s = 256, k = cv(s), c = k.getContext('2d');
  c.fillStyle = '#ecebe4'; c.beginPath(); c.arc(s / 2, s / 2, s / 2 - 2, 0, 7); c.fill();
  c.strokeStyle = '#111'; c.lineCap = 'butt';
  for (let i = 0; i < 60; i++) { const a = i / 60 * 6.283, r1 = i % 5 ? s * 0.43 : s * 0.37; c.lineWidth = i % 5 ? 2 : 7; c.beginPath(); c.moveTo(s / 2 + Math.cos(a) * r1, s / 2 + Math.sin(a) * r1); c.lineTo(s / 2 + Math.cos(a) * s * 0.46, s / 2 + Math.sin(a) * s * 0.46); c.stroke(); }
  return k;
}

export function vendingFront(seed, { brand = 'FIZZ!', color = 0xb5121b, broken = false } = {}) {
  const w = 512, h = 1024, k = cv(w, h), c = k.getContext('2d'), rng = new RNG(seed);
  c.fillStyle = css(color); c.fillRect(0, 0, w, h);
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `italic 900 84px ${FONT}`; c.fillText(brand, w * 0.36, 80);
  c.fillStyle = '#10161c'; c.fillRect(30, 150, w * 0.66, 620);
  const cols = [0xd9342b, 0x2b7fd9, 0x3aa655, 0xe8b923, 0xf07c1e, 0x7d4fc9, 0xeeeeee];
  for (let r = 0; r < 5; r++) { c.fillStyle = '#2a333c'; c.fillRect(30, 150 + r * 124 + 104, w * 0.66, 12); for (let i = 0; i < 6; i++) { if (rng.chance(0.18)) continue; const cc = rng.pick(cols); const x = 44 + i * 54, y = 150 + r * 124 + 22; c.fillStyle = css(cc); c.fillRect(x, y, 40, 82); c.fillStyle = 'rgba(255,255,255,0.75)'; c.fillRect(x, y + 30, 40, 16); c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(x + 4, y, 6, 82); } }
  c.fillStyle = 'rgba(180,220,255,0.10)'; c.beginPath(); c.moveTo(30, 150); c.lineTo(200, 150); c.lineTo(60, 770); c.lineTo(30, 770); c.fill();
  c.fillStyle = '#1b1f24'; c.fillRect(w * 0.76, 170, 96, 420); c.fillStyle = '#31d17a'; c.fillRect(w * 0.76 + 10, 186, 76, 44); c.fillStyle = '#0b1f14'; c.font = `bold 22px Menlo, monospace`; c.fillText('2.50', w * 0.76 + 48, 209);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) { c.fillStyle = '#c9ced4'; c.fillRect(w * 0.76 + 12 + i * 26, 250 + j * 30, 20, 22); }
  c.fillStyle = '#0a0a0a'; c.fillRect(w * 0.76 + 22, 400, 52, 8); c.fillRect(w * 0.76 + 14, 440, 68, 40);
  c.fillStyle = '#0a0c0e'; c.fillRect(30, 820, w - 60, 130); c.fillStyle = '#20262c'; c.fillRect(46, 836, w - 92, 98);
  if (broken) { // the glass is gone: a dark cabinet, shelves knocked about, shards left in the frame, the display dead
    const gw = w * 0.66; c.fillStyle = 'rgba(4,5,6,0.82)'; c.fillRect(30, 150, gw, 620);
    for (let i = 0; i < 9; i++) { c.fillStyle = css(rng.pick(cols)); c.save(); c.translate(50 + rng.f(gw - 50), 200 + rng.f(540)); c.rotate(rng.f(-1.4, 1.4)); c.globalAlpha = 0.55; c.fillRect(-20, -41, 40, 82); c.restore(); }
    c.globalAlpha = 1; c.fillStyle = 'rgba(210,235,245,0.5)'; c.strokeStyle = 'rgba(235,248,255,0.9)'; c.lineWidth = 2;
    for (let i = 0; i < 22; i++) { const side = i % 4, t = rng.r(); const bx = side === 0 ? 30 + t * gw : side === 1 ? 30 + gw : side === 2 ? 30 + t * gw : 30, by = side === 0 ? 150 : side === 1 ? 150 + t * 620 : side === 2 ? 770 : 150 + t * 620; const len = rng.f(30, 120), dx = side === 1 ? -1 : side === 3 ? 1 : 0, dy = side === 0 ? 1 : side === 2 ? -1 : 0, wd = rng.f(14, 44); c.beginPath(); c.moveTo(bx - dy * wd, by - dx * wd); c.lineTo(bx + dy * wd, by + dx * wd); c.lineTo(bx + dx * len + rng.f(-20, 20), by + dy * len + rng.f(-20, 20)); c.closePath(); c.fill(); c.stroke(); }
    c.fillStyle = '#050607'; c.fillRect(w * 0.76 + 10, 186, 76, 44); c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(0, 0, w, 130);
  }
  grunge(c, w, h, rng, 0.5);
  return k;
}

export function ticketMachine(seed, color = 0x1d3f72, broken = false) {
  const w = 512, h = 768, k = cv(w, h), c = k.getContext('2d'), rng = new RNG(seed);
  c.fillStyle = css(color); c.fillRect(0, 0, w, h); c.fillStyle = '#d5d8db'; c.fillRect(24, 24, w - 48, 90);
  c.fillStyle = '#16233f'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `bold 50px ${FONT}`; c.fillText('TICKETS', w / 2, 70);
  c.fillStyle = '#06131f'; c.fillRect(60, 150, w - 120, 270); c.fillStyle = '#0e4c7a'; c.fillRect(72, 162, w - 144, 246);
  c.fillStyle = '#e8f4ff'; c.font = `bold 26px ${FONT}`; c.fillText(rng.chance(0.5) ? 'OUT OF SERVICE' : 'Select destination', w / 2, 200);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 2; i++) { c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(92 + i * 170, 232 + j * 56, 150, 42); }
  c.fillStyle = '#0c0c0c'; c.fillRect(80, 470, 150, 16); c.fillRect(290, 460, 130, 40); c.fillStyle = '#c9ced4'; for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) c.fillRect(300 + i * 40, 530 + j * 34, 30, 26);
  c.fillStyle = '#090909'; c.fillRect(80, 620, 230, 90); c.fillStyle = '#e6c61c'; c.fillRect(80, 540, 150, 40); c.fillStyle = '#111'; c.font = `bold 20px ${FONT}`; c.fillText('CARDS', 155, 561);
  if (broken) { c.fillStyle = '#030405'; c.fillRect(60, 150, w - 120, 270); c.strokeStyle = 'rgba(225,240,250,0.85)'; c.lineWidth = 2; const cx = 150 + rng.f(200), cy = 220 + rng.f(120); for (let q = 0; q < 18; q++) { const a2 = q / 18 * 6.283 + rng.f(-0.15, 0.15), r = rng.f(60, 240); c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a2) * r * 0.5 + rng.f(-6, 6), cy + Math.sin(a2) * r * 0.5 + rng.f(-6, 6)); c.lineTo(cx + Math.cos(a2) * r, cy + Math.sin(a2) * r); c.stroke(); } c.fillStyle = '#000'; c.beginPath(); c.arc(cx, cy, 9, 0, 7); c.fill(); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(0, 0, w, h); }
  grunge(c, w, h, rng, 0.5);
  return k;
}

// ---------- effect sprites ----------
export function glowTex(size = 128, inner = 0.0) {
  const k = cv(size), c = k.getContext('2d'), gr = c.createRadialGradient(size / 2, size / 2, size * inner, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gr; c.fillRect(0, 0, size, size); return k;
}
export function smokeTex(size = 128, seed = 5) {
  const k = cv(size), c = k.getContext('2d'), rng = new RNG(seed);
  for (let i = 0; i < 26; i++) { const x = size / 2 + rng.f(-0.24, 0.24) * size, y = size / 2 + rng.f(-0.24, 0.24) * size, r = rng.f(0.1, 0.26) * size; const gr = c.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(255,255,255,${rng.f(0.1, 0.24)})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, size, size); }
  return k;
}
export function muzzleTex(size = 256, seed = 3) {
  const k = cv(size), c = k.getContext('2d'), rng = new RNG(seed); c.translate(size / 2, size / 2);
  const core = c.createRadialGradient(0, 0, 0, 0, 0, size * 0.3); core.addColorStop(0, 'rgba(255,255,240,1)'); core.addColorStop(0.4, 'rgba(255,210,120,0.8)'); core.addColorStop(1, 'rgba(255,120,20,0)'); c.fillStyle = core; c.fillRect(-size / 2, -size / 2, size, size);
  for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + rng.f(-0.3, 0.3), len = size * rng.f(0.3, 0.5), wd = size * rng.f(0.03, 0.08); c.save(); c.rotate(a); const gr = c.createLinearGradient(0, 0, len, 0); gr.addColorStop(0, 'rgba(255,240,200,0.95)'); gr.addColorStop(1, 'rgba(255,140,30,0)'); c.fillStyle = gr; c.beginPath(); c.moveTo(0, -wd); c.lineTo(len, 0); c.lineTo(0, wd); c.fill(); c.restore(); }
  return k;
}
export function scorchTex(size = 512, seed = 9) {
  const k = cv(size), c = k.getContext('2d'), rng = new RNG(seed);
  const gr = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2); gr.addColorStop(0, 'rgba(8,7,6,0.95)'); gr.addColorStop(0.35, 'rgba(10,9,8,0.8)'); gr.addColorStop(0.7, 'rgba(14,12,10,0.3)'); gr.addColorStop(1, 'rgba(14,12,10,0)');
  c.fillStyle = gr; c.fillRect(0, 0, size, size);
  for (let i = 0; i < 46; i++) { const a = rng.f(6.283), len = size * rng.f(0.25, 0.5); c.save(); c.translate(size / 2, size / 2); c.rotate(a); const gl = c.createLinearGradient(0, 0, len, 0); gl.addColorStop(0, 'rgba(6,5,4,0.7)'); gl.addColorStop(1, 'rgba(6,5,4,0)'); c.fillStyle = gl; c.beginPath(); c.moveTo(0, -size * 0.03); c.lineTo(len, 0); c.lineTo(0, size * 0.03); c.fill(); c.restore(); }
  c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 1200; i++) { c.fillStyle = `rgba(0,0,0,${rng.f(0.1, 0.5)})`; const a = rng.f(6.283), r = size * rng.f(0.2, 0.5); c.fillRect(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r, rng.f(1, 5), rng.f(1, 5)); }
  return k;
}
// 4x4 atlas: row0 bullet holes in stone, row1 metal dents + glass cracks, row2 blood splats, row3 blood pools / drips
export function decalAtlas(size = 1024, seed = 21) {
  const k = cv(size), c = k.getContext('2d'), rng = new RNG(seed), s = size / 4;
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    c.save(); c.beginPath(); c.rect(i * s, j * s, s, s); c.clip(); c.translate(i * s + s / 2, j * s + s / 2);
    if (j === 0) { // stone bullet hole with chipped rim
      c.fillStyle = 'rgba(190,184,170,0.85)'; c.beginPath(); for (let q = 0; q < 12; q++) { const a = q / 12 * 6.283, r = s * rng.f(0.12, 0.24); q ? c.lineTo(Math.cos(a) * r, Math.sin(a) * r) : c.moveTo(Math.cos(a) * r, Math.sin(a) * r); } c.fill();
      const gr = c.createRadialGradient(0, 0, 0, 0, 0, s * 0.11); gr.addColorStop(0, 'rgba(5,5,5,1)'); gr.addColorStop(0.7, 'rgba(20,18,16,0.95)'); gr.addColorStop(1, 'rgba(40,36,32,0)'); c.fillStyle = gr; c.fillRect(-s / 2, -s / 2, s, s);
      c.strokeStyle = 'rgba(20,18,16,0.7)'; c.lineWidth = 1.5; for (let q = 0; q < 5; q++) { const a = rng.f(6.283); c.beginPath(); c.moveTo(Math.cos(a) * s * 0.1, Math.sin(a) * s * 0.1); c.lineTo(Math.cos(a + rng.f(-0.3, 0.3)) * s * rng.f(0.2, 0.4), Math.sin(a + rng.f(-0.3, 0.3)) * s * rng.f(0.2, 0.4)); c.stroke(); }
    } else if (j === 1 && i < 2) { // metal dent: bright ring, dark centre
      const gr = c.createRadialGradient(0, 0, 0, 0, 0, s * 0.2); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.35, 'rgba(10,10,10,0.95)'); gr.addColorStop(0.5, 'rgba(210,210,215,0.9)'); gr.addColorStop(0.7, 'rgba(60,60,62,0.5)'); gr.addColorStop(1, 'rgba(60,60,62,0)'); c.fillStyle = gr; c.fillRect(-s / 2, -s / 2, s, s);
    } else if (j === 1) { // glass crack star
      c.strokeStyle = 'rgba(235,245,250,0.9)'; c.lineWidth = 1.6; for (let q = 0; q < 16; q++) { const a = q / 16 * 6.283 + rng.f(-0.15, 0.15), r = s * rng.f(0.22, 0.47); c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * r * 0.5 + rng.f(-4, 4), Math.sin(a) * r * 0.5 + rng.f(-4, 4)); c.lineTo(Math.cos(a) * r, Math.sin(a) * r); c.stroke(); }
      for (let rr = 0.12; rr < 0.4; rr += 0.11) { c.beginPath(); for (let q = 0; q <= 16; q++) { const a = q / 16 * 6.283, r = s * rr * rng.f(0.85, 1.15); q ? c.lineTo(Math.cos(a) * r, Math.sin(a) * r) : c.moveTo(Math.cos(a) * r, Math.sin(a) * r); } c.globalAlpha = 0.5; c.stroke(); c.globalAlpha = 1; }
      c.fillStyle = 'rgba(0,0,0,0.9)'; c.beginPath(); c.arc(0, 0, s * 0.035, 0, 7); c.fill();
    } else { // blood
      const dark = j === 3; c.fillStyle = dark ? 'rgba(52,4,4,0.92)' : 'rgba(96,6,6,0.9)';
      const n = dark ? 5 : 16;
      for (let q = 0; q < n; q++) { const a = rng.f(6.283), d = dark ? s * rng.f(0, 0.12) : s * Math.pow(rng.r(), 1.6) * 0.42, r = dark ? s * rng.f(0.14, 0.26) : s * rng.f(0.012, 0.09) * (1 - d / s); c.beginPath(); c.ellipse(Math.cos(a) * d, Math.sin(a) * d, r, r * rng.f(0.6, 1), a, 0, 7); c.fill(); }
      if (!dark) for (let q = 0; q < 9; q++) { const a = rng.f(6.283), r0 = s * 0.08, r1 = s * rng.f(0.2, 0.46); c.strokeStyle = 'rgba(96,6,6,0.85)'; c.lineWidth = rng.f(1.5, 5); c.lineCap = 'round'; c.beginPath(); c.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); c.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); c.stroke(); }
    }
    c.restore();
  }
  return k;
}
export function puddleMask(size = 256, seed = 4) {
  const k = cv(size), c = k.getContext('2d'), rng = new RNG(seed); c.translate(size / 2, size / 2);
  c.fillStyle = '#fff'; c.filter = 'blur(6px)'; c.beginPath();
  for (let q = 0; q <= 24; q++) { const a = q / 24 * 6.283, r = size * (0.3 + 0.1 * Math.sin(a * 3 + seed) + 0.05 * Math.sin(a * 7 + seed * 2)); q ? c.lineTo(Math.cos(a) * r, Math.sin(a) * r) : c.moveTo(Math.cos(a) * r, Math.sin(a) * r); } c.fill();
  return k;
}
export function gradTex(w = 8, h = 128, stops = [[0, 'rgba(0,0,0,0.75)'], [1, 'rgba(0,0,0,0)']]) {
  const k = cv(w, h), c = k.getContext('2d'), gr = c.createLinearGradient(0, 0, 0, h); stops.forEach(([t, col]) => gr.addColorStop(t, col)); c.fillStyle = gr; c.fillRect(0, 0, w, h); return k;
}
// paper litter atlas 2x2 (transparent)
export function litterAtlas(seed = 31) {
  const size = 512, k = cv(size), c = k.getContext('2d'), rng = new RNG(seed), s = size / 2;
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    c.save(); c.translate(i * s + s / 2, j * s + s / 2); c.rotate(rng.f(-0.4, 0.4));
    const pw = s * rng.f(0.5, 0.7), ph = s * rng.f(0.6, 0.8); c.fillStyle = rng.pick(['#d8d4c6', '#c9c2ae', '#e2ded2', '#b8b29e']);
    c.beginPath(); c.moveTo(-pw / 2 + rng.f(-8, 8), -ph / 2); c.lineTo(pw / 2, -ph / 2 + rng.f(-10, 10)); c.lineTo(pw / 2 + rng.f(-10, 10), ph / 2); c.lineTo(-pw / 2, ph / 2 + rng.f(-10, 10)); c.fill();
    c.fillStyle = '#222'; c.fillRect(-pw * 0.4, -ph * 0.4, pw * 0.8, ph * 0.09); c.fillStyle = '#666'; for (let q = 0; q < 9; q++) c.fillRect(-pw * 0.4, -ph * 0.25 + q * ph * 0.07, pw * rng.f(0.3, 0.8), 3);
    c.fillStyle = 'rgba(60,50,30,0.35)'; c.beginPath(); c.arc(rng.f(-30, 30), rng.f(-30, 30), rng.f(20, 60), 0, 7); c.fill(); c.restore();
  }
  return k;
}

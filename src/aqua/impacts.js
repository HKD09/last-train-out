// Bullet impacts in the Aqua Line stations: each kind of surface takes a hit its own way.
//   stone and marble: a small dark pit in a chipped, paler spall, a few hairline cracks; dust and chips fly
//   brushed steel: a dent with a bright scraped ring; sparks
//   painted metal and signs: a punched hole with a ring of paint flaked off to bare metal; sparks
//   glass: the radial crack star (only on glass)
//   plastic and screens: a dark crater with whitened stress cracks round it
// The marks are drawn as the top two rows of the game's hit atlas (blood.js hitAtlas; the blood rows stay below):
// colour with alpha (white for pale, black for dark, so a mark takes the colour of whatever it is on), roughness and a
// normal map from a height field, so the strip lighting and the torch shade the pit as a pit. Nothing reaches a cell's
// edge (no square outline at any size). The old stations (?old=1) do not use any of this.
import * as THREE from 'three';
import { RNG, clamp } from '../util.js';

// atlas cells [i, j] (rows 0 and 1)
export const CELLS = { stone: [[0, 0], [1, 0], [2, 0]], crater: [[3, 0]], dent: [[0, 1]], punch: [[1, 1]], glass: [[2, 1], [3, 1]] };

// ---------------------------------------------------------------- drawing (once per session, into blood.js's hitAtlas canvases)
function jag(x, cx, cy, R, rng, n = 22, lo = 0.72, hi = 1.12) { // a chipped outline
  x.beginPath();
  for (let i = 0; i < n; i++) { const a = (i + rng.f(-0.3, 0.3)) / n * Math.PI * 2, r = R * rng.f(lo, hi), px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r; i ? x.lineTo(px, py) : x.moveTo(px, py); }
  x.closePath();
}
function crack(x, cx, cy, a, r0, r1, rng, steps = 6) { // a jagged line out from the centre
  x.beginPath(); let px = cx + Math.cos(a) * r0, py = cy + Math.sin(a) * r0; x.moveTo(px, py);
  let b = a; for (let k = 1; k <= steps; k++) { const r = r0 + (r1 - r0) * k / steps; b += rng.f(-0.09, 0.09); b += (a - b) * 0.3; px = cx + Math.cos(b) * r; py = cy + Math.sin(b) * r; x.lineTo(px, py); }
  x.stroke();
}
// height field helpers for one cell (s x s floats, 0 = the surface, negative = into it)
function bowl(H, s, cx, cy, R, depth, pow = 1.6) { for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const d = Math.hypot(x - cx, y - cy) / R; if (d < 1) H[y * s + x] -= depth * Math.pow(1 - d, pow); } }
function ring(H, s, cx, cy, R0, R1, h) { for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const d = Math.hypot(x - cx, y - cy); if (d > R0 && d < R1) { const t = (d - R0) / (R1 - R0); H[y * s + x] += h * Math.sin(t * Math.PI); } } }
function grain(H, s, cx, cy, R, amp, rng) { for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const d = Math.hypot(x - cx, y - cy) / R; if (d < 1) H[y * s + x] += (rng.r() - 0.5) * amp * (1 - d); } }
// height field -> tangent-space normals in the cell (canvas y runs down, texture v up)
function putNormals(nn, H, s, ox, oy, k) {
  const img = nn.getImageData(ox, oy, s, s), d = img.data;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const hx = (H[y * s + Math.min(s - 1, x + 1)] - H[y * s + Math.max(0, x - 1)]) * 0.5, hy = (H[Math.min(s - 1, y + 1) * s + x] - H[Math.max(0, y - 1) * s + x]) * 0.5;
    let nx = -hx * k, ny = hy * k, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const o = (y * s + x) * 4; d[o] = (nx * 0.5 + 0.5) * 255; d[o + 1] = (ny * 0.5 + 0.5) * 255; d[o + 2] = (nz * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  nn.putImageData(img, ox, oy);
}

function stoneCell(c, r, H, ox, oy, s, rng) {
  const cx = ox + s / 2, cy = oy + s / 2, R = s * rng.f(0.2, 0.23), lx = s / 2, ly = s / 2;
  c.save(); r.save(); c.lineCap = 'round';
  // the spall: the polish knocked off, fresh stone crushed white and matt, a fine dark lip where it broke
  jag(c, cx, cy, R, rng, 20, 0.72, 1.1); c.fillStyle = 'rgba(255,254,250,0.68)'; c.fill(); c.strokeStyle = 'rgba(28,26,24,0.5)'; c.lineWidth = 2; c.stroke();
  jag(r, cx, cy, R * 1.06, rng, 20, 0.72, 1.1); r.fillStyle = '#f4f4f4'; r.fill();
  jag(c, cx, cy, R * 0.66, rng, 16, 0.75, 1.1); c.fillStyle = 'rgba(252,251,247,0.6)'; c.fill();
  for (let i = 0; i < 220; i++) { const a = rng.f(0, 6.283), d = Math.sqrt(rng.r()) * R * 0.95, w = rng.f(0.8, 2.4); c.fillStyle = rng.chance(0.55) ? `rgba(255,255,255,${rng.f(0.15, 0.4).toFixed(2)})` : `rgba(40,38,35,${rng.f(0.1, 0.3).toFixed(2)})`; c.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, w, w); }
  // the lead smear and the crater darkening into the pit
  jag(c, cx + rng.f(-2, 2), cy + rng.f(-2, 2), R * 0.48, rng, 14, 0.6, 1.2); c.fillStyle = 'rgba(78,76,73,0.5)'; c.fill();
  const g = c.createRadialGradient(cx, cy, 0, cx, cy, R * 0.55); g.addColorStop(0, 'rgba(10,9,9,0.97)'); g.addColorStop(0.4, 'rgba(24,22,20,0.85)'); g.addColorStop(1, 'rgba(40,37,34,0)');
  c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R * 0.55, 0, 7); c.fill();
  jag(c, cx, cy, R * rng.f(0.17, 0.22), rng, 12, 0.7, 1.15); c.fillStyle = 'rgba(4,4,4,1)'; c.fill();
  // hairline cracks out of the spall, flakes knocked off its edge
  const n = rng.int(3, 5); for (let i = 0; i < n; i++) { c.strokeStyle = `rgba(26,24,22,${rng.f(0.35, 0.5).toFixed(2)})`; c.lineWidth = rng.f(1.8, 2.6); crack(c, cx, cy, rng.f(0, 6.283), R * 0.8, R * rng.f(1.6, 2.3), rng, 7); }
  for (let i = 0; i < rng.int(4, 7); i++) { const a = rng.f(0, 6.283), d = R * rng.f(1.0, 1.4); jag(c, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rng.f(1.5, 5), rng, 6, 0.6, 1.2); c.fillStyle = 'rgba(255,253,248,0.5)'; c.fill(); }
  c.restore(); r.restore();
  bowl(H, s, lx, ly, R * 1.02, 12, 1.3); bowl(H, s, lx, ly, R * 0.28, 12, 1.0); ring(H, s, lx, ly, R * 0.95, R * 1.1, -2); grain(H, s, lx, ly, R, 3, rng);
}
function craterCell(c, r, H, ox, oy, s, rng) { // plastic, screens
  const cx = ox + s / 2, cy = oy + s / 2, R = s * 0.13, lx = s / 2, ly = s / 2;
  c.save(); r.save(); c.lineCap = 'round';
  jag(c, cx, cy, R * 1.7, rng, 18, 0.65, 1.1); c.fillStyle = 'rgba(255,255,255,0.16)'; c.fill(); // stress whitening
  for (let i = 0; i < rng.int(6, 9); i++) { c.strokeStyle = `rgba(236,238,242,${rng.f(0.45, 0.7).toFixed(2)})`; c.lineWidth = rng.f(0.9, 1.5); crack(c, cx, cy, i / 7.5 * 6.283 + rng.f(-0.3, 0.3), R * 0.8, s * rng.f(0.3, 0.44), rng, 7); }
  jag(c, cx, cy, R, rng, 14, 0.7, 1.15); c.fillStyle = 'rgba(16,16,18,0.9)'; c.fill();
  c.beginPath(); c.arc(cx, cy, R * 0.38, 0, 7); c.fillStyle = 'rgba(0,0,0,1)'; c.fill();
  jag(r, cx, cy, R * 1.1, rng, 14); r.fillStyle = '#d8d8d8'; r.fill();
  c.restore(); r.restore();
  bowl(H, s, lx, ly, R * 1.1, 8, 1.3); ring(H, s, lx, ly, R * 1.0, R * 1.5, 2);
}
function dentCell(c, r, H, ox, oy, s, rng) { // brushed steel
  const cx = ox + s / 2, cy = oy + s / 2, R = s * 0.12, lx = s / 2, ly = s / 2;
  c.save(); r.save();
  const g0 = c.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.9); g0.addColorStop(0, 'rgba(26,26,28,0.32)'); g0.addColorStop(1, 'rgba(26,26,28,0)'); c.fillStyle = g0; c.beginPath(); c.arc(cx, cy, R * 1.9, 0, 7); c.fill(); // the dent's shading round it
  c.save(); c.translate(cx, cy); c.rotate(rng.f(0, 3.14)); c.scale(1, rng.f(0.75, 0.95));
  const g = c.createRadialGradient(0, 0, R * 0.35, 0, 0, R * 1.05); g.addColorStop(0, 'rgba(255,255,255,0.75)'); g.addColorStop(0.7, 'rgba(248,248,250,0.55)'); g.addColorStop(1, 'rgba(248,248,250,0)'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, R * 1.05, 0, 7); c.fill(); // scraped bright
  c.restore();
  jag(c, cx, cy, R * 0.42, rng, 12, 0.75, 1.1); c.fillStyle = 'rgba(58,58,60,0.92)'; c.fill(); // lead smear in the bottom of the dent
  c.beginPath(); c.arc(cx + rng.f(-1, 1), cy + rng.f(-1, 1), R * 0.16, 0, 7); c.fillStyle = 'rgba(10,10,10,0.95)'; c.fill();
  r.fillStyle = '#3a3a3a'; r.beginPath(); r.arc(cx, cy, R * 1.0, 0, 7); r.fill(); r.fillStyle = '#9a9a9a'; r.beginPath(); r.arc(cx, cy, R * 0.42, 0, 7); r.fill();
  c.restore(); r.restore();
  bowl(H, s, lx, ly, R * 1.6, 7, 2.0); ring(H, s, lx, ly, R * 1.5, R * 2.0, 1.2);
}
function punchCell(c, r, H, ox, oy, s, rng) { // painted metal and signs
  const cx = ox + s / 2, cy = oy + s / 2, R = s * 0.075, lx = s / 2, ly = s / 2;
  c.save(); r.save();
  for (let i = 0; i < rng.int(5, 8); i++) { const a = rng.f(0, 6.283), d = R * rng.f(1.4, 2.2); jag(c, cx + Math.cos(a) * d, cy + Math.sin(a) * d, R * rng.f(0.25, 0.6), rng, 8, 0.55, 1.2); c.fillStyle = 'rgba(200,202,205,0.9)'; c.fill(); c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 1; c.stroke(); }
  jag(c, cx, cy, R * 1.7, rng, 20, 0.62, 1.15); c.fillStyle = 'rgba(204,206,209,0.95)'; c.fill(); c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 1; c.stroke(); // paint flaked back to bare metal
  jag(c, cx, cy, R * 0.95, rng, 10, 0.75, 1.3); c.fillStyle = 'rgba(80,80,82,0.95)'; c.fill(); // torn petals
  jag(c, cx, cy, R * 0.62, rng, 10, 0.8, 1.1); c.fillStyle = 'rgba(0,0,0,1)'; c.fill(); // the hole
  jag(r, cx, cy, R * 1.8, rng, 20, 0.62, 1.15); r.fillStyle = '#707070'; r.fill();
  c.restore(); r.restore();
  bowl(H, s, lx, ly, R * 0.65, 12, 0.8); ring(H, s, lx, ly, R * 0.6, R * 1.3, 3);
}
function glassCell(c, r, H, ox, oy, s, rng) { // a crack star
  const cx = ox + s / 2, cy = oy + s / 2;
  c.save(); r.save(); c.lineCap = 'round';
  for (let q = 0; q < rng.int(12, 16); q++) {
    const a = q / 14 * 6.283 + rng.f(-0.18, 0.18), r1 = s * rng.f(0.24, 0.46); c.strokeStyle = `rgba(232,242,247,${rng.f(0.55, 0.85).toFixed(2)})`; c.lineWidth = rng.f(0.9, 1.6); crack(c, cx, cy, a, s * 0.03, r1, rng, 8);
    if (rng.chance(0.5)) { const b = a + rng.f(-0.6, 0.6), rr = r1 * rng.f(0.4, 0.7); c.lineWidth = 0.8; crack(c, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, b, 0, s * rng.f(0.06, 0.14), rng, 4); }
  }
  c.globalAlpha = 0.45; c.strokeStyle = 'rgba(232,242,247,0.8)'; c.lineWidth = 0.9;
  for (let rr = 0.09; rr < 0.32; rr += rng.f(0.08, 0.12)) { const a0 = rng.f(0, 6.283), a1 = a0 + rng.f(1.5, 4.5); c.beginPath(); for (let q = 0; q <= 18; q++) { const a = a0 + (a1 - a0) * q / 18, rad = s * rr * rng.f(0.9, 1.1); q ? c.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad) : c.moveTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); } c.stroke(); }
  c.globalAlpha = 1;
  jag(c, cx, cy, s * 0.05, rng, 14, 0.6, 1.2); c.fillStyle = 'rgba(236,244,248,0.85)'; c.fill(); // crushed ring
  c.beginPath(); c.arc(cx, cy, s * 0.018, 0, 7); c.fillStyle = 'rgba(0,0,0,0.9)'; c.fill();
  r.fillStyle = '#202020'; r.fillRect(ox + 6, oy + 6, s - 12, s - 12);
  c.restore(); r.restore();
  bowl(H, s, s / 2, s / 2, s * 0.05, 3, 1);
}

// draws rows 0 and 1 into the hit atlas canvases (colour, roughness, normal) of side S
export function drawImpactRows(col, rough, nrm, S) {
  const s = S / 4, rng = new RNG(5311), k = 0.9;
  const draw = { stone: stoneCell, crater: craterCell, dent: dentCell, punch: punchCell, glass: glassCell };
  for (const [kind, cells] of Object.entries(CELLS)) for (const [i, j] of cells) {
    const ox = i * s, oy = j * s, H = new Float32Array(s * s);
    col.clearRect(ox, oy, s, s);
    col.save(); col.beginPath(); col.rect(ox + 4, oy + 4, s - 8, s - 8); col.clip(); rough.save(); rough.beginPath(); rough.rect(ox + 4, oy + 4, s - 8, s - 8); rough.clip();
    draw[kind](col, rough, H, ox, oy, s, rng);
    col.restore(); rough.restore();
    putNormals(nrm, H, s, ox, oy, k * (256 / s) * (kind === 'stone' ? 1.5 : 1));
  }
}

// ---------------------------------------------------------------- what a surface is made of
// finish: 'stone' | 'brushed' | 'paint' | 'sign' | 'glass' | 'plastic' | 'screen' | 'soft' | 'ceramic' (on the solid's userData,
// else from its sound class)
export function finishOf(hit) {
  const f = hit.obj && hit.obj.userData.finish; if (f) return f;
  if (hit.pane) return 'glass';
  const s = hit.surf || 'stone'; return s === 'metal' ? 'paint' : s === 'wood' ? 'paint' : s;
}
const MARK = { stone: 'stone', ceramic: 'stone', brushed: 'dent', paint: 'punch', sign: 'punch', glass: 'glass', plastic: 'crater', screen: 'crater' };
// size of the mark's square (the chip itself is about 45% of it): a 9 mm round, a 5.56 round, a shotgun pellet
function markSize(kind, w) {
  const pel = w.pellets > 1, big = w.dmg > 30;
  if (kind === 'stone') return pel ? 0.032 + Math.random() * 0.012 : (big ? 0.07 : 0.062) + Math.random() * 0.016;
  if (kind === 'dent') return pel ? 0.03 : big ? 0.05 : 0.044;
  if (kind === 'punch') return pel ? 0.03 : big ? 0.052 : 0.046;
  if (kind === 'crater') return pel ? 0.04 : 0.075;
  return 0.3 + Math.random() * 0.1; // glass
}
// the mark a round leaves (world point and normal; parent: the group the surface belongs to); returns false for soft things
export function hole(game, parent, wp, wn, finish, w) {
  const kind = MARK[finish]; if (!kind) return false;
  const cells = CELLS[kind], cell = cells[(Math.random() * cells.length) | 0];
  game.fx.decal(parent, wp, wn, markSize(kind, w), cell);
  return true;
}
// the colour of what was hit, for the dust, chips and flecks: the station's floor or wall stone from its theme, or the
// drawn material's own colour
const _hc = new THREE.Color(), _hc2 = new THREE.Color();
export function hitColour(S, hit, finish) {
  if (!S || !S.cfg || !S.cfg.theme) return null;
  if (finish === 'ceramic') return _hc.set(0xc8866a);
  if (finish === 'stone') {
    const T = S.cfg.theme, n = hit.normal, p = hit.point, fl = T.floor && T.floor.stone;
    if (n.y > 0.7 && p.y < 0.05 && fl) return _hc.set(fl.light || fl.base).lerp(_hc2.set(0xffffff), 0.2);
    const st = T.column.stone || {};
    if (T.column.cladding === 'mosaic') return _hc.set(st.c || '#cfcfcc').lerp(_hc2.set(st.b || '#8a8a88'), 0.35);
    return _hc.set(st.light || '#ddd8d0').lerp(_hc2.set(st.mid || '#b8b4ac'), 0.3);
  }
  const m = hit.obj && hit.obj.visible !== false && hit.obj.material; return m && m.color && !Array.isArray(m) ? _hc.copy(m.color) : null;
}
// what flies off: dust and chips from stone, sparks from metal, glitter from glass, bits of plastic
const _c = new THREE.Color(), _n = new THREE.Vector3(), _l = new THREE.Vector3();
export function burst(game, p, n, finish, w, col) {
  const fx = game.fx, S = game.station, pel = w.pellets > 1, rnd = (a) => (Math.random() - 0.5) * 2 * a;
  if (finish === 'stone' || finish === 'ceramic') {
    const c = col || _c.setRGB(0.78, 0.76, 0.72), k = pel ? 0.5 : 1;
    for (let i = 0; i < (pel ? 1 : 3); i++) fx.alpha.add(p.x, p.y, p.z, n.x * (0.5 + i * 0.5) + rnd(0.25), n.y * (0.5 + i * 0.5) + rnd(0.25) + 0.12, n.z * (0.5 + i * 0.5) + rnd(0.25), 0.9 + Math.random() * 0.8, 0.03, 0.32 * k + Math.random() * 0.12, c.r * 0.92, c.g * 0.92, c.b * 0.92, 0.42, -0.05, 2.4, 0.04);
    fx.alpha.add(p.x, p.y, p.z, n.x * 0.15, n.y * 0.15 + 0.05, n.z * 0.15, 2.2 + Math.random(), 0.12, 0.6 * k, c.r, c.g, c.b, 0.16, -0.02, 0.8, 0.15); // the haze that hangs
    for (let i = 0; i < (pel ? 2 : 5); i++) fx.add.add(p.x, p.y, p.z, n.x * 2.5 + rnd(2), n.y * 2.5 + rnd(2), n.z * 2.5 + rnd(2), 0.18 + Math.random() * 0.2, 0.012, 0.004, c.r * 0.9, c.g * 0.9, c.b * 0.9, 0.9, 9, 0.6); // grit catching the light
    if (S && fx.chips) { _l.set(p.x, p.y, p.z - S.group.position.z); fx.chips(_l, n, c, pel ? 1 : 2 + (Math.random() * 3 | 0)); }
  } else if (finish === 'brushed' || finish === 'paint' || finish === 'sign' || finish === 'slat') {
    const m = pel ? 4 : 9; for (let i = 0; i < m; i++) fx.add.add(p.x, p.y, p.z, n.x * 4 + rnd(4), n.y * 4 + rnd(4) + 1, n.z * 4 + rnd(4), 0.15 + Math.random() * 0.3, 0.04, 0.012, 3, 2.1, 0.9, 1, 9, 1);
    fx.add.add(p.x + n.x * 0.01, p.y + n.y * 0.01, p.z + n.z * 0.01, 0, 0, 0, 0.05, 0.09, 0.02, 3, 2.6, 1.6, 1); // the flash of the strike
    if (finish !== 'brushed' && col) for (let i = 0; i < (pel ? 1 : 3); i++) fx.add.add(p.x, p.y, p.z, n.x * 1.5 + rnd(1), n.y * 1.5 + rnd(1), n.z * 1.5 + rnd(1), 0.4 + Math.random() * 0.3, 0.01, 0.006, col.r * 0.4, col.g * 0.4, col.b * 0.4, 0.8, 9, 0.5); // paint flecks
  } else if (finish === 'glass') fx.impact(p, n, 'glass');
  else if (finish === 'plastic' || finish === 'screen') {
    for (let i = 0; i < (pel ? 2 : 5); i++) fx.add.add(p.x, p.y, p.z, n.x * 2 + rnd(1.5), n.y * 2 + rnd(1.5) + 0.5, n.z * 2 + rnd(1.5), 0.3 + Math.random() * 0.3, 0.014, 0.008, 0.4, 0.4, 0.42, 0.9, 9, 0.5);
    if (finish === 'screen') fx.sparks(p, pel ? 3 : 7, 1.8);
  } else fx.impact(p, n, 'soft');
  void _n; void clamp;
}

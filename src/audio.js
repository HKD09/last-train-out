// Sound. Most effects are synthesised in code and rendered once into buffers at load;
// a few impacts and footsteps are public-domain Kenney samples copied into assets/audio.
// Every synthesised sound is built from layers (transient, body, mechanics, room) and the
// big ones carry their own generated room tail, so they work even with a dry bus.
import { RNG } from './util.js';

const SR = 44100;
// ---- small synthesis helpers (work on any BaseAudioContext) ----
function E(param, pts) { // envelope: [[time, value, 'e'?], ...]
  param.setValueAtTime(pts[0][1], pts[0][0]);
  for (let i = 1; i < pts.length; i++) { const [t, v, m] = pts[i]; if (m === 'e') param.exponentialRampToValueAtTime(Math.max(1e-4, v), t); else param.linearRampToValueAtTime(v, t); }
}
const noiseCache = new Map(), nbufCache = new Map();
function noiseData(color, seed) {
  const k = color + seed; if (noiseCache.has(k)) return noiseCache.get(k);
  const n = SR * 3, d = new Float32Array(n), r = new RNG(seed); let b = 0, p0 = 0, p1 = 0, p2 = 0;
  for (let i = 0; i < n; i++) { const w = r.r() * 2 - 1; if (color === 'brown') { b = (b + 0.02 * w) / 1.02; d[i] = b * 3.5; } else if (color === 'pink') { p0 = 0.99765 * p0 + w * 0.099046; p1 = 0.963 * p1 + w * 0.2965164; p2 = 0.57 * p2 + w * 1.0526913; d[i] = (p0 + p1 + p2 + w * 0.1848) * 0.25; } else d[i] = w; }
  noiseCache.set(k, d); return d;
}
// noise source: a few cached buffers per colour, any integer seed picks buffer + start offset
function N(c, color = 'white', seed = 1, t0 = 0, dur = null) {
  const bs = (Math.abs(seed) % 8) + 1, key = color + bs; let buf = nbufCache.get(key);
  if (!buf) { buf = new AudioBuffer({ length: SR * 3, numberOfChannels: 1, sampleRate: SR }); buf.copyToChannel(noiseData(color, bs), 0); nbufCache.set(key, buf); }
  const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(t0, (Math.abs(seed) * 0.1373) % 2.7); if (dur) s.stop(t0 + dur); return s;
}
function O(c, type, f, t0 = 0, dur = null) { const o = c.createOscillator(); o.type = type; if (Array.isArray(f)) E(o.frequency, f); else o.frequency.value = f; o.start(t0); if (dur) o.stop(t0 + dur); return o; }
function G(c, pts) { const g = c.createGain(); if (Array.isArray(pts)) E(g.gain, pts); else g.gain.value = pts; return g; }
function F(c, type, f, q = 0.7) { const b = c.createBiquadFilter(); b.type = type; if (Array.isArray(f)) E(b.frequency, f); else b.frequency.value = f; b.Q.value = q; return b; }
function SH(c, amt) { const s = c.createWaveShaper(); const n = 1024, cu = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; cu[i] = Math.tanh(x * amt) / Math.tanh(amt); } s.curve = cu; return s; }
const chain = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; };
// a short burst of filtered noise
function burst(c, out, t, dur, type, f, q, gain, color = 'white', seed = 1) { chain(N(c, color, seed, t, dur + 0.02), F(c, type, f, q), G(c, [[t, 0], [t + 0.002, gain], [t + dur, 0.0001, 'e']]), out); }
function thump(c, out, t, f0, f1, dur, gain, type = 'sine', att = 0.003) { chain(O(c, type, [[t, f0], [t + dur, f1, 'e']], t, dur + 0.02), G(c, [[t, 0], [t + att, gain], [t + dur, 0.0001, 'e']]), out); }
function ping(c, out, t, f, dur, gain, type = 'sine') { chain(O(c, type, f, t, dur + 0.02), G(c, [[t, 0], [t + 0.002, gain], [t + dur, 0.0001, 'e']]), out); }
// an instant broadband transient: a 1-2 ms decaying click (shows as a vertical line)
const impCache = new Map();
function imp(c, out, t, gain, ms = 1.2, seed = 1) {
  const key = ms + ':' + (seed % 6); let b = impCache.get(key);
  if (!b) { const n = Math.max(8, Math.floor(ms / 1000 * SR)); b = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: SR }); const d = b.getChannelData(0), r = new RNG(seed % 6 + 11); for (let i = 0; i < n; i++) d[i] = (i === 0 ? 1 : i === 1 ? -0.7 : (r.r() * 2 - 1) * 0.8) * Math.exp(-i / (n * 0.35)); impCache.set(key, b); }
  const s = c.createBufferSource(); s.buffer = b; s.start(t); chain(s, G(c, gain), out);
}
// resonant body: inharmonic partials, each decaying (higher ones faster)
const METAL = [1, 1.58, 2.33, 3.07, 4.21], STEEL = [1, 1.47, 2.09, 2.8, 3.6], POLY = [1, 1.93, 3.1], BRASS = [1, 2.76, 5.4], CAN = [1, 1.52, 2.27, 3.4], TILE = [1, 2.13, 3.42, 4.9], WOOD = [1, 2.44, 4.1];
function modes(c, out, t, f, ratios, decay, gain) { ratios.forEach((k, i) => f * k < 18000 && ping(c, out, t, f * k, decay / (1 + i * 0.45), gain / Math.pow(i + 1, 0.8))); }
// one mechanical event: click transient + a scrap of filtered noise + resonant partials
function mech(c, out, t, f, decay, gain, ratios = METAL, seed = 1) { imp(c, out, t, gain * 0.9, 0.8, seed); burst(c, out, t, 0.006, 'bandpass', Math.min(9000, f * 1.6), 1.5, gain * 0.8, 'white', seed); modes(c, out, t, f, ratios, decay, gain * 0.55); }
const grain = (c, out, t, f, q, dur, gain, seed) => burst(c, out, t, dur, 'bandpass', f, q, gain, 'white', seed);

// ---- rooms: generated impulse responses (discrete early slaps, then a diffuse wash that darkens as it decays) ----
const ROOMS = {
  hall: { len: 1.9, t60: 1.7, d0: 0.55, d1: 0.03, dT: 0.3, diffuse: [0.035, 0.12], early: [[13, 1], [22, -0.8], [35, 0.8], [49, -0.65], [68, 0.6], [91, -0.5], [118, 0.42], [147, -0.32]] },
  big: { len: 2.5, t60: 2.3, d0: 0.5, d1: 0.022, dT: 0.4, diffuse: [0.045, 0.15], early: [[17, 1], [29, -0.85], [44, 0.82], [63, -0.7], [86, 0.62], [112, -0.52], [141, 0.42], [171, -0.32]] },
  mid: { len: 1.0, t60: 0.9, d0: 0.5, d1: 0.04, dT: 0.22, diffuse: [0.02, 0.07], early: [[11, 0.9], [19, -0.7], [31, 0.6], [46, -0.45], [64, 0.35]] },
  small: { len: 0.32, t60: 0.26, d0: 0.6, d1: 0.15, dT: 0.08, diffuse: [0.004, 0.02], early: [[3, 0.8], [7, -0.6], [12, 0.5], [18, -0.35]] },
  car: { len: 0.6, t60: 0.45, d0: 0.7, d1: 0.18, dT: 0.12, diffuse: [0.003, 0.015], early: [[2.3, 0.9], [4.1, -0.8], [6.7, 0.7], [9.2, -0.6], [12.5, 0.5], [16.1, -0.4], [21, 0.3]], rings: [[410, 0.6, 0.22], [733, 0.45, 0.18], [1187, 0.3, 0.14], [1925, 0.2, 0.1]] },
  // live-bus spaces (stereo)
  station: { len: 3.2, t60: 2.8, d0: 0.5, d1: 0.018, dT: 0.55, diffuse: [0.03, 0.14], early: [[14, 1], [23, -0.8], [37, 0.75], [52, -0.62], [71, 0.55], [95, -0.45], [123, 0.36], [152, -0.28]] },
  tunnel: { len: 2.4, t60: 2.0, d0: 0.4, d1: 0.02, dT: 0.35, diffuse: [0.02, 0.1], early: [[9, 0.8], [21, -0.6]], flutter: [48, 0.72, 12] },
};
const irCache = new Map();
function irData(s, seed, sr = SR) {
  const n = Math.floor(s.len * sr), d = new Float32Array(n), r = new RNG(seed * 7919 + 3), dec = 6.91 / s.t60, [a0, a1] = s.diffuse, ks = Math.min(1, SR / sr); let y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) { const t = i / sr, k = ks * (s.d1 + (s.d0 - s.d1) * Math.exp(-t / s.dT)); y1 += k * (r.r() * 2 - 1 - y1); y2 += k * (y1 - y2); const on = t < a0 ? 0 : t < a1 ? (t - a0) / (a1 - a0) : 1; d[i] = y2 * Math.pow(k, -0.5) * 0.3 * Math.exp(-dec * t) * on; }
  const slap = (ms, g) => { const i0 = Math.floor(ms / 1000 * sr * (1 + (r.r() - 0.5) * 0.08)), sm = 1.5 + ms / 20; let z = 0; for (let j = 0; j < sm * 5 && i0 + j < n; j++) { z += (1 / sm) * (r.r() * 2 - 1 - z); d[i0 + j] += (j === 0 ? g * 0.6 : 0) + g * z * Math.exp(-j / sm) * 2.2; } };
  for (const [ms, g] of s.early || []) slap(ms, g);
  if (s.flutter) { const [ms, g, cnt] = s.flutter; for (let m = 1; m <= cnt; m++) slap(ms * m, Math.pow(g, m) * (m % 2 ? 1 : -1)); }
  for (const [f, a, tau] of s.rings || []) { const ph = r.r() * 6.28; for (let i = 0; i < n; i++) d[i] += a * 0.02 * Math.sin(6.2832 * f * i / sr + ph) * Math.exp(-i / sr / tau); }
  let e = 0; for (let i = 0; i < n; i++) e += d[i] * d[i]; const k = 1 / Math.sqrt(e || 1); for (let i = 0; i < n; i++) d[i] *= k;
  return d;
}
function irBuf(room, seed = 0) { const key = room + seed; let b = irCache.get(key); if (!b) { b = new AudioBuffer({ length: Math.floor(ROOMS[room].len * SR), numberOfChannels: 1, sampleRate: SR }); b.copyToChannel(irData(ROOMS[room], seed + 1), 0); irCache.set(key, b); } return b; }
// bake a room tail into a sound: src -> highpass -> convolver -> gain -> out
function bake(c, src, out, room, gain, seed = 0, hp = 140) { const cv = c.createConvolver(); cv.normalize = false; cv.buffer = irBuf(room, seed); chain(src, F(c, 'highpass', hp, 0.6), cv, G(c, gain), out); }
// a sound's own sub-mix with a baked room: returns the node to build into
function roomed(c, out, room, gain, seed = 0, hp = 140) { const g = G(c, 1); g.connect(out); bake(c, g, out, room, gain, seed, hp); return g; }

// ---- gunshots: transient + crack + saturated body + mechanism + baked hall tail ----
function spike(c, out, t, gain) { const b = new AudioBuffer({ length: 4, numberOfChannels: 1, sampleRate: SR }); b.getChannelData(0)[0] = 1; const s = c.createBufferSource(); s.buffer = b; s.start(t); chain(s, G(c, gain), out); return s; }
function gun(c, o, r, p) {
  const j = (x, a) => x * (1 + (r.r() * 2 - 1) * a), sd = () => r.int(1, 999);
  const dry = G(c, 1); chain(dry, G(c, 0.4), SH(c, p.glue || 2.5), o); // glue: soft saturation lifts the body against the click
  // the room is excited by a clean impulse shaped like the crack (a real muzzle blast is near-impulsive),
  // so the tail is smooth rather than carrying the noise burst's fixed random spectrum
  const ex = G(c, 1); bake(c, ex, o, p.room, j(p.tail, 0.08), r.int(0, 2)); const sp = G(c, 1);
  spike(c, sp, 0, 1); chain(sp, F(c, 'bandpass', p.crackF, 0.8), G(c, 7), ex); chain(sp, F(c, 'lowpass', 1200, 0.7), G(c, 1.5), ex); chain(sp, F(c, 'highpass', p.sizF, 0.7), G(c, p.siz * 2), ex);
  const body = G(c, 1); chain(body, SH(c, p.drive), G(c, 1), dry); const bt = G(c, 1); bt.connect(body); chain(bt, G(c, 0.5), ex);
  imp(c, dry, 0, p.imp, 1.0, sd());
  burst(c, dry, 0, j(p.crackLen, 0.12), 'bandpass', j(p.crackF, 0.07), p.crackQ, p.crack, 'white', sd());
  burst(c, dry, 0, p.sizLen, 'highpass', p.sizF, 0.7, p.siz, 'white', sd());
  thump(c, bt, 0, j(p.b0, 0.05), p.b1, j(p.bodyLen, 0.1), p.body);
  burst(c, body, 0, p.bnLen, 'lowpass', p.bnF, 0.7, p.bn, p.bnColor || 'pink', sd());
  const mt = j(p.mechT, 0.12), m = G(c, 1); m.connect(o); chain(m, G(c, 0.12), ex);
  for (const [dt, f, dec, g, ra] of p.mech) mech(c, m, mt + dt, j(f, 0.04), dec, g, ra, sd());
  return { dry, body: bt, ex, j, sd };
}

// ---- voices: irregular buzzy source + sub + vocal fry + breath through moving formants ----
const VOW = { u: [330, 720, 2300], o: [480, 860, 2350], a: [740, 1130, 2450], e: [520, 1650, 2450], ae: [640, 1550, 2400], er: [470, 1250, 1650] };
function fpath(r, dur, seq, sc) { // three formant tracks through a vowel sequence, with a little randomness
  const tr = [[], [], []]; seq.forEach((v, i) => { const t = (i / (seq.length - 1)) * dur * (i ? 1 : 0); for (let k = 0; k < 3; k++) tr[k].push([Math.max(0, t), VOW[v][k] * sc * (1 + (r.r() - 0.5) * 0.12)]); }); return tr;
}
function throat(c, out, r, o) {
  const { dur, f0, jit = 0.1, fry = 0, fryDepth = 0.6, sub = 0.3, form, qs = [3, 4, 5], gs = [1, 0.6, 0.25], breath = 0.25, env, drive = 3, gurgle = 0, chest = 0.25 } = o;
  const pre = G(c, 1), src = O(c, 'sawtooth', f0, 0, dur), s2 = O(c, 'square', f0.map(([t, f, m]) => [t, f * 0.5, m]), 0, dur);
  src.connect(pre); chain(s2, F(c, 'lowpass', 600), G(c, sub), pre);
  const wn = chain(N(c, 'brown', r.int(1, 999), 0, dur), G(c, f0[0][1] * jit * 2.5)); wn.connect(src.frequency); chain(wn, G(c, 0.5), s2.frequency);
  const fj = chain(N(c, 'white', r.int(1, 999), 0, dur), F(c, 'lowpass', 45), G(c, f0[0][1] * jit * 1.5)); fj.connect(src.frequency);
  let node = pre;
  if (fry) { const a = G(c, 1 - fryDepth / 2), lfo = O(c, 'sawtooth', fry, 0, dur), lg = G(c, -fryDepth / 2); chain(N(c, 'brown', r.int(1, 999), 0, dur), G(c, (Array.isArray(fry) ? fry[0][1] : fry) * 1.2), lfo.frequency); lfo.connect(lg); lg.connect(a.gain); pre.connect(a); node = a; }
  if (gurgle) { const a = G(c, 1 - gurgle * 0.5); chain(N(c, 'white', r.int(1, 999), 0, dur), F(c, 'lowpass', 22, 3), G(c, gurgle * 9), a.gain); node.connect(a); node = a; }
  const sh = SH(c, drive); node.connect(sh); const mix = G(c, env); const fin = G(c, 1);
  chain(N(c, 'pink', r.int(1, 999), 0, dur), F(c, 'highpass', 350), G(c, breath * 2.5), fin); sh.connect(fin);
  form.forEach((tr, i) => chain(fin, F(c, 'bandpass', tr, qs[i]), G(c, gs[i] * (1 + qs[i] * 0.25)), mix));
  chain(sh, F(c, 'lowpass', 280), G(c, chest), mix);
  mix.connect(out); return mix;
}
// a wobbly pitch contour through given ratios
const contour = (r, f, dur, ks, e) => ks.map((k, i) => [i / (ks.length - 1) * dur, f * k * (1 + (r.r() - 0.5) * 0.1), i && e ? 'e' : undefined]);

// ---- the synthesised sounds: name -> { dur, n (variants), loop, level, wet (default send), jit (default random rate), build(ctx, out, rng) } ----
const DEFS = {
  // --- weapons
  pistol: { dur: 1.6, n: 4, level: 0.9, wet: 0.2, jit: 0.025, build(c, o, r) {
    gun(c, o, r, { room: 'hall', tail: 0.85, drive: 2.5, imp: 0.9, crackF: 2300, crackQ: 1.0, crackLen: 0.045, crack: 1.0, sizF: 5000, siz: 0.45, sizLen: 0.02, b0: 210, b1: 75, bodyLen: 0.09, body: 0.75, bnF: 900, bn: 0.5, bnLen: 0.07,
      mechT: 0.032, mech: [[0, 2700, 0.05, 0.24, STEEL], [0.038, 2050, 0.06, 0.18, STEEL]] }); } },
  rifle: { dur: 1.6, n: 5, level: 0.9, wet: 0.2, jit: 0.03, build(c, o, r) {
    const { dry } = gun(c, o, r, { room: 'hall', tail: 1.6, drive: 3.5, imp: 1.0, glue: 4.5, crackF: 3400, crackQ: 1.1, crackLen: 0.036, crack: 1.0, sizF: 6500, siz: 0.8, sizLen: 0.022, b0: 175, b1: 70, bodyLen: 0.05, body: 0.5, bnF: 1500, bn: 0.4, bnLen: 0.045,
      mechT: 0.024, mech: [[0, 3600, 0.035, 0.22, METAL], [0.016, 880, 0.07, 0.07, [1, 1.31, 2.02]]] });
    burst(c, dry, 0.002, 0.012, 'bandpass', 4800, 2, 0.35, 'white', r.int(1, 99)); } },
  shotgun: { dur: 2.4, n: 3, level: 0.92, wet: 0.2, jit: 0.02, build(c, o, r) {
    const { body } = gun(c, o, r, { room: 'big', tail: 1.45, drive: 4, imp: 1.0, crackF: 1400, crackQ: 0.6, crackLen: 0.075, crack: 1.0, sizF: 3500, siz: 0.5, sizLen: 0.05, b0: 100, b1: 34, bodyLen: 0.3, body: 1.1, bnF: 650, bn: 0.6, bnLen: 0.26, bnColor: 'brown',
      mechT: 0.05, mech: [[0, 1500, 0.1, 0.13, METAL]] });
    thump(c, body, 0.004, 62, 30, 0.42, 0.5); burst(c, o, 0, 0.16, 'lowpass', 4200, 0.6, 0.5, 'white', r.int(1, 99)); } },
  rpg: { dur: 2.4, n: 2, level: 0.9, wet: 0.25, jit: 0.02, build(c, o, r) {
    const { dry, body } = gun(c, o, r, { room: 'big', tail: 1.6, drive: 3, imp: 0.8, crackF: 900, crackQ: 0.7, crackLen: 0.06, crack: 0.7, sizF: 3000, siz: 0.3, sizLen: 0.03, b0: 115, b1: 34, bodyLen: 0.32, body: 1.2, bnF: 500, bn: 0.8, bnLen: 0.3, bnColor: 'brown',
      mechT: 0.03, mech: [[0, 880, 0.14, 0.14, [1, 2.7, 5.1]]] });
    // the motor rip: crackling noise chopped at ~70 Hz, then the rushing whoosh as it leaves
    const rip = G(c, [[0.02, 0], [0.05, 0.9], [0.3, 0.5], [0.5, 0.0001, 'e']]); const am = O(c, 'sawtooth', [[0.02, 55 + r.f(20)], [0.5, 90]], 0.02, 0.5), ag = G(c, 0.5); am.connect(ag); ag.connect(rip.gain);
    chain(N(c, 'white', r.int(1, 99), 0.02, 0.5), F(c, 'bandpass', [[0.02, 1400], [0.5, 2600]], 0.9), rip, dry);
    chain(N(c, 'pink', r.int(1, 99), 0.03, 1.9), F(c, 'bandpass', [[0.03, 500], [0.35, 2400], [1.9, 700, 'e']], 1.1), G(c, [[0.03, 0], [0.18, 0.75], [0.7, 0.35], [1.9, 0.0001, 'e']]), o);
    chain(N(c, 'white', r.int(1, 99), 0.05, 1.2), F(c, 'highpass', [[0.05, 5000], [1.2, 2500]]), G(c, [[0.05, 0], [0.15, 0.18], [1.2, 0.0001, 'e']]), o);
    thump(c, body, 0.0, 48, 26, 0.6, 0.5); } },
  explosion: { dur: 3.6, n: 2, level: 0.95, wet: 0.35, build(c, o0, r) {
    const o = G(c, 1); chain(o, G(c, 0.32), SH(c, 3), o0); // the whole blast through one soft saturation stage
    const dry = G(c, 1); dry.connect(o); bake(c, dry, o, 'big', 0.55, r.int(0, 2), 90);
    const body = G(c, 1); chain(body, SH(c, 2.5), dry);
    imp(c, dry, 0, 0.6, 2.0, r.int(1, 99)); burst(c, dry, 0, 0.07, 'highpass', 1500, 0.7, 0.9, 'white', r.int(1, 99)); burst(c, dry, 0, 0.12, 'bandpass', 2400, 0.8, 0.6, 'white', r.int(1, 99));
    // sub that blooms (40 ms attack), a second whump, mid roar that darkens, long low rumble
    thump(c, body, 0, 60, 22, 1.8, 1.1, 'sine', 0.04); thump(c, body, 0.07, 42, 20, 1.4, 0.7, 'sine', 0.06); thump(c, body, 0, 130, 40, 0.35, 0.5, 'triangle');
    chain(N(c, 'brown', r.int(1, 99), 0, 3.0), F(c, 'lowpass', [[0, 2400], [0.25, 900], [2.9, 140, 'e']], 0.6), G(c, [[0, 0], [0.015, 1.4], [0.4, 0.75], [2.9, 0.0001, 'e']]), body);
    chain(N(c, 'pink', r.int(1, 99), 0, 1.6), F(c, 'bandpass', [[0, 1200], [1.5, 300, 'e']], 0.7), G(c, [[0, 0], [0.01, 0.8], [0.3, 0.3], [1.5, 0.0001, 'e']]), dry);
    chain(N(c, 'brown', r.int(1, 99), 0, 3.5), F(c, 'lowpass', 110, 0.8), G(c, [[0, 0], [0.35, 1.3], [1.5, 0.8], [2.6, 0.35], [3.5, 0]]), o);
    const deb = roomed(c, o, 'mid', 0.2, 1); for (let i = 0; i < 12; i++) { const t = 0.3 + r.f(2.2) * r.r(), g = 0.25 * (1 - t / 3); imp(c, deb, t, g * 0.5, 0.6, i); grain(c, deb, t, 300 + r.f(1800), 2, 0.02 + r.f(0.05), g * 1.5, i + 1); if (r.chance(0.4)) thump(c, deb, t, 150 + r.f(100), 70, 0.05, g); } } },
  rocket_fly: { dur: 1.6, n: 1, loop: true, build(c, o, r) { const a = G(c, 0.7); const l = O(c, 'sawtooth', 31.25, 0), lg = G(c, 0.3); l.connect(lg); lg.connect(a.gain); chain(N(c, 'pink', 5, 0), F(c, 'bandpass', 1100, 0.8), a, o); chain(N(c, 'brown', 6, 0), F(c, 'lowpass', 300, 0.7), G(c, 0.9), o); chain(N(c, 'white', 7, 0), F(c, 'highpass', 4500), G(c, 0.08), o); } },
  // --- handling: click transient + resonant body + small room
  dry: { dur: 0.15, n: 2, level: 0.5, wet: 0.1, build(c, o, r) { const m = roomed(c, o, 'small', 0.25); mech(c, m, 0, 3300 + r.f(300), 0.025, 0.9, [1, 1.62, 2.9], r.int(1, 99)); thump(c, m, 0, 900, 500, 0.012, 0.2); } },
  mag_out: { dur: 0.35, n: 2, level: 0.6, wet: 0.1, build(c, o, r) { const m = roomed(c, o, 'small', 0.3);
    mech(c, m, 0, 3100 + r.f(200), 0.03, 0.8, STEEL, r.int(1, 99)); // release button
    chain(N(c, 'white', r.int(1, 99), 0.02, 0.08), F(c, 'bandpass', [[0.02, 900], [0.09, 1500]], 2.5), G(c, [[0.02, 0], [0.04, 0.35], [0.09, 0.0001, 'e']]), m); // mag sliding out
    mech(c, m, 0.1, 520, 0.06, 0.7, POLY, r.int(1, 99)); thump(c, m, 0.1, 260, 140, 0.05, 0.4); } },
  mag_in: { dur: 0.35, n: 2, level: 0.65, wet: 0.1, build(c, o, r) { const m = roomed(c, o, 'small', 0.3);
    mech(c, m, 0, 610 + r.f(60), 0.08, 1.0, POLY, r.int(1, 99)); thump(c, m, 0, 200, 110, 0.06, 0.8); burst(c, m, 0, 0.03, 'bandpass', 1300, 1.5, 0.5, 'white', r.int(1, 99));
    mech(c, m, 0.075, 3900, 0.035, 0.8, STEEL, r.int(1, 99)); } }, // latch
  slide: { dur: 0.4, n: 2, level: 0.6, wet: 0.1, build(c, o, r) { const m = roomed(c, o, 'small', 0.3);
    chain(N(c, 'white', r.int(1, 99), 0, 0.11), F(c, 'bandpass', [[0, 1700], [0.1, 3400]], 2.5), G(c, [[0, 0], [0.012, 0.5], [0.1, 0.15], [0.11, 0]]), m); mech(c, m, 0.0, 2400, 0.025, 0.4, STEEL, r.int(1, 99));
    mech(c, m, 0.135, 2200 + r.f(150), 0.1, 1.0, STEEL, r.int(1, 99)); thump(c, m, 0.135, 320, 180, 0.04, 0.6); } }, // slam forward
  shell_in: { dur: 0.28, n: 3, level: 0.6, wet: 0.1, build(c, o, r) { const m = roomed(c, o, 'small', 0.3);
    mech(c, m, 0, 1900 + r.f(250), 0.06, 0.8, BRASS, r.int(1, 99)); thump(c, m, 0.035, 420, 240, 0.05, 0.6); burst(c, m, 0.04, 0.03, 'bandpass', 800, 2, 0.4, 'white', r.int(1, 99)); mech(c, m, 0.06, 2800, 0.02, 0.3, [1, 1.7], r.int(1, 99)); } },
  pump: { dur: 0.5, n: 2, level: 0.75, wet: 0.12, build(c, o, r) { const m = roomed(c, o, 'small', 0.35);
    chain(N(c, 'white', r.int(1, 99), 0, 0.07), F(c, 'bandpass', 1600, 2), G(c, [[0, 0], [0.01, 0.4], [0.07, 0.0001, 'e']]), m); mech(c, m, 0.055, 1300 + r.f(100), 0.07, 0.9, METAL, r.int(1, 99)); thump(c, m, 0.055, 230, 120, 0.05, 0.5);
    chain(N(c, 'white', r.int(1, 99), 0.12, 0.08), F(c, 'bandpass', 1900, 2), G(c, [[0.12, 0], [0.13, 0.35], [0.2, 0.0001, 'e']]), m); mech(c, m, 0.205, 1750 + r.f(100), 0.09, 1.0, METAL, r.int(1, 99)); thump(c, m, 0.205, 260, 130, 0.06, 0.7); } },
  rpg_load: { dur: 0.75, n: 1, level: 0.6, wet: 0.12, build(c, o, r) { const m = roomed(c, o, 'small', 0.35);
    chain(N(c, 'pink', 2, 0, 0.36), F(c, 'bandpass', [[0, 450], [0.34, 1200]], 3), G(c, [[0, 0], [0.05, 0.6], [0.3, 0.45], [0.36, 0]]), m); chain(N(c, 'white', 3, 0, 0.36), F(c, 'bandpass', 350, 8), G(c, [[0, 0], [0.1, 0.5], [0.36, 0]]), m);
    mech(c, m, 0.37, 420, 0.16, 1.0, [1, 2.32, 3.9, 5.3], r.int(1, 99)); thump(c, m, 0.37, 150, 70, 0.12, 0.9); } },
  rpg_lock: { dur: 0.3, n: 1, level: 0.65, wet: 0.12, build(c, o, r) { const m = roomed(c, o, 'small', 0.35); mech(c, m, 0, 900, 0.07, 1.0, METAL, 4); thump(c, m, 0, 220, 110, 0.07, 0.7); mech(c, m, 0.07, 2900, 0.035, 0.7, STEEL, 5); } },
  switch: { dur: 0.3, n: 1, level: 0.4, wet: 0.05, build(c, o) { const m = roomed(c, o, 'small', 0.2); chain(N(c, 'pink', 7, 0, 0.2), F(c, 'bandpass', 1200, 0.8), G(c, [[0, 0], [0.04, 0.5], [0.2, 0.0001, 'e']]), m); thump(c, m, 0.1, 160, 90, 0.05, 0.4); mech(c, m, 0.13, 2500, 0.03, 0.5, POLY, 3); } },
  shell: { dur: 0.45, n: 3, level: 0.35, wet: 0.3, build(c, o, r) { const f = 3800 + r.f(1500); let t = 0, g = 1, dt = 0.07 + r.f(0.04); for (let i = 0; i < 4; i++) { imp(c, o, t, g * 0.3, 0.5, i); modes(c, o, t, f * (1 + (r.r() - 0.5) * 0.02), BRASS, 0.09, g); t += dt; dt *= 0.65; g *= 0.5; } } },
  // --- impacts and breakage
  hit_stone: { dur: 0.45, n: 4, level: 0.6, wet: 0.5, build(c, o, r) { const m = roomed(c, o, 'mid', 0.25); imp(c, m, 0, 0.8, 0.8, r.int(1, 99)); grain(c, m, 0, 1300 + r.f(1200), 1.2, 0.04, 1, r.int(1, 99)); thump(c, m, 0, 170, 80, 0.05, 0.6);
    for (let i = 0; i < 4; i++) grain(c, m, 0.04 + r.f(0.2), 2000 + r.f(3000), 3, 0.012, 0.2, r.int(1, 99)); burst(c, m, 0.01, 0.15, 'highpass', 3000, 0.7, 0.1, 'white', r.int(1, 99)); } },
  ricochet: { dur: 0.6, n: 3, level: 0.5, wet: 0.5, build(c, o, r) { const m = roomed(c, o, 'mid', 0.2); const f = 2400 + r.f(1600); const os = O(c, 'sine', [[0, f], [0.5, f * 0.45, 'e']], 0, 0.52); const v = O(c, 'sine', 40 + r.f(30), 0, 0.52), vg = G(c, 120); v.connect(vg); vg.connect(os.frequency); chain(os, G(c, [[0, 0], [0.004, 1], [0.5, 0.0001, 'e']]), m); imp(c, m, 0, 0.7, 0.6, 3); burst(c, m, 0, 0.02, 'highpass', 3000, 1, 0.6); chain(N(c, 'white', r.int(1, 99), 0, 0.4), F(c, 'bandpass', [[0, f], [0.4, f * 0.5]], 4), G(c, [[0, 0], [0.01, 0.15], [0.4, 0.0001, 'e']]), m); } },
  glass_break: { dur: 1.4, n: 2, wet: 0.4, build(c, o, r) { const m = roomed(c, o, 'mid', 0.3); imp(c, m, 0, 1, 1, 3); burst(c, m, 0, 0.14, 'highpass', 2500, 0.7, 0.9, 'white', r.int(1, 9)); thump(c, m, 0, 300, 120, 0.05, 0.4);
    for (let i = 0; i < 46; i++) { const t = r.f(0.9) * r.r() * r.r() + 0.01, g = 0.35 * (1 - t); modes(c, m, t, 2200 + r.f(5500), [1, 2.31, 3.94], 0.04 + r.f(0.12), g); if (i % 4 === 0) grain(c, m, t, 5000 + r.f(3000), 2, 0.01, g, i + 1); } } },
  light_break: { dur: 0.6, n: 2, level: 0.7, wet: 0.4, build(c, o, r) { const m = roomed(c, o, 'mid', 0.25); imp(c, m, 0, 1, 1.2, 2); burst(c, m, 0, 0.03, 'highpass', 1800, 0.7, 1); thump(c, m, 0, 500, 120, 0.04, 0.6); for (let i = 0; i < 14; i++) modes(c, m, 0.02 + r.f(0.3) * r.r(), 3000 + r.f(5000), [1, 2.31], 0.05, 0.25); for (let i = 0; i < 4; i++) grain(c, m, 0.05 + i * 0.045 + r.f(0.02), 5200, 4, 0.02, 0.5, i + 1); chain(O(c, 'sawtooth', 100, 0, 0.2), F(c, 'bandpass', 2400, 2), G(c, [[0, 0.25], [0.2, 0.0001, 'e']]), m); } },
  debris: { dur: 1.7, n: 2, level: 0.6, wet: 0.4, build(c, o, r) { const m = roomed(c, o, 'mid', 0.3); for (let i = 0; i < 30; i++) { const t = r.f(1.3) * r.r(), g = 0.9 * (1 - t / 1.4); grain(c, m, t, 250 + r.f(1800), 2.5, 0.02 + r.f(0.05), g, i + 1); if (r.chance(0.35)) thump(c, m, t, 160 + r.f(120), 70, 0.06, g * 0.6); if (r.chance(0.3)) imp(c, m, t, g * 0.3, 0.6, i); } } },
  // --- new props
  vend_break: { dur: 2.4, n: 2, level: 0.9, wet: 0.4, build(c, o, r) { const m = roomed(c, o, 'mid', 0.3);
    imp(c, m, 0, 1, 1.5, 4); burst(c, m, 0, 0.18, 'highpass', 2200, 0.7, 1, 'white', r.int(1, 99)); thump(c, m, 0, 140, 60, 0.12, 0.7); // the panel
    for (let i = 0; i < 50; i++) { const t = r.f(1.0) * r.r() * r.r(), g = 0.35 * (1 - t); modes(c, m, t, 2400 + r.f(5000), [1, 2.31, 3.94], 0.04 + r.f(0.12), g); }
    imp(c, m, 0.05, 0.6, 0.6, 2); chain(N(c, 'white', 5, 0.05, 0.5), F(c, 'highpass', 3500), G(c, [[0.05, 0], [0.06, 0.4], [0.2, 0.15], [0.55, 0.0001, 'e']]), m); // electrical pop + fizz
    chain(O(c, 'sawtooth', 120, 0.05, 0.45), F(c, 'bandpass', 1800, 3), G(c, [[0.05, 0.2], [0.5, 0.0001, 'e']]), m);
    for (let k = 0; k < 4; k++) { let t = 0.25 + k * 0.17 + r.f(0.1), g = 0.6, dt = 0.12 + r.f(0.06); const f = 900 + r.f(500); for (let i = 0; i < 5; i++) { imp(c, m, t, g * 0.4, 0.5, i); modes(c, m, t, f, CAN, 0.12, g); t += dt; dt *= 0.62; g *= 0.6; } } } },
  can_clatter: { dur: 1.4, n: 3, level: 0.6, wet: 0.4, build(c, o, r) { const m = roomed(c, o, 'mid', 0.25); for (let k = 0; k < 1 + r.int(0, 1); k++) { let t = k * (0.1 + r.f(0.15)), g = 1, dt = 0.16 + r.f(0.08); const f = 850 + r.f(550); for (let i = 0; i < 6; i++) { imp(c, m, t, g * 0.4, 0.5, i); modes(c, m, t, f * (1 + (r.r() - 0.5) * 0.03), CAN, 0.13, g); t += dt; dt *= 0.64; g *= 0.62; } chain(N(c, 'white', r.int(1, 99), t, 0.5), F(c, 'bandpass', 1300, 3), G(c, [[t, 0], [t + 0.05, 0.08], [t + 0.5, 0.0001, 'e']]), m); } } },
  wood_break: { dur: 0.9, n: 3, level: 0.75, wet: 0.4, build(c, o, r) { const m = roomed(c, o, 'mid', 0.25); imp(c, m, 0, 1, 1, 2); modes(c, m, 0, 280 + r.f(80), WOOD, 0.12, 0.8); thump(c, m, 0, 160, 80, 0.06, 0.6); burst(c, m, 0, 0.05, 'bandpass', 1500, 1, 0.8, 'white', r.int(1, 99));
    for (let i = 0; i < 22; i++) { const t = r.f(0.18) * r.r() + 0.005; grain(c, m, t, 900 + r.f(3500), 3, 0.006, 0.7 * (1 - t * 3), i + 1); } // fibres crackling
    for (let i = 0; i < 6; i++) { const t = 0.2 + r.f(0.45); modes(c, m, t, 600 + r.f(900), WOOD, 0.05, 0.2); } } }, // splinters landing
  tile_break: { dur: 1.4, n: 2, level: 0.7, wet: 0.4, build(c, o, r) { const m = roomed(c, o, 'mid', 0.3); imp(c, m, 0, 1, 0.8, 1); modes(c, m, 0, 2500 + r.f(500), TILE, 0.07, 0.8); grain(c, m, 0, 3200, 1.5, 0.03, 0.8, r.int(1, 99)); grain(c, m, 0.02, 1500, 1.5, 0.04, 0.4, r.int(1, 99));
    for (let i = 0; i < 18; i++) { const t = 0.22 + r.f(0.75) * r.r(), g = 0.45 * (1 - (t - 0.2) * 0.9); modes(c, m, t, 1500 + r.f(3000), TILE, 0.04 + r.f(0.04), g); imp(c, m, t, g * 0.3, 0.5, i); } } },
  metal_dent: { dur: 0.5, n: 4, level: 0.65, wet: 0.4, build(c, o, r) { const m = roomed(c, o, 'mid', 0.2); imp(c, m, 0, 1, 0.8, r.int(1, 9)); burst(c, m, 0, 0.012, 'highpass', 4000, 0.7, 0.6); const f = 420 + r.f(260); modes(c, m, 0, f, METAL, 0.1, 0.8); thump(c, m, 0, 170, 90, 0.05, 0.6); grain(c, m, 0, 1100, 1, 0.03, 0.5, r.int(1, 99)); } },
  prop_topple: { dur: 1.4, n: 2, level: 0.75, wet: 0.4, build(c, o, r) { const m = roomed(c, o, 'mid', 0.3);
    chain(N(c, 'pink', r.int(1, 99), 0, 0.3), F(c, 'bandpass', 900, 2), G(c, [[0, 0], [0.12, 0.7], [0.28, 0.0001, 'e']]), m); // tilt scrape
    const f = 150 + r.f(70); for (const [t, g] of [[0.3, 1], [0.47 + r.f(0.04), 0.45], [0.58 + r.f(0.03), 0.2]]) { imp(c, m, t, g * 0.7, 1, 3); modes(c, m, t, f, [1, 2.1, 3.3, 4.6, 6.2], 0.3, g); thump(c, m, t, 90, 45, 0.15, g); grain(c, m, t, 1200, 1, 0.04, g * 0.5, 5); }
    for (let i = 0; i < 8; i++) { const t = 0.62 + r.f(0.4); modes(c, m, t, f * (2 + r.f(2)), METAL, 0.04, 0.08); } } },
  paper_tear: { dur: 0.3, n: 3, level: 0.5, wet: 0.2, build(c, o, r) { const l = 0.12 + r.f(0.08); const a = G(c, [[0, 0], [0.01, 0.7], [l, 0.5], [l + 0.03, 0]]); const am = O(c, 'sawtooth', [[0, 140 + r.f(60)], [l, 220]], 0, l + 0.04), ag = G(c, 0.5); chain(N(c, 'white', r.int(1, 99), 0, l + 0.05), G(c, 300), am.frequency); am.connect(ag); ag.connect(a.gain);
    chain(N(c, 'white', r.int(1, 99), 0, l + 0.04), F(c, 'bandpass', [[0, 2200], [l, 3200]], 0.9), a, o); imp(c, o, 0, 0.3, 0.6, 1); } },
  spark: { dur: 0.45, n: 3, level: 0.5, wet: 0.3, build(c, o, r) { for (let i = 0; i < 2 + r.int(0, 1); i++) { const t = i * (0.06 + r.f(0.08)); imp(c, o, t, 1, 0.5, i); burst(c, o, t, 0.02 + r.f(0.02), 'highpass', 4500 + r.f(2500), 0.7, 0.8, 'white', r.int(1, 99)); chain(O(c, 'sawtooth', 100, t, 0.05), F(c, 'bandpass', 2600, 3), G(c, [[t, 0.25], [t + 0.05, 0.0001, 'e']]), o); } } },
  ext_burst: { dur: 3.0, n: 1, level: 0.85, wet: 0.35, build(c, o, r) { imp(c, o, 0, 1, 1.5, 2); thump(c, o, 0, 220, 60, 0.08, 0.8); burst(c, o, 0, 0.04, 'bandpass', 1600, 0.8, 0.9, 'white', 7);
    chain(N(c, 'white', 21, 0.01, 2.9), F(c, 'highpass', [[0.01, 2200], [2.8, 1400]], 0.7), G(c, [[0.01, 0], [0.04, 0.8], [1.2, 0.6], [2.2, 0.25], [2.85, 0]]), o);
    chain(N(c, 'white', 22, 0.01, 2.9), F(c, 'bandpass', [[0.01, 6500], [2.8, 4200]], 2), G(c, [[0.01, 0], [0.04, 0.4], [1.4, 0.25], [2.85, 0]]), o); chain(N(c, 'pink', 23, 0.01, 1.5), F(c, 'lowpass', 500), G(c, [[0.01, 0], [0.05, 0.3], [1.5, 0.0001, 'e']]), o); } },
  // --- creatures
  groan: { dur: 1.9, n: 5, level: 0.7, wet: 0.55, build(c, o, r) { const f = 78 + r.f(34), d = 1.75 + r.f(0.1); throat(c, o, r, { dur: d, f0: contour(r, f, d, [1.15, 1.0, 1.08, 0.94, 0.72]), jit: 0.1, fry: 22 + r.f(14), fryDepth: 0.75, sub: 0.35,
    form: fpath(r, d, r.pick([['u', 'a', 'o', 'er'], ['o', 'ae', 'a', 'u'], ['er', 'a', 'o'], ['u', 'o', 'a', 'er', 'u']]), 0.88), breath: 0.22, env: [[0, 0], [0.15, 0.9], [d * 0.55, 0.75], [d, 0]], drive: 2.8 }); } },
  groan_low: { dur: 2.1, n: 3, level: 0.8, wet: 0.55, build(c, o, r) { const f = 50 + r.f(12), d = 2.0; throat(c, o, r, { dur: d, f0: contour(r, f, d, [1.1, 1.0, 1.05, 0.75]), jit: 0.12, fry: 15 + r.f(6), fryDepth: 0.85, sub: 0.55,
    form: fpath(r, d, r.pick([['u', 'o', 'a', 'o'], ['o', 'a', 'u'], ['er', 'o', 'u']]), 0.75), qs: [2.5, 3.5, 4], breath: 0.25, env: [[0, 0], [0.25, 1], [1.3, 0.8], [d, 0]], drive: 3.8, chest: 0.4 }); } },
  screech: { dur: 1.0, n: 4, level: 0.6, wet: 0.5, build(c, o, r) { const f = 260 + r.f(140), d = 0.85 + r.f(0.1); throat(c, o, r, { dur: d, f0: contour(r, f, d, [1.0, 1.65, 1.4, 1.5, 0.9]), jit: 0.08, fry: 60 + r.f(30), fryDepth: 0.6, sub: 0.15,
    form: fpath(r, d, r.pick([['e', 'ae', 'a'], ['ae', 'e', 'er'], ['a', 'e', 'ae']]), 1.15), qs: [4, 5, 6], gs: [1, 0.9, 0.5], breath: 0.4, env: [[0, 0], [0.04, 1], [d * 0.7, 0.8], [d, 0]], drive: 4.5 }); } },
  snarl: { dur: 0.7, n: 4, level: 0.75, wet: 0.45, build(c, o, r) { const f = 115 + r.f(50), d = 0.55 + r.f(0.1); throat(c, o, r, { dur: d, f0: contour(r, f, d, [1.0, 1.5, 1.2, 0.9]), jit: 0.12, fry: 34 + r.f(12), fryDepth: 0.9, sub: 0.3,
    form: fpath(r, d, r.pick([['er', 'ae', 'a'], ['a', 'ae', 'er']]), 0.95), breath: 0.45, env: [[0, 0], [0.03, 1], [d * 0.5, 0.8], [d, 0]], drive: 4.5 }); grain(c, o, 0.01, 2500, 2, 0.02, 0.2, r.int(1, 99)); } },
  brute_roar: { dur: 1.8, n: 3, level: 0.9, wet: 0.5, build(c, o, r) { const f = 60 + r.f(12), d = 1.6; throat(c, o, r, { dur: d, f0: contour(r, f, d, [0.9, 1.3, 1.15, 1.0, 0.7]), jit: 0.1, fry: 19 + r.f(5), fryDepth: 0.8, sub: 0.6,
    form: fpath(r, d, r.pick([['o', 'a', 'a', 'o'], ['u', 'a', 'ae', 'o']]), 0.78), qs: [2.5, 3.5, 4.5], breath: 0.35, env: [[0, 0], [0.12, 1], [1.0, 0.85], [d, 0]], drive: 5.5, chest: 0.5 }); thump(c, o, 0, 60, 40, 0.5, 0.4); } },
  hurt: { dur: 0.4, n: 4, level: 0.6, wet: 0.4, build(c, o, r) { const f = 130 + r.f(60), d = 0.28 + r.f(0.06); throat(c, o, r, { dur: d, f0: contour(r, f, d, [1.4, 1.1, 0.8]), jit: 0.1, fry: 40, fryDepth: 0.6, sub: 0.2,
    form: fpath(r, d, r.pick([['a', 'er'], ['ae', 'u'], ['e', 'o']]), 0.95), breath: 0.35, env: [[0, 0], [0.015, 1], [d, 0]], drive: 3 }); } },
  death: { dur: 1.6, n: 3, level: 0.75, wet: 0.5, build(c, o, r) { const f = 115 + r.f(40), d = 1.45; throat(c, o, r, { dur: d, f0: contour(r, f, d, [1.3, 1.05, 0.9, 0.6, 0.42]), jit: 0.14, fry: [[0, 32], [d, 9]], fryDepth: 0.9, sub: 0.35,
    form: fpath(r, d, ['a', 'o', 'u', 'u'], 0.9), breath: 0.45, env: [[0, 0], [0.04, 1], [0.5, 0.7], [d, 0]], drive: 3.5, gurgle: 0.35 });
    chain(N(c, 'pink', r.int(1, 99), 1.0, 0.55), F(c, 'bandpass', 900, 1.5), G(c, [[1.0, 0], [1.1, 0.12], [1.55, 0]]), o); } },
  bite: { dur: 0.4, n: 3, level: 0.8, wet: 0.3, build(c, o, r) { imp(c, o, 0, 0.8, 0.8, 1); modes(c, o, 0, 1900 + r.f(400), [1, 1.7], 0.03, 0.35); burst(c, o, 0, 0.09, 'lowpass', 900, 1, 1, 'white', r.int(1, 9)); thump(c, o, 0, 150, 60, 0.1, 0.9);
    for (let i = 0; i < 6; i++) grain(c, o, 0.02 + r.f(0.1), 1000 + r.f(2500), 3, 0.008, 0.45, i + 1); // crunch
    const sq = G(c, [[0.04, 0], [0.08, 0.5], [0.3, 0]]); chain(N(c, 'white', r.int(1, 99), 0.04, 0.27), F(c, 'lowpass', 20, 2), G(c, 4), sq.gain); chain(N(c, 'pink', 3, 0.04, 0.27), F(c, 'bandpass', [[0.04, 400], [0.28, 1300]], 3), sq, o); } },
  swipe: { dur: 0.35, n: 3, level: 0.45, wet: 0.3, build(c, o, r) { const p = 0.08 + r.f(0.06); chain(N(c, 'white', r.int(1, 99), 0, 0.3), F(c, 'bandpass', [[0, 400], [p, 1500 + r.f(500)], [0.3, 350]], 1.4), G(c, [[0, 0], [p, 1], [0.3, 0]]), o); chain(N(c, 'pink', r.int(1, 99), 0, 0.25), F(c, 'bandpass', 2500, 1), G(c, [[0, 0], [p, 0.3], [0.25, 0]]), o); } },
  zstep: { dur: 0.3, n: 4, level: 0.4, wet: 0.35, build(c, o, r) { chain(N(c, 'pink', r.int(1, 99), 0, 0.25), F(c, 'lowpass', 600 + r.f(400), 0.8), G(c, [[0, 0], [0.025, 1], [0.1, 0.4], [0.25, 0]]), o); thump(c, o, 0.015, 90, 48, 0.08, 0.6); grain(c, o, 0.03 + r.f(0.05), 1800, 1.5, 0.06, 0.15, r.int(1, 99)); } },
  body_fall: { dur: 0.7, n: 3, level: 0.8, wet: 0.4, build(c, o, r) { const m = roomed(c, o, 'mid', 0.2); thump(c, m, 0, 90, 40, 0.24, 1); burst(c, m, 0, 0.12, 'lowpass', 450, 0.8, 0.9, 'white', r.int(1, 99)); imp(c, m, 0, 0.3, 1, 2);
    const t2 = 0.1 + r.f(0.06); thump(c, m, t2, 120, 55, 0.1, 0.5); burst(c, m, t2, 0.08, 'lowpass', 900, 0.8, 0.45, 'pink', r.int(1, 99)); chain(N(c, 'white', r.int(1, 99), 0.02, 0.25), F(c, 'bandpass', 1500, 1), G(c, [[0.02, 0], [0.06, 0.12], [0.27, 0]]), m); } },
  crawler: { dur: 1.7, n: 3, level: 0.65, wet: 0.5, build(c, o, r) { const d = 1.5 + r.f(0.15); throat(c, o, r, { dur: d, f0: contour(r, 70 + r.f(25), d, [1, 1.2, 0.9, 1.1, 0.8]), jit: 0.15, fry: 12 + r.f(8), fryDepth: 0.9, sub: 0.2,
    form: fpath(r, d, ['er', 'ae', 'er', 'u'], 0.95), breath: 1.1, env: [[0, 0], [0.2, 0.6], [d * 0.6, 0.5], [d, 0]], drive: 2, gurgle: 0.6 });
    for (let i = 0; i < 3; i++) { const t = 0.1 + i * 0.45 + r.f(0.1); const sc = G(c, [[t, 0], [t + 0.05, 0.35], [t + 0.3, 0.0001, 'e']]); chain(N(c, 'white', r.int(1, 99), t, 0.32), F(c, 'bandpass', 600 + r.f(500), 1.5), sc, o); for (let k = 0; k < 5; k++) grain(c, o, t + r.f(0.25), 1500 + r.f(2500), 3, 0.006, 0.15, k + i); } } },
  bloat_gurgle: { dur: 1.5, n: 3, level: 0.75, wet: 0.5, build(c, o, r) { const d = 1.2 + r.f(0.2); throat(c, o, r, { dur: d, f0: contour(r, 42 + r.f(16), d, [1, 1.15, 0.9, 1.05, 0.8]), jit: 0.15, fry: 10 + r.f(5), fryDepth: 0.8, sub: 0.7,
    form: fpath(r, d, r.pick([['o', 'u', 'o'], ['u', 'a', 'u']]), 0.7), qs: [2.5, 3, 4], gs: [1, 0.5, 0.15], breath: 0.2, env: [[0, 0], [0.12, 1], [d * 0.6, 0.8], [d, 0]], drive: 3, gurgle: 1.2, chest: 0.6 });
    for (let i = 0; i < 8; i++) { const t = r.f(d); thump(c, o, t, 260 + r.f(300), 120, 0.04, 0.2); } } }, // bubbles
  bloat_burst: { dur: 1.4, n: 2, level: 0.9, wet: 0.45, build(c, o, r) { imp(c, o, 0, 1, 1.5, 3); thump(c, o, 0, 130, 38, 0.25, 1.1); burst(c, o, 0, 0.1, 'lowpass', 1500, 0.8, 1, 'white', r.int(1, 99));
    chain(N(c, 'white', r.int(1, 99), 0.02, 0.8), F(c, 'bandpass', [[0.02, 1800], [0.8, 900]], 1), G(c, [[0.02, 0], [0.05, 0.45], [0.8, 0.0001, 'e']]), o); // gas
    for (let i = 0; i < 26; i++) { const t = 0.03 + r.f(0.8) * r.r(), g = 0.6 * (1 - t); burst(c, o, t, 0.02 + r.f(0.05), 'lowpass', 700 + r.f(1200), 1.5, g, 'white', i + 1); if (r.chance(0.3)) thump(c, o, t, 200 + r.f(200), 90, 0.04, g * 0.5); } // splatter
    const sq = G(c, [[0.05, 0], [0.1, 0.4], [0.5, 0]]); chain(N(c, 'pink', 4, 0.05, 0.5), F(c, 'bandpass', [[0.05, 300], [0.5, 1200]], 4), sq, o); } },
  spit: { dur: 0.7, n: 2, level: 0.6, wet: 0.4, build(c, o, r) { chain(N(c, 'white', r.int(1, 99), 0, 0.35), F(c, 'bandpass', [[0, 900], [0.33, 2400]], 3), G(c, [[0, 0], [0.25, 0.6], [0.35, 0]]), o); throat(c, o, r, { dur: 0.32, f0: [[0, 90], [0.32, 120]], fry: 30, fryDepth: 0.9, sub: 0.2, form: fpath(r, 0.32, ['er', 'ae'], 1), breath: 0.6, env: [[0, 0], [0.2, 0.4], [0.32, 0]], drive: 2, gurgle: 0.8 });
    imp(c, o, 0.38, 0.6, 0.8, 1); chain(N(c, 'white', r.int(1, 99), 0.38, 0.12), F(c, 'bandpass', [[0.38, 2800], [0.5, 900]], 1.5), G(c, [[0.38, 0], [0.39, 0.9], [0.5, 0.0001, 'e']]), o); burst(c, o, 0.4, 0.06, 'lowpass', 800, 1, 0.4, 'white', 3); } },
  // --- player
  player_hurt: { dur: 0.3, n: 2, level: 0.7, wet: 0.1, build(c, o, r) { throat(c, o, r, { dur: 0.26, f0: [[0, 210], [0.26, 130]], jit: 0.05, sub: 0.1, form: [[[0, 700]], [[0, 1150]], [[0, 2600]]], qs: [5, 6, 6], gs: [1, 0.7, 0.2], breath: 0.4, env: [[0, 0], [0.02, 1], [0.26, 0]], drive: 1.5 }); thump(c, o, 0, 120, 60, 0.08, 0.6); } },
  heartbeat: { dur: 0.9, n: 1, loop: true, level: 0.8, wet: 0, build(c, o) { for (const t of [0.02, 0.26]) { thump(c, o, t, 68, 40, 0.14, t < 0.1 ? 1 : 0.75); } } },
  player_death: { dur: 2.2, n: 1, wet: 0.3, build(c, o) { chain(O(c, 'sawtooth', [[0, 110], [2.1, 38, 'e']], 0, 2.15), F(c, 'lowpass', [[0, 900], [2.1, 120, 'e']], 1), G(c, [[0, 0], [0.05, 0.8], [2.1, 0.0001, 'e']]), o); chain(N(c, 'pink', 2, 0, 1.2), F(c, 'bandpass', 800, 1), G(c, [[0, 0], [0.1, 0.4], [1.2, 0]]), o); thump(c, o, 0, 90, 30, 0.5, 1); } },
  land: { dur: 0.4, n: 3, level: 0.6, wet: 0.25, build(c, o, r) { const t2 = 0.04 + r.f(0.03); thump(c, o, 0, 110, 50, 0.09, 1); thump(c, o, t2, 95, 45, 0.1, 0.8); burst(c, o, 0, 0.06, 'lowpass', 700, 0.8, 0.6, 'pink', r.int(1, 99)); burst(c, o, t2, 0.06, 'lowpass', 900, 0.8, 0.5, 'pink', r.int(1, 99)); grain(c, o, t2 + 0.01, 1800, 1.5, 0.05, 0.25, r.int(1, 99));
    chain(N(c, 'pink', r.int(1, 99), 0, 0.18), F(c, 'bandpass', 1500, 0.8), G(c, [[0, 0], [0.03, 0.2], [0.18, 0]]), o); } },
  jump: { dur: 0.35, n: 3, level: 0.45, wet: 0.2, build(c, o, r) { chain(N(c, 'pink', r.int(1, 99), 0, 0.22), F(c, 'bandpass', [[0, 900], [0.2, 2000]], 0.8), G(c, [[0, 0], [0.06, 0.6], [0.22, 0]]), o); grain(c, o, 0, 2200, 1.5, 0.05, 0.6, r.int(1, 99)); thump(c, o, 0, 140, 70, 0.04, 0.5); } },
  climb: { dur: 1.2, n: 2, level: 0.6, wet: 0.3, build(c, o, r) { for (const t of [0, 0.22 + r.f(0.05)]) { thump(c, o, t, 220, 110, 0.04, 0.7); burst(c, o, t, 0.05, 'bandpass', 1400, 1, 0.6, 'white', r.int(1, 99)); for (let k = 0; k < 4; k++) grain(c, o, t + 0.01 + r.f(0.08), 2500 + r.f(3000), 3, 0.006, 0.2, k); }
    for (const t of [0.45 + r.f(0.05), 0.72 + r.f(0.06)]) { thump(c, o, t, 100, 50, 0.08, 0.8); chain(N(c, 'pink', r.int(1, 99), t, 0.16), F(c, 'bandpass', 900, 1), G(c, [[t, 0], [t + 0.02, 0.6], [t + 0.16, 0]]), o); }
    chain(N(c, 'pink', r.int(1, 99), 0, 1.0), F(c, 'bandpass', 1600, 0.8), G(c, [[0, 0], [0.1, 0.15], [0.8, 0.12], [1.0, 0]]), o); } },
  // --- train
  train_rumble: { dur: 4, n: 1, loop: true, wet: 0.2, build(c, o) { chain(N(c, 'brown', 11, 0), F(c, 'lowpass', 95, 0.7), G(c, 1.6), o); const s = G(c, 0.35); const l0 = O(c, 'sine', 0.5, 0), lg0 = G(c, 0.15); l0.connect(lg0); lg0.connect(s.gain); chain(O(c, 'sine', 41, 0), s, o);
    chain(O(c, 'sawtooth', 55, 0), F(c, 'lowpass', 400), G(c, 0.08), o); chain(O(c, 'sine', 330, 0), G(c, 0.02), o);
    const a = G(c, 0.45); const l = O(c, 'sine', 0.75, 0), lg = G(c, 0.25); l.connect(lg); lg.connect(a.gain); chain(N(c, 'pink', 12, 0), F(c, 'bandpass', 280, 1.2), a, o); chain(N(c, 'white', 13, 0), F(c, 'bandpass', 2400, 0.8), G(c, 0.035), o); } },
  train_clack: { dur: 0.6, n: 3, level: 0.75, wet: 0.2, build(c, o, r) { const m = roomed(c, o, 'car', 0.25, 0, 60); for (const [t, g] of [[0, 1], [0.085 + r.f(0.01), 0.85]]) { imp(c, m, t, 0.4 * g, 1.2, 3); thump(c, m, t, 95, 42, 0.12, g); grain(c, m, t, 260 + r.f(60), 2, 0.05, g * 0.8, r.int(1, 99)); modes(c, m, t, 640 + r.f(120), METAL, 0.06, g * 0.2); } } },
  train_joint: { dur: 0.9, n: 3, level: 0.8, wet: 0.15, build(c, o, r) { const m = roomed(c, o, 'car', 0.35, r.int(0, 2), 60); const gap = 0.1 + r.f(0.03);
    for (const [t, g] of [[0, 1], [gap, 0.9]]) { thump(c, m, t, 75, 36, 0.2, g, 'sine', 0.006); thump(c, m, t, 52, 30, 0.3, g * 0.6, 'sine', 0.01); burst(c, m, t, 0.07, 'lowpass', 350, 0.8, g * 0.7, 'brown', r.int(1, 99)); imp(c, m, t, 0.12 * g, 2, 4); }
    for (let i = 0; i < 7; i++) { const t = 0.02 + r.f(0.35); modes(c, m, t, 1200 + r.f(1500), METAL, 0.03, 0.08); } } }, // loose panels
  cabin_creak: { dur: 1.3, n: 3, level: 0.5, wet: 0.15, build(c, o, r) { const d = 0.8 + r.f(0.35); const src = O(c, 'sawtooth', [[0, 18 + r.f(8)], [d * 0.5, 45 + r.f(25)], [d, 22]], 0, d), sg = G(c, [[0, 0], [0.1, 0.8], [d - 0.15, 0.7], [d, 0]]); chain(N(c, 'brown', r.int(1, 99), 0, d), G(c, 30), src.frequency); src.connect(sg);
    const mix = G(c, 1); mix.connect(o); for (const [f, q, g] of [[380 + r.f(80), 18, 1], [690 + r.f(100), 22, 0.7], [1130 + r.f(150), 25, 0.45], [2050, 20, 0.2]]) chain(sg, F(c, 'bandpass', f, q), G(c, g * 3), mix); } },
  strap_rattle: { dur: 0.8, n: 3, level: 0.45, wet: 0.15, build(c, o, r) { let t = 0; for (let i = 0; i < 6 + r.int(0, 3); i++) { const g = 0.5 + r.f(0.5); imp(c, o, t, g * 0.4, 0.5, i); modes(c, o, t, 1100 + r.f(1300), [1, 1.71, 2.9], 0.035, g); thump(c, o, t, 300, 180, 0.02, g * 0.3); t += 0.04 + r.f(0.1); } } },
  brake_squeal: { dur: 2.8, n: 1, level: 0.5, wet: 0.3, build(c, o, r) { for (const [f, g] of [[2150, 1], [2890, 0.6], [3420, 0.35], [5130, 0.12]]) { const os = O(c, 'sine', [[0, f * 1.04], [2.7, f * 0.86]], 0, 2.75); const v = O(c, 'sine', 6.5 + r.f(2), 0, 2.75), vg = G(c, 14); v.connect(vg); vg.connect(os.frequency); chain(N(c, 'brown', r.int(1, 99), 0, 2.75), G(c, f * 0.02), os.frequency);
      const a = G(c, [[0, 0], [0.3, g * 0.6], [1.6, g], [2.75, 0]]); chain(os, a, o); }
    chain(N(c, 'white', 5, 0, 2.75), F(c, 'bandpass', 4200, 2), G(c, [[0, 0], [0.4, 0.25], [2.75, 0]]), o); chain(N(c, 'brown', 6, 0, 2.75), F(c, 'lowpass', 200), G(c, [[0, 0], [0.3, 0.6], [2.75, 0]]), o); } },
  horn: { dur: 2.3, n: 1, level: 0.8, wet: 0.5, build(c, o) { const d = 2.1, lp = F(c, 'lowpass', [[0, 2200], [1.0, 2000], [d, 900]], 0.8); lp.connect(o); const bp = F(c, 'peaking', 900, 1.2); bp.gain.value = 5; chain(bp, lp);
    for (const [f, det] of [[311, 0], [311, 3], [370, 0], [370, -4]]) { const fr = [[0, f + det], [0.9, f + det], [d, (f + det) * 0.93, 'e']]; for (const [m, g] of [[1, 1], [2, 0.5], [3, 0.3], [4, 0.15]]) chain(O(c, 'sawtooth', fr.map(([t, x, e]) => [t, x * m, e]), 0, d), G(c, [[0, 0], [0.08, g * 0.3], [1.0, g * 0.32], [1.6, g * 0.22], [d, 0]]), bp); } } },
  door_chime: { dur: 1.5, n: 1, level: 0.6, wet: 0.4, build(c, o) { [[0, 1318], [0.3, 1046], [0.6, 784]].forEach(([t, f]) => { modes(c, o, t, f, [1, 2.01, 3.0, 4.17], 0.75, 1); }); } },
  door_move: { dur: 1.9, n: 1, level: 0.65, wet: 0.2, build(c, o) { const m = roomed(c, o, 'car', 0.25, 1, 80);
    chain(N(c, 'white', 3, 0, 0.45), F(c, 'bandpass', [[0, 5500], [0.4, 3500]], 1), G(c, [[0, 0], [0.02, 0.7], [0.4, 0.0001, 'e']]), m); // air release
    chain(O(c, 'sawtooth', [[0.08, 200], [0.5, 230], [1.3, 150]], 0.08, 1.3), F(c, 'lowpass', 800, 1), G(c, [[0.08, 0], [0.2, 0.25], [1.25, 0.2], [1.38, 0]]), m); chain(O(c, 'sine', [[0.08, 400], [1.3, 300]], 0.08, 1.3), G(c, [[0.08, 0], [0.2, 0.06], [1.3, 0]]), m); // motor
    chain(N(c, 'pink', 3, 0.05, 1.35), F(c, 'bandpass', 600, 1.5), G(c, [[0.05, 0], [0.2, 0.3], [1.35, 0.25], [1.4, 0]]), m); // panels sliding
    mech(c, m, 1.42, 260, 0.14, 0.5, METAL, 4); thump(c, m, 1.42, 130, 55, 0.14, 1); burst(c, m, 1.42, 0.05, 'lowpass', 900, 0.8, 0.6, 'white', 2); // solid thunk
    chain(N(c, 'white', 8, 1.45, 0.3), F(c, 'bandpass', 3000, 1), G(c, [[1.45, 0], [1.48, 0.15], [1.75, 0.0001, 'e']]), m); } },
  pa_chime: { dur: 2.6, n: 1, level: 0.55, wet: 0.5, build(c, o) { [[0, 523.3], [0.42, 659.3], [0.84, 784]].forEach(([t, f], i) => { const L = i === 2 ? 1.6 : 1.1; modes(c, o, t, f, [1, 2.0, 3.0, 4.07], L, 1); ping(c, o, t, f * 0.5, L * 0.8, 0.25); }); } },
  tunnel_wind: { dur: 5, n: 1, loop: true, level: 0.6, wet: 0.3, build(c, o) { const a = G(c, 0.6); const l = O(c, 'sine', 0.4, 0), lg = G(c, 0.3); l.connect(lg); lg.connect(a.gain); chain(N(c, 'pink', 21, 0), F(c, 'bandpass', 380, 0.8), a, o); chain(N(c, 'white', 22, 0), F(c, 'bandpass', 1500, 0.6), G(c, 0.1), o); chain(N(c, 'brown', 23, 0), F(c, 'lowpass', 120), G(c, 0.6), o); const w = G(c, 0.012); const wl = O(c, 'sine', 0.6, 0), wg = G(c, 0.01); wl.connect(wg); wg.connect(w.gain); chain(O(c, 'sine', 820, 0), w, o); } },
  // --- ambience
  amb_station: { dur: 6, n: 1, loop: true, level: 0.5, wet: 0.3, build(c, o) { for (const [f, g] of [[50, 0.25], [100, 0.5], [150, 0.08], [200, 0.16], [300, 0.05]]) chain(O(c, 'sine', f, 0), G(c, g), o); chain(N(c, 'brown', 31, 0), F(c, 'lowpass', 300, 0.6), G(c, 0.7), o); chain(N(c, 'pink', 33, 0), F(c, 'bandpass', 700, 0.7), G(c, 0.05), o);
    const a = G(c, 0.5); const l = O(c, 'square', 100, 0), lg = G(c, 0.5); l.connect(lg); lg.connect(a.gain); chain(N(c, 'white', 32, 0), F(c, 'bandpass', 6200, 6), a, G(c, 0.05), o); } },
  drip: { dur: 0.7, n: 3, level: 0.4, wet: 0.6, build(c, o, r) { const m = roomed(c, o, 'mid', 0.35, r.int(0, 2), 300); const f = 900 + r.f(700); chain(O(c, 'sine', [[0, f], [0.045, f * 1.9]], 0, 0.06), G(c, [[0, 0], [0.004, 1], [0.05, 0.0001, 'e']]), m); chain(O(c, 'sine', [[0.09, f * 1.3], [0.12, f * 2.2]], 0.09, 0.05), G(c, [[0.09, 0], [0.093, 0.4], [0.13, 0.0001, 'e']]), m); } },
  zap: { dur: 0.3, n: 3, level: 0.35, build(c, o, r) { for (let i = 0; i < 4; i++) { const t = r.f(0.2); imp(c, o, t, 0.5, 0.5, i); burst(c, o, t, 0.012 + r.f(0.02), 'bandpass', 4500 + r.f(2500), 5, 1, 'white', i + 1); } chain(O(c, 'square', 100, 0, 0.25), F(c, 'bandpass', 2000, 3), G(c, [[0, 0.3], [0.25, 0]]), o); } },
  squeak: { dur: 0.3, n: 2, level: 0.3, build(c, o, r) { for (const t of [0, 0.09 + r.f(0.05)]) { const f = 3800 + r.f(900); chain(O(c, 'sine', [[t, f], [t + 0.03, f * 1.25], [t + 0.06, f * 0.9]], t, 0.07), G(c, [[t, 0], [t + 0.008, 1], [t + 0.06, 0.0001, 'e']]), o); } } },
  far_rumble: { dur: 6, n: 1, level: 0.6, wet: 0.5, build(c, o) { chain(N(c, 'brown', 41, 0, 5.9), F(c, 'lowpass', [[0, 60], [2.5, 130], [5.9, 50]], 0.7), G(c, [[0, 0], [2.5, 1.5], [5.9, 0]]), o); chain(N(c, 'pink', 42, 0, 5.9), F(c, 'bandpass', [[0, 150], [2.5, 260], [5.9, 140]], 1), G(c, [[0, 0], [2.5, 0.12], [5.9, 0]]), o); } },
  // --- interface
  wave_start: { dur: 1.8, n: 1, level: 0.6, wet: 0.3, build(c, o) { const lp = F(c, 'lowpass', [[0, 200], [1.2, 2200], [1.75, 400]], 2); lp.connect(o); for (const f of [55, 82.4, 116.5, 110.5]) chain(O(c, 'sawtooth', f, 0, 1.75), G(c, [[0, 0], [1.1, 0.4], [1.75, 0]]), lp); thump(c, o, 1.15, 70, 30, 0.5, 1); } },
  wave_clear: { dur: 1.4, n: 1, level: 0.5, wet: 0.3, build(c, o) { [[0, 440], [0.18, 554], [0.36, 659], [0.54, 880]].forEach(([t, f]) => { ping(c, o, t, f, 0.7, 0.8, 'triangle'); ping(c, o, t, f * 2, 0.4, 0.2); }); } },
  pickup: { dur: 0.3, n: 1, level: 0.45, wet: 0.2, build(c, o) { ping(c, o, 0, 660, 0.1, 1, 'triangle'); ping(c, o, 0.08, 990, 0.18, 1, 'triangle'); } },
  resupply: { dur: 0.8, n: 1, level: 0.55, wet: 0.2, build(c, o) { for (let i = 0; i < 4; i++) { mech(c, o, i * 0.07, 2600, 0.03, 0.5, STEEL, i); thump(c, o, i * 0.07, 300, 200, 0.03, 0.4); } ping(c, o, 0.34, 784, 0.4, 0.7, 'triangle'); ping(c, o, 0.44, 1175, 0.35, 0.7, 'triangle'); } },
  heal: { dur: 0.6, n: 1, level: 0.45, wet: 0.2, build(c, o) { [[0, 523], [0.1, 659], [0.2, 784]].forEach(([t, f]) => ping(c, o, t, f, 0.35, 0.8)); } },
  game_over: { dur: 3.5, n: 1, level: 0.7, wet: 0.2, build(c, o) { const lp = F(c, 'lowpass', [[0, 1400], [3.4, 150, 'e']], 1.5); lp.connect(o); for (const [f, f2] of [[110, 98], [116.5, 103.8], [55, 49]]) chain(O(c, 'sawtooth', [[0, f], [3.4, f2]], 0, 3.45), G(c, [[0, 0], [0.3, 0.5], [3.45, 0]]), lp); thump(c, o, 0, 60, 28, 1.0, 1); } },
  hitmark: { dur: 0.07, n: 1, level: 0.25, wet: 0, build(c, o) { imp(c, o, 0, 0.5, 0.5, 1); ping(c, o, 0, 1700, 0.035, 1, 'square'); grain(c, o, 0, 3000, 3, 0.01, 0.4, 2); } },
  headshot: { dur: 0.25, n: 2, level: 0.45, wet: 0, build(c, o, r) { imp(c, o, 0, 0.8, 0.8, 2); burst(c, o, 0, 0.05, 'bandpass', 1200, 1.5, 0.8, 'white', r.int(1, 99)); thump(c, o, 0, 140, 60, 0.06, 0.6); ping(c, o, 0.005, 2400, 0.1, 0.7, 'triangle'); ping(c, o, 0.02, 3600, 0.14, 0.45); for (let i = 0; i < 4; i++) grain(c, o, 0.01 + r.f(0.04), 1500 + r.f(2000), 3, 0.008, 0.4, i); } },
  ui_click: { dur: 0.08, n: 1, level: 0.35, wet: 0, build(c, o) { ping(c, o, 0, 1200, 0.03, 1, 'triangle'); burst(c, o, 0, 0.01, 'highpass', 3000, 1, 0.4); } },
};
// Kenney samples (CC0): name -> files in assets/audio
const SAMPLES = {
  footstep: ['footstep_concrete_000', 'footstep_concrete_001', 'footstep_concrete_002', 'footstep_concrete_003', 'footstep_concrete_004'],
  hit_metal: ['impactMetal_light_000', 'impactMetal_light_001', 'impactMetal_light_002', 'impactMetal_light_003'],
  clang: ['impactMetal_heavy_000', 'impactMetal_heavy_001', 'impactMetal_heavy_002'],
  hit_glass: ['impactGlass_light_000', 'impactGlass_light_001', 'impactGlass_light_002'],
  glass_heavy: ['impactGlass_heavy_000', 'impactGlass_heavy_001', 'impactGlass_heavy_002'],
  hit_flesh: ['impactSoft_medium_000', 'impactSoft_medium_001', 'impactSoft_medium_002', 'impactSoft_medium_003'],
  punch: ['impactPunch_heavy_000', 'impactPunch_heavy_001'],
  hit_wood: ['impactWood_medium_000', 'impactWood_medium_001', 'impactWood_medium_002'],
};
export const SOUND_NAMES = [...Object.keys(DEFS), ...Object.keys(SAMPLES)];

function makeLoop(buf, xf = 0.25) { // fold the tail into the head so the loop has no click
  const n = buf.length - Math.floor(xf * SR), m = buf.length - n; const out = new AudioBuffer({ length: n, sampleRate: SR, numberOfChannels: 1 });
  const s = buf.getChannelData(0), d = out.getChannelData(0); d.set(s.subarray(0, n));
  for (let i = 0; i < m; i++) { const k = i / m; d[i] = s[i] * k + s[n + i] * (1 - k); }
  return out;
}
// soft clipper: untouched below 0.7, rounds off above, never exceeds 0.97 (input is pre-scaled by 1/4)
function clipCurve() { const n = 4096, cu = new Float32Array(n); for (let i = 0; i < n; i++) { const u = (i / (n - 1) * 2 - 1) * 4, a = Math.abs(u); cu[i] = Math.sign(u) * (a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); } return cu; }
const SPACES = [['station', 1.0], ['train', 0.7], ['tunnel', 0.9]];

export class AudioSys {
  constructor() { this.buffers = {}; this.stats = {}; this.log = []; this.counts = {}; this.last = {}; this.lastVar = {}; this.ctx = null; this.loops = new Set(); this.volume = 0.8; this.muted = false; this.space = 'station'; this._duck = null; this.ready = this.prepare(); }
  // render everything offline (allowed before any click)
  async prepare() {
    const jobs = [], t0 = performance.now();
    for (const [name, def] of Object.entries(DEFS)) {
      this.buffers[name] = [];
      for (let v = 0; v < (def.n || 1); v++) jobs.push((async () => {
        const dur = def.dur + (def.loop ? 0.25 : 0.02); const c = new OfflineAudioContext(1, Math.ceil(dur * SR), SR);
        def.build(c, c.destination, new RNG(name.length * 131 + v * 977 + name.charCodeAt(0)));
        let buf = await c.startRendering(); if (def.loop) buf = makeLoop(buf);
        const d = buf.getChannelData(0);
        if (!def.loop) { const f = Math.min(d.length, Math.floor(0.04 * SR)); for (let i = 0; i < f; i++) d[d.length - 1 - i] *= i / f; } // never end on a cut
        let peak = 0, sum = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; sum += d[i] * d[i]; }
        const lvl = def.level ?? 0.9; if (peak > 1e-5) { const k = lvl / peak; for (let i = 0; i < d.length; i++) d[i] *= k; }
        this.buffers[name][v] = buf; if (v === 0) this.stats[name] = { kind: 'synth', dur: +(buf.length / SR).toFixed(2), rawPeak: +peak.toFixed(3), rms: +(Math.sqrt(sum / d.length) * (peak > 1e-5 ? lvl / peak : 0)).toFixed(3), variants: def.n || 1, loop: !!def.loop };
      })());
    }
    const dc = new OfflineAudioContext(1, SR, SR);
    for (const [name, files] of Object.entries(SAMPLES)) {
      this.buffers[name] = [];
      files.forEach((f, i) => jobs.push((async () => {
        try { const ab = await (await fetch(`assets/audio/${f}.ogg`)).arrayBuffer(); const buf = await dc.decodeAudioData(ab); this.buffers[name][i] = buf; if (i === 0) { const d = buf.getChannelData(0); let peak = 0, sum = 0; for (let k = 0; k < d.length; k++) { const a = Math.abs(d[k]); if (a > peak) peak = a; sum += d[k] * d[k]; } this.stats[name] = { kind: 'sample', dur: +buf.duration.toFixed(2), rawPeak: +peak.toFixed(3), rms: +Math.sqrt(sum / d.length).toFixed(3), variants: files.length }; } }
        catch (e) { console.error('sample failed', f, e); }
      })()));
    }
    await Promise.all(jobs);
    for (const k of Object.keys(this.buffers)) this.buffers[k] = this.buffers[k].filter(Boolean);
    this.renderMs = Math.round(performance.now() - t0);
    return true;
  }
  // the output graph, on any context: sources -> dry / reverb sends -> duck -> low shelf -> gentle compressor -> soft clipper -> master
  _graph(c, space = 'station', { clip = true } = {}) {
    const g = { duck: c.createGain(), free: c.createGain(), dry: c.createGain(), wetIn: c.createGain(), master: c.createGain(), revs: {} };
    const hp = F(c, 'highpass', 25, 0.7), shelf = F(c, 'lowshelf', 110, 0.7); shelf.gain.value = 2;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 3; comp.attack.value = 0.006; comp.release.value = 0.25;
    g.dry.connect(g.duck); chain(g.duck, hp, shelf, comp); g.free.connect(hp);
    if (clip) { const sh = c.createWaveShaper(); sh.curve = clipCurve(); sh.oversample = '2x'; chain(comp, G(c, 0.25), sh, g.master); } else comp.connect(g.master);
    g.master.connect(c.destination);
    for (const [k, lvl] of SPACES) {
      const ir = c.createBuffer(2, Math.floor(ROOMS[k === 'train' ? 'car' : k].len * c.sampleRate), c.sampleRate);
      for (let ch = 0; ch < 2; ch++) ir.copyToChannel(irData(ROOMS[k === 'train' ? 'car' : k], 40 + ch * 7 + k.length, c.sampleRate), ch);
      const cv = c.createConvolver(); cv.normalize = false; cv.buffer = ir; const gg = c.createGain(); gg.gain.value = k === space ? lvl : 0;
      chain(g.wetIn, F(c, 'highpass', 120, 0.6), cv, gg, g.duck); g.revs[k] = { g: gg, level: lvl };
    }
    return g;
  }
  // start the live context (needs a user gesture in normal browsers)
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const g = this.graph = this._graph(c, this.space);
    this.master = g.master; this.master.gain.value = this.muted ? 0 : this.volume; this.dry = g.dry; this.wetIn = g.wetIn; this.revs = g.revs;
    if (this._duck) { const left = this._duck.until - performance.now() / 1000; if (left > 0) this.duck(this._duck.amount, left); }
  }
  setSpace(k) { if (k === this.space) return; this.space = k; if (!this.ctx) return; const t = this.ctx.currentTime; for (const [n, r] of Object.entries(this.revs)) r.g.gain.linearRampToValueAtTime(n === k ? r.level : 0, t + 0.6); }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = this.muted ? 0 : v; }
  toggleMute() { this.muted = !this.muted; if (this.master) this.master.gain.value = this.muted ? 0 : this.volume; return this.muted; }
  // lower everything (except sounds played with { duckFree: true }) to `amount` for `seconds`, e.g. under a spoken announcement
  duck(amount = 0.5, seconds = 3) {
    this._duck = { amount, until: performance.now() / 1000 + seconds };
    if (!this.ctx || !this.graph) return;
    const p = this.graph.duck.gain, t = this.ctx.currentTime; p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(amount, t + 0.25); p.setValueAtTime(amount, t + Math.max(0.25, seconds)); p.linearRampToValueAtTime(1, t + Math.max(0.25, seconds) + 0.6);
  }
  setListener(cam) {
    if (!this.ctx) return; const l = this.ctx.listener, p = cam.position; const e = cam.matrixWorld.elements;
    if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = -e[8]; l.forwardY.value = -e[9]; l.forwardZ.value = -e[10]; l.upX.value = e[4]; l.upY.value = e[5]; l.upZ.value = e[6]; }
    else { l.setPosition(p.x, p.y, p.z); l.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]); }
  }
  _node(c, g, name, o, loop) {
    const list = this.buffers[name]; if (!list || !list.length) return null; const def = DEFS[name] || {};
    let vi = (Math.random() * list.length) | 0; if (list.length > 1 && vi === this.lastVar[name]) vi = (vi + 1) % list.length; this.lastVar[name] = vi; // never the same variant twice in a row
    const s = c.createBufferSource(); s.buffer = list[vi]; s.loop = loop; s.playbackRate.value = o.rate ?? (def.jit ? 1 + (Math.random() * 2 - 1) * def.jit : 1);
    const gn = c.createGain(); gn.gain.value = o.vol ?? 1; s.connect(gn); let tail = gn, pan = null;
    if (o.pos) { pan = c.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = o.ref ?? def.ref ?? 2.5; pan.rolloffFactor = o.roll ?? def.roll ?? 1.1; pan.maxDistance = 90; pan.positionX.value = o.pos.x; pan.positionY.value = o.pos.y ?? 1.2; pan.positionZ.value = o.pos.z; gn.connect(pan); tail = pan; }
    tail.connect(o.duckFree ? g.free : g.dry); const w = c.createGain(); w.gain.value = o.wet ?? def.wet ?? 0.5; tail.connect(w); w.connect(g.wetIn);
    return { s, g: gn, pan };
  }
  node(name, o, loop) { return this._node(this.ctx, this.graph, name, o, loop); }
  play(name, o = {}) {
    this.counts[name] = (this.counts[name] || 0) + 1; if (this.log.length < 4000) this.log.push(name);
    if (!this.ctx || !this.buffers[name]) return;
    const now = this.ctx.currentTime; if (now - (this.last[name] || -1) < (o.gap ?? 0.025)) return; this.last[name] = now;
    const n = this.node(name, o, false); if (!n) return; n.s.start(now + (o.delay || 0));
  }
  loop(name, o = {}) {
    this.counts[name] = (this.counts[name] || 0) + 1; if (this.log.length < 4000) this.log.push(name);
    if (!this.ctx) return { setVol() {}, setRate() {}, setPos() {}, stop() {} };
    const n = this.node(name, o, true); if (!n) return { setVol() {}, setRate() {}, setPos() {}, stop() {} };
    n.s.start(); const c = this.ctx;
    const h = { setVol: (v) => n.g.gain.setTargetAtTime(v, c.currentTime, 0.08), setRate: (r) => n.s.playbackRate.setTargetAtTime(r, c.currentTime, 0.08), setPos: (p) => { if (n.pan) { n.pan.positionX.value = p.x; n.pan.positionY.value = p.y ?? 1.2; n.pan.positionZ.value = p.z; } }, stop: () => { try { n.g.gain.setTargetAtTime(0, c.currentTime, 0.05); n.s.stop(c.currentTime + 0.3); } catch (e) { /* already stopped */ } this.loops.delete(h); } };
    this.loops.add(h); return h;
  }
  // test helper: render a scene offline through the same output graph. events: [{ t, name, opts }]
  async renderScene(events, seconds = 4, space = 'station', opts = {}) {
    await this.ready; const c = new OfflineAudioContext(2, Math.ceil(seconds * SR), SR), g = this._graph(c, space, opts); g.master.gain.value = opts.volume ?? this.volume;
    for (const e of events) { const n = this._node(c, g, e.name, e.opts || {}, false); if (n) n.s.start(e.t); }
    return c.startRendering();
  }
}

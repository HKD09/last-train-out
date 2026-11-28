// Station and train announcements from the recorded clips in assets/audio/announce (Marathi woman, Hindi man,
// English woman: the owner's choice), in the pattern of the real Aqua Line (reference/ANNOUNCEMENTS.md): a four-note
// rising chime, then Marathi, Hindi, English with natural gaps; the doors line, then six level beeps as the doors close.
//
// One queue: one announcement at a time. The doors cut in over anything less urgent; a line that is no longer true when
// its turn comes is dropped. The clips are dry, so the loudspeakers are built here: the owner's "version 3" treatment
// (audio-src/announce/voice-choice.md), then either the station's ceiling speakers along the hall (heard everywhere,
// louder under one, the far ones arriving late as the hall's slap echo, muffled inside the train) or the car's own
// speakers (dry, close, a little boxy; faint from the platform through open doors). Gunfire ducks the announcement.
// How broken the system is comes from DECAY in line.js (field pa), stop by stop.
// Clips load as needed: the lines a stop can use and the names of that stop and the next when its station is built;
// whatever is no longer needed is let go. A clip that cannot be loaded falls back to the browser's own voice.
import { RNG } from '../util.js';
import { LINE3 } from './theme.js';
import { STOPS, stopAt, decayAt } from './line.js';
import { Announcer } from '../announce.js';

const DIR = 'assets/audio/announce/', LANGS = ['mr', 'hi', 'en'];
const GAP = { chime: 0.45, lang: 0.45, after: 1.6 };               // the gaps in the owner's samples (audio-src/announce/demo/parts)
const CHIME = { notes: [523.25, 659.26, 783.99, 1046.5], step: 0.33, dur: 1.96 }; // C5 E5 G5 C6, as in the samples
const BEEP = { f: 1900, n: 6, on: 0.35, period: 0.65 }, BEEP_DUR = (BEEP.n - 1) * BEEP.period + BEEP.on; // 3.6 s
export const DOOR = { moveAt: 1.35, closeSecs: 2.2 };               // the train's doors take 2.2 s: they start to slide in the third beep and shut on the sixth
export const DOOR_THUNK = DOOR.closeSecs - 1.42;                     // delay for door_move so its closing thunk lands as the doors shut
const FADE = 0.25, DECODE_SR = 24000;                                // the speaker band stops at 5.2 kHz, so clips are kept at 24 kHz
const PLAT_K = 0.5, TRAIN_K = 1.0, BEEP_K = 2.2;                     // levels against the game (set by tools/announce-check.mjs)
const PRIO = { doors_closing: 3, escalator_safety: 0 };              // names, next stop, arriving and leaving are 2; the story lines 1
const EN = { // the English words, for the browser voice when a clip cannot be had
  doors_closing: 'Please stand clear of the doors.',
  arriving_south: 'Attention please. The train to Cuffe Parade station is going to arrive on platform number one.',
  arriving_north: 'Attention please. The train to Aarey J V L R station is going to arrive on platform number two.',
  leaving_south: 'Train to Cuffe Parade station will leave from platform number one.',
  leaving_north: 'Train to Aarey J V L R station will leave from platform number two.',
  escalator_safety: 'Pay attention while using escalators. Keep your feet within the yellow lines. Hold children by the hand.',
  last_station: 'This is the last station. All passengers are requested to leave the train.',
  last_train: 'Attention please. This is the last train.',
  station_closed: 'Attention please. This station is closed. Please do not leave the train.',
  emergency: 'Attention please. Due to an emergency, train services are suspended. Please remain calm.',
  will_not_stop: 'This train will not stop at the next station.',
  nearest_exit: 'Please move to the nearest exit.',
};
export const PA_GENERAL = Object.keys(EN);
export const clipId = (index) => LINE3[stopAt(index).i][2];
const dirAt = (index) => (stopAt(index + 1).i >= stopAt(index).i ? 'north' : 'south'); // the game runs south to north (platform two)
const litAt = (index) => { const d = decayAt(index); return !d.emergency && !(d.dead > 0.25); };
// every file the run can ask for (the single-file build embeds just these)
export function paFiles() {
  const ids = new Set(PA_GENERAL); for (const s of STOPS) { ids.add('next_' + LINE3[s.i][2]); ids.add('name_' + LINE3[s.i][2]); }
  const out = [DIR + 'manifest.json']; for (const id of ids) for (const l of LANGS) out.push(`${DIR}${l}/${id}.m4a`); return out;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const gainOf = (c, v) => { const g = c.createGain(); g.gain.value = v; return g; };
function filt(c, type, f, q, gain) { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q !== undefined) b.Q.value = q; if (gain !== undefined) b.gain.value = gain; return b; }
function hold(p, t) { if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t); else { p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); } }

// the four rising notes, at the level of the owner's samples (well under the voice); detune bends them out of tune
// (and lets the last one sag) on a failing system
function chime(c, out, t, fx, r, srcs) {
  const det = fx.detune || 0;
  CHIME.notes.forEach((f0, i) => {
    const t1 = t + i * CHIME.step, last = i === 3, end = t1 + (last ? 0.95 : 0.36), a = i === 0 ? 1 : last ? 0.95 : 0.8;
    let cents = det ? r.f(-1, 1) * det * 70 : 0; if (det > 0.55 && i === 2 && r.chance(det - 0.35)) cents -= 90 * det;
    const f = f0 * Math.pow(2, cents / 1200), o = c.createOscillator(), g = c.createGain(); o.frequency.value = f;
    if (det && last) { o.frequency.setValueAtTime(f, t1 + 0.1); o.frequency.linearRampToValueAtTime(f * Math.pow(2, -det * 55 / 1200), end); }
    g.gain.setValueAtTime(0, t1); g.gain.linearRampToValueAtTime(0.034 * a, t1 + 0.006); g.gain.setTargetAtTime(0, t1 + 0.012, last ? 0.24 : 0.075);
    o.connect(g).connect(out); o.start(t1); o.stop(end + 0.05); srcs.push(o);
    const h = c.createOscillator(), hg = c.createGain(); h.frequency.value = f * 2; // a faint octave in the strike
    hg.gain.setValueAtTime(0, t1); hg.gain.linearRampToValueAtTime(0.0055 * a, t1 + 0.004); hg.gain.setTargetAtTime(0, t1 + 0.006, 0.02);
    h.connect(hg).connect(out); h.start(t1); h.stop(t1 + 0.2); srcs.push(h);
  });
}
// the door warning: six level beeps at 1,900 Hz
function beeps(c, out, t, srcs) {
  const o = c.createOscillator(), g = c.createGain(); o.frequency.value = BEEP.f; g.gain.value = 0;
  for (let i = 0; i < BEEP.n; i++) { const a = t + i * BEEP.period; g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.07, a + 0.004); g.gain.setValueAtTime(0.07, a + BEEP.on - 0.004); g.gain.linearRampToValueAtTime(0, a + BEEP.on); }
  o.connect(g).connect(out); o.start(t); o.stop(t + BEEP_DUR + 0.05); srcs.push(o);
}
// two seconds of crackling static (shared by every context of the same rate)
const staticBufs = new Map();
function staticBuf(c) {
  let b = staticBufs.get(c.sampleRate); if (b) return b;
  const n = c.sampleRate * 2, r = new RNG(77); b = c.createBuffer(1, n, c.sampleRate); const d = b.getChannelData(0); let m = 0;
  for (let i = 0; i < n; i++) { if (i % 64 === 0) m = 0.3 + 0.7 * Math.pow(r.r(), 3); d[i] = (r.r() * 2 - 1) * m * 0.5 + (r.r() < 0.0015 ? (r.r() * 2 - 1) * 1.6 : 0); }
  staticBufs.set(c.sampleRate, b); return b;
}
// a voiced spot between 30% and 80% of a clip (where a stuck syllable sounds like one)
const envs = new WeakMap();
function voicedAt(buf, r) {
  let e = envs.get(buf);
  if (!e) { const d = buf.getChannelData(0), fr = Math.floor(buf.sampleRate * 0.01); e = new Float32Array(Math.floor(d.length / fr)); for (let i = 0; i < e.length; i++) { let s = 0; for (let k = i * fr; k < (i + 1) * fr; k++) s += d[k] * d[k]; e[i] = s; } envs.set(buf, e); }
  let mx = 0; for (const v of e) mx = Math.max(mx, v);
  const ok = []; for (let i = Math.floor(e.length * 0.3); i < e.length * 0.8; i++) if (e[i] > mx * 0.45) ok.push(i);
  return ok.length ? r.pick(ok) * 0.01 : null;
}

// The loudspeakers on one audio context, feeding the game's output graph g (free bus, reverb send).
class Rig {
  constructor(c, g) {
    this.c = c; this.vIn = c.createGain();
    // the owner's "version 3" station-speaker treatment: band 260 Hz to 5.2 kHz, boxy middle down, clarity up, gentle compression
    this.hp = filt(c, 'highpass', 260, -3); this.lp = filt(c, 'lowpass', 5200, -3);
    const cut = filt(c, 'peaking', 700, 1.0, -2.5), lift = filt(c, 'peaking', 3000, 1.2, 4.5), comp = c.createDynamicsCompressor(), make = gainOf(c, 1.41);
    comp.threshold.value = -20; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.12; comp.knee.value = 3;
    this.vIn.connect(this.hp).connect(this.lp).connect(cut).connect(lift).connect(comp).connect(make);
    this.toPlat = gainOf(c, 0); this.toTrain = gainOf(c, 0); make.connect(this.toPlat); make.connect(this.toTrain);
    this.duck = gainOf(c, 1); this.duck.connect(g.free);
    // the hall: one tap per ceiling speaker, delayed and weakened by its distance and panned to where it is
    this.taps = []; const sum = gainOf(c, 1);
    for (let i = 0; i < 12; i++) { const d = c.createDelay(0.6), gg = gainOf(c, 0), p = c.createStereoPanner(); this.toPlat.connect(d).connect(gg).connect(p).connect(sum); this.taps.push({ d, g: gg, p }); }
    this.platLP = filt(c, 'lowpass', 16000, -3); this.platOut = gainOf(c, 1); sum.connect(this.platLP).connect(this.platOut).connect(this.duck);
    this.platWet = gainOf(c, 0.2); this.platOut.connect(this.platWet).connect(g.wetIn);
    // the car: its own speakers overhead, close and a little boxy, with the car's tight reflections
    const box = filt(c, 'peaking', 950, 1.6, 3.5), tlp = filt(c, 'lowpass', 4300, -3), tsum = gainOf(c, 1); this.toTrain.connect(box).connect(tlp).connect(tsum);
    for (const [ms, k] of [[3.7, 0.3], [8.9, 0.16], [14.2, 0.08]]) { const d = c.createDelay(0.05); d.delayTime.value = ms / 1000; tlp.connect(d).connect(gainOf(c, k)).connect(tsum); }
    this.trainPan = c.createStereoPanner(); this.trainLP = filt(c, 'lowpass', 16000, -3); this.trainOut = gainOf(c, 0); tsum.connect(this.trainPan).connect(this.trainLP).connect(this.trainOut).connect(this.duck);
    // the door buzzers
    this.beepIn = gainOf(c, 1); this.beepPan = c.createStereoPanner(); this.beepOut = gainOf(c, 0); this.beepIn.connect(this.beepPan).connect(this.beepOut).connect(this.duck);
    this.beepWet = gainOf(c, 0.25); this.beepOut.connect(this.beepWet).connect(g.wetIn);
  }
  // m: where the listener is (pos, right), the speakers in world space, inside the car or not, how open the doors are
  mix(m, tc) {
    const t = this.c.currentTime, set = (p, v) => { if (tc) p.setTargetAtTime(v, t, tc); else p.setValueAtTime(v, t); }, P = m.pos;
    set(this.toPlat.gain, m.where === 'platform' ? 1 : 0); set(this.toTrain.gain, m.where === 'train' ? 1 : 0);
    for (let i = 0; i < this.taps.length; i++) {
      const tp = this.taps[i], s = m.speakers[i]; if (!s) { set(tp.g.gain, 0); continue; }
      const dx = s.x - P.x, dy = s.y - P.y, dz = s.z - P.z, d = Math.hypot(dx, dy, dz), h = Math.hypot(dx, dz) || 1e-3;
      set(tp.d.delayTime, Math.min(0.55, d / 343)); set(tp.g.gain, PLAT_K * 2.2 / Math.max(2.2, d));
      set(tp.p.pan, clamp((dx * m.right.x + dz * m.right.z) / h * Math.min(1, h / d) * 0.85, -1, 1));
    }
    const door = m.door;
    set(this.platLP.frequency, m.inCar ? 650 + 1900 * door : 16000); set(this.platOut.gain, m.inCar ? 0.35 + 0.4 * door : 1);
    set(this.trainLP.frequency, m.inCar ? 16000 : 1200 + 1600 * door); set(this.trainOut.gain, TRAIN_K * (m.inCar ? 1 : (0.05 + 0.25 * door) / (1 + m.doorD / 4)));
    set(this.trainPan.pan, m.inCar ? 0 : m.doorPan * 0.8);
    set(this.beepOut.gain, BEEP_K / (1 + m.doorD / (m.inCar ? 2.5 : 3.5))); set(this.beepPan.pan, m.doorPan * 0.9);
  }
}

export class AquaPA {
  constructor(game) {
    this.game = game; this.A = game.audio; this.speech = new Announcer(game);
    this.log = []; this.events = []; this.queue = []; this.cur = null; this.t = 0; this.freeAt = 0; this.count = 0; this.mixT = 0;
    this.buf = new Map(); this.loading = new Map(); this.failed = new Set(); this.want = new Set(); this.bytes = 0; this.files = 0; this.freed = 0;
    this.mem = null; this.man = null;
    this.ready = this.load();
  }
  async load() {
    try { const r = await fetch(DIR + 'manifest.json'); if (!r.ok) throw new Error('HTTP ' + r.status); this.man = await r.json(); }
    catch (e) { this.man = null; console.warn('announcements: no manifest, the browser voice stands in', e && e.message); }
    return true;
  }
  // ------------------------------------------------------------------ clips
  // station `index` is built: have every line it and the stop after it can use, and let the rest go
  prepare(index) {
    const want = new Set(['doors_closing']);
    for (const k of [index, index + 1]) {
      want.add('arriving_' + dirAt(k)); want.add('leaving_' + dirAt(k)); if (litAt(k)) want.add('escalator_safety');
      for (const l of (decayAt(k).pa || {}).lines || []) want.add(l);
      want.add('next_' + clipId(k)); want.add('name_' + clipId(k));
    }
    this.want = want;
    const busy = new Set([this.cur && this.cur.id, ...this.queue.map((q) => q.id)]);
    for (const key of [...this.buf.keys()]) { const id = key.slice(3); if (!want.has(id) && !busy.has(id)) { this.buf.delete(key); this.freed++; } }
    const jobs = []; for (const id of want) for (const l of LANGS) jobs.push(this._fetch(l, id));
    return Promise.all(jobs);
  }
  _fetch(lang, id) {
    const key = lang + '/' + id; if (this.buf.has(key) || this.failed.has(key)) return Promise.resolve(); if (this.loading.has(key)) return this.loading.get(key);
    const p = (async () => {
      try {
        const r = await fetch(`${DIR}${lang}/${id}.m4a`); if (!r.ok) throw new Error('HTTP ' + r.status); const ab = await r.arrayBuffer(); this.bytes += ab.byteLength; this.files++;
        if (!this.decoder) this.decoder = new OfflineAudioContext(1, 1, DECODE_SR);
        const b = await this.decoder.decodeAudioData(ab); if (this.want.has(id)) this.buf.set(key, b);
      } catch (e) { this.failed.add(key); console.warn('announcement clip could not be loaded:', key, e && e.message); } finally { this.loading.delete(key); }
    })();
    this.loading.set(key, p); return p;
  }
  _text(lang, it) {
    const m = this.man && this.man[lang] && this.man[lang][it.id]; if (m) return m.text;
    if (lang !== 'en') return '';
    if (it.id.startsWith('next_')) return `Next station is ${it.name}.`; if (it.id.startsWith('name_')) return `${it.name}.`; return EN[it.id] || '';
  }
  // ------------------------------------------------------------------ the queue
  // where: 'platform' (the hall's ceiling speakers) or 'train' (the car's); prio: 3 doors, 2 the running service, 1 story lines, 0 safety;
  // valid(): asked when the line's turn comes (an untrue line is dropped); onMove: for the doors, called as they should start to slide
  say(id, o = {}) {
    const g = this.game, it = { id, where: o.where || 'platform', prio: o.prio ?? PRIO[id] ?? 2, chime: o.chime ?? true, beeps: !!o.beeps, valid: o.valid, onMove: o.onMove,
      name: o.name, follow: !!o.follow, stop: o.stop ?? g.stationIndex, q: +this.t.toFixed(2), n: ++this.count };
    if (this.cur && it.prio >= 2 && it.prio > this.cur.prio) this._cut('cut in by ' + id);
    let i = this.queue.findIndex((x) => x.prio < it.prio); if (i < 0) i = this.queue.length; this.queue.splice(i, 0, it);
    return it;
  }
  doors(onMove) { return this.say('doors_closing', { where: 'train', prio: 3, chime: false, beeps: true, onMove }); }
  cancel(it) {
    if (!it) return; const i = this.queue.indexOf(it);
    if (i >= 0) { this.queue.splice(i, 1); this.log.push({ id: it.id, where: it.where, stop: it.stop, q: it.q, t: +this.t.toFixed(2), dropped: 'cancelled' }); }
    if (this.cur === it) this._cut('cancelled');
  }
  _cut(why) {
    const it = this.cur; if (!it) return; this.cur = null;
    it.entry.end = +(this.t + FADE).toFixed(2); it.entry.cut = why; this._fadeOut(it); this.speech.stop(); this.freeAt = this.t + 0.6;
  }
  _fadeOut(it) {
    const c = this.A.ctx; if (!c || !it.gains) return; const t = c.currentTime;
    for (const g of it.gains) { hold(g.gain, t); g.gain.linearRampToValueAtTime(0, t + FADE); }
    for (const s of it.srcs) { try { s.stop(t + FADE + 0.02); } catch (e) { /* already stopped */ } }
    it.gains = null;
  }
  // pause: the sound stops, the timeline carries on in game time (so the doors still close when play resumes)
  stop() { if (this.cur) this._fadeOut(this.cur); this.speech.stop(); }
  // a new run: everything goes
  reset() { if (this.cur) { this._fadeOut(this.cur); this.cur = null; } this.queue.length = 0; this.mem = null; this.speech.stop(); this.freeAt = this.t + 0.5; }
  // gunfire and blasts push the announcement down (never the other way round)
  onShot(w) { this._duck({ pistol: 0.4, shotgun: 0.25, rifle: 0.32, rpg: 0.3 }[w && w.id] ?? 0.35, 0.12); }
  onBlast() { this._duck(0.12, 0.9); }
  _duck(level, holdS) {
    const r = this.rig; if (!r) return; const p = r.duck.gain, t = r.c.currentTime;
    hold(p, t); p.setTargetAtTime(Math.min(level, p.value), t, 0.012); p.setTargetAtTime(1, t + holdS, 0.22);
  }

  update(dt) {
    this.t += dt; this._rules(dt);
    const it = this.cur;
    if (it) {
      const el = this.t - it.start;
      for (const p of it.parts) if (!p.shown && el >= p.at) { p.shown = true; if (p.k === 'clip') { if (p.text) this.game.hud.caption(p.text, p.dur + 0.5); if (p.fallback) this.speech.speak(p.text); } }
      if (it.onMove && !it.moved && el >= it.moveAt) { it.moved = true; this.events.push({ ev: 'doorsMove', t: +this.t.toFixed(2), n: it.n }); it.onMove(); }
      if (el >= it.dur) { this.cur = null; this.freeAt = this.t + GAP.after; this.lastEnd = this.t; }
    }
    if (!this.cur && (this.t >= this.freeAt || (this.queue.length && this.queue[0].follow && this.t >= (this.lastEnd ?? -9) + GAP.chime))) this._next(); // a line that follows on comes after a short gap
    if (this.cur && this.rig && this.t >= this.mixT) { this.mixT = this.t + 0.05; this.rig.mix(this._listener(this.cur.where), 0.05); }
  }
  _next() {
    while (this.queue.length) {
      const it = this.queue.shift();
      if (it.valid && !it.valid()) { this.log.push({ id: it.id, where: it.where, stop: it.stop, q: it.q, t: +this.t.toFixed(2), dropped: 'no longer true' }); continue; }
      this._start(it); return;
    }
  }
  _fxFor(stop, where) { const pa = (decayAt(stop).pa) || {}, k = where === 'train' ? 0.7 : 1, out = {}; for (const [n, v] of Object.entries(pa)) if (typeof v === 'number') out[n] = v * k; return out; }
  _start(it) {
    it.fx = this._fxFor(it.stop, it.where); it.rng = new RNG(it.stop * 7919 + it.n * 104729 + 13); this._plan(it);
    it.start = this.t; this.cur = it;
    it.entry = { id: it.id, where: it.where, stop: it.stop, n: it.n, q: it.q, start: +this.t.toFixed(2), end: +(this.t + it.dur).toFixed(2), chime: it.chime,
      langs: it.parts.filter((p) => p.k === 'clip').map((p) => p.lang + (p.fallback ? ' (browser voice)' : '')), missing: it.parts.filter((p) => p.k === 'dead').map((p) => p.lang),
      beeps: it.beeps ? +(this.t + it.beepsAt).toFixed(2) : undefined, fx: Object.keys(it.fx).length ? it.fx : undefined, stuck: it.parts.some((p) => p.stick) || undefined };
    this.log.push(it.entry); if (this.log.length > 600) this.log.splice(0, 100);
    const A = this.A; if (!A.ctx || !A.graph) return;
    if (!this.rig) this.rig = new Rig(A.ctx, A.graph);
    this.rig.mix(this._listener(it.where), 0); this.mixT = this.t + 0.05;
    this._schedule(A.ctx, this.rig, it, A.ctx.currentTime + 0.04);
  }
  // lay the announcement out in time and decide how it breaks (needs the clips; a missing one is spoken by the browser)
  _plan(it) {
    const r = it.rng, fx = it.fx, parts = []; let at = 0, stuck = false;
    if (it.chime) { parts.push({ k: 'chime', at, dur: CHIME.dur }); at += CHIME.dur + GAP.chime; }
    const skip = fx.skip && r.chance(fx.skip) ? r.int(0, 2) : -1;
    LANGS.forEach((lang, li) => {
      if (li === skip) { const dur = 0.9 + r.f(0.7); parts.push({ k: 'dead', lang, at, dur }); at += dur + GAP.lang; return; }
      const buf = this.buf.get(lang + '/' + it.id), text = this._text(lang, it);
      if (!buf) { if (lang !== 'en' || !text) return; const dur = 1.2 + text.length * 0.07; parts.push({ k: 'clip', lang, at, dur, text, fallback: true }); at += dur + GAP.lang; return; }
      const p = { k: 'clip', lang, at, buf, text, len: buf.duration, r0: 1, r1: 1, drops: [] };
      if (fx.sag && r.chance(0.35 + fx.sag * 4)) { p.r0 = 1 - fx.sag * r.f(0.15, 0.45); p.r1 = p.r0 - fx.sag * r.f(0.5, 1); } // sinking as the power goes
      if (!stuck && fx.stick && r.chance(fx.stick)) { const v = voicedAt(buf, r); if (v !== null) { stuck = true; p.stick = { at: v, g: r.f(0.075, 0.13), n: 2 + r.int(0, Math.round(fx.stick * 3)) }; p.r1 = p.r0; } }
      p.dur = p.stick ? (p.len + p.stick.n * p.stick.g) / p.r0 : p.r1 === p.r0 ? p.len / p.r0 : 0.6 * p.len / p.r0 + 0.8 * p.len / (p.r0 + p.r1);
      if (fx.drop) {
        const n = (r.chance(fx.drop) ? 1 : 0) + (r.chance(fx.drop * 0.6) ? 1 : 0) + (r.chance(fx.drop * 0.3) ? 1 : 0); for (let i = 0; i < n; i++) p.drops.push([r.f(0.1, 0.85) * p.dur, 0.05 + r.f(0.22) * (0.5 + fx.drop)]);
        if (fx.drop > 0.6 && r.chance((fx.drop - 0.6) * 1.2)) p.drops.push([r.f(0.2, 0.7) * p.dur, r.f(0.5, 1.1)]); // whole words lost
      }
      parts.push(p); at += p.dur + GAP.lang;
    });
    at -= GAP.lang;
    if (it.beeps) { at += GAP.lang; it.beepsAt = at; it.moveAt = at + DOOR.moveAt; parts.push({ k: 'beeps', at, dur: BEEP_DUR }); at += BEEP_DUR; }
    it.bursts = [];
    if (fx.crackle) { const n = (r.chance(fx.crackle) ? 1 : 0) + (r.chance(fx.crackle * 0.6) ? 1 : 0) + (r.chance(fx.crackle * 0.35) ? 1 : 0) + (r.chance(fx.crackle - 0.5) ? 1 : 0); for (let i = 0; i < n; i++) it.bursts.push([r.f(0.05, 0.9) * at, 0.12 + r.f(0.5) * fx.crackle, 0.1 + r.f(0.25) * fx.crackle]); }
    it.parts = parts; it.dur = Math.max(at, 0.5);
  }
  // build the sound of one planned announcement on context c, starting at t0
  _schedule(c, rig, it, t0) {
    const fx = it.fx, srcs = [], ig = gainOf(c, 1 - 0.5 * (fx.weak || 0)), bg = gainOf(c, 1), L = ig.gain.value; ig.connect(rig.vIn); bg.connect(rig.beepIn);
    it.srcs = srcs; it.gains = [ig, bg];
    rig.hp.frequency.setValueAtTime(260 + 420 * (fx.band || 0), t0); rig.lp.frequency.setValueAtTime(5200 - 2500 * (fx.band || 0), t0);
    const gates = [];
    for (const p of it.parts) {
      const at = t0 + p.at;
      if (p.k === 'chime') chime(c, ig, at, fx, it.rng, srcs);
      else if (p.k === 'beeps') beeps(c, bg, at, srcs);
      else if (p.k === 'clip' && p.buf) { this._clip(c, ig, at, p, srcs); for (const [a, len] of p.drops) gates.push([p.at + a, len, 0.03]); }
    }
    for (const [a, len, lvl] of it.bursts) { // static: the voice drops under it
      const s = c.createBufferSource(); s.buffer = staticBuf(c); const bp = filt(c, 'bandpass', 2200, 0.6), g = c.createGain(), w = t0 + a;
      g.gain.setValueAtTime(0, w); g.gain.linearRampToValueAtTime(lvl, w + 0.005); g.gain.setValueAtTime(lvl, w + len - 0.03); g.gain.linearRampToValueAtTime(0, w + len);
      s.connect(bp).connect(g).connect(rig.vIn); s.start(w, (a * 7.3) % 1.5, len + 0.05); srcs.push(s); gates.push([a, len, 0.3]);
      it.gains.push(g);
    }
    gates.sort((x, y) => x[0] - y[0]); let last = -1;
    for (const [a, len, depth] of gates) { if (a < last + 0.02) continue; const w = t0 + a; ig.gain.setValueAtTime(L, w); ig.gain.linearRampToValueAtTime(L * depth, w + 0.008); ig.gain.setValueAtTime(L * depth, w + len - 0.008); ig.gain.linearRampToValueAtTime(L, w + len); last = a + len; }
    if (fx.hum) { // mains buzz while the channel is open (its 100 Hz harmonics, which is what a small speaker can give)
      const o = c.createOscillator(), bp = filt(c, 'bandpass', 420, 0.8), g = c.createGain(), lvl = fx.hum * 0.05; o.type = 'sawtooth'; o.frequency.value = 100;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(lvl, t0 + 0.15); g.gain.setValueAtTime(lvl, t0 + it.dur); g.gain.linearRampToValueAtTime(0, t0 + it.dur + 0.3);
      o.connect(bp).connect(g).connect(rig.vIn); o.start(t0); o.stop(t0 + it.dur + 0.35); srcs.push(o); it.gains.push(g);
    }
    if (fx.crackle > 0.5) { // a failing line crackles all the way through
      const s = c.createBufferSource(), hp = filt(c, 'highpass', 900, -3), g = c.createGain(), lvl = (fx.crackle - 0.5) * 0.09; s.buffer = staticBuf(c); s.loop = true;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(lvl, t0 + 0.1); g.gain.setValueAtTime(lvl, t0 + it.dur); g.gain.linearRampToValueAtTime(0, t0 + it.dur + 0.2);
      s.connect(hp).connect(g).connect(rig.vIn); s.start(t0, 0.37); s.stop(t0 + it.dur + 0.25); srcs.push(s); it.gains.push(g);
    }
  }
  _clip(c, out, at, p, srcs) {
    const piece = (off, dur, when, span, rate) => {
      const s = c.createBufferSource(), g = c.createGain(); s.buffer = p.buf; s.playbackRate.value = rate;
      g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + 0.004); g.gain.setValueAtTime(1, when + span - 0.004); g.gain.linearRampToValueAtTime(0, when + span);
      s.connect(g).connect(out); if (dur === null) s.start(when, off); else s.start(when, off, dur); srcs.push(s); return s;
    };
    if (p.stick) { // the syllable plays, the playback jumps back to it n times, then the line carries on
      const { at: ts, g, n } = p.stick, r = p.r0; let w = at;
      piece(0, ts + g, w, (ts + g) / r, r); w += (ts + g) / r;
      for (let k = 0; k < n; k++) { piece(ts, g, w, g / r, r); w += g / r; }
      piece(ts + g, p.len - ts - g, w, (p.len - ts - g) / r, r);
    } else if (p.r1 !== p.r0) {
      const s = piece(0, null, at, p.dur, p.r0), ta = 0.6 * p.len / p.r0;
      s.playbackRate.setValueAtTime(p.r0, at + ta); s.playbackRate.linearRampToValueAtTime(p.r1, at + p.dur);
    } else piece(0, null, at, p.dur, p.r0);
  }
  // where the listener is, for the mix
  _listener(where) {
    const g = this.game, cam = g.gfx.camera, e = cam.matrixWorld.elements, S = g.station, tr = g.train, pos = cam.position;
    const inCar = g.phase === 'ride' || !!g.aboard;
    let doorD = 30, doorPan = 0; const rx = e[0], rz = e[2];
    if (tr && tr.doorPoints) for (const d of tr.doorPoints()) { const dx = 0 - pos.x, dz = d.z - pos.z, dd = Math.hypot(dx, dz); if (dd < doorD) { doorD = dd; doorPan = dd > 0.3 ? clamp((dx * rx + dz * rz) / dd, -1, 1) : 0; } }
    return { where, pos, right: { x: rx, z: rz }, inCar, door: tr ? tr.door : 0, doorD, doorPan, speakers: S && g.phase !== 'ride' ? this._speakers(S) : [] };
  }
  _speakers(S) {
    if (!S._pa) { // a row of ceiling speakers down the middle of the platform, about 8 m apart, the end ones 3 m from the walls
      const hl = S.HL || 40, y = ((S.cfg.theme && S.cfg.theme.platform && S.cfg.theme.platform.ceiling) || 3.2) - 0.15, n = Math.min(12, Math.floor((2 * hl - 6) / 8) + 1), out = [];
      for (let i = 0; i < n; i++) out.push({ x: S.OX ?? S.PW * 0.5, y, z: -hl + 3 + i * (2 * hl - 6) / Math.max(1, n - 1) });
      S._pa = { local: out, world: out.map((s) => ({ ...s })) };
    }
    const oz = S.group.position.z; S._pa.local.forEach((s, i) => { S._pa.world[i].z = s.z + oz; }); return S._pa.world;
  }

  // ------------------------------------------------------------------ when each line is said
  _rules(dt) {
    const g = this.game, S = g.station, ph = g.phase, idx = g.stationIndex, ts = g.trainState;
    if (this._ts !== ts) { this._ts = ts; this.events.push({ ev: 'train', s: ts, t: +this.t.toFixed(2), stop: idx }); }
    if (!this.mem || this.mem.stop !== idx) this.mem = { stop: idx, said: new Set(), ph: null, phT: 0, rng: new RNG(idx * 31 + 7) };
    const M = this.mem, said = M.said; if (M.ph !== ph) { M.ph = ph; M.phT = 0; } else M.phT += dt;
    const lines = ((decayAt(idx).pa) || {}).lines || [], dir = dirAt(idx), once = (k) => (said.has(k) ? false : (said.add(k), true));
    const arriving = () => {
      if (!once('arriving')) return;
      this.say('arriving_' + dir, { valid: () => g.trainState !== 'docked' && (g.phase === 'wave' || g.phase === 'cleared') });
      if (lines.includes('last_train')) this.say('last_train', { prio: 1, valid: () => g.phase === 'wave' || g.phase === 'cleared' });
    };
    if (ph === 'wave' && S) {
      const h = g.horde;
      // the train is called as the platform is nearly clear, so its approach is announced before it comes in
      if (ts === 'away' && h.queue.length === 0 && M.phT > 6 && h.alive <= Math.max(2, Math.ceil(h.total * 0.35))) arriving(); // (once the last train has gone)
      if (litAt(idx) && M.phT > 9 && once('escalator') && (idx === g.firstIndex || M.rng.chance(0.5)))
        this.say('escalator_safety', { valid: () => g.phase === 'wave' && !said.has('arriving') && g.horde.remaining > 3 });
      if (lines.includes('emergency') && M.phT > 5 && once('emergency')) this.say('emergency', { prio: 1, valid: () => g.phase === 'wave' });
      if (lines.includes('nearest_exit') && M.phT > 26 && once('nearest_exit')) this.say('nearest_exit', { prio: 1, valid: () => g.phase === 'wave' && !said.has('arriving') });
      if (ts === 'leaving' && !g.aboard && once('leaving')) this.say('leaving_' + dir, { valid: () => g.trainState === 'leaving' && !g.aboard }); // someone on the platform to hear it
    }
    if (ph === 'cleared' && ts === 'arriving') arriving();
    if (ph === 'ride' && g.nextCfg) {
      const N = g.nextCfg, ni = N.index, rem = g.rideD - g.travel, nlines = ((decayAt(ni).pa) || {}).lines || [];
      if (g.travel > 22 && once('next')) { // pulled away: the stop ahead
        this.say('next_' + clipId(ni), { where: 'train', stop: ni, name: N.name, valid: () => g.phase === 'ride' && g.rideD - g.travel > 60 });
        if (nlines.includes('will_not_stop')) this.say('will_not_stop', { where: 'train', chime: false, follow: true, stop: ni, valid: () => g.phase === 'ride' && g.rideD - g.travel > 90 }); // straight after it (and the train stops there all the same)
      }
      if (g.nextStation && rem < 140 && once('name')) { // coming in: the name, three times
        this.say('name_' + clipId(ni), { where: 'train', stop: ni, name: N.name, valid: () => g.phase === 'ride' || (g.phase === 'arrive' && g.stationIndex === ni) });
        if (nlines.includes('station_closed')) this.say('station_closed', { where: 'train', prio: 1, stop: ni, valid: () => g.stationIndex === ni && (g.aboard || g.phase === 'ride') });
        if (N.lastStop) this.say('last_station', { where: 'train', stop: ni, valid: () => g.stationIndex === ni && g.aboard }); // kept ready: no stop is the last yet
      }
    }
  }

  // ------------------------------------------------------------------ checks
  idFor(index) { return clipId(index); }
  report() { return { log: this.log.slice(), events: this.events.slice(), held: [...this.buf.keys()], loading: this.loading.size, failed: [...this.failed], bytes: this.bytes, files: this.files, freed: this.freed, queue: this.queue.map((q) => q.id), cur: this.cur && this.cur.id, t: +this.t.toFixed(2) }; }
  // render one announcement offline through the same speakers and the game's output graph, with or without the
  // background it would be heard against: { id, where, stop, chime, beeps, pos:{x,y,z}, yaw, inCar, door, doorD, bed: 'station'|'ride'|null, pa: true|false }
  async sample(o) {
    const A = this.A, sr = 44100, secs = o.secs || 30, c = new OfflineAudioContext(2, Math.ceil(secs * sr), sr), g = A._graph(c, o.bed === 'ride' ? 'train' : 'station');
    g.master.gain.value = o.volume ?? 0.8; await A.ready;
    this.want.add(o.id); for (const l of LANGS) await this._fetch(l, o.id);
    if (o.pa !== false) {
      const rig = new Rig(c, g), S = this.game.station, pos = o.pos || { x: 6, y: 1.66, z: 0 }, yaw = o.yaw || 0;
      rig.mix({ where: o.where, pos, right: { x: Math.cos(yaw), z: -Math.sin(yaw) }, inCar: !!o.inCar, door: o.door ?? 0, doorD: o.doorD ?? 2, doorPan: o.doorPan ?? 0, speakers: S ? this._speakers(S) : [] }, 0);
      const it = { id: o.id, where: o.where, chime: o.chime ?? true, beeps: !!o.beeps, name: o.name, stop: o.stop ?? 1, n: o.seed ?? 1 };
      it.fx = o.clean ? {} : this._fxFor(it.stop, it.where); it.rng = new RNG(it.stop * 7919 + it.n * 104729 + 13); this._plan(it); this._schedule(c, rig, it, 0.3); this._lastSample = it;
    }
    if (o.bed === 'station') { const n = A._node(c, g, 'amb_station', { vol: 0.5 }, true); n.s.start(0); }
    if (o.bed === 'ride') { for (const [k, v, rt] of [['train_rumble', 0.95, 1.3], ['tunnel_wind', 0.5, 1], ['amb_station', 0.08, 1]]) { const n = A._node(c, g, k, { vol: v, rate: rt }, true); n.s.start(0); } }
    const b = await c.startRendering(), L = b.getChannelData(0), R = b.getChannelData(1);
    let pk = 0, s2 = 0; for (let i = 0; i < L.length; i++) { const v = 0.5 * (L[i] + R[i]); s2 += v * v; pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); }
    const pcm = new Int16Array(L.length * 2); for (let i = 0; i < L.length; i++) { pcm[2 * i] = clamp(L[i], -1, 1) * 32767; pcm[2 * i + 1] = clamp(R[i], -1, 1) * 32767; }
    let bin = ''; const u8 = new Uint8Array(pcm.buffer); for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return { rms: Math.sqrt(s2 / L.length), peak: pk, sr, pcm: o.pcm ? btoa(bin) : undefined, start: 0.3, dur: this._lastSample && this._lastSample.dur, beepsAt: this._lastSample && this._lastSample.beepsAt };
  }
}

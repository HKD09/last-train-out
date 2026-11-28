// The run along Aqua Line 3, south to north, as data: which stations the game stops at, how each one looks
// (from the reference photos), and how far gone it is (power, broken glass, mess). Tune the line here.
import { LINE3, MAROL_NAKA, themeWith } from './theme.js';

export const AQUA_LINE = { name: 'Aqua Line', letter: '3', color: 0x19a9b5 };

// Stops in order (index into LINE3) with each station's look. Anything not given comes from MAROL_NAKA.
// floor stone: cool grey or warm beige; bands: along the doors (u from the glass) and across at the columns;
// slats: silver, white, black or gold; columns: rect or round, clad in flamed granite, veined stone or mosaic.
const WARM_FLOOR = { base: '#b4a68f', vein: '#8f8068', light: '#cdbfa8', speck: 0.55, cloud: 0.45 };
const GREY_FLOOR = { base: '#8e8c88', vein: '#6f7071', light: '#a9a8a4', speck: 0.75, cloud: 0.32 };
const LIGHT_GREY = { base: '#a3a29e', vein: '#7c7d7e', light: '#bdbcb8', speck: 0.6, cloud: 0.35 };
const BANDS_DOOR = [[0.0, 0.08], [2.9, 3.02], [3.14, 3.26]];
const BANDS_COLS = [[-2.1, -1.95], [-1.8, -1.65], [1.65, 1.8], [1.95, 2.1]];
const SLAT = {
  silver: { color: '#c3c6c9', metal: 0.3, rough: 0.42 }, white: { color: '#e4e6e6', metal: 0.05, rough: 0.5 },
  black: { color: '#2a2c2f', metal: 0.4, rough: 0.4 }, gold: { color: '#b8995e', metal: 0.45, rough: 0.45 },
};
export const STOPS = [
  { i: 0, look: { floor: { stone: WARM_FLOOR }, slat: 'gold', column: { cladding: 'veined', stone: { dark: '#a08c74', mid: '#d2c2aa', light: '#e9dfcf', flow: 0.8, bands: 2, marble: true } }, light: '#fff6ea' } },  // Cuffe Parade: beige marble, gold slats
  { i: 4, look: { floor: { stone: GREY_FLOOR, alongBands: BANDS_DOOR }, slat: 'black', column: { cladding: 'flamed', stone: { dark: '#4c4c4d', mid: '#9a9a97', light: '#e0dfdb' } } } },                       // CSMT
  { i: 9, look: { floor: { stone: LIGHT_GREY, alongBands: BANDS_DOOR }, slat: 'gold', column: { cladding: 'veined', stone: { dark: '#7f8285', mid: '#d6d6d3', light: '#f1f0ec', flow: 1.1, bands: 1, marble: true } } } },  // Mahalaxmi: white-grey marble
  { i: 12, look: { floor: { stone: GREY_FLOOR, alongBands: BANDS_DOOR }, slat: 'silver', column: { cladding: 'veined', stone: { dark: '#a08575', mid: '#cbb5a6', light: '#e6dad0', flow: 1.0, bands: 4 } } } }, // Worli: pink-beige granite
  { i: 14, look: { floor: { stone: GREY_FLOOR, alongBands: BANDS_DOOR, acrossBands: BANDS_COLS }, slat: 'silver', column: { cladding: 'flamed' } } },                                                       // Dadar
  { i: 17, look: { floor: { stone: LIGHT_GREY }, slat: 'white', column: { shape: 'round', size: [1.3, 1.3], cladding: 'mosaic', stone: { a: '#1c1d1f', b: '#6b6d70', c: '#d8d8d6', d: '#3a3b3e', grout: '#8a8a86' } } } }, // BKC: black-and-white mosaic
  { i: 20, look: { floor: { stone: LIGHT_GREY }, slat: 'white', column: { shape: 'round', size: [1.3, 1.3], cladding: 'mosaic', stone: { a: '#19a9b5', b: '#3dbcc4', c: '#13909b', d: '#1d4e7e', grout: '#a7b7b8', pattern: true } } } }, // Airport T1: teal mosaic, line pattern
  { i: 23, look: {} },                                                                                                                                                                                     // Marol Naka: the look test
  { i: 25, look: { floor: { stone: LIGHT_GREY, acrossBands: BANDS_COLS, alongBands: [[0.0, 0.08], [2.9, 3.1]] }, slat: 'silver', column: { cladding: 'veined', stone: { dark: '#4a4c4f', mid: '#a9abac', light: '#eeeeec', flow: 2.4, bands: 3 } } } }, // SEEPZ: swirling grey-white stone
  { i: 26, look: { floor: { stone: WARM_FLOOR, alongBands: BANDS_DOOR }, slat: 'gold', column: { cladding: 'mosaic', stone: { a: '#c9b394', b: '#b39b7a', c: '#e0d2bb', d: '#8a7458', grout: '#b0a48e' } } }, light: '#fff3e2' }, // Aarey JVLR (box for now)
];

// Decay by stop number (1-based); the last row holds for every stop after it.
//   dead / flicker / dim: share of strip sections out, stuttering, weak; emergency: strips off, emergency fittings on
//   broken: fixed panes already broken; stuck: doorways jammed open (a way up from the track); smears: share of
//   panes smeared; mess 0..1: blood, dropped belongings, torn posters, overturned benches, fallen slats;
//   haze 0..1: smoke in the air glowing round the lit strips; water 0..1: share of the platform's length under standing water
//   pa: the public-address system (src/aqua/announce.js), each 0..1 unless noted; the train's own speakers get 0.7 of
//     the row of the stop they are at or heading to. drop: short dropouts; stick: a syllable that sticks and repeats;
//     sag: pitch sagging as the power fails (fraction, 0.1 = about a semitone and a half); skip: one language missing;
//     crackle: bursts of static; hum: mains hum under the voice; band: the speaker narrowing to a telephone band;
//     weak: the level falling; detune: the chime out of tune; lines: the story lines this stop may use
//     (emergency, nearest_exit, last_train on the platform; station_closed on arrival; will_not_stop on the ride in).
//     The first three stops are left perfect so the voices can be judged.
export const DECAY = [
  { dead: 0.0, flicker: 0.0, dim: 0.0, broken: 0, stuck: 0, smears: 0.0, mess: 0.0 },
  { dead: 0.02, flicker: 0.03, dim: 0.03, broken: 0, stuck: 0, smears: 0.08, mess: 0.12 },
  { dead: 0.06, flicker: 0.08, dim: 0.06, broken: 1, stuck: 0, smears: 0.15, mess: 0.25 },
  { dead: 0.12, flicker: 0.14, dim: 0.1, broken: 2, stuck: 1, smears: 0.25, mess: 0.38, pa: { drop: 0.15, crackle: 0.12 } },
  { dead: 0.32, flicker: 0.18, dim: 0.15, broken: 3, stuck: 1, smears: 0.35, mess: 0.5, pa: { drop: 0.3, crackle: 0.25, sag: 0.03, detune: 0.15, hum: 0.15 } },
  { dead: 0.45, flicker: 0.18, dim: 0.15, broken: 4, stuck: 2, smears: 0.45, mess: 0.62, haze: 0.8, pa: { drop: 0.45, stick: 0.3, sag: 0.05, skip: 0.15, crackle: 0.4, hum: 0.25, band: 0.15, detune: 0.3, lines: ['nearest_exit'] } },
  { dead: 0.58, flicker: 0.16, dim: 0.12, broken: 5, stuck: 2, smears: 0.55, mess: 0.72, pa: { drop: 0.55, stick: 0.4, sag: 0.07, skip: 0.25, crackle: 0.5, hum: 0.35, band: 0.25, weak: 0.1, detune: 0.45, lines: ['nearest_exit'] } },
  { emergency: true, broken: 6, stuck: 3, smears: 0.65, mess: 0.82, pa: { drop: 0.75, stick: 0.5, sag: 0.09, skip: 0.35, crackle: 0.7, hum: 0.55, band: 0.55, weak: 0.3, detune: 0.7, lines: ['emergency', 'last_train', 'station_closed', 'will_not_stop'] } },
  { emergency: true, broken: 7, stuck: 3, smears: 0.75, mess: 0.92, water: 0.45, pa: { drop: 0.85, stick: 0.55, sag: 0.11, skip: 0.4, crackle: 0.8, hum: 0.65, band: 0.65, weak: 0.4, detune: 0.8, lines: ['emergency', 'nearest_exit', 'station_closed'] } },
  { emergency: true, broken: 8, stuck: 4, smears: 0.85, mess: 1.0, pa: { drop: 0.9, stick: 0.6, sag: 0.13, skip: 0.45, crackle: 0.9, hum: 0.75, band: 0.75, weak: 0.5, detune: 0.9, lines: ['emergency', 'nearest_exit', 'last_train', 'station_closed'] } },
];
export const decayAt = (index) => DECAY[Math.min(DECAY.length, Math.max(1, index)) - 1];

// how the hall is exposed and fogged for its power state
export const LOOK = {
  full: { exposure: 1.4, fog: [0x0b0d10, 0.004], hemi: 0.02 },
  flicker: { exposure: 1.4, fog: [0x0b0d10, 0.006], hemi: 0.02 },
  half: { exposure: 0.85, fog: [0x08090b, 0.01], hemi: 0.015 },
  emergency: { exposure: 2.0, fog: [0x060606, 0.016], hemi: 0.012 },
};

export function stopAt(index) { return STOPS[(Math.max(1, index) - 1) % STOPS.length]; }

export function themeFor(index) {
  const st = stopAt(index), L = st.look, [mr, en] = LINE3[st.i];
  const over = {
    key: en.toLowerCase().replace(/\s+/g, '-'), name: { mr, en }, lineIndex: st.i, seed: 101 + st.i * 37,
    platform: { length: 80 },
    floor: { ...(L.floor || {}) },
    column: { ...(L.column || {}) },
    ceiling: { slat: { ...(SLAT[L.slat || 'silver']) } },
  };
  if (L.floor && !L.floor.alongBands) over.floor.alongBands = [[0.0, 0.08]];
  if (L.floor && !L.floor.acrossBands) over.floor.acrossBands = [];
  if (L.light) over.light = { color: L.light };
  const t = themeWith(MAROL_NAKA, over);
  if (L.column && L.column.stone) t.column.stone = { ...L.column.stone };
  if (L.floor && L.floor.stone) t.floor.stone = { ...L.floor.stone };
  t.decay = decayAt(index);
  return t;
}

// everything the game's flow needs about stop `index` (1-based): names, line, colours, the theme
export function aquaStationConfig(index) {
  const st = stopAt(index), nx = stopAt(index + 1), theme = themeFor(index), d = theme.decay;
  const power = d.emergency ? 'emergency' : d.dead > 0.25 ? 'half' : (d.dead || d.flicker) ? 'flicker' : 'full', look = LOOK[power];
  const hex = (h) => parseInt(String(h).replace('#', ''), 16);
  return {
    id: 'aqua', index, seed: theme.seed, theme, power, look,
    name: LINE3[st.i][1], nameMr: LINE3[st.i][0], nextName: LINE3[nx.i][1], nextNameMr: LINE3[nx.i][0], nextIndex: nx.i,
    line: AQUA_LINE, decay: d.mess, platformNo: theme.sides.left.n,
    fog: d.haze ? [0x34363a, 0.004 + 0.03 * d.haze] : look.fog, hemi: [0x8a96a6, 0x2a2826, look.hemi], lightColor: hex(theme.light.color), lightI: 0,
    tile: hex(theme.column.stone.mid || theme.column.stone.b || '#9a9a96'), floor: hex(theme.floor.stone.base), ceil: hex(theme.ceiling.slat.color),
  };
}

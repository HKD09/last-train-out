// Station themes for the Aqua Line kit. A theme says how a station looks (stone, bands, cladding, ceiling,
// lighting, names); the builders take a theme and a length and lay the station out from it.
// All lengths in metres. Platform frame: x across (door lines at ±width/2), y up (floor at 0), z along.

// The line, south to north, Marathi above English. Index 0 is the southern end.
// The third entry names the station's recorded announcements (assets/audio/announce/<lang>/next_<id>.m4a and name_<id>.m4a).
export const LINE3 = [
  ['कफ परेड', 'Cuffe Parade', 'cuffe_parade'], ['विधान भवन', 'Vidhan Bhavan', 'vidhan_bhavan'], ['चर्चगेट', 'Churchgate', 'churchgate'], ['हुतात्मा चौक', 'Hutatma Chowk', 'hutatma_chowk'],
  ['सीएसएमटी', 'CSMT', 'csmt'], ['काळबादेवी', 'Kalbadevi', 'kalbadevi'], ['गिरगाव', 'Girgaon', 'girgaon'], ['ग्रँट रोड', 'Grant Road', 'grant_road'],
  ['मुंबई सेंट्रल', 'Mumbai Central', 'jagannath_shankar_sheth'], ['महालक्ष्मी', 'Mahalaxmi', 'mahalaxmi'], ['सायन्स सेंटर', 'Science Centre', 'science_centre'], ['आचार्य अत्रे चौक', 'Acharya Atre Chowk', 'acharya_atre_chowk'],
  ['वरळी', 'Worli', 'worli'], ['सिद्धिविनायक', 'Siddhivinayak', 'siddhivinayak'], ['दादर', 'Dadar', 'dadar'], ['शीतलादेवी', 'Shitaladevi', 'shitaladevi'], ['धारावी', 'Dharavi', 'dharavi'],
  ['बीकेसी', 'BKC', 'bkc'], ['वांद्रे कॉलनी', 'Bandra Colony', 'bandra_colony'], ['सांताक्रूझ', 'Santacruz', 'santacruz'], ['विमानतळ टी१', 'Airport T1', 'airport_t1'],
  ['सहार रोड', 'Sahar Road', 'sahar_road'], ['विमानतळ टी२', 'Airport T2', 'airport_t2'], ['मरोळ नाका', 'Marol Naka', 'marol_naka'], ['एमआयडीसी अंधेरी', 'MIDC Andheri', 'midc_andheri'],
  ['सीप्झ', 'SEEPZ', 'seepz'], ['आरे जेव्हीएलआर', 'Aarey JVLR', 'aarey_jvlr'],
];

export const PALETTE = {
  aqua: '#19a9b5', exit: '#1f8f4d', magenta: '#c2338a', signBlack: '#1f2326', signCharcoal: '#2f3237',
  steel: '#c1c5c7', red: '#b3161b', amber: '#ffb020', ledGreen: '#3cff5a', white: '#f4f6f6',
};

// Marol Naka look, used as the box-station island platform of the look test.
export const MAROL_NAKA = {
  key: 'marol-naka',
  name: { mr: 'मरोळ नाका', en: 'Marol Naka' }, lineIndex: 23,
  operator: { short: 'MBR' },
  // right-hand side (x > 0) is platform 1, trains to Cuffe Parade; left (x < 0) platform 2, trains to Aarey JVLR
  sides: { right: { n: 1, to: 0 }, left: { n: 2, to: 26 } },
  seed: 23,
  platform: { width: 12, ceiling: 3.2 },
  floor: {
    slab: [0.6, 1.2],                 // field slab size (across, along); Marol Naka's are long slabs laid along the platform
    stone: { base: '#959390', vein: '#737475', light: '#adaca8', speck: 0.75, cloud: 0.32 }, // mid-grey speckled, faint cloud
    dark: { base: '#141516', light: '#3d3e40' }, // near-black polished granite (threshold strip, column borders, mats)
    roughness: 0.075, darkRoughness: 0.05,
    // bands measured from the door line (u = distance from the glass), and groups across the floor at each column.
    // Marol Naka has only a thin dark threshold; Sahar Road-type stations set e.g. alongBands [[0,0.1],[2.9,3.02],[3.14,3.26]]
    // and acrossBands [[-2.1,-1.95],[-1.8,-1.65],[1.65,1.8],[1.95,2.1]].
    alongBands: [[0.0, 0.08]],
    acrossBands: [],
    columnBorder: 0.15,
    tactile: { from: 1.08, width: 0.3, bars: 4, studPatch: [0.95, 1.55, 0.72] }, // guide bars; stud patch u from..to, half length
    // in front of each doorway: two black mats running back from the glass, yellow footprints between them (alighting),
    // green footprints beside them (waiting), as at Kalbadevi
    doorway: { mats: [0.08, 0.98], matZ: [0.3, 0.74], footprints: true },
  },
  psd: {
    bay: 5.6, doorOffset: 2.8,        // doorway centres at z = doorOffset + k*bay
    opening: 1.4, leafH: 1.95, unitH: 2.2, headH: 2.3, kick: 0.0, // Marol's fixed panels run glass almost to the floor
    fasciaTop: 3.05, glassAlpha: 0.66,
    posters: 0.42,                    // share of plain fixed panels carrying an advertising poster
  },
  column: { size: [1.3, 2.0], disc: 0.62, pitch: 11, offset: 0, slab: [1.0, 0.75], base: 0.15, stone: { dark: '#5c5c5c', mid: '#a4a4a1', light: '#e6e5e1' } },
  // the stair and escalator core on the centre line (z relative to the platform centre)
  core: { z: -11, length: 11, width: 4.6 },
  furniture: { benches: [{ z: 0, side: -1 }, { z: 11, side: 1 }, { z: 22, side: -1 }], hoseReel: { z: 11, face: -1 }, fire: { z: 0, face: 1 }, mapStand: { z: 5.2, x: 2.3 }, barrier: { side: 1, z: 25 } },
  ceiling: {
    slat: { color: '#dcdfe1', dir: 'across', pitch: 0.15, width: 0.085, depth: 0.12, metal: 0.2, rough: 0.45 },
    voidY: 4.4,
    // Marol Naka's strips run across the hall between the slats; 'along' gives rows down the hall instead (SEEPZ, Sahar Road)
    // short strips (about 2.1 m), staggered: lane A on one half of the hall, lane B on the other, swapping strip by strip
    strips: { dir: 'across', pitch: 2.4, span: [0.35, 4.9], lanes: [[0.45, 2.55], [2.75, 4.85]], width: 0.05, rows: [-3.2, 3.2] },
    cove: true,                         // continuous strip along the top of the door fascia
  },
  // radiance: what lights the hall (analytic term); emit: how bright the strip itself shows, directly and in reflections.
  // A camera exposed for the floor clips the strips either way; the lower emit keeps their reflection in the floor at the few
  // percent polished stone reflects at a steep angle, instead of a clipped white bar.
  light: { radiance: 34, cove: 24, emit: 12, coveEmit: 9, color: '#fbf9f4' },
};

export function themeWith(base, over = {}) { // shallow-deep merge for variants
  const out = structuredClone(base);
  const merge = (a, b) => { for (const k of Object.keys(b)) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]); else a[k] = b[k]; } };
  merge(out, over); return out;
}

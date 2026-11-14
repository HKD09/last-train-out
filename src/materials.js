// Materials for a station, built from its theme. Textures come from the shared cache.
import * as THREE from 'three';
import * as T from './textures.js';

export function std(set, o = {}, ts = [1, 1]) {
  const m = new THREE.MeshStandardMaterial({ map: set.map, normalMap: set.normalMap || null, roughnessMap: set.roughnessMap || null, roughness: 1, metalness: 0, ...o });
  m.userData.ts = ts; return m;
}
export function flat(color, o = {}) { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, ...o }); m.userData.ts = [1, 1]; return m; }
export function emissive(color, intensity = 1) { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), toneMapped: true }); m.userData.ts = [1, 1]; return m; }

function wallSet(lib, kind, th, seed, variant = '') {
  const key = `wall:${kind}:${th.tile}:${th.grout}:${th.decay}:${variant}`;
  switch (kind) {
    case 'subway': return [lib.get(key, () => lib.fromL3(T.drawTiles({ cols: 8, rows: 16, color: th.tile, grout: th.grout, dirt: 0.25 + th.decay * 0.4, chips: 0.03 + th.decay * 0.08, seed }), { nStrength: 2.2 })), [1.2, 1.2]];
    case 'square': return [lib.get(key, () => lib.fromL3(T.drawTiles({ cols: 8, rows: 8, bond: 'stack', color: th.tile, grout: th.grout, dirt: 0.25 + th.decay * 0.4, chips: 0.03 + th.decay * 0.06, seed }), { nStrength: 2.2 })), [1.2, 1.2]];
    case 'bigtile': return [lib.get(key, () => lib.fromL3(T.drawTiles({ cols: 4, rows: 4, bond: 'stack', color: th.tile, grout: th.grout, dirt: 0.2 + th.decay * 0.4, chips: 0.02, vary: 0.04, seed }), { nStrength: 1.8 })), [1.2, 1.2]];
    case 'concrete': return [lib.get(key, () => lib.fromL3(T.drawConcrete({ size: 1024, color: th.tile, boards: 8, holes: true, stain: 0.35 + th.decay * 0.3, seed }), { nStrength: 2.5 })), [2.4, 2.4]];
    case 'brick': return [lib.get(key, () => lib.fromL3(T.drawBrick({ color: th.tile, mortar: th.grout, sooty: 0.35 + th.decay * 0.3, seed }), { nStrength: 3 })), [0.92, 0.9]];
    case 'glazedbrick': return [lib.get(key, () => lib.fromL3(T.drawBrick({ color: th.tile, mortar: th.grout, sooty: 0.25 + th.decay * 0.3, glazed: true, seed }), { nStrength: 2.5 })), [0.92, 0.9]];
    case 'enamel': return [lib.get(key, () => lib.fromL3(T.drawPanels({ size: 1024, n: 2, color: th.tile, perforated: false, rough: 70, inset: 8, stain: 0.2 + th.decay * 0.3, seed }), { nStrength: 2 })), [2.4, 2.4]];
  }
  throw new Error('wall kind ' + kind);
}
function floorSet(lib, kind, th, seed) {
  const key = `floor:${kind}:${th.floor}:${th.decay}`;
  switch (kind) {
    case 'slab': return [lib.get(key, () => lib.fromL3(T.drawSlabs({ n: 2, color: th.floor, rough: 105, wear: 0.35 + th.decay * 0.3, seed }), { nStrength: 1.6 })), [1.2, 1.2]];
    case 'terrazzo': return [lib.get(key, () => lib.fromL3(T.drawSlabs({ n: 1, color: th.floor, chipsBig: true, rough: 70, speckCols: [0x2a2a2a, 0xd8d2c4, 0x8a5a4a, 0x52606a], wear: 0.3 + th.decay * 0.3, seed }), { nStrength: 1 })), [1.6, 1.6]];
    case 'concrete': return [lib.get(key, () => lib.fromL3(T.drawConcrete({ size: 1024, color: th.floor, stain: 0.45 + th.decay * 0.3, pores: 2, seed }), { nStrength: 2 })), [2.5, 2.5]];
    case 'quarry': return [lib.get(key, () => lib.fromL3(T.drawTiles({ cols: 6, rows: 6, bond: 'stack', color: th.floor, grout: 0x2c2824, gloss: 110, vary: 0.12, dirt: 0.4 + th.decay * 0.3, chips: 0.08, seed }), { nStrength: 2 })), [1.2, 1.2]];
    case 'granite': return [lib.get(key, () => lib.fromL3(T.drawSlabs({ n: 2, color: th.floor, rough: 60, speck: 1.6, speckCols: [0x101010, 0x8c8c8c, 0x4a4a4a], wear: 0.25 + th.decay * 0.3, seed }), { nStrength: 1.2 })), [1.8, 1.8]];
  }
  throw new Error('floor kind ' + kind);
}
function ceilSet(lib, kind, th, seed) {
  const key = `ceil:${kind}:${th.ceil}:${th.decay}`;
  switch (kind) {
    case 'plaster': return [lib.get(key, () => lib.fromL3(T.drawConcrete({ color: th.ceil, stain: 0.3 + th.decay * 0.35, pores: 0.3, seed }), { nStrength: 1.2 })), [3, 3]];
    case 'coffer': return [lib.get(key, () => lib.fromL3(T.drawCoffer({ color: th.ceil, seed }), { nStrength: 6 })), [1.6, 1.6]];
    case 'panel': return [lib.get(key, () => lib.fromL3(T.drawPanels({ color: th.ceil, stain: 0.3 + th.decay * 0.4, seed }), { nStrength: 2 })), [1.2, 1.2]];
    case 'brick': return [lib.get(key, () => lib.fromL3(T.drawBrick({ color: th.ceil, mortar: 0x3a3632, sooty: 0.5 + th.decay * 0.3, seed }), { nStrength: 3 })), [0.92, 0.9]];
    case 'tile': return [lib.get(key, () => lib.fromL3(T.drawTiles({ cols: 8, rows: 16, color: th.ceil, grout: th.grout, dirt: 0.3 + th.decay * 0.4, seed }), { nStrength: 2.2 })), [1.2, 1.2]];
    case 'dark': return [lib.get(key, () => lib.fromL3(T.drawMetal({ color: th.ceil, brushed: false, paint: true, rough: 200, panel: 2, seed }), { nStrength: 1.5 })), [2.4, 2.4]];
  }
  throw new Error('ceil kind ' + kind);
}

// Materials shared by every station and the tunnel (kept for the whole session).
export function makeCommonMats(lib) {
  const P = true; const C = {};
  const s = (key, fn, o) => lib.get(key, () => lib.fromL3(fn(), o), P);
  C.ballast = std(s('c:ballast', () => T.drawBallast({}), { nStrength: 4 }), {}, [1.4, 1.4]);
  C.concrete = std(s('c:concrete', () => T.drawConcrete({ color: 0x77736c, stain: 0.5 }), { nStrength: 2 }), {}, [2, 2]);
  C.concreteDark = std(s('c:concreteDark', () => T.drawConcrete({ color: 0x3c3a37, stain: 0.6, pores: 2 }), { nStrength: 2.5 }), {}, [2, 2]);
  C.backing = std(s('c:backing', () => T.drawConcrete({ color: 0x2e2b28, stain: 0.7, pores: 4, seed: 77 }), { nStrength: 4 }), {}, [1.5, 1.5]);
  C.tunnelWall = std(s('c:tunnelWall', () => T.drawConcrete({ size: 1024, color: 0x4a4743, boards: 10, stain: 0.65, vertical: false, seed: 31 }), { nStrength: 2.5 }), {}, [3, 3]);
  C.rail = std(s('c:rail', () => T.drawMetal({ color: 0x5a4c42, brushed: true, rust: 1.2, rough: 150 }), { nStrength: 1 }), { metalness: 0.6 }, [1, 1]);
  C.railTop = flat(0xb8bcc0, { metalness: 1, roughness: 0.25 });
  C.sleeper = std(s('c:sleeper', () => T.drawConcrete({ color: 0x5c5850, stain: 0.6, pores: 1.5, seed: 12 }), { nStrength: 2 }), {}, [1, 1]);
  C.woodDark = std(s('c:woodDark', () => T.drawWood({ color: 0x3a2a1c, worn: 0.6 }), { nStrength: 2 }), {}, [1, 1]);
  C.wood = std(s('c:wood', () => T.drawWood({ color: 0x7a5630, worn: 0.35 }), { nStrength: 2 }), {}, [1, 0.5]);
  C.steel = std(s('c:steel', () => T.drawMetal({ color: 0x9da1a5, rough: 90 }), { nStrength: 0.8 }), { metalness: 0.9 }, [1, 1]);
  C.galv = std(s('c:galv', () => T.drawMetal({ color: 0x80848a, brushed: false, rough: 130, rust: 0.3 }), { nStrength: 0.8 }), { metalness: 0.7 }, [1, 1]);
  C.darkMetal = std(s('c:darkMetal', () => T.drawMetal({ color: 0x25272a, brushed: false, paint: true, rough: 140, rust: 0.4 }), { nStrength: 0.8 }), { metalness: 0.5 }, [1, 1]);
  C.rustMetal = std(s('c:rustMetal', () => T.drawMetal({ color: 0x4a443e, brushed: false, rough: 170, rust: 2.2, seed: 9 }), { nStrength: 1 }), { metalness: 0.4 }, [1, 1]);
  C.rubber = flat(0x121212, { roughness: 0.85 });
  C.black = flat(0x050505, { roughness: 1 });
  C.white = flat(0xd8d6ce, { roughness: 0.6 });
  C.yellow = flat(0xd9a514, { roughness: 0.6 });
  C.red = flat(0xa51616, { roughness: 0.45 });
  C.cable = flat(0x15171a, { roughness: 0.6 });
  C.glassDark = new THREE.MeshStandardMaterial({ color: 0x0b1014, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.55 }); C.glassDark.userData.ts = [1, 1];
  C.tactile = std(s('c:tactile', () => T.drawTactile({}), { nStrength: 5 }), {}, [0.2, 0.2]);
  C.edge = std(s('c:edge', () => T.drawConcrete({ color: 0xa9a59a, stain: 0.35, pores: 0.6, seed: 41 }), { nStrength: 1.5 }), { roughness: 0.8 }, [1.5, 1.5]);
  return C;
}

export async function makeStationMats(lib, th, C, tick = async () => {}) {
  const M = Object.create(C); const own = [];
  const mk = (pair, o = {}) => { const m = std(pair[0], o, pair[1]); own.push(m); return m; };
  const vc = { vertexColors: true };
  M.wall = mk(wallSet(lib, th.wall, th, th.seed), vc);
  await tick();
  M.wallLower = mk(wallSet(lib, th.wallLower || th.wall, { ...th, tile: th.tileLower || th.tile }, th.seed + 1, 'L'), vc);
  M.wallPlain = mk(wallSet(lib, th.wall, th, th.seed)); // same look, for static (non-destructible) pieces
  await tick();
  M.band = (() => { const set = lib.get(`band:${th.accent}`, () => lib.fromL3(T.drawMosaic({ colors: [th.accent, shadeHex(th.accent, 1.15), shadeHex(th.accent, 0.8)], seed: th.seed }), { nStrength: 2 })); const m = std(set, vc, [0.6, 0.6]); own.push(m); return m; })();
  M.bandPlain = (() => { const m = std(lib.get(`band:${th.accent}`, () => null), {}, [0.6, 0.6]); own.push(m); return m; })();
  await tick();
  M.floor = mk(floorSet(lib, th.floor_, th, th.seed + 2), vc);
  M.floorPlain = mk(floorSet(lib, th.floor_, th, th.seed + 2));
  await tick();
  M.ceil = mk(ceilSet(lib, th.ceil_, th, th.seed + 3), vc);
  M.ceilPlain = mk(ceilSet(lib, th.ceil_, th, th.seed + 3));
  M.accent = flat(th.accent, { roughness: 0.5 }); own.push(M.accent);
  M.trim = flat(th.trim ?? 0x2a2c2e, { roughness: 0.55, metalness: 0.3 }); own.push(M.trim);
  await tick();
  M.colPaint = (() => { const set = lib.get(`colpaint:${th.column ?? 0x2f5a46}`, () => lib.fromL3(T.drawMetal({ color: th.column ?? 0x2f5a46, brushed: false, paint: true, rough: 110, rust: 0.6 + th.decay, rivets: 6, seed: th.seed }), { nStrength: 2 })); const m = std(set, { metalness: 0.3 }, [0.6, 0.6]); own.push(m); return m; })();
  M.own = own;
  M.dispose = () => { for (const m of own) m.dispose(); };
  return M;
}
export function shadeHex(hex, k) { const r = Math.min(255, ((hex >> 16) & 255) * k) | 0, g = Math.min(255, ((hex >> 8) & 255) * k) | 0, b = Math.min(255, (hex & 255) * k) | 0; return (r << 16) | (g << 8) | b; }

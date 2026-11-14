// Station generator. Five architectural families share one coordinate system:
// track along Z, platform at x in [0, PW], y = 0 at platform level, station spans z in [-HL, HL].
import * as THREE from 'three';
import { Builder, PanelSurface } from './builder.js';
import { makeStationMats, flat, emissive, shadeHex } from './materials.js';
import { noise } from './textures.js';
import { RNG, clamp, smoothstep, hash2 } from './util.js';
import { glowTex, gradTex } from './signs.js';
import { decorate } from './props.js';

import { HL, TX, PIT_Y, PIT_X0, TX2, TUN_TOP, CH, CW, span } from './consts.js';
export { HL, TX, PIT_Y, PIT_X0, TX2, TUN_TOP, CH, CW };

const NAMES = ['Kestrel Road', 'Old Foundry', 'Harbour Gate', 'Alder Park', 'Mercer Street', 'Lantern Quay', 'Saint Brannoc', 'Tannery Row', 'Copperfield', 'Ninth & Vine', 'Wexley Cross', 'Marrow Lane', 'Coldwater', 'Halewood', 'Quarry Hill', 'Ember Square', 'Northgate', 'Signal Hill', 'Varnish Street', 'Pilgrim Wharf', 'Glasshouse', 'Tollgate', 'Saltmarsh', 'Underhill'];
export const LINES = [
  { color: 0xc8102e, letter: 'A', name: 'Crimson line' }, { color: 0x0a5eb0, letter: 'C', name: 'Harbour line' }, { color: 0x1a8f4a, letter: 'E', name: 'Park line' },
  { color: 0xe38b1b, letter: 'M', name: 'Market line' }, { color: 0x7a3b9e, letter: '7', name: 'Cross-town' }, { color: 0xd8b500, letter: '4', name: 'Circle line' },
];

const ARCH = {
  tiled: {
    ceilType: 'flat', sub: 'beams', H: 4.0, PW: 10, tracks: 1, wall: 'subway', floor_: 'slab', ceil_: 'plaster', columns: 'tiled', lights: 'tube', sign: 'mosaic',
    pal: [{ tile: 0xe9e6da, grout: 0x56524a, floor: 0x6f6c66, ceil: 0xb9b5a8, accent: 0x1c3f7a }, { tile: 0xdfe6e0, grout: 0x4a4f4a, floor: 0x65625c, ceil: 0xaeb2a8, accent: 0x1d6b4a }, { tile: 0xe8dcc6, grout: 0x5a4f40, floor: 0x6a6258, ceil: 0xb5aa98, accent: 0x7a2424 }],
    lightColor: 0xdff0e6, lightI: 62, fog: [0x0e1618, 0.017], hemi: [0x7f9ea6, 0x2a2622, 0.21],
  },
  vault: {
    ceilType: 'vault', H: 1.6, PW: 9, tracks: 1, wall: 'square', floor_: 'terrazzo', ceil_: 'tile', columns: 'none', lights: 'globe', sign: 'bar',
    pal: [{ tile: 0xe6dfc8, tileLower: 0x23402f, grout: 0x4e4a40, floor: 0x7a756a, ceil: 0xe2dcc6, accent: 0x23402f }, { tile: 0xdfe3e6, tileLower: 0x1e2f52, grout: 0x4a4c50, floor: 0x70727a, ceil: 0xdadfe2, accent: 0x1e2f52 }, { tile: 0xe6d9c8, tileLower: 0x5a1d1d, grout: 0x4e463e, floor: 0x7a6e62, ceil: 0xe0d4c2, accent: 0x5a1d1d }],
    lightColor: 0xffd29a, lightI: 80, fog: [0x17120b, 0.015], hemi: [0x6f7f9a, 0x2c241c, 0.21],
  },
  brick: {
    ceilType: 'jack', H: 3.6, PW: 10, tracks: 1, wall: 'brick', wallLower: 'glazedbrick', floor_: 'concrete', ceil_: 'brick', columns: 'iron', lights: 'sodium', sign: 'enamel',
    pal: [{ tile: 0x7a4634, tileLower: 0x2f4a3a, grout: 0x4a4640, floor: 0x5b5852, ceil: 0x6a4030, accent: 0x2f4a3a, column: 0x2f4a3a }, { tile: 0x6e5a4a, tileLower: 0x6a1c1c, grout: 0x46423c, floor: 0x55524e, ceil: 0x5e4a3c, accent: 0x6a1c1c, column: 0x5a1c1c }, { tile: 0x80503a, tileLower: 0x22364e, grout: 0x4a4640, floor: 0x5e5a54, ceil: 0x70442f, accent: 0x22364e, column: 0x22364e }],
    lightColor: 0xffa858, lightI: 92, fog: [0x170f08, 0.02], hemi: [0x5a6a86, 0x241a12, 0.21],
  },
  brutal: {
    ceilType: 'flat', sub: 'coffer', H: 6.0, PW: 11.2, tracks: 2, wall: 'concrete', floor_: 'quarry', ceil_: 'coffer', columns: 'round', lights: 'pendant', sign: 'black',
    pal: [{ tile: 0x8a8680, grout: 0x3a3836, floor: 0x6a3d2e, ceil: 0x8f8b82, accent: 0xc8501e }, { tile: 0x80848a, grout: 0x36383a, floor: 0x3e4a4e, ceil: 0x858a8e, accent: 0xd0a020 }, { tile: 0x8e867a, grout: 0x3a3632, floor: 0x54402e, ceil: 0x928a7e, accent: 0x2a7a8a }],
    lightColor: 0xfff0d2, lightI: 120, fog: [0x111110, 0.013], hemi: [0x8090a8, 0x242220, 0.21],
  },
  modern: {
    ceilType: 'flat', sub: 'slats', H: 4.8, PW: 11.6, tracks: 2, wall: 'enamel', floor_: 'granite', ceil_: 'dark', columns: 'clad', lights: 'strip', sign: 'panel',
    pal: [{ tile: 0xd9dcde, grout: 0x2a2c2e, floor: 0x4a4c50, ceil: 0x1a1c1f, accent: 0x0a84c8 }, { tile: 0xe2ddd2, grout: 0x2e2c2a, floor: 0x54504a, ceil: 0x1e1c1a, accent: 0xd0541a }, { tile: 0xd2dad6, grout: 0x2a2e2c, floor: 0x464a48, ceil: 0x181c1a, accent: 0x1a9a6a }],
    lightColor: 0xdbe8ff, lightI: 100, fog: [0x0b0f15, 0.013], hemi: [0x8a9cc0, 0x26221e, 0.21],
  },
};
const ORDER = ['tiled', 'vault', 'brick', 'brutal', 'modern'];

// Everything that defines station number `index` (1-based) of a run.
export function stationConfig(index, runSeed) {
  const rr = new RNG(runSeed * 977 + 13);
  const names = rr.shuffle(NAMES.slice()); const line = LINES[Math.floor(rr.r() * LINES.length)];
  const cycle = Math.floor((index - 1) / ORDER.length);
  const order = cycle === 0 ? ORDER : new RNG(runSeed + cycle * 31).shuffle(ORDER.slice());
  const id = order[(index - 1) % ORDER.length]; const A = ARCH[id];
  const rng = new RNG(runSeed * 131 + index * 7919);
  const pal = A.pal[(cycle + (cycle === 0 ? 0 : rng.int(0, 2))) % A.pal.length];
  const decay = clamp(0.12 + 0.11 * (index - 1), 0.12, 1);
  return {
    ...A, ...pal, id, index, seed: runSeed * 131 + index * 7919, name: names[(index - 1) % names.length], nextName: names[index % names.length],
    line, decay, platformNo: rng.int(1, 4),
  };
}

// ---- track pieces shared with the tunnel ----
export const SLEEPER_STEP = 8 / 11;
export function addTrack(B, C, z0, z1, tx) {
  const len = z1 - z0, zc = (z0 + z1) / 2;
  const n = Math.round(len / SLEEPER_STEP);
  for (let i = 0; i < n; i++) B.box(C.sleeper, 2.5, 0.16, 0.26, tx, PIT_Y + 0.02, z0 + (i + 0.5) * SLEEPER_STEP, { cast: false });
  for (const s of [-1, 1]) {
    B.box(C.rail, 0.07, 0.14, len, tx + s * 0.7175, PIT_Y + 0.15, zc, { cast: false });
    B.box(C.railTop, 0.065, 0.012, len, tx + s * 0.7175, PIT_Y + 0.226, zc, { cast: false });
    for (let i = 0; i < n; i++) B.box(C.rustMetal, 0.2, 0.03, 0.12, tx + s * 0.7175, PIT_Y + 0.105, z0 + (i + 0.5) * SLEEPER_STEP, { cast: false });
  }
  // third rail on the side away from the platform, with its cover board
  const x3 = tx - 1.22;
  B.box(C.rail, 0.07, 0.09, len, x3, PIT_Y + 0.26, zc, { cast: false });
  B.box(C.woodDark, 0.2, 0.025, len, x3 - 0.02, PIT_Y + 0.37, zc, { cast: false });
  for (let z = z0 + 1; z < z1; z += 2.9) { B.box(C.white, 0.09, 0.2, 0.09, x3, PIT_Y + 0.12, z, { cast: false }); B.box(C.darkMetal, 0.04, 0.16, 0.05, x3 - 0.1, PIT_Y + 0.3, z, { cast: false }); }
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

export async function buildStation(ctx, cfg, { spread = true } = {}) {
  const tick = spread ? nextFrame : async () => {};
  const { lib, C } = ctx;
  lib.nextEpoch();
  const M = await makeStationMats(lib, cfg, C, tick);
  await tick();
  const rng = new RNG(cfg.seed);
  const group = new THREE.Group(); group.name = 'station:' + cfg.name;
  const B = new Builder();
  const PW = cfg.PW, two = cfg.tracks === 2, xFar = two ? -10.8 : PIT_X0;
  const S = {
    cfg, group, B, M, rng, PW, xFar, two, lib, ctx,
    surfaces: [], solids: [], zones: [], corridors: [], spawns: [], breakables: [], fixtures: [], lightDefs: [], props: [], updaters: [], disposables: [], dynTex: [], plates: [], glowSpots: [], game: null,
  };
  const D = cfg.decay;
  // ---------------- corridors (exit passages; the zombies come out of these) ----------------
  const corr = [
    { mx: PW, mz: -HL * 0.42, d1: [1, 0], d2: [0, -1] }, { mx: PW, mz: HL * 0.42, d1: [1, 0], d2: [0, 1] },
    { mx: PW - 2.2, mz: HL, d1: [0, 1], d2: [1, 0] }, { mx: PW - 2.2, mz: -HL, d1: [0, -1], d2: [1, 0] },
  ];
  corr.forEach((c, i) => { c.i = i; c.L1 = 4.8; c.L2 = rng.f(4.2, 5.6); });
  S.corridors = corr;
  const inMouthBack = (z, y, m = 0.19) => y < CH + m && corr.some((c) => c.d1[0] === 1 && Math.abs(z - c.mz) < CW + m);
  const inMouthEnd = (x, y, end, m = 0.19) => y > -m && y < CH + m && corr.some((c) => c.d1[1] === end && Math.abs(x - c.mx) < CW + m);

  // large-scale grime painted into vertex colours
  // Each tile panel also gets its own shade, so repairs, stained patches and wear show up tile by tile.
  const mWall = (x, y, z, U, V, pi = 0, pj = 0) => {
    const n = noise(z * 0.031 + 0.3, y * 0.11 + x * 0.05), n2 = noise(z * 0.21, y * 0.05 + 0.7);
    let v = 0.84 + (n - 0.5) * 0.7 * (0.6 + D) + (n2 - 0.5) * 0.22;
    v *= 1 - 0.34 * Math.exp(-Math.max(0, y) * 2.4) * (0.6 + D * 0.6); // splash-back and mop dirt at the foot of the wall
    v *= 1 - 0.1 * Math.exp(-((y - 1.05) ** 2) * 9) * (0.5 + D); // the greasy band where people lean
    const h = hash2(pi * 3 + 11, pj * 17 + Math.round(x * 3)); let r = 1, g = 1, b = 1;
    if (h > 0.972) { v *= 1.13; b = 1.04; } else if (h < 0.03 + D * 0.05) { v *= 0.74; b = 0.9; g = 0.97; } else v *= 0.95 + 0.1 * hash2(pi, pj + 5);
    const seep = smoothstep(0.7, 0.86, noise(z * 0.55 + 4, 0.3 + x * 0.1)) * smoothstep(0.3, 2.2, y) * (0.25 + D * 0.9); // rusty water coming down from above
    r *= 1 - 0.12 * seep; g *= 1 - 0.24 * seep; b *= 1 - 0.38 * seep;
    return [clamp(v * r, 0.24, 1.06), clamp(v * g, 0.22, 1.05), clamp(v * b, 0.2, 1.05)];
  };
  const mFloor = (x, y, z, U, V, pi = 0, pj = 0) => {
    const n = noise(z * 0.043, x * 0.09 + 0.2), n2 = noise(z * 0.3 + 0.5, x * 0.31), n3 = noise(z * 0.9 + 3, x * 0.9 + 1);
    let v = 0.8 + (n - 0.5) * 0.7 * (0.6 + D) + (n2 - 0.5) * 0.18 + (n3 - 0.5) * 0.12;
    v += 0.11 * Math.exp(-((x - PW * (0.5 + 0.1 * Math.sin(z * 0.11))) ** 2) / 3.5); // the lane everybody walks is scuffed paler
    v -= 0.26 * Math.exp(-Math.max(0, PW - x) * 1.5) + 0.12 * Math.exp(-Math.max(0, x - 0.9) * 1.6); // dirt gathers along the wall and the edge
    for (const c of corr) if (c.d1[0] === 1) v += 0.07 * Math.exp(-(((z - c.mz) / 2.2) ** 2) - ((PW - x) / 3.2) ** 2); // and fans out pale from each exit
    const h = hash2(pi * 7 + 3, pj * 13 + 1); let r = 1, g = 1, b = 1;
    if (h > 0.965) { v *= 1.15; b = 1.03; } else if (h < 0.035 + D * 0.05) { v *= 0.7; r = 1.03; b = 0.93; } else v *= 0.94 + 0.12 * hash2(pi, pj);
    const sp = smoothstep(0.66, 0.82, noise(z * 0.07 + 9, x * 0.11 + 4)) * (0.3 + D);
    r *= 1 - 0.08 * sp; g *= 1 - 0.18 * sp; b *= 1 - 0.3 * sp; v *= 1 - 0.14 * sp;
    return [clamp(v * r, 0.22, 1.08), clamp(v * g, 0.2, 1.07), clamp(v * b, 0.18, 1.06)];
  };
  const mCeil = (x, y, z) => {
    const n = noise(z * 0.05 + 0.6, x * 0.07), w = smoothstep(0.62, 0.75, noise(z * 0.11 + 0.1, x * 0.13 + 0.4));
    const v = 0.8 + (n - 0.5) * 0.6 - w * 0.3 * (0.4 + D);
    return [clamp(v, 0.25, 1), clamp(v * (1 - w * 0.08), 0.25, 1), clamp(v * (1 - w * 0.22), 0.2, 1)];
  };
  const fine = ['subway', 'square', 'bigtile'].includes(cfg.wall), hard = cfg.wall === 'concrete' || cfg.wall === 'brick';
  const floorPanel = { slab: 0.6, terrazzo: 0.4, concrete: 0.5, quarry: 0.4, granite: 0.45 }[cfg.floor_];
  const surf = (o) => { const s = new PanelSurface({ backMat: C.backing, group, ...o }); s.tag = o.tag || 'wall'; S.surfaces.push(s); return s; };

  // ---------------- shell ----------------
  let top; // highest point of the room
  const lowerMat = M.wallLower, wallTs = M.wall.userData.ts;
  // platform floor
  surf({ shape: { type: 'plane', o: [0, 0, -HL], u: [0, 0, 1], v: [1, 0, 0], uLen: 2 * HL, vLen: PW }, mat: M.floor, macro: mFloor, panel: floorPanel, chipHp: 3, tag: 'floor' });
  const wallStack = (x, zFrom, dirZ, yBase, yTop, isBack, tall = true) => {
    // stacked dado / band / upper wall on a plane facing the platform
    const o = (y) => [x, y, zFrom], u = [0, 0, dirZ], zOf = (U) => zFrom + dirZ * U;
    const mk = (y0, y1, mat, off = 0) => { if (y1 - y0 < 0.05) return; surf({ shape: { type: 'plane', o: o(y0), u, v: [0, 1, 0], uLen: 2 * HL, vLen: y1 - y0 }, mat, macro: mWall, panel: fine ? 0.3 : 0.4, chipHp: hard ? 4 : 2, uvOff: [0, y0 / (mat.userData.ts[1])], hole: isBack ? (U, V) => inMouthBack(zOf(U), y0 + V) : null }); };
    const y1 = Math.max(yBase, 0) + 1.2;
    mk(yBase, Math.min(y1, yTop), lowerMat); if (yTop > y1) { mk(y1, Math.min(y1 + 0.4, yTop), M.band); if (tall && yTop > y1 + 0.4) mk(y1 + 0.4, yTop, M.wall); }
  };
  await tick();
  if (cfg.ceilType === 'flat') {
    const H = cfg.H; top = H; S.ceilY = () => H;
    wallStack(PW, -HL, 1, 0, H, true);
    if (two) wallStack(xFar, HL, -1, 0, H, false); else wallStack(PIT_X0, HL, -1, PIT_Y, H, false);
    surf({ shape: { type: 'plane', o: [xFar, H, -HL], u: [1, 0, 0], v: [0, 0, 1], uLen: PW - xFar, vLen: 2 * HL }, mat: M.ceil, macro: mCeil, chipHp: 2, tag: 'ceil' });
    if (cfg.sub === 'beams') {
      for (const z of span(6.4, 3.2)) B.box(C.concrete, PW - xFar, 0.45, 0.5, (PW + xFar) / 2, H - 0.225, z, { cast: false });
      B.box(C.concrete, 0.5, 0.6, 2 * HL, 0.05, H - 0.3, 0, { cast: false });
    } else if (cfg.sub === 'coffer') {
      for (let z = -HL + 1.6; z < HL; z += 3.2) B.box(C.concrete, PW - xFar, 0.7, 0.34, (PW + xFar) / 2, H - 0.35, z, { cast: false });
      for (const x of [xFar + 0.2, -7.3, -3.55, 0.1, PW * 0.52, PW - 0.2]) B.box(C.concrete, 0.44, 0.95, 2 * HL, x, H - 0.475, 0, { cast: false });
    } else if (cfg.sub === 'slats') {
      for (let x = xFar + 0.3; x < PW; x += 0.42) B.box(C.steel, 0.035, 0.26, 2 * HL, x, H - 0.45, 0, { cast: false });
      for (let z = -HL + 4; z < HL; z += 8) B.box(C.darkMetal, PW - xFar, 0.06, 0.08, (PW + xFar) / 2, H - 0.3, z, { cast: false });
    }
  } else if (cfg.ceilType === 'vault') {
    const y0 = cfg.H, cx = (PW + PIT_X0) / 2, R = (PW - PIT_X0) / 2; top = y0 + R; S.vault = { cx, y0, R };
    S.ceilY = (x) => y0 + Math.sqrt(Math.max(0, R * R - (x - cx) * (x - cx)));
    wallStack(PW, -HL, 1, 0, y0, true, false);
    wallStack(PIT_X0, HL, -1, PIT_Y, y0, false, false);
    const aBand = 0.4 / R;
    const holeArc = (U, V) => { const a = V / R + 0; const y = y0 + R * Math.sin(a); return a < 1.2 && inMouthBack(-HL + U, y); };
    surf({ shape: { type: 'arc', cx, cy: y0, R, a0: 0, a1: Math.PI, z0: -HL, z1: HL }, mat: M.ceil, macro: (x, y, z, U, V, pi, pj) => mWall(x, y - 3, z, U, V, pi, pj), hole: holeArc, panel: 0.42, tag: 'vault' });
    // transverse ribs
    for (let z = -HL + 3.2; z < HL; z += 6.4) for (let k = 0; k < 18; k++) { const a = (k + 0.5) / 18 * Math.PI; B.box(M.bandPlain, 0.14, R * Math.PI / 18 + 0.02, 0.5, cx + (R - 0.06) * Math.cos(a), y0 + (R - 0.06) * Math.sin(a), z, { rz: a, cast: false }); }
  } else { // jack arches on girders
    const Hs = cfg.H, rise = 0.42; top = Hs + rise;
    const gx = [PIT_X0, 1.0, (1.0 + PW) / 2, PW]; S.girders = gx;
    S.ceilY = () => Hs + rise * 0.6;
    wallStack(PW, -HL, 1, 0, Hs, true);
    wallStack(PIT_X0, HL, -1, PIT_Y, Hs, false);
    for (let i = 0; i < 3; i++) {
      const c = gx[i + 1] - gx[i], R = (c * c / 4 + rise * rise) / (2 * rise), cyy = Hs + rise - R, a0 = Math.acos((c / 2) / R);
      surf({ shape: { type: 'arc', cx: (gx[i] + gx[i + 1]) / 2, cy: cyy, R, a0, a1: Math.PI - a0, z0: -HL, z1: HL }, mat: M.ceil, macro: mCeil, panel: 0.42, chipHp: 4, tag: 'ceil' });
    }
    for (const x of gx) { // riveted girders
      B.box(M.colPaint, 0.34, 0.05, 2 * HL, x, Hs - 0.3, 0, { cast: false }); B.box(M.colPaint, 0.06, 0.3, 2 * HL, x, Hs - 0.15, 0, { cast: false }); B.box(M.colPaint, 0.34, 0.05, 2 * HL, x, Hs - 0.02, 0, { cast: false });
    }
  }
  S.top = top;
  await tick();
  // end walls with tunnel portals
  for (const end of [-1, 1]) {
    const xo = end === -1 ? xFar : PW, ux = end === -1 ? 1 : -1;
    const hole = (U, V) => {
      const x = xo + ux * U, y = PIT_Y + V;
      if (x > PIT_X0 - 0.15 && x < 0.35 && y < TUN_TOP + 0.15) return true;
      if (two && x > -7.45 && x < -3.55 && y < TUN_TOP + 0.15) return true;
      if (x > 0.2 && y < 0) return true; if (two && x < -7.3 && y < 0) return true;
      if (S.vault && y > S.vault.y0 && (x - S.vault.cx) ** 2 + (y - S.vault.y0) ** 2 > (S.vault.R + 0.5) ** 2) return true;
      return inMouthEnd(x, y, end);
    };
    surf({ shape: { type: 'plane', o: [xo, PIT_Y, end * HL], u: [ux, 0, 0], v: [0, 1, 0], uLen: PW - xFar, vLen: top - PIT_Y }, mat: M.wall, macro: (x, y, z, U, V, pi, pj) => mWall(x, y, x * 3, U, V, pi, pj), hole, panel: fine ? 0.3 : 0.4, chipHp: hard ? 4 : 2, uvOff: [0, PIT_Y / wallTs[1]], tag: 'end' });
    // portal frames
    const portal = (xa, xb) => {
      B.box(C.concrete, 0.45, TUN_TOP - PIT_Y + 0.45, 0.5, xa - 0.2, (TUN_TOP + 0.45 + PIT_Y) / 2, end * (HL - 0.2), { solid: 'stone', cast: false });
      B.box(C.concrete, 0.45, TUN_TOP + 0.45, 0.5, xb + 0.2, (TUN_TOP + 0.45) / 2, end * (HL - 0.2), { solid: 'stone', cast: false });
      B.box(C.concrete, xb - xa + 0.9, 0.5, 0.55, (xa + xb) / 2, TUN_TOP + 0.25, end * (HL - 0.22), { solid: 'stone', cast: false });
      B.box(C.yellow, xb - xa, 0.08, 0.04, (xa + xb) / 2, TUN_TOP - 0.02, end * (HL - 0.5), { cast: false });
    };
    portal(PIT_X0, 0.2);
    if (two) { // the second track runs on into its own dark tunnel
      portal(-7.3, -3.7); const zc = end * (HL + 7);
      B.box(C.tunnelWall, 0.3, TUN_TOP - PIT_Y + 0.6, 14, -7.45, (TUN_TOP + PIT_Y) / 2, zc, { cast: false }); B.box(C.tunnelWall, 0.3, TUN_TOP - PIT_Y + 0.6, 14, -3.55, (TUN_TOP + PIT_Y) / 2, zc, { cast: false });
      B.box(C.tunnelWall, 4.2, 0.3, 14, -5.5, TUN_TOP + 0.15, zc, { cast: false }); B.box(C.ballast, 3.6, 0.3, 14, -5.5, PIT_Y - 0.15, zc, { cast: false }); B.box(C.black, 4.2, 5, 0.2, -5.5, 1, end * (HL + 14), { cast: false });
      addTrack(B, C, end > 0 ? HL : -HL - 14, end > 0 ? HL + 14 : -HL, TX2);
    }
  }
  // ---------------- platform body, edge, pit ----------------
  const pitW = two ? 7.3 : -PIT_X0;
  B.box(C.ballast, pitW, 0.3, 2 * HL, -pitW / 2, PIT_Y - 0.15, 0, { solid: 'stone', cast: false });
  B.box(C.concreteDark, 0.3, -PIT_Y, 2 * HL, 0.27, PIT_Y / 2, 0, { solid: 'stone', cast: false }); // platform face (recessed)
  B.box(C.edge, 0.42, 0.17, 2 * HL, 0.12, -0.075, 0, { solid: 'stone', cast: false }); // nosing
  B.box(C.tactile, 0.4, 0.012, 2 * HL, 0.52, 0.007, 0, { cast: false });
  B.box(C.white, 0.08, 0.004, 2 * HL, 0.8, 0.003, 0, { cast: false });
  B.box(C.rubber, 0.05, 0.06, 2 * HL, -0.07, -0.05, 0, { cast: false });
  // cable trough and drain in the pit
  B.box(C.concrete, 0.3, 0.22, 2 * HL, 0.0, PIT_Y + 0.11, 0, { cast: false });
  for (let k = 0; k < 3; k++) B.cyl(C.cable, 0.022, 0.022, 2 * HL, 0.1, PIT_Y + 0.45 + k * 0.09, 0, { rx: Math.PI / 2, seg: 5, cast: false });
  addTrack(B, C, -HL, HL, TX);
  if (two) {
    addTrack(B, C, -HL, HL, TX2);
    B.box(C.concrete, 0.3, 0.5, 2 * HL, -3.55, PIT_Y + 0.25, 0, { solid: 'stone', cast: false });
    // opposite platform
    surf({ shape: { type: 'plane', o: [-10.8, 0, -HL], u: [0, 0, 1], v: [1, 0, 0], uLen: 2 * HL, vLen: 3.5 }, mat: M.floor, macro: (x, y, z, U, V, pi, pj) => mFloor(-7.3 - x + 2, y, z + 9, U, V, pi + 40, pj), panel: floorPanel, chipHp: 3, tag: 'floor' });
    B.box(C.concreteDark, 0.3, -PIT_Y, 2 * HL, -7.57, PIT_Y / 2, 0, { solid: 'stone', cast: false });
    B.box(C.edge, 0.42, 0.17, 2 * HL, -7.42, -0.075, 0, { solid: 'stone', cast: false });
    B.box(C.tactile, 0.4, 0.012, 2 * HL, -7.82, 0.007, 0, { cast: false });
    // columns between the tracks
    const step = cfg.columns === 'round' ? 6.4 : 4; S.midCols = []; S.midStep = step;
    for (let z = -HL + step / 2; z < HL; z += step) {
      S.midCols.push(z);
      if (cfg.columns === 'round') B.box(C.concrete, 0.34, cfg.H - PIT_Y - 0.5, 0.9, -3.55, (cfg.H + PIT_Y + 0.5) / 2 - 0.25, z, { solid: 'stone' });
      else { B.box(C.steel, 0.16, cfg.H - PIT_Y - 0.5, 0.16, -3.55, (cfg.H + PIT_Y + 0.5) / 2 - 0.25, z, { solid: 'metal' }); }
    }
  } else if (cfg.id !== 'vault') {
    // pit-side niches / kicker along the far wall
    B.box(C.concrete, 0.25, 0.3, 2 * HL, PIT_X0 + 0.12, PIT_Y + 0.15, 0, { cast: false });
  }
  await tick();
  // ---------------- columns on the platform ----------------
  const colSolid = (x, z, hw, hd) => B.collider(x - hw, z - hd, x + hw, z + hd);
  S.columns = []; const colSurfs = [];
  if (cfg.columns === 'tiled') {
    for (const z of span(6.4, 3.2)) {
      const x = PW * 0.5; S.columns.push([x, z, 0.3]);
      B.box(C.backing, 0.5, cfg.H - 0.45, 0.5, x, (cfg.H - 0.45) / 2, z, { solid: 'stone' });
      const y0 = 0.1, vl = cfg.H - 0.57 - y0, cm = (px, py, pz, U, V, pi, pj) => mWall(px * 5, py, pz * 3 + px, U, V, pi + Math.round(pz * 7), pj);
      for (const [o, u] of [[[x + 0.3, y0, z + 0.3], [0, 0, -1]], [[x - 0.3, y0, z - 0.3], [0, 0, 1]], [[x - 0.3, y0, z + 0.3], [1, 0, 0]], [[x + 0.3, y0, z - 0.3], [-1, 0, 0]]])
        colSurfs.push(surf({ shape: { type: 'plane', o, u, v: [0, 1, 0], uLen: 0.6, vLen: vl }, mat: M.wall, macro: cm, panel: 0.3, backMat: null, uvOff: [0, y0 / wallTs[1]], tag: 'column' }));
      B.box(M.bandPlain, 0.62, 0.4, 0.62, x, 1.4, z); B.box(C.concrete, 0.7, 0.1, 0.7, x, 0.05, z); B.box(C.concrete, 0.72, 0.12, 0.72, x, cfg.H - 0.51, z);
      colSolid(x, z, 0.3, 0.3);
    }
  } else if (cfg.columns === 'round') {
    for (let z = -HL + 3.2; z < HL; z += 6.4) {
      const x = PW * 0.52; S.columns.push([x, z, 0.45]);
      B.cyl(C.concrete, 0.45, 0.45, cfg.H - 0.9, x, (cfg.H - 0.9) / 2, z, { seg: 20, solid: 'stone' });
      B.cyl(C.concrete, 0.8, 0.45, 0.5, x, cfg.H - 1.15, z, { seg: 20 }); B.cyl(M.accent, 0.46, 0.46, 0.14, x, 1.5, z, { seg: 20 });
      colSolid(x, z, 0.42, 0.42);
    }
  } else if (cfg.columns === 'clad') {
    for (let z = -HL + 4; z < HL; z += 8) {
      const x = PW * 0.5; S.columns.push([x, z, 0.35]);
      B.box(C.steel, 0.36, cfg.H - 0.3, 0.7, x, (cfg.H - 0.3) / 2, z, { solid: 'metal' }); B.box(M.accent, 0.37, 0.2, 0.71, x, 2.3, z); B.box(C.darkMetal, 0.4, 0.12, 0.74, x, 0.06, z);
      colSolid(x, z, 0.19, 0.36);
    }
  } else if (cfg.columns === 'iron') {
    for (const x of [S.girders[1], S.girders[2]]) for (const z of span(4, 2)) {
      S.columns.push([x, z, 0.14]);
      B.cyl(M.colPaint, 0.09, 0.11, cfg.H - 0.6, x, (cfg.H - 0.6) / 2 + 0.15, z, { seg: 10, solid: 'metal' });
      B.box(M.colPaint, 0.3, 0.16, 0.3, x, 0.08, z); B.cyl(M.colPaint, 0.19, 0.1, 0.2, x, cfg.H - 0.43, z, { seg: 10 }); B.box(M.colPaint, 0.38, 0.06, 0.38, x, cfg.H - 0.32, z);
      colSolid(x, z, 0.14, 0.14);
    }
  }
  if (colSurfs.length) PanelSurface.merge(colSurfs, group, true);
  // age: tiles already missing here and there, more of them the further down the line
  for (const sf of S.surfaces) {
    const area = sf.uLen * sf.vLen;
    if (sf.tag === 'wall' || sf.tag === 'end' || sf.tag === 'vault') sf.predamage(rng, Math.round(D * area * 0.07), 0.5, (c) => c.y > 0.15);
    else if (sf.tag === 'floor') sf.predamage(rng, Math.round(D * area * 0.012), 0.34);
    else if (sf.tag === 'ceil') sf.predamage(rng, Math.round(D * area * 0.03), 0.7);
    else if (sf.tag === 'column') sf.predamage(rng, rng.chance(D) ? 1 : 0, 0.3);
  }
  await tick();
  // ---------------- corridors geometry ----------------
  const frameD = S.vault ? 0.5 : 0.16;
  for (const c of corr) buildCorridor(S, c, frameD);
  // walkable zones (for a body of radius ~0.35)
  S.platformZone = { x0: 0.42, x1: PW - 0.38, z0: -HL + 0.38, z1: HL - 0.38, id: 'P' }; S.zones.push(S.platformZone);
  await tick();
  // ---------------- lights ----------------
  buildLights(S);
  await tick();
  // ---------------- signs, furniture, dirt ----------------
  await decorate(S, tick);
  await tick();
  const fin = B.finish(group); S.solids.push(...fin.solids); S.colliders = B.colliders;
  group.updateMatrixWorld(true);
  for (const m of group.children) m.updateMatrix();
  S.B = null;

  // floor height: 0 everywhere except on the passage stairs, which climb 2.4 m
  S.heightAt = (x, z) => { for (const c of corr) if (inRect(c.z3, x, z)) { const lz = (x - c.mx) * c.d2[0] + (z - c.mz) * c.d2[1]; return clamp((lz - c.zE) / 0.3 * 0.2, 0, 2.4); } return 0; };
  S.regionAt = (x, z) => {
    for (const c of corr) { if (inRect(c.z1, x, z)) { if (!inRect(S.platformZone, x, z)) return { c: c.i, d: 1 }; } else if (inRect(c.z2, x, z) || inRect(c.z3, x, z)) return { c: c.i, d: 2 }; }
    return { c: -1, d: 0 };
  };
  S.update = (t, dt, L, eye) => { updateLights(S, t, dt, L, eye); for (const u of S.updaters) u(t, dt); };
  S.dispose = () => {
    group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    for (const d of S.disposables) d.dispose();
    M.dispose(); if (group.parent) group.parent.remove(group);
  };
  return S;
}
const inRect = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

// Corridor in its own frame: +X into the passage from the mouth, +Z towards the second leg.
function buildCorridor(S, c, frameD) {
  const { B, M, rng, cfg } = S, C = M;
  const m = new THREE.Matrix4().set(c.d1[0], 0, c.d2[0], c.mx, 0, 1, 0, 0, c.d1[1], 0, c.d2[1], c.mz, 0, 0, 0, 1);
  B.pre = m; B.flip = m.determinant() < 0;
  const L1 = c.L1, L2 = c.L2, W = CW, zE = W + L2, wm = M.wallPlain;
  const o = { solid: 'stone', cast: false };
  // floors and ceilings
  B.box(M.floorPlain, L1, 0.2, 2 * W, L1 / 2, -0.1, 0, o); B.box(M.floorPlain, 2 * W, 0.2, L2, L1 - W, -0.1, W + L2 / 2, o);
  B.box(M.ceilPlain, L1, 0.2, 2 * W, L1 / 2, CH + 0.1, 0, o); B.box(M.ceilPlain, 2 * W, 0.2, L2, L1 - W, CH + 0.1, W + L2 / 2, o);
  // walls
  B.box(wm, L1 + 0.2, CH, 0.2, L1 / 2 + 0.1, CH / 2, -W - 0.1, o);
  B.box(wm, L1 - 2 * W, CH, 0.2, (L1 - 2 * W) / 2, CH / 2, W + 0.1, o);
  B.box(wm, 0.2, CH + 2.6, 2 * W + L2 + 3.8, L1 + 0.1, (CH + 2.6) / 2, (zE + 3.8 - W) / 2, o);
  B.box(wm, 0.2, CH + 2.6, L2 + 3.8, L1 - 2 * W - 0.1, (CH + 2.6) / 2, W + (L2 + 3.8) / 2, o);
  // dado band
  const band = (w, d, x, z) => B.box(M.bandPlain, w, 0.3, d, x, 1.35, z, { cast: false });
  band(L1, 0.02, L1 / 2, -W + 0.01); band(L1 - 2 * W, 0.02, (L1 - 2 * W) / 2, W - 0.01); band(0.02, 2 * W + L2, L1 - 0.01, L2 / 2); band(0.02, L2, L1 - 2 * W + 0.01, W + L2 / 2);
  // stairs up, with a half-lowered shutter at the top
  for (let i = 0; i < 12; i++) B.box(C.concrete, 2 * W, 0.2 * (i + 1), 0.3, L1 - W, 0.1 * (i + 1), zE + 0.15 + i * 0.3, { solid: 'stone', cast: false });
  for (let i = 0; i < 12; i++) B.box(C.yellow, 2 * W, 0.012, 0.04, L1 - W, 0.2 * (i + 1) + 0.006, zE + 0.03 + i * 0.3, { cast: false });
  B.box(C.concrete, 2 * W, 0.2, 0.4, L1 - W, 2.3, zE + 3.8, { cast: false });
  B.box(M.ceilPlain, 2 * W, 0.2, 4.0, L1 - W, CH + 2.6, zE + 1.9, { cast: false });
  B.box(wm, 2 * W, 2.6, 0.2, L1 - W, CH + 1.3, zE - 0.1, { cast: false }); // bulkhead over the stair foot
  B.box(C.black, 2 * W, 0.9, 0.1, L1 - W, 2.85, zE + 3.95, { cast: false });
  B.box(C.galv, 2 * W, 1.7, 0.08, L1 - W, 4.2, zE + 3.9, { solid: 'metal', cast: false });
  for (let k = 0; k < 9; k++) B.box(C.darkMetal, 2 * W, 0.02, 0.1, L1 - W, 3.42 + k * 0.19, zE + 3.88, { cast: false });
  for (const s of [-1, 1]) { // handrails
    const len = Math.hypot(3.6, 2.4), ang = Math.atan2(2.4, 3.6);
    B.cyl(C.steel, 0.022, 0.022, len, L1 - W + s * (W - 0.09), 0.95 + 1.2, zE + 1.8, { rx: Math.PI / 2 - ang, seg: 6, cast: false });
    for (let k = 0; k < 4; k++) B.box(C.steel, 0.03, 0.03, 0.09, L1 - W + s * (W - 0.05), 1.0 + k * 0.8, zE + 0.3 + k * 1.2, { cast: false });
  }
  // ceiling services: conduit run, a pipe, junction boxes
  B.cyl(C.galv, 0.02, 0.02, L1, L1 / 2, CH - 0.06, -W + 0.3, { rz: Math.PI / 2, seg: 6, cast: false });
  B.cyl(C.rustMetal, 0.05, 0.05, L1, L1 / 2, CH - 0.1, W - 0.25, { rz: Math.PI / 2, seg: 8, cast: false });
  B.cyl(C.rustMetal, 0.05, 0.05, L2 + 1, L1 - 2 * W + 0.25, CH - 0.1, W + L2 / 2, { rx: Math.PI / 2, seg: 8, cast: false });
  B.box(C.galv, 0.14, 0.1, 0.14, 2.2, CH - 0.07, -W + 0.3, { cast: false });
  // frame around the mouth, on the platform side
  for (const s of [-1, 1]) B.box(C.concrete, frameD + 0.2, CH + 0.5, 0.5, -frameD / 2 + 0.1, (CH + 0.5) / 2, s * (W + 0.24), { solid: 'stone', cast: false });
  B.box(C.concrete, frameD + 0.2, 0.52, 2 * W + 0.98, -frameD / 2 + 0.1, CH + 0.25, 0, { solid: 'stone', cast: false });
  B.box(C.yellow, 0.05, 0.012, 2 * W, 0.05, 0.006, 0, { cast: false });
  B.pre = null; B.flip = false;
  // world-space helpers
  const P = (lx, lz) => { const v = new THREE.Vector3(lx, 0, lz).applyMatrix4(m); return { x: v.x, z: v.z }; };
  const rect = (ax, az, bx, bz, id) => { const a = P(ax, az), b = P(bx, bz); return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), id }; };
  c.m = m; c.P = P;
  c.z1 = rect(-0.6, -W + 0.4, L1 - 0.4, W - 0.4, 'c' + c.i); c.z2 = rect(L1 - 2 * W + 0.4, -W + 0.4, L1 - 0.4, zE - 0.3, 'd' + c.i);
  c.z3 = rect(L1 - 2 * W + 0.45, zE - 0.45, L1 - 0.45, zE + 3.35, 's' + c.i); c.zE = zE; // the stairs
  S.zones.push(c.z1, c.z2, c.z3);
  c.spawn = P(L1 - W, zE + 2.8); c.corner = P(L1 - W, 0); c.inside = P(1.4, 0); c.out = P(-1.1, 0);
  c.lightPos = new THREE.Vector3(L1 - W, CH - 0.25, 0.2).applyMatrix4(m);
  c.stairLight = new THREE.Vector3(L1 - W, 4.4, zE + 3.0).applyMatrix4(m);
  c.signPos = new THREE.Vector3(-frameD - 0.02, CH + 0.25, 0).applyMatrix4(m);
  c.wallE = (lz, y) => new THREE.Vector3(L1 - 0.012, y, lz).applyMatrix4(m); // wall facing the mouth
  c.wallA = (lx, y) => new THREE.Vector3(lx, y, -W + 0.012).applyMatrix4(m);
  S.spawns.push({ x: c.spawn.x, z: c.spawn.z, c });
}

// ---------------- lights ----------------
function buildLights(S) {
  const { B, M, cfg, rng, PW, group } = S, C = M, D = cfg.decay;
  const fx = []; // {x,y,z, kind, far}
  const H = cfg.ceilType === 'flat' ? cfg.H : null;
  let geo, glowSize = 2.2;
  const rod = (x, y0, y1, z) => B.cyl(C.darkMetal, 0.012, 0.012, y1 - y0, x, (y0 + y1) / 2, z, { seg: 5, cast: false });
  if (cfg.lights === 'tube') {
    geo = new THREE.CylinderGeometry(0.02, 0.02, 1.16, 6).rotateX(Math.PI / 2);
    const y = H - 0.5;
    for (const x of [PW * 0.26, PW * 0.76, -1.6]) for (const [zi, z] of span(4, 2).entries()) {
      if (x < 0 && zi % 2) continue;
      B.box(C.white, 0.2, 0.05, 1.28, x, y + 0.045, z, { cast: false }); B.box(C.galv, 0.04, 0.03, 1.28, x, y + 0.085, z, { cast: false });
      rod(x, y + 0.08, H, z - 0.5); rod(x, y + 0.08, H, z + 0.5);
      for (const dx of [-0.05, 0.05]) fx.push({ x: x + dx, y, z, pair: dx > 0, far: x < 0 });
    }
    glowSize = 1.7;
  } else if (cfg.lights === 'globe') {
    geo = new THREE.SphereGeometry(0.26, 14, 10);
    for (const z of span(5.33, 2.7)) {
      const x = PW * 0.48, y = 4.0; rod(x, y + 0.26, S.ceilY(x), z);
      B.cyl(C.darkMetal, 0.1, 0.05, 0.1, x, y + 0.28, z, { seg: 10, cast: false });
      fx.push({ x, y, z });
    }
    for (const z of span(10.66, 5.4)) { const x = PIT_X0 + 0.5, y = 3.3; rod(x, y + 0.2, S.ceilY(x), z); fx.push({ x, y, z, far: true, s: 0.7 }); }
    glowSize = 3.2;
  } else if (cfg.lights === 'pendant') {
    geo = new THREE.BoxGeometry(0.16, 0.03, 3.6);
    const y = 3.9;
    for (const x of [PW * 0.24, PW * 0.78, -9.0]) for (const z of span(6.4, 3.2)) {
      B.box(C.darkMetal, 0.2, 0.12, 3.7, x, y + 0.075, z, { cast: false }); rod(x, y + 0.13, H - 0.9, z - 1.5); rod(x, y + 0.13, H - 0.9, z + 1.5);
      fx.push({ x, y, z, far: x < 0 });
    }
    glowSize = 3.4;
  } else if (cfg.lights === 'sodium') {
    geo = new THREE.SphereGeometry(0.085, 10, 8); geo.scale(1, 0.8, 1.5);
    const y = cfg.H - 0.52;
    for (const x of [S.girders[1], S.girders[2], PIT_X0 + 0.25]) for (const [zi, z] of span(4, 4).entries()) {
      if (x < 0 && zi % 2) continue;
      B.box(C.darkMetal, 0.16, 0.06, 0.26, x, y + 0.11, z, { cast: false });
      for (let k = -1; k <= 1; k++) B.box(C.darkMetal, 0.2, 0.012, 0.012, x, y, z + k * 0.09, { cast: false });
      fx.push({ x, y, z, far: x < 0 });
    }
    glowSize = 2.0;
  } else { // strip
    geo = new THREE.BoxGeometry(0.07, 0.02, 3.86);
    const y = H - 0.6;
    for (const x of [0.7, PW * 0.5 + 0.9, PW - 0.5, -8.6]) for (const [zi, z] of span(4, 2).entries()) {
      B.box(C.steel, 0.12, 0.04, 3.9, x, y + 0.03, z, { cast: false }); if (zi % 2 === 0) rod(x, y + 0.05, H, z);
      fx.push({ x, y, z, far: x < 0 });
    }
    glowSize = 2.2;
  }
  // decay: some lamps dead, some flickering
  const col = new THREE.Color(cfg.lightColor);
  const n = fx.length;
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); mesh.frustumCulled = false;
  const mtx = new THREE.Matrix4(), gp = new Float32Array(n * 3), gc = new Float32Array(n * 3);
  fx.forEach((f, i) => {
    const sc = f.s || 1; mtx.makeScale(sc, sc, sc).setPosition(f.x, f.y, f.z); mesh.setMatrixAt(i, mtx);
    gp[i * 3] = f.x; gp[i * 3 + 1] = f.y - 0.03; gp[i * 3 + 2] = f.z;
    f.i = i; f.alive = true; f.b = 1; f.phase = rng.f(100);
    const r = rng.r(); f.mode = r < D * 0.22 ? 2 : r < D * 0.5 ? 1 : 0; // 2 dead, 1 flicker
    if (f.pair) { const prev = fx[i - 1]; f.mode = prev.mode; f.phase = prev.phase + 0.3; }
    if (f.mode === 2) f.alive = false;
  });
  group.add(mesh); S.fixMesh = mesh; S.fixtures = fx.slice(); S.lightColor = col;
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gp, 3)); gg.setAttribute('color', new THREE.BufferAttribute(gc, 3));
  const gtex = S.lib.get('fx:glow', () => S.lib.tex(glowTex(128), { repeat: false }), true);
  const glow = new THREE.Points(gg, new THREE.PointsMaterial({ map: gtex, size: glowSize, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true, fog: false }));
  glow.frustumCulled = false; group.add(glow); S.glow = glow;
  // Lit stretches along the platform: a downward pool of light every ten metres or so, each with a soft bounce light,
  // and dimmer ones over the far side. Their brightness follows the lamps that feed them, so dead lamps leave real darkness.
  const pools = [];
  const py = cfg.lights === 'globe' ? 4.0 : cfg.lights === 'pendant' ? 3.85 : (H ?? cfg.H) - 0.55;
  const nP = Math.round(2 * HL / 10), near = [];
  for (let k = 0; k < nP; k++) { const z = -HL + (k + 0.5) * (2 * HL / nP); const p = { kind: 'spot', key: true, x: PW * 0.4, y: py, z, ty: 0, color: col.clone(), I: cfg.lightI * 1.55, dist: 19, fixtures: [] }; pools.push(p); near.push(p); }
  for (const f of fx) { if (f.far) continue; let best = null, bd = 1e9; for (const p of near) { const d = Math.abs(p.z - f.z); if (d < bd) { bd = d; best = p; } } best.fixtures.push(f); }
  const globe = cfg.lights === 'globe';
  for (const p of near) pools.push({ kind: 'point', x: p.x, y: globe ? p.y - 0.2 : p.y - 1.3, z: p.z, color: p.color, I: cfg.lightI * (globe ? 0.4 : 0.22), dist: globe ? 14 : 11, fixtures: p.fixtures });
  const farFx = fx.filter((f) => f.far);
  if (farFx.length) {
    const xf = farFx[0].x, yf = farFx[0].y, far = [];
    for (let k = 0; k < nP / 2; k++) { const z = -HL + (k + 0.5) * (4 * HL / nP); const p = { kind: 'spot', key: false, x: xf, y: yf, z, ty: xf > PIT_X0 - 0.5 ? PIT_Y : 0, color: col.clone(), I: cfg.lightI * 1.1, dist: 17, fixtures: [] }; pools.push(p); far.push(p); }
    for (const f of farFx) { let best = null, bd = 1e9; for (const p of far) { const d = Math.abs(p.z - f.z); if (d < bd) { bd = d; best = p; } } best.fixtures.push(f); }
  }
  // faint cones of lit haze under the platform lamps
  {
    const h = py - 0.05, geo = new THREE.CylinderGeometry(0.25, h * 0.95, h, 20, 1, true); geo.translate(0, -h / 2, 0);
    const hm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uOp: { value: 0.2 } },
      vertexShader: 'varying float vF; varying float vV; varying vec3 vC; void main(){ vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vec3 wn = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal); vF = abs(dot(wn, normalize(cameraPosition - wp.xyz))); vV = uv.y; vC = instanceColor; gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader: 'uniform float uOp; varying float vF; varying float vV; varying vec3 vC; void main(){ float a = pow(vF, 3.0) * (0.12 + 0.88 * vV * vV) * smoothstep(0.0, 0.12, vV); gl_FragColor = vec4(vC * a * uOp, 1.0); }' });
    const haze = new THREE.InstancedMesh(geo, hm, near.length); haze.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(near.length * 3), 3); haze.frustumCulled = false; haze.renderOrder = 4;
    near.forEach((p, i) => { mtx.makeTranslation(p.x, p.y, p.z); haze.setMatrixAt(i, mtx); p.haze = i; }); group.add(haze); S.haze = haze; S.disposables.push(hm);
  }
  // corridor lamps: caged bulkheads, some red emergency ones
  S.corridors.forEach((c, i) => {
    const red = rng.chance(0.25 + D * 0.4); const cc = new THREE.Color(red ? 0xff2a1a : 0xfff0d0);
    const f = { x: c.lightPos.x, y: c.lightPos.y, z: c.lightPos.z, alive: true, b: 1, phase: rng.f(100), mode: rng.chance(0.3 + D * 0.4) ? 1 : 0, corr: true, color: cc };
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: cc })); lamp.position.set(f.x, f.y + 0.12, f.z); lamp.scale.set(1.4, 0.7, 1.4); group.add(lamp); f.lamp = lamp;
    const st = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), new THREE.MeshBasicMaterial({ color: new THREE.Color(red ? 0x9fb8d8 : 0xbfd2ee).multiplyScalar(1.6), side: THREE.DoubleSide })); st.position.copy(c.stairLight); st.rotation.x = Math.PI / 2; group.add(st);
    pools.push({ kind: 'point', x: f.x, y: f.y - 0.1, z: f.z, color: cc, I: red ? 15 : 10, dist: 9, fixtures: [f] });
    S.fixtures.push(f);
    S.breakables.push({ x: f.x, y: f.y, z: f.z, r: 0.5, hit: () => { f.alive = false; } });
  });
  S.lightDefs = pools;
  for (const f of fx) S.breakables.push({ x: f.x, y: f.y, z: f.z, r: 0.45, light: true, hit: () => { f.alive = false; } });
}

const _c = new THREE.Color();
function updateLights(S, t, dt, L, eye) {
  const fx = S.fixtures, ic = S.fixMesh.instanceColor.array, gc = S.glow.geometry.attributes.color.array, col = S.lightColor;
  let dirty = false;
  for (const f of fx) {
    let b = 0;
    if (f.alive) {
      if (f.mode === 1) { const p = t * 9 + f.phase; const n = Math.sin(p * 1.3) + Math.sin(p * 3.7 + 1.3) + Math.sin(p * 0.37); b = n > 1.2 ? 0.1 : n > 0.9 ? 0.5 : 1; if (Math.sin(t * 0.7 + f.phase) > 0.9) b = 0.04; }
      else b = 1;
    }
    if (b !== f.b || f.b === undefined || !f.init) {
      f.b = b; f.init = true;
      if (f.corr) { f.lamp.material.color.copy(f.color).multiplyScalar(0.06 + b * 2.4); }
      else {
        const e = 0.03 + b * 2.6, i = f.i * 3;
        ic[i] = col.r * e; ic[i + 1] = col.g * e; ic[i + 2] = col.b * e;
        gc[i] = col.r * b * 0.5; gc[i + 1] = col.g * b * 0.5; gc[i + 2] = col.b * b * 0.5; dirty = true;
      }
    }
  }
  if (dirty) { S.fixMesh.instanceColor.needsUpdate = true; S.glow.geometry.attributes.color.needsUpdate = true; }
  // drive the shared pool of real lights: the nearest lit stretches get them, fading out with distance so nothing pops
  if (L.owner !== S) { L.owner = S; for (const l of L.all) l.userData.def = null; }
  if (!S.accentsIn) { S.accentsIn = true; for (const a of S.glowSpots) S.lightDefs.push({ kind: 'point', x: a.x, y: a.y, z: a.z, color: new THREE.Color(a.color), I: a.I, dist: a.dist, fixtures: [], accent: a }); }
  const defs = S.lightDefs, gz = S.group.position.z, hz = S.haze ? S.haze.instanceColor.array : null;
  for (const d of defs) {
    let sum = 0; for (const f of d.fixtures) sum += f.b; d.k = d.accent ? (d.accent.on ? 0.85 + 0.15 * Math.sin(t * 31 + d.x) * Math.sin(t * 7.3) : 0) : d.fixtures.length ? sum / d.fixtures.length : 0;
    d.d = Math.hypot(d.x - eye.x, d.z + gz - eye.z);
    if (d.haze !== undefined && hz) { const i = d.haze * 3; hz[i] = d.color.r * d.k; hz[i + 1] = d.color.g * d.k; hz[i + 2] = d.color.b * d.k; }
  }
  if (S.haze) S.haze.instanceColor.needsUpdate = true;
  const spots = defs.filter((d) => d.kind === 'spot').sort((a, b) => a.d - b.d), points = defs.filter((d) => d.kind === 'point' && d.k > 0).sort((a, b) => a.d - b.d);
  const keyC = spots.filter((d) => d.key), keys = keyC.slice(0, 2), d3 = keyC[2] ? keyC[2].d : 1e9;
  const rest = spots.filter((d) => !keys.includes(d)), restW = rest.slice(0, L.spot.length), cutS = rest[L.spot.length] ? rest[L.spot.length].d : 1e9;
  const pw = points.slice(0, L.point.length), cutP = points[L.point.length] ? points[L.point.length].d : 1e9;
  const assign = (slots, want) => { for (const sl of slots) if (sl.userData.def && !want.includes(sl.userData.def)) sl.userData.def = null; for (const d of want) { if (slots.some((sl) => sl.userData.def === d)) continue; const f = slots.find((sl) => !sl.userData.def); if (f) f.userData.def = d; } };
  assign(L.key, keys); assign(L.spot, restW); assign(L.point, pw);
  const far = (d) => clamp((48 - d) / 10, 0, 1);
  for (const l of L.key) { const d = l.userData.def; if (!d) { l.intensity = 0; continue; } l.position.set(d.x, d.y, d.z + gz); l.target.position.set(d.x, d.ty, d.z + gz); l.target.updateMatrixWorld(); l.color.copy(d.color); l.intensity = d.I * d.k * far(d.d); l.distance = d.dist; l.shadow.intensity = clamp((d3 - d.d) / 4, 0, 1); }
  for (const l of L.spot) { const d = l.userData.def; if (!d) { l.intensity = 0; continue; } l.position.set(d.x, d.y, d.z + gz); l.target.position.set(d.x, d.ty, d.z + gz); l.target.updateMatrixWorld(); l.color.copy(d.color); l.intensity = d.I * d.k * Math.min(far(d.d), clamp((cutS - d.d) / 6, 0, 1)); l.distance = d.dist; }
  for (const l of L.point) { const d = l.userData.def; if (!d) { l.intensity = 0; continue; } l.position.set(d.x, d.y, d.z + gz); l.color.copy(d.color); l.intensity = d.I * d.k * Math.min(far(d.d), clamp((cutP - d.d) / 4, 0, 1)); l.distance = d.dist; }
}

// Measurements and layout of the Aqua Line train (an Alstom Metropolis-type metro), in the game's frame.
//
// Frame (same as src/train.js): the train's group sits at x = 0 and moves along z (front = +z, the direction it
// leaves a station in). Each car is centred at (TX, 0, cz) in the group: x across (+x faces the platform, where the
// station's near door line is), y up with the car floor at 0 = platform level, rail top at -0.918.
// "car-local" below means x measured from TX and z from the car's centre.
//
// Choices against the real train (22.3 m cars, 3.2 m wide, 8 cars):
//  - Three cars (driving car, trailer, driving car): 68.5 m over the noses, inside the 80 m platform with 5.75 m spare
//    at each end. Eight would be 180 m.
//  - 3.03 m wide, not 3.2: the station kit's platform-door frames stand 1.61 m from the track centre and the head rail
//    1.59 m (the coping 1.50 m at floor level), so a 3.2 m body would cut through them. 3.03 m leaves 7-9 cm to the
//    door frames and 3 cm between the door sill and the coping (the gap you mind). Widen HALF_W if the kit moves out.
//  - Four double doors a side per car, 1.4 m clear by 1.9 m, every 5.6 m along the whole train (the doors of the
//    driving cars sit 0.35 m back from the cab), so the platform doors line up at the kit's own 5.6 m bay.
import { TX } from '../../consts.js';

export const RAIL_TOP = -0.918;
export const N_CARS = 3;
export const BODY_LEN = 22.3;          // body length of each car (the driving cars' noses add NOSE beyond it)
export const GAP = 0.45;               // body end to body end across a gangway
export const PITCH = BODY_LEN + GAP;   // 22.75 m car centre to car centre
export const HALF_L = BODY_LEN / 2;    // 11.15
export const NOSE = 0.38;              // nose tip beyond the body end of a driving car
export const HALF_W = 1.515;           // body skin, flat part of the side
export const INNER = 1.38;             // interior lining (half the inside width)
export const DOOR_W = 1.4, DOOR_H = 1.9, DOOR_PITCH = 5.6;
export const LEAF_W = 0.72, LEAF_H = 1.935, LEAF_X = 1.48, LEAF_T = 0.03; // door leaves: width, height, track (centre x), thickness
export const SILL_X = 1.47;            // outer edge of the door sill (platform coping is at 1.50 car-local)
export const CEIL = 2.24;              // centre ceiling height inside
export const RAIL_Y = 1.95;            // overhead grab rails
export const RAILS_X = [-0.62, 0, 0.62];
export const STRIP = { x: 1.0, y: 2.155, w: 0.11, nx: 0.42, ny: 0.91 }; // the two ceiling light strips (emitting down and inward)
export const SECTIONS = 16;            // light sections per strip per car
export const SEAT_H = 0.45, SEAT_D = 0.47, SEAT_W = 0.52;
export const WIN = { y0: 0.98, y1: 1.82, r: 0.09 };     // body-side windows (rounded)
export const LEAF_WIN = { w: 0.42, y0: 0.9, y1: 1.84, r: 0.07 };
export const CAB_DEPTH = 1.8;          // cab partition this far inside the body end
export const BOGIE_Z = 7.85, AXLE = 1.15, WHEEL_R = 0.42;
export const TEAL_Y = 1.98;            // the teal band starts here (above the door heads)
export const ROOF_Y = 2.95;            // roof crown

export { TX };

// body cross-section, half (x >= 0), from the solebar up to the crown. Flat (x = HALF_W) from 0.16 to TEAL_Y.
export const PROFILE_LOW = [[1.40, -0.24], [1.42, -0.16], [1.45, -0.06], [1.47, 0.0], [1.485, 0.02], [1.505, 0.07], [HALF_W, 0.16]];
export const PROFILE_HIGH = [[HALF_W, TEAL_Y], [1.511, 2.12], [1.49, 2.28], [1.45, 2.42], [1.38, 2.54], [1.28, 2.64], [1.15, 2.72], [0.9, 2.82], [0.6, 2.89], [0.3, 2.935], [0.0, ROOF_Y]];

// the cars: index 0 rear driving car (cab at -z), 1 trailer, 2 front driving car (cab at +z)
export function carLayout(i) {
  const cab = i === 0 ? -1 : i === N_CARS - 1 ? 1 : 0;
  const cz = (i - (N_CARS - 1) / 2) * PITCH;
  const shift = -cab * 0.35;
  const doors = [-8.4, -2.8, 2.8, 8.4].map((z) => +(z + shift).toFixed(3));
  // benches: between door pairs, and at the inner end(s)
  const edge = DOOR_W / 2 + 0.28; // door centre to the bench end (pillar, screen)
  const benches = [];
  for (let k = 0; k < 3; k++) benches.push({ z0: doors[k] + edge, z1: doors[k + 1] - edge, seats: 7, kind: 'long' });
  const endIn = HALF_L - 0.18;
  if (cab !== -1) benches.unshift({ z0: -endIn, z1: doors[0] - edge, seats: cab ? 2 : 3, kind: 'end' });
  if (cab !== 1) benches.push({ z0: doors[3] + edge, z1: endIn, seats: cab ? 2 : 3, kind: 'end' });
  // windows on the body side: one big one between door pairs, a smaller one over each end bench
  const windows = [];
  for (let k = 0; k < 3; k++) windows.push({ z: (doors[k] + doors[k + 1]) / 2, w: 1.86, y0: WIN.y0, y1: WIN.y1, kind: 'bay' });
  for (const b of benches) if (b.kind === 'end') windows.push({ z: (b.z0 + b.z1) / 2 + (b.z0 < 0 ? 0.08 : -0.08), w: Math.min(1.05, b.z1 - b.z0 - 0.35), y0: WIN.y0, y1: WIN.y1, kind: 'end' });
  if (cab) windows.push({ z: cab * (HALF_L - 1.2), w: 0.7, y0: 1.34, y1: 1.93, kind: 'cab', r: 0.14 });
  // the saloon strip lights run between the end walls (or the cab partition)
  const part = HALF_L - CAB_DEPTH; // cab partition |z|
  const strip = { z0: cab === -1 ? -part + 0.15 : -HALF_L + 0.25, z1: cab === 1 ? part - 0.15 : HALF_L - 0.25 };
  return { index: i, cab, cz, doors, benches, windows, strip, part };
}
export const CARS = Array.from({ length: N_CARS }, (_, i) => carLayout(i));
export const CAR_Z = CARS.map((c) => c.cz);
export const FRONT_Z = CAR_Z[N_CARS - 1] + HALF_L + NOSE; // nose tip of the front car (train-local)
export const DOOR_Z0 = CARS[0].cz + CARS[0].doors[0];      // first doorway, train-local; the rest follow every DOOR_PITCH

// half-width of the body at height y (outside skin), for anything that has to sit on it
export function halfWidthAt(y) {
  if (y >= 0.16 && y <= TEAL_Y) return HALF_W;
  const P = y < 0.16 ? PROFILE_LOW : PROFILE_HIGH;
  for (let i = 0; i < P.length - 1; i++) { const [xa, ya] = P[i], [xb, yb] = P[i + 1]; if ((y - ya) * (y - yb) <= 0 && ya !== yb) return xa + (xb - xa) * (y - ya) / (yb - ya); }
  return y < 0.16 ? P[0][0] : 0;
}

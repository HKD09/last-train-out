// Shared measurements. Y is up, the track runs along Z, the platform is at x in [0, PW] and y = 0.
export const HL = 40;          // half the length of a station (so a platform is 80 m long)
export const TX = -1.62;       // centre line of the near track
export const PIT_Y = -1.15;    // track bed level
export const PIT_X0 = -3.4;    // far side of the near track pit
export const TX2 = -5.52;      // centre line of the second track, where there is one
export const TUN_TOP = 3.3;    // tunnel crown
export const CH = 2.8, CW = 1.4; // exit passage height and half-width
// evenly spaced positions along the platform, symmetric about the middle, keeping `margin` clear at each end
export function span(step, margin = step / 2) { const n = Math.floor((2 * HL - 2 * margin) / step + 1e-6), out = []; for (let i = 0; i <= n; i++) out.push(-n * step / 2 + i * step); return out; }

// What a fallen zombie or a broken cabinet leaves on the Aqua Line: real things lying on the floor where they fell, not
// glowing boxes spinning in the air. A dull olive steel ammunition can (handle, lid seam, latch, a worn stencil band) and a
// faded red canvas first-aid pouch with a small off-white cross, both matt and lit like everything round them. They lie still; a faint glint now and then gives them away once the
// player is close (the game's updatePickups).
import * as THREE from 'three';

const box = (w, h, d, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };
export function pickupModel(kind) {
  const g = new THREE.Group();
  if (kind === 'health') { // a first-aid pouch: soft, a little squashed, zip round the middle, a white cross on top
    const cloth = new THREE.MeshStandardMaterial({ color: 0x5a3b36, roughness: 0.97, metalness: 0 }), zip = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.6, metalness: 0.3 }), white = new THREE.MeshStandardMaterial({ color: 0xa8a294, roughness: 0.92 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), cloth); body.scale.set(0.125, 0.05, 0.085); body.position.y = 0.048; body.castShadow = body.receiveShadow = true; g.add(body);
    g.add(box(0.22, 0.008, 0.155, zip, 0, 0.05, 0)); // the zip line round its waist
    g.add(box(0.05, 0.004, 0.016, white, 0, 0.098, 0)); g.add(box(0.016, 0.004, 0.05, white, 0, 0.098, 0));
    g.add(box(0.03, 0.012, 0.02, zip, 0.105, 0.052, 0.04)); // the zip pull
  } else { // an ammunition can: olive drab steel, lid with a seam and a folding handle, a latch at one end
    const steel = new THREE.MeshStandardMaterial({ color: 0x474c2c, roughness: 0.68, metalness: 0.35 }), dark = new THREE.MeshStandardMaterial({ color: 0x2b2f1a, roughness: 0.6, metalness: 0.4 }), paint = new THREE.MeshStandardMaterial({ color: 0x8a7a3e, roughness: 0.85 });
    g.add(box(0.28, 0.16, 0.115, steel, 0, 0.08, 0));
    g.add(box(0.29, 0.018, 0.125, steel, 0, 0.165, 0)); // the lid
    g.add(box(0.286, 0.004, 0.121, dark, 0, 0.155, 0)); // its seam
    g.add(box(0.11, 0.01, 0.018, dark, 0, 0.18, 0)); // the folded handle
    g.add(box(0.012, 0.06, 0.04, dark, 0.146, 0.13, 0)); // the latch
    g.add(box(0.16, 0.012, 0.002, paint, -0.02, 0.09, 0.0585)); // a stencilled band on the side
  }
  return g;
}

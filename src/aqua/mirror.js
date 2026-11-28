// Planar reflection for the polished floor: the hall is rendered once more, mirrored in the floor plane,
// into a reduced-resolution target with mipmaps (for roughness blur). Same method as three's Reflector
// (reflected camera, oblique near plane at the floor) but the floor itself and anything put only on
// LAYER_NOMIRROR are left out, so the pass never recurses and skips what cannot be seen in the floor.
import * as THREE from 'three';

const _n = new THREE.Vector3(0, 1, 0), _p = new THREE.Vector3(), _cam = new THREE.Vector3(), _view = new THREE.Vector3(),
  _look = new THREE.Vector3(), _target = new THREE.Vector3(), _rot = new THREE.Matrix4(), _plane = new THREE.Plane(), _clip = new THREE.Vector4(), _q = new THREE.Vector4();

export class FloorMirror {
  constructor(renderer, scene, lights, { y = 0, scale = 0.5, samples = 4 } = {}) {
    this.renderer = renderer; this.scene = scene; this.lights = lights; this.y = y; this.scale = scale;
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, samples, depthTexture: new THREE.DepthTexture(16, 16) });
    // its depth tells the floor how far each reflected thing is from the floor (for the blur)
    // multisampled: the strips are thinner than a pixel of this half-size target at a distance and would break into dashes
    this.cam = new THREE.PerspectiveCamera(); this.cam.layers.set(0); this.cam.layers.enable(2); // layer 2: zombies (in the mirror, not in the AO pass)
    this.texMatrix = lights.U.aquaMirrorMatrix.value;
    lights.U.aquaMirror.value = this.rt.texture; lights.U.aquaMirrorDepth.value = this.rt.depthTexture;
    this.enabled = true; this.clipBias = 0.0;
  }
  setSize(w, h) { this.rt.setSize(Math.max(16, Math.round(w * this.scale)), Math.max(16, Math.round(h * this.scale))); }
  render(camera) {
    const U = this.lights.U;
    if (!this.enabled) { U.aquaMirrorOn.value = 0; return; }
    _p.set(0, this.y, 0);
    _cam.setFromMatrixPosition(camera.matrixWorld);
    _view.subVectors(_p, _cam);
    if (_view.dot(_n) > 0) { U.aquaMirrorOn.value = 0; return; } // camera below the floor
    _view.reflect(_n).negate().add(_p);
    _rot.extractRotation(camera.matrixWorld);
    _look.set(0, 0, -1).applyMatrix4(_rot).add(_cam);
    _target.subVectors(_p, _look).reflect(_n).negate().add(_p);
    const vc = this.cam;
    vc.position.copy(_view); vc.up.set(0, 1, 0).applyMatrix4(_rot).reflect(_n); vc.lookAt(_target);
    vc.near = camera.near; vc.far = camera.far; vc.updateMatrixWorld(); vc.projectionMatrix.copy(camera.projectionMatrix);
    this.texMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // oblique near plane on the floor (Lengyel)
    _plane.setFromNormalAndCoplanarPoint(_n, _p).applyMatrix4(vc.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const P = vc.projectionMatrix.elements;
    _q.x = (Math.sign(_clip.x) + P[8]) / P[0]; _q.y = (Math.sign(_clip.y) + P[9]) / P[5]; _q.z = -1; _q.w = (1 + P[10]) / P[14];
    _clip.multiplyScalar(2 / _clip.dot(_q));
    P[2] = _clip.x; P[6] = _clip.y; P[10] = _clip.z + 1 - this.clipBias; P[14] = _clip.w;
    vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();
    U.aquaMirrorProjInv.value.copy(vc.projectionMatrixInverse); U.aquaMirrorCamPos.value.copy(vc.position);
    const r = this.renderer, prevRT = r.getRenderTarget(), kd = U.aquaKd.value;
    U.aquaMirrorOn.value = 0; U.aquaKd.value = 2; U.aquaKs.value = 0; // cheaper strip lighting in the reflection (no strip highlights)
    r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, vc);
    r.setRenderTarget(prevRT);
    U.aquaKd.value = kd; U.aquaKs.value = 1; U.aquaMirrorOn.value = 1;
  }
  dispose() { this.rt.dispose(); }
}

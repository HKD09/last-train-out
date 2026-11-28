// First-person player: input (mouse, trackpad, keyboard), movement, collision and camera feel.
import * as THREE from 'three';
import { clamp, damp } from './util.js';

export const EYE = 1.66, RADIUS = 0.35;

export class Input {
  constructor(dom, game) {
    this.keys = new Set(); this.mouseFire = false; this.dx = 0; this.dy = 0; this.locked = false; this.wheel = 0; this.pressed = new Set();
    this.dom = dom; this.game = game; this.virtual = { fire: false, aim: false }; this.mouseAim = false;
    const kd = (e) => {
      if (e.repeat) return; this.keys.add(e.code); this.pressed.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseFire = false; this.mouseAim = false; });
    dom.addEventListener('mousedown', (e) => { if (!this.locked) return; if (e.button === 0) this.mouseFire = true; if (e.button === 2) { this.pressed.add('MouseRight'); this.mouseAim = true; } });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseFire = false; if (e.button === 2) this.mouseAim = false; });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // ignore the occasional huge jump some browsers report under pointer lock
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.dx += e.movementX; this.dy += e.movementY;
    });
    dom.addEventListener('wheel', (e) => { if (this.locked) { this.wheel += e.deltaY; e.preventDefault(); } }, { passive: false });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === dom; game.onLockChange(this.locked); });
    document.addEventListener('pointerlockerror', () => game.onLockChange(false));
  }
  // the ordinary pointer lock: raw ("unadjusted") mouse input only with ?raw=1, because many Windows laptop touchpads send
  // none of it, so the pointer vanished and the view would not turn (macOS does not offer raw input at all)
  lock() {
    const raw = /[?&]raw=1/.test(location.search);
    try { const p = raw ? this.dom.requestPointerLock({ unadjustedMovement: true }) : this.dom.requestPointerLock(); if (p && p.catch) p.catch(() => { if (!raw) return; try { const p2 = this.dom.requestPointerLock(); if (p2 && p2.catch) p2.catch(() => {}); } catch (e) { /* ignore */ } }); } catch (e) { try { this.dom.requestPointerLock(); } catch (e2) { /* ignore */ } }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  down(code) { return this.keys.has(code); }
  hit(code) { return this.pressed.has(code); }
  get fire() { return this.mouseFire || this.keys.has('KeyV') || this.keys.has('Enter') || this.virtual.fire; }
  endFrame() { this.pressed.clear(); this.dx = 0; this.dy = 0; }
}

export class Player {
  constructor(camera, game) {
    this.camera = camera; this.game = game;
    this.pos = new THREE.Vector3(4, 0, 0); this.vel = new THREE.Vector3();
    this.yaw = Math.PI / 2; this.pitch = 0; this.health = 100; this.maxHealth = 100; this.alive = true; this.god = false;
    this.bobT = 0; this.stride = 0; this.recoilP = 0; this.recoilY = 0; this.trauma = 0; this.lastHurt = -99; this.deathT = 0;
    this.sens = 1; this.speedNow = 0; this.kick = 0; this.sway = new THREE.Vector2(); this.lean = 0;
    this.rig = { x: 0, y: 0, pitch: 0, roll: 0 }; // pushed about by the moving train
    this.vy = 0; this.air = false; this.crouchK = 0; this.landK = 0; this.jumps = 0; this.seat = null; this.sits = 0;
  }
  reset(x, z, yaw) { this.stand(); this.pos.set(x, 0, z); this.vel.set(0, 0, 0); this.yaw = yaw; this.pitch = 0; this.health = this.maxHealth; this.alive = true; this.deathT = 0; this.trauma = 0; this.recoilP = this.recoilY = 0; this.vy = 0; this.air = false; this.crouchK = 0; this.landK = 0; }
  hurt(n, fromX, fromZ) {
    if (!this.alive || this.god) return;
    if (this.game.time - this.lastHurt < 0.4 && n < 60) return; // brief grace after each hit so a crowd cannot empty the bar in one second
    this.health -= n; this.lastHurt = this.game.time; this.trauma = Math.min(1, this.trauma + 0.35 + n * 0.01);
    this.game.onPlayerHurt(n, fromX, fromZ);
    if (this.health <= 0) { this.health = 0; this.alive = false; this.deathT = 0; this.game.onPlayerDeath(); }
  }
  addShake(a) { this.trauma = Math.min(1, this.trauma + a); }
  addRecoil(p, y) { this.recoilP += p; this.recoilY += y; }
  forward(out) { return out.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)); }

  // sitting on one of the train's seats (G): the eye goes to the seat's, facing the aisle; G again or any move stands up
  sit(s) { this.seat = s; s.taken = true; this.yaw = s.yaw; this.pitch = 0; this.vel.set(0, 0, 0); this.crouchK = 0; this.air = false; this.vy = 0; this.sits++; }
  stand() {
    const s = this.seat; if (!s) return; s.taken = false; this.seat = null;
    const tz = this.game.train ? this.game.train.z : 0; this.pos.set(s.pos.x + s.facing.x * 0.5, 0, s.pos.z + tz + s.facing.z * 0.5); // a step out into the aisle
  }
  update(dt, input) {
    const g = this.game;
    if (this.seat && (!this.alive || !g.train || g.train.carAt(this.seat.pos.x, this.seat.pos.z + g.train.z) < 0)) this.stand();
    if (this.alive && this.seat) {
      const s = 0.0021 * this.sens; this.yaw -= input.dx * s; this.pitch = clamp(this.pitch - input.dy * s, -1.45, 1.45);
      const move = input.down('KeyW') || input.down('KeyS') || input.down('KeyA') || input.down('KeyD') || input.hit('Space');
      if (input.hit('KeyG') || move) this.stand();
    } else if (this.alive && input.hit('KeyG') && g.aboard && g.train && g.train.seatNear) { const s = g.train.seatNear(this.pos.x, this.pos.z, 1.3); if (s) this.sit(s); }
    if (this.seat) { // steady: no bob, no sway from the train, the eye at the seat's
      const s = this.seat, tz = g.train.z; this.pos.set(s.pos.x, 0, s.pos.z + tz); this.speedNow = 0; this.vel.set(0, 0, 0);
      this.recoilP = damp(this.recoilP, 0, 9, dt); this.recoilY = damp(this.recoilY, 0, 9, dt); this.trauma = Math.max(0, this.trauma - dt * 1.3);
      const c = this.camera; c.position.set(s.eye.x, s.eye.y, s.eye.z + tz); c.rotation.order = 'YXZ'; c.rotation.set(this.pitch + this.recoilP, this.yaw + this.recoilY, 0);
      if (g.time - this.lastHurt > 6 && this.health < this.maxHealth) this.health = Math.min(this.maxHealth, this.health + 4 * dt);
      return;
    }
    if (this.alive) {
      // look
      const s = 0.0021 * this.sens * (1 - 0.4 * (this.aimK || 0));
      this.yaw -= input.dx * s; this.pitch -= input.dy * s;
      const ks = 2.0 * dt * (input.down('ShiftRight') ? 1.6 : 1);
      if (input.down('ArrowLeft')) this.yaw += ks; if (input.down('ArrowRight')) this.yaw -= ks;
      if (input.down('ArrowUp')) this.pitch += ks * 0.7; if (input.down('ArrowDown')) this.pitch -= ks * 0.7;
      this.pitch = clamp(this.pitch, -1.45, 1.45);
      this.sway.x = damp(this.sway.x, clamp(-input.dx * 0.004, -0.06, 0.06), 12, dt); this.sway.y = damp(this.sway.y, clamp(input.dy * 0.004, -0.06, 0.06), 12, dt);
      // move
      let fx = 0, fz = 0;
      if (input.down('KeyW')) fz -= 1; if (input.down('KeyS')) fz += 1; if (input.down('KeyA')) fx -= 1; if (input.down('KeyD')) fx += 1;
      const len = Math.hypot(fx, fz); if (len > 0) { fx /= len; fz /= len; }
      const crouch = (input.down('KeyC') || input.down('ControlLeft')) && !this.air; this.crouchK = damp(this.crouchK, crouch ? 1 : 0, 12, dt);
      const sprint = input.down('ShiftLeft') && fz < 0 && this.crouchK < 0.3;
      const speed = (sprint ? 6.4 : 4.3) * (1 - 0.4 * (this.aimK || 0)) * (1 - 0.5 * this.crouchK);
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      const wx = (fx * cos + fz * sin) * speed, wz = (-fx * sin + fz * cos) * speed;
      const acc = len > 0 ? 14 : 11;
      this.vel.x = damp(this.vel.x, wx, acc, dt); this.vel.z = damp(this.vel.z, wz, acc, dt);
      this.lean = damp(this.lean, -fx * 0.018, 8, dt);
      const ox = this.pos.x, oz = this.pos.z;
      g.moveBody(this.pos, this.vel.x * dt, this.vel.z * dt, RADIUS);
      const gy = g.heightAt(this.pos.x, this.pos.z);
      if (!this.air && input.hit('Space') && this.pos.y - gy < 0.08) { this.air = true; this.vy = 4.5; this.jumps++; g.audio.play('jump', { vol: 0.5, wet: 0.2 }); }
      if (this.air) {
        this.vy -= 13.5 * dt; this.pos.y += this.vy * dt;
        if (this.pos.y <= gy && this.vy < 0) { this.air = false; this.landK = Math.min(1, -this.vy / 5); this.pos.y = gy; this.vy = 0; g.audio.play('land', { vol: 0.55, wet: 0.3 }); this.stride = 0; }
      } else this.pos.y = damp(this.pos.y, gy, 14, dt);
      this.landK = damp(this.landK, 0, 9, dt);
      const moved = Math.hypot(this.pos.x - ox, this.pos.z - oz);
      this.speedNow = moved / Math.max(dt, 1e-4);
      this.bobT += moved * 1.9; this.stride += moved;
      if (this.air) this.stride = 0;
      if (this.stride > (sprint ? 1.9 : 1.55) * (1 - 0.25 * this.crouchK)) { this.stride = 0; g.onFootstep(); }
      // slow regeneration when not hurt for a while
      if (g.time - this.lastHurt > 6 && this.health < this.maxHealth) this.health = Math.min(this.maxHealth, this.health + 4 * dt);
    } else {
      this.deathT += dt; this.vel.set(0, 0, 0);
    }
    this.recoilP = damp(this.recoilP, 0, 9, dt); this.recoilY = damp(this.recoilY, 0, 9, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.3);
    const sh = this.trauma * this.trauma, t = g.time * 37;
    const shx = (Math.sin(t * 1.3) + Math.sin(t * 2.9 + 1)) * 0.5 * sh, shy = (Math.sin(t * 1.7 + 2) + Math.sin(t * 3.3)) * 0.5 * sh;
    const bobA = Math.min(1, this.speedNow / 4.3) * 0.032;
    const bob = Math.sin(this.bobT) * bobA, bobX = Math.cos(this.bobT * 0.5) * bobA * 0.6;
    const c = this.camera;
    let eye = EYE + (this.air ? 0 : bob) - 0.62 * this.crouchK - 0.09 * this.landK, roll = this.lean + shx * 0.05;
    if (!this.alive) { const k = clamp(this.deathT / 0.9, 0, 1), e = k * k * (3 - 2 * k); eye = EYE - e * 1.4; roll += e * 0.9; }
    const rg = this.rig; roll += rg.roll;
    c.position.set(this.pos.x + bobX * Math.cos(this.yaw) + rg.x, this.pos.y + eye + rg.y, this.pos.z - bobX * Math.sin(this.yaw) + (rg.z || 0));
    c.rotation.order = 'YXZ';
    c.rotation.set(this.pitch + this.recoilP + shy * 0.06 + rg.pitch, this.yaw + this.recoilY + shx * 0.06, roll);
  }
}

// Last Train Out — game loop and rules.
import * as THREE from 'three';
import { Gfx } from './gfx.js';
import { TexLib } from './textures.js';
import { makeCommonMats } from './materials.js';
import { buildStation, stationConfig, HL, TX, PIT_Y } from './station.js';
import { Train, FRONT_Z } from './train.js';
import { Tunnel } from './tunnel.js';
import { Player, Input } from './player.js';
import { Weapons, WEAPONS, loadWeaponAssets } from './weapons.js';
import { FX } from './fx.js';
import { Horde, loadZombies } from './enemies.js';
import { AudioSys, SOUND_NAMES } from './audio.js';
import { Hud } from './hud.js';
import { Announcer } from './announce.js';
import { clamp, damp } from './util.js';

const params = new URLSearchParams(location.search);
const TEST = params.has('test');
const VMAX = 24, ACC = 2.4, DEC = 2.0, RIDE_D = 384;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _n = new THREE.Vector3(), _ro = new THREE.Vector3(), _hit = {}, _col = new THREE.Color();
const _nm = new THREE.Matrix3();

class Game {
  constructor() {
    this.errors = []; this.ready = false; this.running = true;
    window.addEventListener('error', (e) => this.errors.push(String(e.message)));
    window.addEventListener('unhandledrejection', (e) => this.errors.push('rejection: ' + String((e.reason && e.reason.stack) || e.reason)));
    const saved = (() => { try { return JSON.parse(localStorage.getItem('lto-settings') || '{}'); } catch (e) { return {}; } })();
    this.gfx = new Gfx(document.getElementById('c'), params.get('q') || saved.q || 'high');
    this.scene = this.gfx.scene; this.lib = new TexLib(this.gfx.renderer);
    this.audio = new AudioSys(); if (saved.vol != null) this.audio.volume = saved.vol; if (params.has('mute')) this.audio.muted = true;
    this.input = new Input(this.gfx.canvas, this);
    this.player = new Player(this.gfx.camera, this); if (saved.sens) this.player.sens = saved.sens;
    this.hud = new Hud(this); this.pa = new Announcer(this); this.silentVoice = params.has('mute');
    this.time = 0; this.mode = 'loading'; this.phase = 'idle'; this.phaseT = 0; this.wave = 0; this.stationIndex = 0; this.shiftZ = 0; this.timeScale = +(params.get('speed') || 1);
    this.fps = 60; this.frames = 0; this.fpsAcc = 0; this.showFps = params.has('fps'); this.drawCalls = 0; this.tris = 0; this.frameMs = [];
    this.adapt = !params.has('noadapt'); this.slowAcc = 0; this.slowN = 0; this.slowHits = 0;
    this.maxCorpses = 14; this.pickups = []; this.raycaster = new THREE.Raycaster(); this.zoneList = []; this.colliders = [];
    this.trainState = 'away'; this.trainV = 0; this.trainSpeedNow = 0; this.travel = 0; this.rideV = 0; this.rideD = RIDE_D; this.nextStation = null; this.nextCfg = null; this.building = false;
    this.flashOn = true; this.stats = { kills: 0, headshots: 0, waves: 0, t0: 0 }; this.route = [];
    this.loops = {}; this.clackD = 0; this.dripT = 3; this.zapT = 4; this.rumbleT = 30;
    this.best = (() => { try { return JSON.parse(localStorage.getItem('lto-best') || 'null'); } catch (e) { return null; } })();
    this.hud.menu('loading', { text: 'Building the first station…' });
    this.boot().catch((e) => { this.errors.push(String(e.stack || e)); console.error(e); this.hud.menu('loading', { text: 'Something went wrong while loading. ' + e.message }); this.ready = true; });
  }
  saveSettings() { try { localStorage.setItem('lto-settings', JSON.stringify({ q: this.gfx.qualityName, sens: this.player.sens, vol: this.audio.volume })); } catch (e) { /* private mode */ } }
  setQuality(q) { this.gfx.setQuality(q); this.saveSettings(); }

  async boot() {
    this.C = makeCommonMats(this.lib); this.ctx = { lib: this.lib, C: this.C, renderer: this.gfx.renderer };
    this.runSeed = +(params.get('seed') || 0) || (Math.floor(Math.random() * 9000) + 11);
    const cfg0 = stationConfig(1, this.runSeed);
    const names = []; for (let i = 1; i <= 8; i++) names.push(stationConfig(i, this.runSeed).name);
    this.makeTrain = () => {
      if (this.train) { this.scene.remove(this.train.group); this.train.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
      this.train = new Train(this.ctx, cfg0.line, names); this.scene.add(this.train.group); this.train.z = -400;
      this.train.onGlass = (pane) => { const p = new THREE.Vector3(pane.x, pane.y, pane.z).applyMatrix4(pane.car.group.matrixWorld); this.fx.glassBurst(p, _n.set(1, 0, 0), pane.w, pane.h); this.audio.play('glass_break', { pos: p, vol: 0.9 }); this.audio.play('glass_heavy', { pos: p, vol: 0.8 }); };
    };
    this.makeTrain();
    this.tunnel = new Tunnel(this.ctx); this.scene.add(this.tunnel.group);
    const [variants, wAssets] = await Promise.all([loadZombies(), loadWeaponAssets((params.get('plain') || '').split(',')), this.audio.ready]);
    this.horde = new Horde(this, variants);
    this.fx = new FX(this);
    this.weapons = new Weapons(this, wAssets);
    this.firstIndex = Math.max(1, +(params.get('wave') || 1));
    await this.loadStation(this.firstIndex, false);
    this.gfx.renderer.compile(this.scene, this.gfx.camera);
    this.mode = 'menu'; this.ready = true;
    this.hud.menu('start', { line: cfg0.line, best: this.best });
    if (params.has('god')) this.player.god = true;
    if (params.has('autostart')) this.onMenuGo('start');
  }

  // build station `index`, make it the current one at the origin
  async loadStation(index, spread) {
    const cfg = stationConfig(index, this.runSeed);
    const S = await buildStation(this.ctx, cfg, { spread });
    if (this.station) this.station.dispose();
    this.station = S; this.stationIndex = index; this.scene.add(S.group); S.group.position.z = 0; this.adopt(S);
    this.applyLook(S, true); this.captureEnvFor(S);
    this.fx.setStation(S); this.decalMats = S.decals; this.tunnel.update(0, [[-HL, HL]]); this.travel = 0;
    this.lib.gc();
    return S;
  }
  adopt(S) { S.game = this; S.emit = (n, p, o) => this.audio.play(n, { pos: _v3.set(p.x, p.y, p.z + S.group.position.z), wet: 0.8, ...o }); }
  applyLook(S, instant) {
    const cfg = S.cfg, L = this.gfx.lights;
    this.lookTarget = { fog: new THREE.Color(cfg.fog[0]), dens: cfg.fog[1], hemiA: new THREE.Color(cfg.hemi[0]), hemiB: new THREE.Color(cfg.hemi[1]), hemiI: cfg.hemi[2], sun: new THREE.Color(cfg.lightColor) };
    if (instant) { const T = this.lookTarget; this.scene.fog.color.copy(T.fog); this.scene.fog.density = T.dens; this.scene.background.copy(T.fog).multiplyScalar(0.35); L.hemi.color.copy(T.hemiA); L.hemi.groundColor.copy(T.hemiB); L.hemi.intensity = T.hemiI; }
    this.scene.environmentIntensity = 0.3;
  }
  captureEnvFor(S) {
    const L = this.gfx.lights, gz = S.group.position.z;
    S.update(this.time, 0.016, L, _v.set(S.PW * 0.5, 1.7, gz)); this.scene.updateMatrixWorld(true);
    const hide = [this.weapons.root, this.fx.motes, this.fx.add.mesh, this.fx.alpha.mesh]; for (const z of this.horde.list) hide.push(z.root);
    this.gfx.setEnv(this.gfx.captureEnv(new THREE.Vector3(S.PW * 0.5, 1.7, gz), hide));
  }

  // ------------------------------------------------------------ run control
  onMenuGo(kind) {
    this.audio.start(); this.audio.play('ui_click'); this.input.pressed.clear(); this.input.wheel = 0;
    this.mode = 'play'; this.hud.menu(null); this.hud.show(true);
    if (kind === 'start' || kind === 'over' || kind === 'restart') this.startRun();
    if (!TEST) this.input.lock();
  }
  onLockChange(locked) { if (!locked && this.mode === 'play' && !TEST) { this.pa.stop(); this.mode = 'paused'; this.hud.menu('pause'); for (const k of Object.values(this.loops)) if (k) k.setVol(0); } }
  async startRun() {
    const fresh = this.stationIndex === this.firstIndex && !this.dirty && this.station;
    this.horde.clear(); this.weapons.reset(); for (const p of this.pickups) this.scene.remove(p.mesh); this.pickups.length = 0;
    this.stats = { kills: 0, headshots: 0, waves: 0, t0: this.time }; this.phase = 'intro'; this.phaseT = 0; this.trainState = 'away'; this.train.z = -400; this.train.setDoors(false); this.travel = 0; this.rideV = 0;
    if (this.nextStation) { this.nextStation.dispose(); this.nextStation = null; }
    if (!fresh) { this.mode = 'loading'; this.hud.menu('loading', { text: 'Resetting the line…' }); this.makeTrain(); await this.loadStation(this.firstIndex, false); this.hud.menu(null); this.mode = 'play'; this.phase = 'intro'; this.phaseT = 0; }
    this.dirty = true; this.wave = this.firstIndex; const S = this.station;
    this.route = [S.cfg.name]; this.audio.setSpace('station');
    this.player.reset(S.PW * 0.74, 0, Math.PI / 2 + 0.3); this.gfx.final.uniforms.uFade.value = 0;
    this.hud.station(S.cfg, this.stationIndex); this.hud.banner(S.cfg.name, `${S.cfg.line.name} · Stop ${this.stationIndex}`, 3.5);
    this.setBoard(); this.pa.say(`Attention please. ${S.cfg.name} station is closed. Evacuation trains only.`, { delay: 0.6 });
  }
  setBoard() {
    const S = this.station; if (!S || !S.setBoard) return; const c = S.cfg, l = c.line.letter;
    if (this.phase === 'wave' || this.phase === 'intro' || this.phase === 'arrive') S.setBoard([[`${l}  ${c.nextName}`, 'DELAYED'], [`!! ${this.horde.remaining || 'MANY'} INFECTED NEARBY !!`, '']]);
    else if (this.trainState === 'arriving') S.setBoard([[`${l}  ${c.nextName}`, 'ARRIVING'], ['Stand clear of the edge', '']]);
    else S.setBoard([[`${l}  ${c.nextName}`, 'BOARD NOW'], ['Evacuation train - all aboard', '']]);
  }

  // ------------------------------------------------------------ world queries
  rebuildZones() {
    const z = this.zoneList; z.length = 0;
    const st = this.station, onPlatform = st && this.phase !== 'ride';
    if (onPlatform) for (const r of st.zones) z.push(r);
    this.train.zones(z, this.trainDocked);
    this.colliders = onPlatform ? st.colliders : [];
  }
  inZones(x, z) { for (const r of this.zoneList) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return true; return false; }
  moveBody(pos, dx, dz, r) {
    let nx = pos.x + dx, nz = pos.z + dz;
    for (const c of this.colliders) {
      if (nx > c.x0 - r && nx < c.x1 + r && nz > c.z0 - r && nz < c.z1 + r) {
        const pl = nx - (c.x0 - r), pr = (c.x1 + r) - nx, pb = nz - (c.z0 - r), pt = (c.z1 + r) - nz, m = Math.min(pl, pr, pb, pt);
        if (m === pl) nx = c.x0 - r; else if (m === pr) nx = c.x1 + r; else if (m === pb) nz = c.z0 - r; else nz = c.z1 + r;
      }
    }
    if (this.inZones(nx, nz)) { pos.x = nx; pos.z = nz; } else if (this.inZones(nx, pos.z)) pos.x = nx; else if (this.inZones(pos.x, nz)) pos.z = nz;
    else if (!this.inZones(pos.x, pos.z)) { // stranded outside every walkable area (a doorway that has just closed, say): ease back to the nearest walkable spot
      let bx = pos.x, bz = pos.z, bd = 1e9;
      for (const r of this.zoneList) { const cx = clamp(pos.x, r.x0, r.x1), cz = clamp(pos.z, r.z0, r.z1), d = Math.hypot(cx - pos.x, cz - pos.z); if (d < bd) { bd = d; bx = cx; bz = cz; } }
      pos.x += clamp(bx - pos.x, -0.06, 0.06); pos.z += clamp(bz - pos.z, -0.06, 0.06);
    }
  }
  get trainDocked() { return this.trainState === 'docked'; }
  get spawningAllowed() { return this.phase === 'wave'; }
  canShoot() { return this.mode === 'play'; }
  groundAt(x, z) { if (x >= -0.1) return this.heightAt(x, z); if ((this.trainDocked || this.phase === 'ride') && this.train.carAt(x, z) >= 0) return 0; return PIT_Y + 0.05; }
  heightAt(x, z) { const S = this.station; return S && this.phase !== 'ride' ? S.heightAt(x, z) : 0; }
  inCorridor(x, z) { return this.station ? this.station.regionAt(x, z).d > 0 : false; }
  ragBounds(x, z) {
    const S = this.station, car = (this.trainDocked || this.phase === 'ride') ? this.train.carAt(x, z) : -1;
    if (car >= 0 || !S) { const c = Math.max(0, car), cz = this.train.z + this.train.cars[c].cz; return { x0: TX - 1.38, x1: TX + 1.38, z0: cz - 7.3, z1: cz + 7.3, ground: () => 0 }; }
    const r = S.regionAt(x, z);
    if (r.d > 0) { const c = S.corridors[r.c]; return { x0: Math.min(c.z1.x0, c.z2.x0, c.z3.x0) - 0.3, x1: Math.max(c.z1.x1, c.z2.x1, c.z3.x1) + 0.3, x0b: 0, z0: Math.min(c.z1.z0, c.z2.z0, c.z3.z0) - 0.3, z1: Math.max(c.z1.z1, c.z2.z1, c.z3.z1) + 0.3, ground: (px, pz) => S.heightAt(px, pz) }; }
    const inPit = x < 0.2, far = S.two && x < -7.4;
    return { x0: this.trainDocked ? -0.06 : S.xFar + 0.2, x1: S.PW - 0.1, z0: inPit && !far ? -HL - 18 : -HL + 0.15, z1: inPit && !far ? HL + 18 : HL - 0.15, ground: (px) => (px >= -0.08 || (S.two && px < -7.45) ? 0 : PIT_Y + 0.12) };
  }
  // nearest thing along a ray: walls, props, train, zombies
  raycast(o, d, maxDist, zombies = true) {
    let best = null, bt = maxDist;
    const S = this.station, tr = this.train;
    const testSurfaces = (list) => {
      for (const s of list) { const g = s.group; _ro.copy(o).sub(g.getWorldPosition(_v2)); const h = s.raycast(_ro, d, bt, _hit); if (h && h.t < bt) { bt = h.t; best = { t: h.t, normal: new THREE.Vector3().copy(h.n), parent: g, surf: s.surf, surface: s, back: h.back, k: h.k }; } }
    };
    if (S) testSurfaces(S.surfaces); testSurfaces(tr.surfaces);
    const rc = this.raycaster; rc.set(o, d); rc.far = bt; rc.near = 0;
    const testSolids = (list) => {
      const hits = rc.intersectObjects(list, false);
      for (const h of hits) { if (h.object.userData.dead) continue; if (h.distance < bt) { bt = h.distance; _nm.getNormalMatrix(h.object.matrixWorld); const n = h.face ? h.face.normal.clone().applyMatrix3(_nm).normalize() : new THREE.Vector3(0, 1, 0); if (n.dot(d) > 0) n.negate(); best = { t: bt, normal: n, parent: h.object.parent, surf: h.object.userData.surf, pane: h.object.userData.pane }; } break; }
    };
    if (S) testSolids(S.solids); rc.far = bt; testSolids(tr.solids);
    if (zombies) { const zh = this.horde.rayHit(o, d, bt); if (zh) { bt = zh.t; best = { t: bt, zombie: zh.z, zone: zh.zone, normal: new THREE.Vector3().copy(d).negate() }; } }
    if (best) best.point = new THREE.Vector3().copy(o).addScaledVector(d, bt);
    return best;
  }
  shoot(o, dir, w) {
    const hit = this.raycast(o, dir, w.range, true);
    const S = this.station;
    if (S) { // shooting out a lamp
      const lim = hit ? hit.t : w.range;
      for (const b of S.breakables) { if (!(b.light || b.ext) || b.dead) continue; _v.set(b.x, b.y, b.z + S.group.position.z).sub(o); const al = _v.dot(dir); if (al < 0 || al > lim + 0.3) continue; if (_v.lengthSq() - al * al < (b.ext ? 0.035 : 0.02)) { if (b.ext) this.burstExtinguisher(b); else this.breakLight(b); break; } }
    }
    if (!hit) return null;
    if (hit.zombie) {
      const z = hit.zombie; const killed = this.horde.damage(z, w.dmg, hit.zone, dir, hit.point, w);
      this.fx.blood(hit.point, dir, hit.zone === 'head' ? 1.6 : 1); this.audio.play('hit_flesh', { pos: hit.point, vol: 0.7, gap: 0.04 });
      this.hud.hit(killed, hit.zone === 'head'); this.audio.play(hit.zone === 'head' ? 'headshot' : 'hitmark', { vol: 0.8, wet: 0 });
      if (Math.random() < 0.55) { const h2 = this.raycast(hit.point, dir, 3.5, false); if (h2 && h2.parent && !h2.pane) this.fx.decal(h2.parent, h2.point, h2.normal, 0.5 + Math.random() * 0.7, [Math.floor(Math.random() * 4), 2]); else if (!h2 && S) { _v.copy(hit.point).addScaledVector(dir, 0.8); _v.y = this.groundAt(_v.x, _v.z); if (_v.y === 0 && _v.x > 0) this.fx.decal(S.group, _v, _n.set(0, 1, 0), 0.5 + Math.random() * 0.6, [Math.floor(Math.random() * 4), 2]); } }
    } else {
      const surf = hit.surf || 'stone';
      this.fx.impact(hit.point, hit.normal, surf);
      const prop = hit.parent && hit.parent.userData.prop;
      if (hit.pane) { const p = hit.pane; p.hp--; if (p.hp <= 0) this.train.breakPane(p); else { this.fx.decal(hit.parent, hit.point, hit.normal, 0.4, [2 + Math.floor(Math.random() * 2), 1]); this.audio.play('hit_glass', { pos: hit.point, vol: 0.7 }); } }
      else {
        let plate = null, fell = null;
        if (prop) prop.shot(this, hit.point, hit.normal, dir, w);
        else if (S && hit.parent === S.group) {
          const lp = _v.copy(hit.point); lp.z -= S.group.position.z;
          plate = this.plateAt(S, lp);
          if (plate) this.hitPlate(S, plate, hit, dir);
          else if (hit.surface) {
            fell = hit.back ? hit.surface.chipNear(hit.k, 2) : hit.surface.chip(hit.k, (w.dmg > 30 ? 2 : 1) + (Math.random() < 0.2 ? 1 : 0));
            if (fell) { // a tile comes away
              const tag = hit.surface.tag, c = _col.set(tag === 'floor' ? S.cfg.floor : tag === 'ceil' ? S.cfg.ceil : S.cfg.tile);
              this.fx.rubble(fell, hit.normal, c, 3 + (Math.random() * 3 | 0), 2.2, 1.1); this.fx.dust(hit.point, 2, 0.7, 0.55); this.fx.clearDecals(S.group, fell, 0.34);
              this.audio.play('tile_break', { pos: hit.point, vol: 0.8, gap: 0.05 });
            }
          }
        }
        if (!plate && !fell && hit.parent && !(prop && prop.state === 1)) this.fx.decal(hit.parent, hit.point, hit.normal, surf === 'metal' ? 0.11 : 0.15 + Math.random() * 0.06, surf === 'metal' ? [Math.floor(Math.random() * 2), 1] : surf === 'glass' ? [2 + Math.floor(Math.random() * 2), 1] : [Math.floor(Math.random() * 4), 0]);
        this.audio.play(surf === 'metal' ? 'hit_metal' : surf === 'glass' ? 'hit_glass' : surf === 'wood' ? 'hit_wood' : surf === 'soft' ? 'zstep' : 'hit_stone', { pos: hit.point, vol: 0.6, gap: 0.03 });
        if ((surf === 'metal' || surf === 'stone') && Math.random() < 0.18) this.audio.play('ricochet', { pos: hit.point, vol: 0.5 });
      }
    }
    return hit;
  }
  // is there a poster or sign on the wall at this point (station-local)?
  plateAt(S, lp) {
    for (const r of S.plates) {
      if (r.gone) continue; const dx = lp.x - r.p.x, dy = lp.y - r.p.y, dz = lp.z - r.p.z;
      if (Math.abs(dx * r.n.x + dy * r.n.y + dz * r.n.z) > 0.14) continue;
      if (Math.abs(dx * r.t.x + dy * r.t.y + dz * r.t.z) < r.w / 2 && Math.abs(dx * r.up.x + dy * r.up.y + dz * r.up.z) < r.h / 2) return r;
    }
    return null;
  }
  hitPlate(S, r, hit, dir) {
    const gz = S.group.position.z, wp = _v2.copy(hit.point).addScaledVector(r.n, 0.02); r.hp--;
    if (r.hp > 0) { this.fx.decal(S.group, wp, r.n, r.glow ? 0.3 : r.paper ? 0.13 + Math.random() * 0.05 : 0.1, r.glow ? [2 + Math.floor(Math.random() * 2), 1] : r.paper ? [Math.floor(Math.random() * 4), 0] : [Math.floor(Math.random() * 2), 1]); if (r.paper) this.audio.play('paper_tear', { pos: hit.point, vol: 0.35, gap: 0.08 }); return; }
    const lp = new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z - gz);
    if (r.glow) { r.mat.emissiveIntensity = 0.02; r.mat.color.multiplyScalar(0.35); r.hp = 1e9; this.fx.sparks(hit.point, 14, 3); this.fx.glassBurst(hit.point, r.n, r.w * 0.6, r.h * 0.6); this.audio.play('light_break', { pos: hit.point, vol: 0.7 }); this.audio.play('spark', { pos: hit.point, vol: 0.7 }); }
    else { r.gone = true; r.mesh.visible = false; this.fx.scraps(lp, r.n, _col.set(0xcfc8b8), 10, Math.min(0.4, r.w * 0.4)); this.fx.clearDecals(S.group, r.p, Math.max(r.w, r.h) * 0.6); this.audio.play('paper_tear', { pos: hit.point, vol: 0.9 }); }
  }
  burstExtinguisher(b) {
    if (b.dead) return; b.dead = true; const S = this.station; const p = new THREE.Vector3(b.x, b.y, b.z + S.group.position.z);
    this.fx.emitter('gas', p, 2.8, _n.set(-1, 0.25, 0)); this.fx.sparks(p, 6, 2); this.audio.play('ext_burst', { pos: p, vol: 1.0 }); this.horde.stun(p, 4.5, 2.2);
  }
  breakLight(b) {
    if (b.dead) return; b.dead = true; b.hit(); const S = this.station; const p = new THREE.Vector3(b.x, b.y, b.z + S.group.position.z);
    this.fx.impact(p, _n.set(0, -1, 0), 'metal'); this.fx.glassBurst(p, _n.set(0, -1, 0), 0.6, 0.2); this.audio.play('light_break', { pos: p, vol: 0.8 });
  }
  // a rocket goes off at p
  explode(p, n, hit) {
    const S = this.station, fx = this.fx, pl = this.player;
    p = p.clone(); n = n.clone();
    fx.explosion(p); this.audio.play('explosion', { pos: p, vol: 1.3, ref: 9, roll: 0.6 }); this.audio.play('debris', { pos: p, vol: 0.8, delay: 0.35 });
    const pd = p.distanceTo(_v.set(pl.pos.x, 1.0, pl.pos.z));
    pl.addShake(clamp(1.3 - pd / 16, 0, 1)); this.gfx.final.uniforms.uFlash.value = clamp(0.5 - pd / 30, 0, 0.5);
    if (pd < 6) pl.hurt(75 * Math.pow(1 - pd / 6, 1.4), p.x, p.z);
    { const k0 = this.stats.kills; this.horde.blast(p, 6.5, 430); if (this.stats.kills > k0 && this.weapons.hits < this.weapons.shots) this.weapons.hits++; }
    if (S) {
      const gz = S.group.position.z; const lp = new THREE.Vector3(p.x, p.y, p.z - gz); const tile = new THREE.Color(S.cfg.tile), flr = new THREE.Color(S.cfg.floor);
      for (const s of S.surfaces) { const rem = s.blast(lp, s.tag === 'floor' ? 1.5 : 1.8, (this.time * 1000) | 0); if (!rem.length) continue; const nn = s.shape.type === 'plane' ? s.n : _n.set(0, -1, 0); const col = Math.abs(nn.y) > 0.5 ? flr : tile; const step = Math.max(1, Math.floor(rem.length / 22)); for (let i = 0; i < rem.length; i += step) { fx.rubble(rem[i], nn, col, 2, 5, 1.3); if (i % (step * 4) === 0) fx.rubble(rem[i], nn, col, 1, 3.5, 2.3); } }
      fx.clearDecals(S.group, lp, 2.0);
      for (const b of S.breakables) { if (b.dead) continue; const d = Math.hypot(b.x - lp.x, b.y - lp.y, b.z - lp.z); if (d < 2.6 + b.r) { if (b.light) this.breakLight(b); else if (b.ext) this.burstExtinguisher(b); else { b.dead = true; b.hit(); } } }
      for (const pr of S.props) { const gp = pr.group.position; const d = Math.hypot(gp.x - lp.x, gp.y - lp.y, gp.z - lp.z); if (d < 5) { _v.set(gp.x - lp.x, gp.y - lp.y + 0.4, gp.z - lp.z).normalize(); if (d < 3.6) { if (!pr.broken) pr.breakNow(this, _v2.set(gp.x, gp.y, gp.z + gz), _n.set(-_v.x, 0, -_v.z).normalize(), _v); pr.knock(_v, 3 + 9 * (1 - d / 3.6)); this.audio.play('clang', { pos: p, vol: 0.6, delay: 0.1 + Math.random() * 0.3 }); } else pr.char(); } }
      if (hit && hit.parent === S.group) fx.scorch(S.group, p, n, 3.4);
      for (let i = 0; i < 14; i++) fx.rubble(lp, n, tile, 1, 7, 1.4);
    }
    const tr = this.train; let trainHit = false;
    for (const s of tr.surfaces) { const g = s.group; const lp = g.worldToLocal(p.clone()); const rem = s.blast(lp, 1.55, (this.time * 977) | 0); if (rem.length) { trainHit = true; if (S) { const dark = new THREE.Color(0x3a3c3e); const step = Math.max(1, Math.floor(rem.length / 6)); for (let i = 0; i < rem.length; i += step) { const w = g.localToWorld(rem[i].clone()); w.z -= S.group.position.z; fx.rubble(w, s.n, dark, 1, 5); } } } }
    for (const b of tr.breakables) { const w = _v.set(b.x, b.y, b.z).applyMatrix4(b.owner.matrixWorld); if (w.distanceTo(p) < 2.4 + b.r) b.hit(); }
    if (hit && hit.parent && hit.parent !== (S && S.group) && !hit.zombie) fx.scorch(hit.parent, p, n, 2.6);
    if (trainHit) this.audio.play('clang', { pos: p, vol: 0.9, delay: 0.05 });
    for (const pk of this.pickups) if (pk.mesh.position.distanceTo(p) < 3) pk.t = 99;
  }

  // ------------------------------------------------------------ events
  onShot() { /* reserved for stats */ }
  onFootstep() { const inTrain = this.train.carAt(this.player.pos.x, this.player.pos.z) >= 0; this.audio.play('footstep', { vol: inTrain ? 0.5 : 0.42, rate: inTrain ? 0.8 : 0.95 + Math.random() * 0.15, wet: 0.35 }); }
  onPlayerHurt(n, fx, fz) {
    this.gfx.final.uniforms.uHurt.value = Math.min(1, this.gfx.final.uniforms.uHurt.value + 0.45 + n * 0.012);
    this.audio.play('player_hurt', { vol: 0.9, wet: 0.1 }); this.audio.play('punch', { vol: 0.8, wet: 0.1 });
    if (fx !== undefined) { const a = Math.atan2(fx - this.player.pos.x, fz - this.player.pos.z); this.hud.damage(-(a - this.player.yaw + Math.PI)); }
  }
  onPlayerDeath() {
    this.audio.play('player_death', { vol: 1, wet: 0.3 }); this.audio.play('game_over', { vol: 0.9, wet: 0.2, delay: 0.5 }); this.phase = 'dead'; this.phaseT = 0;
    if (this.loops.heart) { this.loops.heart.stop(); this.loops.heart = null; }
  }
  onKill(z, headshot) {
    this.stats.kills++; if (headshot) this.stats.headshots++;
    const r = Math.random();
    if (r < 0.22 && this.phase !== 'ride' && z.pos.x > 0.6 && z.pos.y > -0.2) this.dropPickup(z.pos.x, z.pos.z, r < 0.07 ? 'health' : 'ammo');
    if (this.phase === 'wave') this.setBoard();
  }
  onCorpse(z, chest) { // a pool of blood spreads under a body that has come to rest on the platform
    const S = this.station; if (!S || this.phase === 'ride' || chest.y > 0.4 || chest.x < 0.15) return;
    this.fx.decal(S.group, _v.set(chest.x, 0, chest.z), _n.set(0, 1, 0), 0.9 + Math.random() * 0.7, [Math.floor(Math.random() * 4), 3]);
  }
  dropPickup(x, z, kind) {
    const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.22), new THREE.MeshStandardMaterial({ color: kind === 'health' ? 0xe8e8e8 : 0x3f5a2c, roughness: 0.6, emissive: kind === 'health' ? 0x802020 : 0x304a10, emissiveIntensity: 0.9 })); g.add(m);
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.345, 0.06, 0.225), new THREE.MeshBasicMaterial({ color: kind === 'health' ? 0xff2020 : 0xffc020 })); g.add(s); if (kind === 'health') g.add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.205, 0.225), s.material));
    g.position.set(x, 0.35, z); this.scene.add(g); this.pickups.push({ mesh: g, kind, t: 0, x, z });
  }
  nextPhase(p) { this.phase = p; this.phaseT = 0; }
  startWaveNow() {
    this.horde.startWave(this.wave); this.nextPhase('wave'); this.hud.banner(`WAVE ${this.wave}`, `${this.horde.total} infected`, 2.5); this.audio.play('wave_start', { vol: 0.8, wet: 0.3 }); this.setBoard();
  }

  // ------------------------------------------------------------ per-frame rules
  updateFlow(dt) {
    const pl = this.player, tr = this.train, S = this.station, hud = this.hud, A = this.audio;
    this.phaseT += dt; this.shiftZ = 0;
    const aboard = tr.carAt(pl.pos.x, pl.pos.z) >= 0 && pl.pos.x < TX + 1.15;
    this.aboard = aboard;
    const doorPos = _v2.set(0, 1.5, pl.pos.z);
    switch (this.phase) {
      case 'intro':
        hud.objective('');
        if (this.phaseT > 2.5) this.startWaveNow();
        break;
      case 'wave':
        hud.objective(this.horde.remaining <= 3 && this.horde.remaining > 0 ? `${this.horde.remaining} left — hunt them down` : '');
        if (this.trainState === 'docked' && !aboard && this.phaseT > 3 && pl.pos.x > 1.0 && !this.horde.list.some((z) => z.state === 'alive' && tr.carAt(z.pos.x, z.pos.z) >= 0)) { // the train does not wait around (but never leaves with a zombie aboard)
          if (tr.doorTarget === 1) { tr.setDoors(false); A.play('door_chime', { pos: doorPos, vol: 0.7 }); A.play('door_move', { pos: doorPos, vol: 0.6, delay: 0.5 }); }
          if (tr.doorsClosed) { this.trainState = 'leaving'; this.trainV = 0; }
        }
        if (this.horde.cleared) {
          this.stats.waves++; this.nextPhase('cleared'); hud.banner('PLATFORM CLEAR', 'The train is on its way', 3); A.play('wave_clear', { vol: 0.8, wet: 0.3 }); this.pa.say(`The next train, to ${S.cfg.nextName}, is now approaching. Please stand back from the platform edge.`, { delay: 1.4 });
          for (const z of this.horde.list) if (z.rag && z.pos.x < 0.2 && !z.sink) { z.state = 'corpse'; z.sink = 0.001; } // clear the line for the train
          if (this.trainState !== 'docked') { this.trainState = 'arriving'; tr.z = -118; this.trainV = 20; tr.setDoors(false); tr.door = 0; this.squealed = false; A.play('horn', { pos: _v.set(TX, 1.5, -60), vol: 1, ref: 14, roll: 0.5, wet: 0.9, delay: 0.6 }); }
          tr.setDestination(S.cfg.nextName); this.setBoard();
        }
        break;
      case 'cleared':
        if (this.trainState === 'docked') {
          if (tr.doorTarget === 0 && this.phaseT > 0.3) { tr.setDoors(true); A.play('door_chime', { pos: doorPos, vol: 0.8 }); A.play('door_move', { pos: doorPos, vol: 0.7, delay: 0.2 }); this.setBoard(); this.pa.say(`${S.cfg.line.name} to ${S.cfg.nextName}. Please mind the gap.`, { chime: false, delay: 0.8 }); }
          hud.objective(aboard ? 'Hold on — doors closing' : `Board the train to ${S.cfg.nextName}`);
          if (aboard && tr.doorsOpen) { this.boardT = (this.boardT || 0) + dt; if (this.boardT > 0.9) { this.boardT = 0; tr.setDoors(false); A.play('door_chime', { vol: 0.8, wet: 0.3 }); A.play('door_move', { vol: 0.7, delay: 0.5, wet: 0.3 }); this.nextPhase('depart'); this.pa.say('Stand clear of the closing doors.', { chime: false }); } } else this.boardT = 0;
        } else hud.objective('Train arriving — stand clear of the edge');
        break;
      case 'depart':
        hud.objective('Doors closing');
        if (!aboard) { tr.setDoors(true); this.nextPhase('cleared'); break; }
        if (tr.doorsClosed) this.beginRide();
        break;
      case 'ride': this.updateRide(dt); break;
      case 'arrive':
        hud.objective(`${S.cfg.name} — step off when ready`);
        if (this.phaseT > 0.8 && tr.doorTarget === 0) { tr.setDoors(true); A.play('door_chime', { vol: 0.8, wet: 0.3 }); A.play('door_move', { vol: 0.7, delay: 0.2, wet: 0.3 }); }
        if ((!aboard && pl.pos.x > 0.7) || this.phaseT > 14) this.startWaveNow();
        break;
      case 'dead':
        hud.objective('');
        this.gfx.final.uniforms.uFade.value = clamp((this.phaseT - 1.2) / 1.6, 0, 0.75);
        if (this.phaseT > 2.6 && this.mode === 'play') this.gameOver();
        break;
    }
    // the train moving on its own (arriving / leaving) while the player is on the platform
    if (this.trainState === 'arriving') {
      const a = 20 * 20 / (2 * 118); this.trainV = Math.max(0.5, this.trainV - a * dt); tr.z = Math.min(0, tr.z + this.trainV * dt);
      if (!this.squealed && this.trainV < 9) { this.squealed = true; A.play('brake_squeal', { pos: _v.set(TX, 0, tr.z + 10), vol: 0.9, ref: 8, wet: 0.8 }); }
      if (tr.z >= -0.005) { tr.z = 0; this.trainV = 0; this.trainState = 'docked'; this.phaseT = 0; }
      this.trainSpeedNow = this.trainV;
    } else if (this.trainState === 'leaving') {
      this.trainV += 1.7 * dt; tr.z += this.trainV * dt; this.trainSpeedNow = this.trainV; if (tr.z > 190) { this.trainState = 'away'; tr.z = -400; this.trainV = 0; this.trainSpeedNow = 0; }
    } else if (this.phase !== 'ride') this.trainSpeedNow = 0;
  }
  beginRide() {
    const A = this.audio; this.nextPhase('ride'); this.rideToken = (this.rideToken || 0) + 1; this.travel = 0; this.rideV = 0; this.rideD = RIDE_D; this.trainState = 'riding'; this.squealed = false; this.announced = false; this.arrivingSaid = false; this.swapped = false; this.arcNext = 5 + Math.random() * 5;
    this.horde.clear(); for (const p of this.pickups) this.scene.remove(p.mesh); this.pickups.length = 0;
    this.nextCfg = stationConfig(this.stationIndex + 1, this.runSeed);
    const got = this.weapons.resupply(); const healed = this.player.health < this.player.maxHealth; this.player.health = Math.min(this.player.maxHealth, this.player.health + 45);
    this.hud.toast(got || healed ? 'Resupplied from the locker: ammunition and first aid' : 'All stocked up'); A.play('resupply', { vol: 0.7, wet: 0.2 }); if (healed) A.play('heal', { vol: 0.6, delay: 0.5, wet: 0.2 });
    A.setSpace('train');
  }
  updateRide(dt) {
    const S = this.station, tr = this.train, A = this.audio, hud = this.hud;
    let remaining = this.rideD - this.travel;
    if (!this.nextStation && remaining < 190) { this.rideD += 64; remaining += 64; } // next station not built yet: keep rolling
    const brakeD = this.rideV * this.rideV / (2 * DEC);
    if (remaining <= brakeD + 0.5) this.rideV = Math.max(0.5, Math.sqrt(Math.max(0, 2 * DEC * remaining))); else this.rideV = Math.min(VMAX, this.rideV + ACC * dt);
    let step = this.rideV * dt; if (step > remaining) step = remaining;
    this.travel += step; this.shiftZ = -step; this.trainSpeedNow = this.rideV; remaining -= step;
    if (S && !this.swapped) S.group.position.z = -this.travel;
    hud.objective(remaining < 150 && this.nextStation ? `Arriving at ${this.nextCfg.name}` : '');
    // leave the old station behind, then build the next one ahead
    if (!this.swapped && this.travel > 105) { this.swapped = true; S.dispose(); this.station = null; this.fx.setStation(null); this.buildNext(); }
    if (this.nextStation) this.nextStation.group.position.z = this.rideD - this.travel;
    if (!this.announced && this.travel > 70) { this.announced = true; this.pa.say(`This is a ${this.nextCfg.line.name} train. The next stop is ${this.nextCfg.name}.`); }
    if (!this.arrivingSaid && this.nextStation && remaining < 105) { this.arrivingSaid = true; this.pa.say(`Now arriving at ${this.nextCfg.name}. Infected have been reported on the platform.`, { chime: false }); }
    if (!this.squealed && remaining < 60 && this.rideV < 13) { this.squealed = true; A.play('brake_squeal', { vol: 0.5, wet: 0.5 }); }
    const iv = []; if (!this.swapped) iv.push([-HL, HL]); iv.push([this.rideD - HL, this.rideD + HL]);
    this.tunnel.update(this.travel, iv);
    if (remaining <= 0.001 && this.nextStation) { // arrived
      const N = this.nextStation; this.nextStation = null; this.station = N; N.group.position.z = 0; this.adopt(N); this.stationIndex++; this.wave = this.stationIndex; this.travel = 0; this.rideV = 0; this.trainSpeedNow = 0;
      this.tunnel.update(0, [[-HL, HL]]); this.fx.setStation(N); this.decalMats = N.decals; this.trainState = 'docked'; this.nextPhase('arrive'); A.setSpace('station');
      this.route.push(N.cfg.name); hud.station(N.cfg, this.stationIndex); hud.banner(N.cfg.name, `${N.cfg.line.name} · Stop ${this.stationIndex}`, 3.5); this.setBoard(); this.lib.gc();
    }
  }
  async buildNext() {
    if (this.building) return; this.building = true; const token = this.rideToken;
    try {
      const N = await buildStation(this.ctx, this.nextCfg, { spread: true });
      if (this.phase !== 'ride' || token !== this.rideToken) { N.dispose(); this.building = false; if (this.phase === 'ride' && this.swapped && !this.nextStation) this.buildNext(); return; }
      N.group.position.z = this.rideD - this.travel; this.scene.add(N.group); this.nextStation = N;
      this.applyLook(N, false); this.captureEnvFor(N);
      try { await this.gfx.renderer.compileAsync(N.group, this.gfx.camera, this.scene); } catch (e) { /* compiles on first draw instead */ }
    } catch (e) { this.errors.push('buildNext: ' + String(e.stack || e)); console.error(e); } finally { this.building = false; }
  }
  gameOver() {
    const S = this.station, st = this.stats, w = this.weapons; this.mode = 'over';
    const secs = Math.floor(this.time - st.t0), time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const cfg = S ? S.cfg : this.nextCfg;
    const res = { stop: this.stationIndex, name: S ? S.cfg.name : 'the tunnel', kills: st.kills, waves: st.waves, headshots: st.headshots, accuracy: w.shots ? Math.round(100 * w.hits / w.shots) : 0, time, line: cfg.line, route: this.route, best: this.best };
    if (!this.best || res.stop > this.best.stop || (res.stop === this.best.stop && res.kills > this.best.kills)) { res.newBest = !!this.best; this.best = { stop: res.stop, name: res.name, kills: res.kills }; try { localStorage.setItem('lto-best', JSON.stringify(this.best)); } catch (e) { /* ignore */ } }
    this.pa.stop(); this.result = res; this.input.unlock(); this.hud.show(false); this.hud.menu('over', res);
    for (const k of ['amb', 'rumble', 'wind']) if (this.loops[k]) this.loops[k].setVol(0);
  }

  updateAmbience(dt) {
    const A = this.audio, L = this.loops, pl = this.player, tr = this.train; if (!A.ctx) return;
    if (!L.amb) { L.amb = A.loop('amb_station', { vol: 0 }); L.rumble = A.loop('train_rumble', { vol: 0 }); L.wind = A.loop('tunnel_wind', { vol: 0 }); }
    const riding = this.phase === 'ride'; const v = this.trainSpeedNow || 0;
    L.amb.setVol(riding ? 0.08 : 0.5);
    let near = 1; if (!riding) { const dz = clamp(pl.pos.z, tr.z - 23, tr.z + 23) - pl.pos.z; near = 1 / (1 + Math.hypot(dz, pl.pos.x - TX) * 0.09); }
    L.rumble.setVol(clamp(v / 16, 0, 1) * (riding ? 0.95 : near * 1.5) + (this.trainDocked ? 0.05 * near : 0)); L.rumble.setRate(0.7 + v / 40);
    L.wind.setVol(riding ? clamp(v / VMAX, 0, 1) * 0.5 : 0);
    if (v > 1) {
      this.clackD += v * dt;
      if (riding) { // inside the car every rail joint is a thump you feel
        if (this.clackD > 12.5) { this.clackD = 0; const k = 0.35 + 0.65 * v / VMAX; this.jolt = Math.max(this.jolt || 0, k); A.play('train_joint', { vol: 0.75 * k, rate: 0.92 + Math.random() * 0.16, wet: 0.35 }); if (Math.random() < 0.45) A.play('strap_rattle', { vol: 0.4 * k, delay: 0.05, wet: 0.4 }); if (Math.random() < 0.22) A.play('cabin_creak', { vol: 0.45, delay: 0.2 + Math.random() * 0.4, wet: 0.4 }); }
      } else if (this.clackD > 8.5) { this.clackD = 0; A.play('train_clack', { vol: near * 0.9, rate: 0.9 + Math.random() * 0.2, wet: 0.5 }); }
    }
    const low = pl.alive && pl.health < 35; if (low && !L.heart) L.heart = A.loop('heartbeat', { vol: 0.8, wet: 0 }); if (L.heart) L.heart.setVol(0.8); if (!low && L.heart) { L.heart.stop(); L.heart = null; } if (L.heart) L.heart.setRate(1 + (35 - pl.health) / 60);
    const S = this.station; if (!S || riding) return;
    this.dripT -= dt; if (this.dripT <= 0) { this.dripT = 1.5 + Math.random() * 4; const p = S.puddles[(Math.random() * S.puddles.length) | 0]; if (p) { A.play('drip', { pos: _v.set(p[0], 0.1, p[1]), vol: 0.7, wet: 1 }); this.fx.alpha.add(p[0], 0.03, p[1], 0, 0.2, 0, 0.4, 0.04, 0.18, 0.7, 0.75, 0.8, 0.3); } }
    this.zapT -= dt; if (this.zapT <= 0) { this.zapT = 2 + Math.random() * 6; const fl = S.fixtures.filter((f) => f.alive && f.mode === 1); if (fl.length) { const f = fl[(Math.random() * fl.length) | 0]; A.play('zap', { pos: _v.set(f.x, f.y, f.z), vol: 0.6, wet: 0.7 }); this.fx.impact(_v, _n.set(0, -1, 0), 'metal'); } }
    this.rumbleT -= dt; if (this.rumbleT <= 0) { this.rumbleT = 35 + Math.random() * 40; A.play('far_rumble', { vol: 0.5, wet: 0.8 }); }
  }
  updatePickups(dt) {
    const pl = this.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i]; p.t += dt; p.mesh.position.y = 0.35 + Math.sin(p.t * 3) * 0.06; p.mesh.rotation.y += dt * 1.6;
      let take = false;
      if (Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z) < 1.1 && pl.alive) {
        if (p.kind === 'health') { if (pl.health < pl.maxHealth) { pl.health = Math.min(pl.maxHealth, pl.health + 30); take = true; this.hud.toast('First aid +30'); this.audio.play('heal', { vol: 0.7, wet: 0.2 }); } }
        else { const order = [this.weapons.cur, 2, 1, 3].filter((k, j, a) => k !== 0 && a.indexOf(k) === j); for (const k of order) { const n = k === 1 ? 6 : k === 2 ? 30 : 1; if (this.weapons.addAmmo(k, n)) { take = true; this.hud.toast(`${WEAPONS[k].name}: +${n} ${k === 3 ? 'rocket' : 'rounds'}`); this.audio.play('pickup', { vol: 0.7, wet: 0.2 }); break; } } }
      }
      if (take || p.t > 30) { this.scene.remove(p.mesh); this.pickups.splice(i, 1); }
    }
  }

  step(dt) {
    this.time += dt; const g = this.gfx, pl = this.player, tr = this.train, L = g.lights;
    this.shiftZ = 0;
    if (this.mode === 'play') {
      this.rebuildZones();
      this.updateFlow(dt);
      pl.update(dt, this.input);
      if (this.input.hit('KeyF')) { this.flashOn = !this.flashOn; this.audio.play('ui_click', { vol: 0.6 }); }
      if (this.input.hit('KeyM')) this.hud.toast(this.audio.toggleMute() ? 'Sound off' : 'Sound on');
      if (this.input.hit('KeyP')) { this.showFps = !this.showFps; }
      this.weapons.update(dt, this.input, pl);
      this.horde.update(dt, this.time);
      this.updatePickups(dt);
      this.updateAmbience(dt);
    } else if (this.mode === 'menu') { // slow look-around behind the start screen
      const S = this.station; if (S) { const a = this.time * 0.07; g.camera.position.set(S.PW * 0.55 + Math.sin(a) * 1.5, 1.7, Math.sin(a * 0.6) * 9); g.camera.rotation.order = 'YXZ'; g.camera.rotation.set(-0.03, Math.PI / 2 + Math.sin(a * 0.8) * 1.1, 0); }
    } else if (this.mode === 'over') { pl.update(dt, this.input); this.horde.update(dt, this.time); }
    document.getElementById('fps').classList.toggle('hidden', !this.showFps);
    // lights and world animation
    const act = this.station || this.nextStation;
    if (act) act.update(this.time, dt, L, g.camera.position);
    else for (const p of L.all) p.intensity = 0;
    if (this.lookTarget) { const T = this.lookTarget, k = 1 - Math.exp(-dt * 1.2); const f = this.scene.fog; f.color.lerp(T.fog, k); f.density += (T.dens - f.density) * k; this.scene.background.copy(f.color).multiplyScalar(0.35); L.hemi.color.lerp(T.hemiA, k); L.hemi.groundColor.lerp(T.hemiB, k); L.hemi.intensity += (T.hemiI - L.hemi.intensity) * k; }
    const riding = this.phase === 'ride', t = this.time, TL = L.tunnel;
    // the moving train: the view sways and thumps over rail joints, the straps swing, lamps and arcs go past the windows
    const tv = this.trainSpeedNow || 0, vk = riding ? clamp(this.rideV / VMAX, 0, 1) : 0;
    this.trainAcc = damp(this.trainAcc || 0, clamp((tv - (this.prevTv ?? tv)) / Math.max(dt, 1e-4), -6, 6), 5, dt); this.prevTv = tv;
    this.jolt = Math.max(0, (this.jolt || 0) - dt * 5.5);
    const side = vk * (Math.sin(t * 1.13) * 0.6 + Math.sin(t * 2.71 + 1) * 0.4), rg = pl.rig;
    rg.x = damp(rg.x, side * 0.034, 8, dt); rg.roll = damp(rg.roll, side * 0.013, 8, dt);
    rg.y = riding ? -this.jolt * 0.013 + vk * Math.sin(t * 17.3) * 0.0022 : 0; rg.pitch = (riding ? damp(rg.pitch - this.jolt * 0.0, -this.trainAcc * 0.005, 5, dt) : damp(rg.pitch, 0, 5, dt));
    tr.updateStraps(dt, t, this.trainAcc, side, this.jolt);
    let flick = 1; TL[0].intensity = 0; TL[1].intensity = 0;
    if (riding && this.rideV > 0.5) {
      flick = (1 - 0.28 * this.jolt) * (1 + 0.025 * Math.sin(t * 43));
      const inStation = (u) => (!this.swapped && u > -HL - 2 && u < HL + 2) || (u > this.rideD - HL - 2 && u < this.rideD + HL + 2);
      const k0 = Math.floor((pl.pos.z + this.travel - 2) / 8);
      for (let i = 0; i < 2; i++) { const k = k0 + i, u = k * 8 + 2, z = u - this.travel; if (inStation(u)) continue; const blue = ((k % 5) + 5) % 5 === 0; TL[i].position.set(TX - 0.25, 1.45, z); TL[i].color.setRGB(blue ? 0.35 : 1, blue ? 0.6 : 0.8, blue ? 1 : 0.5); TL[i].intensity = 6.5 * vk; TL[i].distance = 5.5; }
      this.arcNext -= dt; this.arcT = (this.arcT || 0) - dt;
      if (this.arcNext <= 0 && this.rideV > 8) { this.arcNext = 6 + Math.random() * 10; this.arcT = 0.16 + Math.random() * 0.14; this.audio.play('zap', { vol: 0.8, wet: 0.3 }); this.audio.play('spark', { vol: 0.6, wet: 0.3, delay: 0.05 }); }
      if (this.arcT > 0) { flick = Math.sin(t * 90) > 0 ? 0.1 : 0.45; TL[1].position.set(TX - 1.75, 0.3, pl.pos.z + 2.5); TL[1].color.setRGB(0.55, 0.75, 1); TL[1].intensity = 30 * (0.5 + 0.5 * Math.sin(t * 140)); TL[1].distance = 9; }
    }
    if (riding && Math.sin(t * 2.1) > 0.988) flick *= 0.3;
    tr.update(dt, t, pl.pos, L.train, flick);
    const moving = this.trainState === 'arriving' || this.trainState === 'leaving' || riding;
    L.head.position.set(TX, 0.7, tr.z + FRONT_Z + 0.3); L.head.target.position.set(TX, 0.2, tr.z + FRONT_Z + 26); L.head.target.updateMatrixWorld(); L.head.intensity = this.trainState === 'away' ? 0 : moving ? 320 : 140;
    // torch: dims itself when you face something close, and stays off inside the lit train
    this.flashT = (this.flashT || 0) - dt;
    if (this.flashT <= 0 && this.mode === 'play') { this.flashT = 0.12; g.camera.getWorldDirection(_n); const h = this.raycast(g.camera.position, _n, 12, true); this.flashNear = h ? h.t : 12; for (const z of this.horde.list) if (z.state === 'alive') { const d = Math.hypot(z.pos.x - pl.pos.x, z.pos.z - pl.pos.z) - 0.25; _v2.set(z.pos.x - pl.pos.x, 0, z.pos.z - pl.pos.z).normalize(); if (d < this.flashNear && _v2.dot(_n) > 0.3) this.flashNear = Math.max(0.3, d); } }
    const wantFlash = this.flashOn && this.mode === 'play' && !this.aboard ? 9 * clamp(((this.flashNear ?? 12) - 0.5) / 5.5, 0.05, 1) : 0;
    L.flash.intensity = damp(L.flash.intensity, wantFlash, 10, dt);
    if (this.mode !== 'photo') this.fx.update(dt, this.time, g.camera, this.shiftZ);
    const u = g.final.uniforms; u.uHurt.value = Math.max(0, u.uHurt.value - dt * 1.4); u.uFlash.value = Math.max(0, u.uFlash.value - dt * 2.5); u.uLow.value = damp(u.uLow.value, pl.alive ? clamp((40 - pl.health) / 40, 0, 1) : 1, 4, dt);
    this.hud.update(dt);
    g.camera.updateMatrixWorld(); this.audio.setListener(g.camera);
    this.input.endFrame();
  }
  frame(now) {
    const raw = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    this.frames++; this.fpsAcc += raw; if (this.fpsAcc >= 0.5) { this.fps = this.frames / this.fpsAcc; this.frames = 0; this.fpsAcc = 0; }
    this.frameMs.push(raw * 1000); if (this.frameMs.length > 900) this.frameMs.shift();
    if (this.mode !== 'paused' && this.mode !== 'loading' && this.ready) {
      let dt = raw * this.timeScale; const n = Math.max(1, Math.ceil(dt / 0.034)); dt /= n;
      try { for (let i = 0; i < n; i++) this.step(dt); } catch (e) { if (this.errors.length < 20) this.errors.push('step: ' + String(e.stack || e)); console.error(e); }
    }
    // safety net: if the picture cannot keep up for several seconds, lower the render resolution a step;
    // step back up when there is clear headroom, but only once per level so it cannot see-saw
    if (this.adapt && this.mode === 'play' && !document.hidden && this.phaseT > 4) {
      this.slowAcc += raw; this.slowN++;
      if (this.slowN >= 120) {
        const avg = this.slowAcc / this.slowN * 1000; this.slowAcc = 0; this.slowN = 0; const g = this.gfx;
        this.slowHits = avg > 20 ? this.slowHits + 1 : 0; this.fastHits = avg < 17.1 ? (this.fastHits || 0) + 1 : 0;
        // if a step down bought nothing, the browser itself is holding the frame rate (for example Chrome's energy saver on low battery): undo it and stop trying
        if (this.trial) { if (avg > this.trial.avg - 1.5) { g.setScale(this.trial.scale); this.adapt = false; } this.trial = null; this.slowHits = 0; }
        else if (this.slowHits >= 3 && g.scale > 0.62) { this.trial = { avg, scale: g.scale }; if (this.steppedUp) this.scaleCap = +(g.scale - 0.1).toFixed(2); g.setScale(+(g.scale - 0.1).toFixed(2)); this.slowHits = 0; this.steppedUp = false; }
        else if (this.fastHits >= 8 && g.scale < (this.scaleCap ?? 1)) { g.setScale(+(g.scale + 0.1).toFixed(2)); this.fastHits = 0; this.steppedUp = true; }
      }
    } else { this.slowAcc = 0; this.slowN = 0; }
    const info = this.gfx.renderer.info; info.autoReset = false; info.reset();
    this.gfx.render(this.time);
    this.drawCalls = info.render.calls; this.tris = info.render.triangles;
    requestAnimationFrame((t) => this.frame(t));
  }
  run() { this.last = performance.now(); requestAnimationFrame((t) => this.frame(t)); }
}

const game = new Game(); window.__game = game; game.run();

// ---------------------------------------------------------------- scripted-test hooks (used with ?test=1)
game.test = {
  state: () => { const g = game, p = g.player; return { mode: g.mode, phase: g.phase, wave: g.wave, stop: g.stationIndex, station: g.station ? g.station.cfg.name : null, stationType: g.station ? g.station.cfg.id : null, health: Math.round(p.health), alive: p.alive, zombies: g.horde ? g.horde.alive : 0, remaining: g.horde ? g.horde.remaining : 0, bodies: g.horde ? g.horde.list.length : 0, train: g.trainState, trainZ: +g.train.z.toFixed(2), doors: +g.train.door.toFixed(2), travel: +g.travel.toFixed(1), rideD: g.rideD, pos: [+p.pos.x.toFixed(2), +p.pos.z.toFixed(2)], aboard: !!g.aboard, fps: +g.fps.toFixed(1), weapon: g.weapons ? g.weapons.def.id : null, mag: g.weapons ? g.weapons.st.mag : 0, kills: g.stats.kills, errors: g.errors, calls: g.drawCalls, tris: g.tris, quality: g.gfx.qualityName, scale: g.gfx.scale }; },
  start: () => game.onMenuGo(game.mode === 'over' ? 'over' : 'start'),
  god: (b = true) => { game.player.god = b; },
  killAll: () => { const h = game.horde; h.queue.length = 0; for (const z of h.list.slice()) if (z.state === 'alive') h.kill(z, new THREE.Vector3(0, 2, 3), null); },
  teleport: (x, z, yaw, pitch) => { const p = game.player; p.pos.set(x, 0, z); if (yaw !== undefined) p.yaw = yaw; if (pitch !== undefined) p.pitch = pitch; },
  look: (yaw, pitch = 0) => { game.player.yaw = yaw; game.player.pitch = pitch; },
  lookAt: (x, y, z) => { const p = game.player; const dx = x - p.pos.x, dy = y - 1.66, dz = z - p.pos.z; p.yaw = Math.atan2(-dx, -dz); p.pitch = Math.atan2(dy, Math.hypot(dx, dz)); },
  fire: (on = true) => { game.input.virtual.fire = on; },
  aim: (on = true) => { game.input.virtual.aim = on; },
  weapon: (i) => game.weapons.select(i, true),
  hurt: (n) => game.player.hurt(n, game.player.pos.x + 1, game.player.pos.z),
  speed: (k) => { game.timeScale = k; },
  spawn: (type, x, z) => { game.horde.active = true; return !!game.horde.spawnOne(type, { x, z }); },
  nearest: () => { let b = null, bd = 1e9; const p = game.player.pos; for (const z of game.horde.list) { if (z.state !== 'alive') continue; const d = Math.hypot(z.pos.x - p.x, z.pos.z - p.z); if (d < bd) { bd = d; b = z; } } return b ? { x: b.pos.x, z: b.pos.z, d: bd, h: 1.45 * b.scale, type: b.type, hp: b.hp } : null; },
  sounds: () => ({ counts: game.audio.counts, stats: game.audio.stats, names: SOUND_NAMES, ctx: game.audio.ctx ? game.audio.ctx.state : 'none' }),
  frames: () => { const f = game.frameMs.slice().sort((a, b) => a - b); const n = f.length; return n ? { n, avg: +(f.reduce((a, b) => a + b, 0) / n).toFixed(2), p50: +f[n >> 1].toFixed(2), p95: +f[Math.floor(n * 0.95)].toFixed(2), p99: +f[Math.floor(n * 0.99)].toFixed(2), max: +f[n - 1].toFixed(2) } : null; },
  resetFrames: () => { game.frameMs.length = 0; },
  gpu: () => { const gl = game.gfx.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; },
  quality: (q) => game.setQuality(q),
  cam: (x, y, z, yaw, pitch = 0) => { game.mode = 'photo'; game.hud.menu(null); const c = game.gfx.camera; c.position.set(x, y, z); c.rotation.order = 'YXZ'; c.rotation.set(pitch, yaw, 0); },
  vm: (i, t, empty = true) => { const w = game.weapons; w.select(i, true); w.debugT = t; w.reloadEmpty = empty; w.reloadDur = 1; w.shellPhase = 'shell'; if (t === null) { w.reloading = false; w.tilt = [0, 0, 0, 0, 0, 0]; w.resetParts(w.models[w.def.id]); } },
  // put the current weapon on a stand in the station so it can be looked at from the side
  vmStand: (i, t, empty = true) => {
    const w = game.weapons; game.test.vm(i, t, empty); const m = w.models[w.def.id];
    if (!game._stand) { game._stand = new THREE.Group(); game._stand.position.set(6.3, 1.5, -5); game.scene.add(game._stand); }
    for (const o of Object.values(w.models)) { if (o.holder.parent === game._stand && o !== m) { w.root.add(o.holder); o.holder.scale.setScalar(0.22); o.holder.visible = false; } }
    w.update(0.016, game.input, game.player); game._stand.add(m.holder); m.holder.scale.setScalar(1); m.holder.position.multiplyScalar(1 / 0.22); m.holder.visible = true; game.mode = 'photo'; game.hud.menu(null);
  },
  announcements: () => game.pa.log.slice(),
  explodeAt: (x, y, z) => { game.explode(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 1, 0), null); },
};

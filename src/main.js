// Last Train Out — game loop and rules.
import * as THREE from 'three';
import { Gfx } from './gfx.js';
import { TexLib } from './textures.js';
import { makeCommonMats } from './materials.js';
import { buildStation, stationConfig, HL, TX, PIT_Y } from './station.js';
import { Train, FRONT_Z as OLD_FRONT_Z } from './train.js';
import { AquaTrain, FRONT_Z as AQUA_FRONT_Z } from './aqua/train/train.js';
import { Tunnel } from './tunnel.js';
import { Player, Input } from './player.js';
import { Weapons, WEAPONS, loadWeaponAssets } from './weapons.js';
import { FX } from './fx.js';
import { Horde, loadZombies } from './enemies.js';
import { AudioSys, SOUND_NAMES } from './audio.js';
import { Hud } from './hud.js';
import { Announcer } from './announce.js';
import { AquaPA, DOOR, DOOR_THUNK } from './aqua/announce.js';
import { clamp, damp } from './util.js';
import { buildAquaStation, aquaPatch } from './aqua/station.js';
import { finishOf, hole as aquaHole, burst as aquaBurst, hitColour } from './aqua/impacts.js';
import { blast as aquaBlast, bulletWear } from './aqua/damage.js';
import { aquaStationConfig, STOPS, decayAt } from './aqua/line.js';
import { U as AQUA_U } from './aqua/shading.js';
import { trainLit, SPILL } from './aqua/trainlit.js';
import { pickupModel } from './aqua/pickups.js';
import { CEIL as TRAIN_CEIL } from './aqua/train/dims.js';

const params = new URLSearchParams(location.search);
const TEST = params.has('test');
const AQUA = !params.has('old'); // the Aqua Line stations; ?old=1 keeps the five old invented station types
const DEPART = AQUA && params.get('depart') !== '0'; // the departure set piece (the late rush at the closing doors); ?depart=0 turns it off
const VMAX = 24, RIDE_D = 384;
// the train: the Aqua Line's three cars (68.5 m, nose at 34.28) or, with ?old=1, the old two (46.4 m, nose at 23.2)
const FRONT_Z = AQUA ? AQUA_FRONT_Z : OLD_FRONT_Z, HALF_T = AQUA ? 34.3 : 23, LEAVE_Z = AQUA ? 200 : 190;
// pulling away and braking: the real metro's figures on the Aqua Line (1.38 and 1.15 m/s2; the arrival brakes from 20 m/s at
// 1.15, so it starts 174 m out); the old stations keep their old, quicker ones
const ACC = AQUA ? 1.38 : 2.4, DEC = AQUA ? 1.15 : 2.0, ARRIVE_Z = AQUA ? -174 : -118, LEAVE_ACC = AQUA ? 1.38 : 1.7;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _n = new THREE.Vector3(), _ro = new THREE.Vector3(), _hit = {}, _col = new THREE.Color();
const _nm = new THREE.Matrix3(), _m4 = new THREE.Matrix4();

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
    this.hud = new Hud(this); this.pa = AQUA ? new AquaPA(this) : new Announcer(this); this.silentVoice = params.has('mute'); // the recorded announcements; ?old=1 keeps the browser voice
    if (AQUA) document.getElementById('cross').classList.add('aq'); // the Aqua Line's quieter hit marker (style.css)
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

  cfgOf(index) { return AQUA ? aquaStationConfig(index) : stationConfig(index, this.runSeed); }
  build(cfg, o) { return AQUA ? buildAquaStation({ ...this.ctx, doorStops: this.train.doorStops() }, cfg, o) : buildStation(this.ctx, cfg, o); }
  async boot() {
    this.C = makeCommonMats(this.lib); this.ctx = { lib: this.lib, C: this.C, renderer: this.gfx.renderer };
    this.runSeed = +(params.get('seed') || 0) || (Math.floor(Math.random() * 9000) + 11);
    if (AQUA) {
      this.gfx.enableAqua(); this.aquaPatch = (root) => { aquaPatch(root); trainLit(root); }; // (inside a car, the car's own strips light it)
      // the strip lighting replaces the pooled ceiling lights: the six plain spots and the second shadow key are never lit
      // in these stations, and every lit pixel would still loop over them, so they leave the scene (before anything compiles)
      if (!params.has('allLights')) { const L = this.gfx.lights; for (const l of [...L.spot, L.key[1]]) { this.scene.remove(l); if (l.target) this.scene.remove(l.target); } }
    }
    const cfg0 = this.cfgOf(1);
    const names = []; for (let i = 1; i <= 8; i++) names.push(this.cfgOf(i).name);
    this.makeTrain = async () => {
      if (this.train) { this.scene.remove(this.train.group); if (this.train.dispose) this.train.dispose(); else this.train.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
      if (AQUA) { // the new train: its own lighting inside, the station's strips outside; doors 2.2 s each way
        this.train = await AquaTrain.create(this.gfx.renderer, { next: cfg0.nextIndex, destination: cfg0.nextIndex >= cfg0.theme.lineIndex ? 26 : 0, stops: STOPS.map((s) => s.i) });
        this.train.setDoorSide(1); this.trainEnvAt = null; this.trainDecayAt = null;
      } else this.train = new Train(this.ctx, cfg0.line, names);
      this.scene.add(this.train.group); this.train.z = -400;
      if (AQUA) { aquaPatch(this.train.group); this.train.group.traverse((o) => o.layers.set(1)); } // not drawn in the floor mirror (the train's own materials are left alone by aquaPatch)
      this.trainBroken = 0;
      this.train.onGlass = (pane) => {
        const p = pane.sol ? pane.sol.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(pane.x, pane.y, pane.z).applyMatrix4(pane.car.group.matrixWorld); this.trainBroken++; if (pane.cracks) pane.cracks.visible = false;
        this.fx.glassBurst(p, _n.set(1, 0, 0), pane.w, pane.h); this.audio.play('glass_break', { pos: p, vol: 0.9 }); this.audio.play('glass_heavy', { pos: p, vol: 0.8 });
        // tempered glass: it crumbles into beads that drop where the pane was (into the car); the loose pieces live in the
        // station's frame, so only while the train stands at it
        const S = this.station, side = pane.side || 1; if (AQUA && S && this.fx.beads && this.trainState === 'docked' && Math.abs(this.train.z - S.group.position.z) < 0.6) this.fx.beads(new THREE.Vector3(p.x - side * 0.02, p.y, p.z - S.group.position.z), _n.set(-side, 0, 0), pane.w, pane.h);
      };
    };
    await this.makeTrain();
    this.raycaster.layers.enableAll(); // shots test listed solids only, whatever layer they draw on (the train's sit on the no-mirror layer)
    this.tunnel = new Tunnel(this.ctx); this.scene.add(this.tunnel.group);
    const [variants, wAssets] = await Promise.all([loadZombies(Math.max(1, +(params.get('wave') || 1))), loadWeaponAssets((params.get('plain') || '').split(',')), this.audio.ready, AQUA ? this.pa.ready : null]);
    this.horde = new Horde(this, variants);
    this.fx = new FX(this);
    this.weapons = new Weapons(this, wAssets);
    this.firstIndex = Math.max(1, +(params.get('wave') || 1));
    if (AQUA) { // everything lit gets the strip lighting; the view model and the tunnel stay out of the floor mirror
      aquaPatch(this.weapons.root, { vmFill: true }); aquaPatch(this.scene); this.weapons.root.traverse((o) => o.layers.set(3)); this.tunnel.group.traverse((o) => o.layers.set(1));
      trainLit(this.weapons.root); trainLit(this.scene); for (const z of this.horde.all()) trainLit(z.root); // the gun, zombies, effects: lit by the car's strips when inside one
      for (const z of this.horde.all()) z.root.traverse((o) => o.layers.set(2));
      this.fx.motes.layers.set(1); this.fx.beam.layers.set(1); // dust is not reflected in the floor (the low-resolution mirror turned each speck into a soft blob)
      this.zJumps = 0; this.zJumpLog = [];
    }
    await this.loadStation(this.firstIndex, false);
    this.horde.warm(); // zombie texture sets uploaded and their programs (every level of detail, the torch shadow) compiled before play
    this.gfx.renderer.compile(this.scene, this.gfx.camera);
    this.mode = 'menu'; this.ready = true;
    this.hud.menu('start', { line: cfg0.line, best: this.best });
    if (params.has('god') && TEST) this.player.god = true; // (scripted tests only: never in a real game)
    if (params.has('autostart')) this.onMenuGo('start');
  }

  // build station `index`, make it the current one at the origin
  async loadStation(index, spread) {
    const cfg = this.cfgOf(index);
    const S = await this.build(cfg, { spread });
    if (this.station) this.station.dispose();
    this.station = S; this.stationIndex = index; this.scene.add(S.group); S.group.position.z = 0; this.adopt(S);
    this.applyLook(S, true); this.captureEnvFor(S);
    this.fx.setStation(S); if (AQUA) { aquaPatch(S.group); this.pa.prepare(index); } this.decalMats = S.decals; this.tunnel.update(0, [[-(S.HL ?? HL), S.HL ?? HL]]); this.travel = 0;
    this.lib.gc();
    return S;
  }
  adopt(S) { S.game = this; S.emit = (n, p, o) => this.audio.play(n, { pos: _v3.set(p.x, p.y, p.z + S.group.position.z), wet: 0.8, ...o }); }
  applyLook(S, instant) {
    const cfg = S.cfg, L = this.gfx.lights;
    this.lookTarget = { fog: new THREE.Color(cfg.fog[0]), dens: cfg.fog[1], hemiA: new THREE.Color(cfg.hemi[0]), hemiB: new THREE.Color(cfg.hemi[1]), hemiI: cfg.hemi[2], sun: new THREE.Color(cfg.lightColor), expo: cfg.look ? cfg.look.exposure : 1, env: cfg.look ? 1 : 0.3 };
    if (instant) { const T = this.lookTarget; this.scene.fog.color.copy(T.fog); this.scene.fog.density = T.dens; this.scene.background.copy(T.fog).multiplyScalar(0.35); L.hemi.color.copy(T.hemiA); L.hemi.groundColor.copy(T.hemiB); L.hemi.intensity = T.hemiI; this.gfx.renderer.toneMappingExposure = T.expo; this.scene.environmentIntensity = T.env; }
    if (!AQUA) this.scene.environmentIntensity = 0.3;
  }
  captureEnvFor(S) {
    const L = this.gfx.lights, gz = S.group.position.z;
    S.update(this.time, 0.016, L, _v.set(S.PW * 0.5, 1.7, gz)); this.scene.updateMatrixWorld(true);
    const hide = [this.weapons.root, this.fx.motes, this.fx.beam, this.fx.add.mesh, this.fx.alpha.mesh, this.train.group]; for (const z of this.horde.list) hide.push(z.root);
    if (S.captureEnv) { this.gfx.setEnv(S.captureEnv(hide)); return; }
    hide.pop();
    this.gfx.setEnv(this.gfx.captureEnv(new THREE.Vector3(S.PW * 0.5, 1.7, gz), hide));
  }

  // ------------------------------------------------------------ run control
  onMenuGo(kind) {
    this.audio.start(); this.audio.play('ui_click'); this.input.pressed.clear(); this.input.wheel = 0;
    this.mode = 'play'; this.hud.menu(null); this.hud.show(true);
    if (kind === 'start' || kind === 'over' || kind === 'restart') this.startRun();
    if (!TEST) this.input.lock();
  }
  onLockChange(locked) { if (locked && this.mode === 'play' && !TEST) this.hud.toast('Move the mouse to look around · Esc to pause');
    if (!locked && this.mode === 'play' && !TEST) { this.pa.stop(); this.mode = 'paused'; this.hud.menu('pause'); for (const k of Object.values(this.loops)) if (k) k.setVol(0); } }
  async startRun() {
    const fresh = this.stationIndex === this.firstIndex && !this.dirty && this.station;
    this.horde.clear(); this.weapons.reset(); for (const p of this.pickups) this.losePickup(p); this.pickups.length = 0;
    this.stats = { kills: 0, headshots: 0, waves: 0, t0: this.time }; this.phase = 'intro'; this.phaseT = 0; this.trainState = 'away'; this.train.z = -400; this.shutDoors(); this.travel = 0; this.rideV = 0;
    if (this.nextStation) { this.nextStation.dispose(); this.nextStation = null; }
    if (!fresh) { this.mode = 'loading'; this.hud.menu('loading', { text: 'Resetting the line…' }); await this.makeTrain(); await this.loadStation(this.firstIndex, false); await this.horde.prepareStop(this.firstIndex); this.hud.menu(null); this.mode = 'play'; this.phase = 'intro'; this.phaseT = 0; }
    this.dirty = true; this.wave = this.firstIndex; const S = this.station;
    this.route = [S.cfg.name]; this.audio.setSpace('station');
    if (S.start) this.player.reset(S.start.x, S.start.z, S.start.yaw); else this.player.reset(S.PW * 0.74, 0, Math.PI / 2 + 0.3); this.gfx.final.uniforms.uFade.value = 0;
    this.hud.station(S.cfg, this.stationIndex); this.hud.banner(S.cfg.name, `${S.cfg.line.name} · Stop ${this.stationIndex}`, 3.5);
    this.setBoard(); this.leaveSeq = this.departSeq = null;
    if (AQUA) this.pa.reset(); else this.pa.say(`Attention please. ${S.cfg.name} station is closed. Evacuation trains only.`, { delay: 0.6 });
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
    if (car >= 0 || !S) { const c = Math.max(0, car); if (this.train.carBounds) return this.train.carBounds(c); const cz = this.train.z + this.train.cars[c].cz; return { x0: TX - 1.38, x1: TX + 1.38, z0: cz - 7.3, z1: cz + 7.3, ground: () => 0 }; }
    if (S.ragBounds) return S.ragBounds(x, z, this);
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
      for (const h of hits) { if (h.object.userData.dead) continue; if (h.distance < bt) { bt = h.distance; _nm.getNormalMatrix(h.object.matrixWorld); const n = h.face ? h.face.normal.clone().applyMatrix3(_nm).normalize() : new THREE.Vector3(0, 1, 0); if (n.dot(d) > 0) n.negate(); best = { t: bt, normal: n, parent: h.object.userData.solidParent || h.object.parent, surf: h.object.userData.surf, pane: h.object.userData.pane, obj: h.object }; } break; }
    };
    if (S) testSolids(S.solids); rc.far = bt; testSolids(tr.solids);
    if (zombies) { const zh = this.horde.rayHit(o, d, bt); if (zh) { bt = zh.t; best = { t: bt, zombie: zh.z, zone: zh.zone, normal: new THREE.Vector3().copy(d).negate() }; } }
    if (best) best.point = new THREE.Vector3().copy(o).addScaledVector(d, bt);
    return best;
  }
  shoot(o, dir, w) {
    const hit = this.raycast(o, dir, w.range, true);
    const S = this.station, trn = this.train;
    if (AQUA && trn.fittingOnRay && this.trainState !== 'away') { // shooting out one of the train's light sections
      trn.group.updateMatrixWorld(); const inv = _m4.copy(trn.group.matrixWorld).invert(), lo = _v.copy(o).applyMatrix4(inv), ld = _v2.copy(dir).transformDirection(inv);
      const f = trn.fittingOnRay(lo, ld, hit ? hit.t + 0.05 : w.range);
      if (f && trn.shootFitting(f)) { const p = trn.toWorld(_v3.set(f.x, f.y, f.z)); this.fx.sparks(p, 10, 2.5); this.audio.play('glass_break', { pos: p, vol: 0.5, rate: 1.6 }); this.audio.play('zap', { pos: p, vol: 0.6 }); this.fx.impact(p, _n.set(0, -1, 0), 'metal'); return { t: p.distanceTo(o), point: p.clone(), fitting: f }; }
    }
    if (S) { // shooting out a lamp
      const lim = hit ? hit.t : w.range;
      for (const b of S.breakables) { if (!(b.light || b.ext) || b.dead) continue; _v.set(b.x, b.y, b.z + S.group.position.z).sub(o); const al = _v.dot(dir); if (al < 0 || al > lim + 0.3) continue; if (_v.lengthSq() - al * al < (b.ext ? 0.035 : 0.02)) { if (b.ext) this.burstExtinguisher(b); else this.breakLight(b); break; } }
    }
    if (!hit) return null;
    if (hit.zombie) {
      const z = hit.zombie; const killed = this.horde.damage(z, w.dmg, hit.zone, dir, hit.point, w);
      this.fx.blood(hit.point, dir, hit.zone === 'head' ? 1.6 : 1); this.audio.play('hit_flesh', { pos: hit.point, vol: 0.7, gap: 0.04 });
      this.hud.hit(killed, hit.zone === 'head'); this.audio.play(hit.zone === 'head' ? 'headshot' : 'hitmark', { vol: 0.8, wet: 0 });
      if (AQUA) this.bloodOut(hit, dir, w); else if (Math.random() < 0.55) { const h2 = this.raycast(hit.point, dir, 3.5, false); if (h2 && h2.parent && !h2.pane) this.fx.decal(h2.parent, h2.point, h2.normal, 0.5 + Math.random() * 0.7, [Math.floor(Math.random() * 4), 2]); else if (!h2 && S) { _v.copy(hit.point).addScaledVector(dir, 0.8); _v.y = this.groundAt(_v.x, _v.z); if (_v.y === 0 && _v.x > 0) this.fx.decal(S.group, _v, _n.set(0, 1, 0), 0.5 + Math.random() * 0.6, [Math.floor(Math.random() * 4), 2]); } }
    } else {
      const surf = hit.surf || 'stone', fin = AQUA ? finishOf(hit) : null; // (Aqua Line: what it is made of decides the mark and what flies off)
      if (AQUA) aquaBurst(this, hit.point, hit.normal, fin, w, hitColour(S, hit, fin)); else this.fx.impact(hit.point, hit.normal, surf);
      const prop = hit.parent && hit.parent.userData.prop;
      if (hit.pane) { const p = hit.pane; p.hp--; if (p.hp <= 0) (p.owner || this.train).breakPane(p); else { let par = hit.parent; if (p.owner === this.train) { if (!p.cracks) { p.cracks = new THREE.Group(); hit.parent.add(p.cracks); } par = p.cracks; } if (AQUA) aquaHole(this, par, hit.point, hit.normal, 'glass', w); else this.fx.decal(par, hit.point, hit.normal, 0.4, [2 + Math.floor(Math.random() * 2), 1]); this.audio.play('hit_glass', { pos: hit.point, vol: 0.7 }); } } // (a train pane's cracks go with it when it breaks)
      else {
        let plate = null, fell = null;
        if (prop) prop.shot(this, hit.point, hit.normal, dir, w);
        else if (S && hit.parent === S.group) {
          const lp = _v.copy(hit.point); lp.z -= S.group.position.z;
          plate = this.plateAt(S, lp);
          if (plate) this.hitPlate(S, plate, hit, dir, w);
          else if (hit.surface) {
            fell = hit.back ? hit.surface.chipNear(hit.k, 2) : hit.surface.chip(hit.k, (w.dmg > 30 ? 2 : 1) + (Math.random() < 0.2 ? 1 : 0));
            if (fell) { // a tile comes away
              const tag = hit.surface.tag, c = _col.set(tag === 'floor' ? S.cfg.floor : tag === 'ceil' ? S.cfg.ceil : S.cfg.tile);
              this.fx.rubble(fell, hit.normal, c, 3 + (Math.random() * 3 | 0), 2.2, 1.1); this.fx.dust(hit.point, 2, 0.7, 0.55); this.fx.clearDecals(S.group, fell, 0.34);
              this.audio.play('tile_break', { pos: hit.point, vol: 0.8, gap: 0.05 });
            }
          }
        }
        if (AQUA && !prop && !plate) bulletWear(this, hit, fin);
        if (!plate && !fell && hit.parent && !(prop && prop.state === 1)) { if (AQUA) aquaHole(this, hit.parent, hit.point, hit.normal, fin, w); else this.fx.decal(hit.parent, hit.point, hit.normal, surf === 'metal' ? 0.11 : 0.15 + Math.random() * 0.06, surf === 'metal' ? [Math.floor(Math.random() * 2), 1] : surf === 'glass' ? [2 + Math.floor(Math.random() * 2), 1] : [Math.floor(Math.random() * 4), 0]); }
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
  hitPlate(S, r, hit, dir, w) {
    const gz = S.group.position.z, wp = _v2.copy(hit.point).addScaledVector(r.n, 0.02); r.hp--;
    if (r.hp > 0 && AQUA && w) { aquaHole(this, S.group, wp, r.n, r.glow ? 'screen' : 'sign', w); if (r.paper) this.audio.play('paper_tear', { pos: hit.point, vol: 0.35, gap: 0.08 }); return; }
    if (r.hp > 0) { this.fx.decal(S.group, wp, r.n, r.glow ? 0.3 : r.paper ? 0.13 + Math.random() * 0.05 : 0.1, r.glow ? [2 + Math.floor(Math.random() * 2), 1] : r.paper ? [Math.floor(Math.random() * 4), 0] : [Math.floor(Math.random() * 2), 1]); if (r.paper) this.audio.play('paper_tear', { pos: hit.point, vol: 0.35, gap: 0.08 }); return; }
    const lp = new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z - gz);
    if (r.glow) { r.mat.emissiveIntensity = 0.02; r.mat.color.multiplyScalar(0.35); r.hp = 1e9; this.fx.sparks(hit.point, 14, 3); this.fx.glassBurst(hit.point, r.n, r.w * 0.6, r.h * 0.6); this.audio.play('light_break', { pos: hit.point, vol: 0.7 }); this.audio.play('spark', { pos: hit.point, vol: 0.7 }); }
    else { r.gone = true; if (r.hide) r.hide(); else r.mesh.visible = false; this.fx.scraps(lp, r.n, _col.set(0xcfc8b8), 10, Math.min(0.4, r.w * 0.4)); this.fx.clearDecals(S.group, r.p, Math.max(r.w, r.h) * 0.6); this.audio.play('paper_tear', { pos: hit.point, vol: 0.9 }); }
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
    fx.explosion(p); if (this.pa.onBlast) this.pa.onBlast(); this.audio.play('explosion', { pos: p, vol: 1.3, ref: 9, roll: 0.6 }); this.audio.play('debris', { pos: p, vol: 0.8, delay: 0.35 });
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
      if (AQUA) aquaBlast(this, p, n, hit); // (Aqua Line: soot, cracks, slabs broken off, chunks, dust, slats, lights, posters)
      else { if (hit && hit.parent === S.group) { fx.scorch(S.group, p, n, 3.4); if (S.onExplode) S.onExplode(lp); }
      for (let i = 0; i < 14; i++) fx.rubble(lp, n, tile, 1, 7, 1.4); }
    }
    const tr = this.train; let trainHit = false;
    for (const s of tr.surfaces) { const g = s.group; const lp = g.worldToLocal(p.clone()); const rem = s.blast(lp, 1.55, (this.time * 977) | 0); if (rem.length) { trainHit = true; if (S) { const dark = new THREE.Color(0x3a3c3e); const step = Math.max(1, Math.floor(rem.length / 6)); for (let i = 0; i < rem.length; i += step) { const w = g.localToWorld(rem[i].clone()); w.z -= S.group.position.z; fx.rubble(w, s.n, dark, 1, 5); } } } }
    for (const b of tr.breakables) { const w = _v.set(b.x, b.y, b.z).applyMatrix4(b.owner.matrixWorld); if (w.distanceTo(p) < 2.4 + b.r) b.hit(); }
    if (hit && hit.parent && hit.parent !== (S && S.group) && !hit.zombie) fx.scorch(hit.parent, p, n, 2.6);
    if (trainHit) this.audio.play('clang', { pos: p, vol: 0.9, delay: 0.05 });
    for (const pk of this.pickups) if (pk.mesh.position.distanceTo(p) < 3) pk.t = 99;
  }

  // ------------------------------------------------------------ events
  onShot(w) { if (this.pa.onShot) this.pa.onShot(w); }
  onFootstep() { const inTrain = this.train.carAt(this.player.pos.x, this.player.pos.z) >= 0; if (AQUA && !inTrain && this.station && this.station.inWater && this.station.inWater(this.player.pos)) this.audio.play('drip', { vol: 0.6, rate: 1.45 + Math.random() * 0.35, wet: 0.5 }); this.audio.play('footstep', { vol: inTrain ? 0.5 : 0.42, rate: inTrain ? 0.8 : 0.95 + Math.random() * 0.15, wet: 0.35 }); }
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
  // Aqua Line: what comes out the far side of a hit lands on what is behind (a wall, a column, the platform glass) as a
  // spatter turned the way the round went, smaller the further it flew; with nothing near, on the floor beyond
  bloodOut(hit, dir, w) {
    const S = this.station, pel = w.pellets > 1, h2 = this.raycast(hit.point, dir, 2.8, false), cell = [Math.random() * 3 | 0, 2];
    if (h2 && h2.parent && (!h2.pane || h2.pane.owner !== this.train)) {
      if (Math.random() < (pel ? 0.3 : 0.85)) {
        const size = (0.36 + Math.random() * 0.5) * (1.15 - h2.t / 3.2) * (hit.zone === 'head' ? 0.85 : 1) * (h2.pane ? 1.2 : 1);
        this.fx.decalAlong(h2.parent, h2.point, h2.normal, size, cell, dir);
        if (!pel && Math.random() < 0.6) this.fx.decalAlong(h2.parent, h2.point, h2.normal, size * (0.5 + Math.random() * 0.25), [(cell[0] + 1 + (Math.random() * 2 | 0)) % 3, 2], dir, (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.3)); // a second, smaller, a little to one side: denser, still one way
        if (Math.abs(h2.normal.y) < 0.5 && h2.t < 1.6 && Math.random() < (pel ? 0.25 : 0.6)) this.fx.runs(h2.parent, h2.point, h2.normal, size * (0.5 + Math.random() * 0.3)); // close behind: enough to run down the wall
      }
    }
    else if (!h2 && S && Math.random() < (pel ? 0.2 : 0.5)) { _v.copy(hit.point).addScaledVector(dir, 0.6 + Math.random() * 0.8); _v.y = this.groundAt(_v.x, _v.z); if (_v.y === 0 && _v.x > 0) this.fx.decalAlong(S.group, _v, _n.set(0, 1, 0), 0.3 + Math.random() * 0.45, cell, dir); }
  }
  onCorpse(z, chest) { // a pool of blood spreads under a body that has come to rest on the platform
    const S = this.station; if (!S || this.phase === 'ride' || chest.y > 0.4 || chest.x < 0.15) return;
    if (AQUA) { // it creeps out from under the body over several seconds, away from a column or wall it lies against, and stays on the platform
      const G = S.group.position, lx = chest.x - G.x, lz = chest.z - G.z; let ax = 0, az = 0;
      for (const c of S.colliders || []) { const nx = Math.min(c.x1, Math.max(c.x0, lx)), nz = Math.min(c.z1, Math.max(c.z0, lz)), dx = lx - nx, dz = lz - nz, d = Math.hypot(dx, dz); if (d > 1e-4 && d < 1.2) { const k = (1.2 - d) / 1.2 / d; ax += dx * k; az += dz * k; } }
      const a = (Math.hypot(ax, az) > 1e-3 ? Math.atan2(az, ax) : Math.random() * 6.28) + (Math.random() - 0.5) * 0.9, off = 0.2 + Math.random() * 0.15, size = 2.2 + Math.random() * 0.8;
      const x = Math.min((S.PW ?? 1e9) - 0.65, Math.max((S.XN ?? -1e9) + 0.65, chest.x + Math.cos(a) * off));
      this.fx.pool(S.group, _v.set(x, 0, chest.z + Math.sin(a) * off), size, [Math.floor(Math.random() * 4), 3], 6 + Math.random() * 4); return;
    }
    this.fx.decal(S.group, _v.set(chest.x, 0, chest.z), _n.set(0, 1, 0), 0.9 + Math.random() * 0.7, [Math.floor(Math.random() * 4), 3]);
  }
  dropPickup(x, z, kind) {
    if (AQUA) { // a real thing lying where it fell (aqua/pickups.js), lit like the rest
      const g = pickupModel(kind); g.position.set(x, this.groundAt(x, z), z); g.rotation.y = Math.random() * 6.28; this.scene.add(g); if (this.aquaPatch) this.aquaPatch(g);
      this.pickups.push({ mesh: g, kind, t: 0, x, z, still: true, glintT: 1 + Math.random() * 2 }); return;
    }
    const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.22), new THREE.MeshStandardMaterial({ color: kind === 'health' ? 0xe8e8e8 : 0x3f5a2c, roughness: 0.6, emissive: kind === 'health' ? 0x802020 : 0x304a10, emissiveIntensity: 0.9 })); g.add(m);
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.345, 0.06, 0.225), new THREE.MeshBasicMaterial({ color: kind === 'health' ? 0xff2020 : 0xffc020 })); g.add(s); if (kind === 'health') g.add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.205, 0.225), s.material));
    g.position.set(x, 0.35, z); this.scene.add(g); if (this.aquaPatch) this.aquaPatch(g); this.pickups.push({ mesh: g, kind, t: 0, x, z });
  }
  losePickup(p) { this.scene.remove(p.mesh); p.mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); } // (each crate's boxes went nowhere: a few more GPU buffers every kill)
  nextPhase(p) { this.phase = p; this.phaseT = 0; }
  // the departure set piece, first cut: as the doors line plays, a late group comes at a run down the stairs and escalators for the
  // doorways by the player (3 at the first stop, about 8 by the last); the runners can make it aboard before the doors shut, the
  // slower ones arrive too late
  lateRush() {
    const S = this.station, h = this.horde, idx = this.stationIndex; if (!S || !S.spawnRoute || this.rushAt === idx) return; this.rushAt = idx;
    const n = Math.round(3 + 5 * Math.min(1, (idx - 1) / 9)), fast = idx <= 2 ? (Math.random() < 0.5 ? 1 : 0) : Math.min(3, 1 + Math.floor((idx - 2) / 3)); this.rush = [];
    for (let i = 0; i < n; i++) { const z = h.spawnOne(i < fast ? 'runner' : i % 3 ? 'walker' : 'crawler'); if (!z) continue; z.rush = true; if (i < fast) z.speed *= 1.25; else z.late = true; this.rush.push(z); }
    this.rushLog = (this.rushLog || []).concat([{ stop: idx, t: +this.time.toFixed(2), n: this.rush.length, fast }]);
  }
  // the late ones that did not get aboard go for the platform doors by the player's car, spaced along it
  glassRush() {
    const S = this.station, R = this.rush; if (!DEPART || !R || !S) return;
    if (this.phase === 'cleared') { for (const z of R) z.glass = null; return; } // the doors opened again: back to the chase
    if (this.phase !== 'depart' && this.phase !== 'ride') return;
    for (const z of R) { // the slow ones as soon as they are on the platform floor; anyone left outside once the doors are closing
      if (z.glass || z.state !== 'alive' || z.route || this.train.carAt(z.pos.x, z.pos.z) >= 0 || (!z.late && this.phase === 'depart' && this.train.doorTarget !== 0)) continue;
      const k = this.glassN = (this.glassN || 0) + 1, pz = this.player.pos.z - S.group.position.z;
      z.glass = { x: S.XN + 0.42, z: pz + (k % 2 ? 1 : -1) * (0.5 + Math.floor((k - 1) / 2) * 1.05), maxRun: 5 + Math.random() * 3 };
    }
  }
  // all the train's doors shut at once (a train arriving)
  shutDoors() { const tr = this.train; if (tr.doorState) { for (const s of [1, -1]) for (const d of tr.doorState[s]) { d.t = 0; d.target = 0; d.stuck = -1; } tr.doorTarget = 0; tr.applyDoors(true); } else { tr.setDoors(false); tr.door = 0; } }
  // the train's interior reflections: 'docked' shows the platform through the doors, 'tunnel' only the dark
  // the train ages with the line: at each stop it docks at, more of its light sections are dead or stuttering (DECAY)
  trainDecay(index) {
    const tr = this.train, L = tr.lights; if (!L || this.trainDecayAt === index) return; this.trainDecayAt = index;
    const d = decayAt(index), share = d.emergency ? 0.3 : (d.dead || 0) * 0.6, want = Math.round(L.sections.length * share);
    const alive = L.sections.filter((s) => !L.dead.has(L.key(s.car, s.side, s.i)));
    for (let k = L.dead.size; k < want && alive.length; k++) { const s = alive.splice(Math.floor(Math.random() * alive.length), 1)[0]; L.kill(s.car, s.side, s.i); }
    // the station's power story: at an emergency stop the car is on its batteries while it stands there; the line's own picture
    // (dead sections, stutter) comes back once it pulls away (rideLights)
    this.trainRideMode = (d.flicker || 0) > 0.05 || d.emergency ? 'flicker' : 'full';
    L.setPower(d.emergency ? 'emergency' : this.trainRideMode);
  }
  captureTrainEnv(kind) {
    const tr = this.train; if (!tr.captureEnv) return; const t0 = performance.now();
    if (kind === 'docked') this.trainDecay(this.stationIndex);
    const hide = [this.weapons.root, this.fx.motes, this.fx.beam, this.fx.add.mesh, this.fx.alpha.mesh]; for (const z of this.horde.list) hide.push(z.root);
    if (kind === 'tunnel') { for (const St of [this.station, this.nextStation]) if (St) hide.push(St.group); } else hide.push(this.tunnel.group);
    try { tr.captureEnv(this.scene, hide); } catch (e) { this.errors.push('train env: ' + String(e.stack || e)); }
    this.trainEnvMs = Math.round(performance.now() - t0); this.trainEnvKind = kind;
  }
  startWaveNow() {
    this.horde.startWave(this.wave); this.nextPhase('wave'); this.hud.banner(`WAVE ${this.wave}`, `${this.horde.total} infected`, 2.5); this.audio.play('wave_start', { vol: 0.8, wet: 0.3 }); this.setBoard();
  }

  // ------------------------------------------------------------ per-frame rules
  updateFlow(dt) {
    const pl = this.player, tr = this.train, S = this.station, hud = this.hud, A = this.audio;
    this.phaseT += dt; this.shiftZ = 0;
    const aboard = (tr.carAt(pl.pos.x, pl.pos.z) >= 0 && pl.pos.x < TX + 1.15) || !!pl.seat; // (a seat by the platform-side wall still counts)
    this.aboard = aboard;
    const doorPos = _v2.set(0, 1.5, pl.pos.z);
    switch (this.phase) {
      case 'intro':
        hud.objective('');
        if (this.phaseT > 2.5) this.startWaveNow();
        break;
      case 'wave':
        hud.objective(this.horde.remaining <= 3 && this.horde.remaining > 0 ? `${this.horde.remaining} left — hunt them down` : '');
        const canLeave = this.trainState === 'docked' && !aboard && this.phaseT > 3 && pl.pos.x > 1.0 && !this.horde.list.some((z) => z.state === 'alive' && tr.carAt(z.pos.x, z.pos.z) >= 0); // the train does not wait around (but never leaves with a zombie aboard)
        if (AQUA) { // the car says "stand clear of the doors", the doors close over the six beeps, then it pulls out
          if (canLeave && !this.leaveSeq && tr.doorTarget === 1) this.leaveSeq = this.pa.doors(() => { tr.setDoors(false); A.play('door_move', { pos: _v2.set(0, 1.5, this.player.pos.z), vol: 0.6, delay: DOOR_THUNK }); });
          else if (!canLeave && this.leaveSeq && tr.doorTarget === 1) { this.pa.cancel(this.leaveSeq); this.leaveSeq = null; }
          if (canLeave && tr.doorsClosed && this.trainState === 'docked') { this.trainState = 'leaving'; this.trainV = 0; this.leaveSeq = null; }
        } else if (canLeave) {
          if (tr.doorTarget === 1) { tr.setDoors(false); A.play('door_chime', { pos: doorPos, vol: 0.7 }); A.play('door_move', { pos: doorPos, vol: 0.6, delay: 0.5 }); }
          if (tr.doorsClosed) { this.trainState = 'leaving'; this.trainV = 0; }
        }
        if (this.horde.cleared) {
          this.stats.waves++; this.nextPhase('cleared'); hud.banner('PLATFORM CLEAR', 'The train is on its way', 3); A.play('wave_clear', { vol: 0.8, wet: 0.3 }); if (!AQUA) this.pa.say(`The next train, to ${S.cfg.nextName}, is now approaching. Please stand back from the platform edge.`, { delay: 1.4 });
          for (const z of this.horde.list) if (z.rag && z.pos.x < 0.2 && !z.sink) { z.state = 'corpse'; z.sink = 0.001; } // clear the line for the train
          if (this.trainState !== 'docked') { this.trainState = 'arriving'; tr.z = ARRIVE_Z; this.trainV = 20; this.shutDoors(); this.squealed = false; A.play('horn', { pos: _v.set(TX, 1.5, -60), vol: 1, ref: 14, roll: 0.5, wet: 0.9, delay: 0.6 }); }
          if (AQUA) { tr.setNext(S.cfg.nextIndex); tr.setDestination(S.cfg.nextIndex >= S.cfg.theme.lineIndex ? 26 : 0); } else tr.setDestination(S.cfg.nextName);
          this.setBoard();
        }
        break;
      case 'cleared':
        if (this.trainState === 'docked') {
          if (tr.doorTarget === 0 && this.phaseT > 0.3 && this.trainState === 'docked') { tr.setDoors(true); A.play('door_chime', { pos: doorPos, vol: 0.8 }); A.play('door_move', { pos: doorPos, vol: 0.7, delay: 0.2 }); this.setBoard(); if (!AQUA) this.pa.say(`${S.cfg.line.name} to ${S.cfg.nextName}. Please mind the gap.`, { chime: false, delay: 0.8 }); }
          hud.objective(aboard ? 'Hold on — doors closing' : `Board the train to ${S.cfg.nextName}`);
          if (aboard && tr.doorsOpen) {
            this.boardT = (this.boardT || 0) + dt;
            if (this.boardT > 0.9) {
              this.boardT = 0; this.nextPhase('depart');
              if (AQUA) { this.departSeq = this.pa.doors(() => { tr.setDoors(false); A.play('door_move', { vol: 0.7, delay: DOOR_THUNK, wet: 0.3 }); }); if (DEPART) this.lateRush(); } // the doors line, then the beeps as they close
              else { tr.setDoors(false); A.play('door_chime', { vol: 0.8, wet: 0.3 }); A.play('door_move', { vol: 0.7, delay: 0.5, wet: 0.3 }); this.pa.say('Stand clear of the closing doors.', { chime: false }); }
            }
          } else this.boardT = 0;
        } else hud.objective('Train arriving — stand clear of the edge');
        break;
      case 'depart':
        hud.objective('Doors closing');
        if (!aboard) { if (AQUA && this.departSeq) { this.pa.cancel(this.departSeq); this.departSeq = null; } tr.setDoors(true); this.nextPhase('cleared'); break; }
        if (tr.doorsClosed && tr.doorTarget === 0) this.beginRide();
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
      const a = 20 * 20 / (2 * -ARRIVE_Z); this.trainV = Math.max(0.5, this.trainV - a * dt); tr.z = Math.min(0, tr.z + this.trainV * dt);
      if (!this.squealed && this.trainV < 9) { this.squealed = true; A.play('brake_squeal', { pos: _v.set(TX, 0, tr.z + 10), vol: 0.9, ref: 8, wet: 0.8 }); }
      if (tr.z >= -0.005) { tr.z = 0; this.trainV = 0; this.trainState = 'docked'; this.phaseT = 0; this.trainEnvAt = 'docked'; }
      this.trainSpeedNow = this.trainV;
    } else if (this.trainState === 'leaving') {
      this.trainV += LEAVE_ACC * dt; tr.z += this.trainV * dt; this.trainSpeedNow = this.trainV; if (tr.z > LEAVE_Z) { this.trainState = 'away'; tr.z = -400; this.trainV = 0; this.trainSpeedNow = 0; }
    } else if (this.phase !== 'ride') this.trainSpeedNow = 0;
  }
  beginRide() {
    const A = this.audio; this.nextPhase('ride'); this.departSeq = null; this.rideToken = (this.rideToken || 0) + 1; this.travel = 0; this.rideV = 0; this.rideD = RIDE_D; this.trainState = 'riding'; this.squealed = false; this.announced = false; this.arrivingSaid = false; this.swapped = false; this.arcNext = 5 + Math.random() * 5;
    if (DEPART) { // zombies that got aboard ride along; everyone else is left behind
      const h = this.horde, keep = h.list.filter((z) => z.state === 'alive' && (z.glass || this.train.carAt(z.pos.x, z.pos.z) >= 0)); // (and the ones on the glass, which run after it for a few metres)
      for (const z of h.list) if (!keep.includes(z)) h.putAway(z); // (let go of this stop: a body's ragdoll held it all in memory)
      h.list.length = 0; h.list.push(...keep); h.queue.length = 0; h.active = false; this.rideZombies = keep.length;
    } else this.horde.clear();
    this.horde.prepareStop(this.stationIndex + 1); // the next stop's cast, loaded and uploaded on the ride (the ones riding along stay)
    for (const p of this.pickups) this.losePickup(p); this.pickups.length = 0;
    this.nextCfg = this.cfgOf(this.stationIndex + 1);
    const got = this.weapons.resupply(); const healed = this.player.health < this.player.maxHealth; this.player.health = Math.min(this.player.maxHealth, this.player.health + 45);
    this.hud.toast(got || healed ? 'Resupplied from the locker: ammunition and first aid' : 'All stocked up'); A.play('resupply', { vol: 0.7, wet: 0.2 }); if (healed) A.play('heal', { vol: 0.6, delay: 0.5, wet: 0.2 });
    A.setSpace('train');
    if (AQUA && this.train.lights && this.train.lights.mode !== (this.trainRideMode || 'full')) this.train.lights.setPower(this.trainRideMode || 'full'); // power back on the move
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
    if (!AQUA && !this.announced && this.travel > 70) { this.announced = true; this.pa.say(`This is ${/^[aeiou]/i.test(this.nextCfg.line.name) ? 'an' : 'a'} ${this.nextCfg.line.name} train. The next stop is ${this.nextCfg.name}.`); }
    if (!AQUA && !this.arrivingSaid && this.nextStation && remaining < 105) { this.arrivingSaid = true; this.pa.say(`Now arriving at ${this.nextCfg.name}. Infected have been reported on the platform.`, { chime: false }); }
    if (!this.squealed && remaining < 60 && this.rideV < 13) { this.squealed = true; A.play('brake_squeal', { vol: 0.5, wet: 0.5 }); }
    const hA = (S && S.HL) || HL, hB = (this.nextStation && this.nextStation.HL) || (this.nextCfg && this.nextCfg.theme ? this.nextCfg.theme.platform.length / 2 : HL);
    const iv = []; if (!this.swapped) iv.push([-hA, hA]); iv.push([this.rideD - hB, this.rideD + hB]);
    this.tunnel.update(this.travel, iv);
    if (remaining <= 0.001 && this.nextStation) { // arrived
      const N = this.nextStation; this.nextStation = null; this.station = N; N.group.position.z = 0; this.adopt(N); this.stationIndex++; this.wave = this.stationIndex; this.travel = 0; this.rideV = 0; this.trainSpeedNow = 0;
      this.tunnel.update(0, [[-(N.HL ?? HL), N.HL ?? HL]]); this.fx.setStation(N); if (AQUA) { aquaPatch(N.group); this.pa.prepare(this.stationIndex); } this.decalMats = N.decals; this.trainState = 'docked'; this.nextPhase('arrive'); A.setSpace('station'); this.trainEnvAt = 'docked';
      this.route.push(N.cfg.name); hud.station(N.cfg, this.stationIndex); hud.banner(N.cfg.name, `${N.cfg.line.name} · Stop ${this.stationIndex}`, 3.5); this.setBoard(); this.lib.gc();
    }
  }
  async buildNext() {
    if (this.building) return; this.building = true; const token = this.rideToken;
    try {
      const N = await this.build(this.nextCfg, { spread: true });
      if (this.phase !== 'ride' || token !== this.rideToken) { N.dispose(); this.building = false; if (this.phase === 'ride' && this.swapped && !this.nextStation) this.buildNext(); return; }
      N.group.position.z = this.rideD - this.travel; this.nextStation = N; if (AQUA) { N.game = this; aquaPatch(N.group); }
      this.applyLook(N, false);
      // its programs compiled off the frame before it joins the scene (until then nothing draws it, so no frame waits on a
      // compile): as the main view sees it, and (Aqua Line) as the train's inside capture sees it at the arrival, with no
      // environment
      const G = this.gfx, quiet = (frames) => { const p = G.compileQuiet(N.group, this.scene, frames); return p.catch(() => {}); }; // (a failure compiles on first draw instead)
      await quiet(2);
      if (AQUA) { const envS = this.scene.environment; this.scene.environment = null; let p; try { p = quiet(45); } finally { this.scene.environment = envS; } await p; } // (the compile itself is done before the first await)
      else await new Promise((r) => setTimeout(r, 700));
      if (this.nextStation !== N) return;
      this.scene.add(N.group); this.captureEnvFor(N);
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
    let near = 1; if (!riding) { const dz = clamp(pl.pos.z, tr.z - HALF_T, tr.z + HALF_T) - pl.pos.z; near = 1 / (1 + Math.hypot(dz, pl.pos.x - TX) * 0.09); }
    L.rumble.setVol(clamp(v / 16, 0, 1) * (riding ? 0.95 : near * 1.5) + (this.trainDocked ? 0.05 * near : 0)); L.rumble.setRate(0.7 + v / 40);
    const br = Math.min(10, this.trainBroken || 0); // every broken window lets more of the tunnel in
    L.wind.setVol(riding ? clamp(v / VMAX, 0, 1) * 0.5 * (1 + 0.16 * br) : 0); if (riding && br) L.rumble.setVol(clamp(v / 16, 0, 1) * 0.95 * (1 + 0.05 * br));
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
      const p = this.pickups[i]; p.t += dt;
      if (!p.still) { p.mesh.position.y = 0.35 + Math.sin(p.t * 3) * 0.06; p.mesh.rotation.y += dt * 1.6; }
      else if ((p.glintT -= dt) <= 0) { // a faint glint now and then, only when the player is near enough to notice it
        p.glintT = 2.2 + Math.random() * 2.5; const d = Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z);
        if (d < 7 && this.fx.add) { const y = p.mesh.position.y + (p.kind === 'health' ? 0.1 : 0.18), k = 1 - d / 9; this.fx.add.add(p.x + (Math.random() - 0.5) * 0.12, y, p.z + (Math.random() - 0.5) * 0.08, 0, 0.02, 0, 0.3, 0.025, 0.006, 0.55 * k, 0.53 * k, 0.48 * k, 0.6, 0, 0); }
      }
      let take = false;
      if (Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z) < 1.1 && pl.alive) {
        if (p.kind === 'health') { if (pl.health < pl.maxHealth) { pl.health = Math.min(pl.maxHealth, pl.health + 30); take = true; this.hud.toast('First aid +30'); this.audio.play('heal', { vol: 0.7, wet: 0.2 }); } }
        else { const order = [this.weapons.cur, 2, 1, 3].filter((k, j, a) => k !== 0 && a.indexOf(k) === j); for (const k of order) { const n = k === 1 ? 6 : k === 2 ? 30 : 1; if (this.weapons.addAmmo(k, n)) { take = true; this.hud.toast(`${WEAPONS[k].name}: +${n} ${k === 3 ? 'rocket' : 'rounds'}`); this.audio.play('pickup', { vol: 0.7, wet: 0.2 }); break; } } }
      }
      if (take || p.t > 30) { this.losePickup(p); this.pickups.splice(i, 1); }
    }
  }

  step(dt) {
    this.time += dt; const g = this.gfx, pl = this.player, tr = this.train, L = g.lights;
    this.shiftZ = 0;
    if (this.mode === 'play') {
      this.rebuildZones();
      this.updateFlow(dt);
      if (AQUA) this.pa.update(dt);
      if (DEPART) this.glassRush();
      pl.update(dt, this.input);
      if (this.train.seatNear) this.hud.prompt(pl.seat ? 'G   stand up' : this.aboard && pl.alive && this.train.seatNear(pl.pos.x, pl.pos.z, 1.3) ? 'G   sit down' : '');
      if (this.input.hit('KeyF')) { this.flashOn = !this.flashOn; this.audio.play('ui_click', { vol: 0.6 }); }
      if (this.input.hit('KeyM')) this.hud.toast(this.audio.toggleMute() ? 'Sound off' : 'Sound on');
      if (this.input.hit('KeyP')) { this.showFps = !this.showFps; }
      this.weapons.update(dt, this.input, pl);
      this.horde.update(dt, this.time);
      this.updatePickups(dt);
      this.updateAmbience(dt);
    } else if (this.mode === 'menu') { // slow look-around behind the start screen
      const S = this.station; if (S) { const a = this.time * 0.07; g.camera.position.set((S.menuX ?? S.PW * 0.55) + Math.sin(a) * (S.menuX ? 0.6 : 1.5), 1.7, Math.sin(a * 0.6) * 9); g.camera.rotation.order = 'YXZ'; g.camera.rotation.set(-0.03, Math.PI / 2 + Math.sin(a * 0.8) * 1.1, 0); }
    } else if (this.mode === 'over') { pl.update(dt, this.input); this.horde.update(dt, this.time); }
    document.getElementById('fps').classList.toggle('hidden', !this.showFps);
    // lights and world animation
    const act = this.station || this.nextStation;
    if (act) act.update(this.time, dt, L, g.camera.position);
    else for (const p of L.all) p.intensity = 0;
    if (AQUA && this.lookTarget) { // exposure and bounce light: the station's at a platform, softer in the tunnel
      const T = this.lookTarget, S2 = this.station, k = 1 - Math.exp(-dt * 1.5);
      const cz = g.camera.position.z, inSt = (St) => St && Math.abs(cz - St.group.position.z) < (St.HL || HL) + 4;
      const inTunnel = this.phase === 'ride' && !inSt(this.station) && !inSt(this.nextStation); // (by where the eye is: the train is long)
      const ex = inTunnel ? 1.25 : T.expo, en = inTunnel ? 0.35 : T.env * (S2 && S2.lightK != null ? 0.4 + 0.6 * S2.lightK : 1);
      g.renderer.toneMappingExposure += (ex - g.renderer.toneMappingExposure) * k; this.scene.environmentIntensity += (en - this.scene.environmentIntensity) * k;
      const cp = g.camera.position, eyeIn = this.trainState !== 'away' && this.train.carAt(cp.x, cp.z) >= 0 && cp.y > -0.3 && cp.y < TRAIN_CEIL + 0.2; this.eyeInCar = eyeIn;
      const act2 = this.station || this.nextStation; g.mirrorOn = !!(act2 && act2.mirrorWanted) && !eyeIn; // no floor-mirror pass from inside a car: the platform floor shows only through the doors
      if (g.post) g.post.aoOff = !eyeIn && !!(act2 && (act2.cfg.power === 'half' || act2.cfg.power === 'emergency') && !params.has('aoDark'));
      const tenv = eyeIn && this.train.env ? this.train.env.texture : null; // the gun and hands reflect the car around them, not the station
      if (this.vmEnv !== tenv) { this.vmEnv = tenv; if (!this.vmMats) { this.vmMats = []; this.weapons.root.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) if (m.isMeshStandardMaterial && !this.vmMats.includes(m)) this.vmMats.push(m); }); } for (const m of this.vmMats) { m.envMap = tenv; m.needsUpdate = true; } }
      AQUA_U.aquaGlassSee.value = damp(AQUA_U.aquaGlassSee.value, eyeIn ? 1 : 0, 6, dt); // see out through the platform glass from a lit car
      SPILL.value = this.trainState !== 'away' && this.train.lights ? this.train.lights.average() * this.train.gain : 0; // and the car's light falls on whatever is at the glass
      const ao = g.post && g.post.gtao; if (ao && this.aoIn !== eyeIn) { this.aoIn = eyeIn; ao.updateGtaoMaterial({ radius: eyeIn ? 0.26 : 0.55 }); ao.blendIntensity = eyeIn ? 0.7 : 1.0; } // short-radius AO inside (the kit's 0.55 makes grime on the white walls)
      // the tunnel beyond the end walls only matters near the platform ends or on the move; the train only when it is here
      const hlA = (this.station && this.station.HL) || HL;
      this.tunnel.group.visible = this.phase === 'ride' || !this.station || Math.abs(g.camera.position.z - this.station.group.position.z) > hlA - 14;
      this.train.group.visible = this.trainState !== 'away';
    }
    if (this.lookTarget) { const T = this.lookTarget, k = 1 - Math.exp(-dt * 1.2); const f = this.scene.fog; f.color.lerp(T.fog, k); f.density += (T.dens - f.density) * k; this.scene.background.copy(f.color).multiplyScalar(0.35); L.hemi.color.lerp(T.hemiA, k); L.hemi.groundColor.lerp(T.hemiB, k); L.hemi.intensity += (T.hemiI - L.hemi.intensity) * k; }
    const riding = this.phase === 'ride', t = this.time, TL = L.tunnel;
    // the moving train: the view sways and thumps over rail joints, the straps swing, lamps and arcs go past the windows
    const tv = this.trainSpeedNow || 0, vk = riding ? clamp(this.rideV / VMAX, 0, 1) : 0;
    this.trainAcc = damp(this.trainAcc || 0, clamp((tv - (this.prevTv ?? tv)) / Math.max(dt, 1e-4), -6, 6), 5, dt); this.prevTv = tv;
    this.jolt = Math.max(0, (this.jolt || 0) - dt * 5.5);
    const side = vk * (Math.sin(t * 1.13) * 0.6 + Math.sin(t * 2.71 + 1) * 0.4), rg = pl.rig;
    rg.x = damp(rg.x, side * 0.034, 8, dt); rg.roll = damp(rg.roll, side * 0.013, 8, dt);
    if (AQUA) { // standing: the body is pushed back as it pulls away and forward as it brakes, and rocks once when that stops (a damped spring)
      const want = riding ? -this.trainAcc * 0.024 : 0; rg.vz = (rg.vz || 0) + ((want - (rg.z || 0)) * 26 - (rg.vz || 0) * 5.5) * dt; rg.z = (rg.z || 0) + rg.vz * dt;
    }
    rg.y = riding ? -this.jolt * 0.013 + vk * Math.sin(t * 17.3) * 0.0022 : 0; rg.pitch = (riding ? damp(rg.pitch - this.jolt * 0.0, -this.trainAcc * 0.005, 5, dt) : damp(rg.pitch, 0, 5, dt));
    if (!AQUA) tr.updateStraps(dt, t, this.trainAcc, side, this.jolt);
    let flick = 1; TL[0].intensity = 0; TL[1].intensity = 0;
    if (riding && this.rideV > 0.5) {
      flick = (1 - 0.28 * this.jolt) * (1 + 0.025 * Math.sin(t * 43));
      const inStation = (u) => (!this.swapped && u > -HL - 2 && u < HL + 2) || (u > this.rideD - HL - 2 && u < this.rideD + HL + 2);
      const k0 = Math.floor((pl.pos.z + this.travel - 2) / 8);
      for (let i = 0; i < 2; i++) { const k = k0 + i, u = k * 8 + 2, z = u - this.travel; if (inStation(u)) continue; const blue = ((k % 5) + 5) % 5 === 0; TL[i].position.set(AQUA ? TX - 2.45 : TX - 0.25, 1.45, z); TL[i].color.setRGB(blue ? 0.35 : 1, blue ? 0.6 : 0.8, blue ? 1 : 0.5); TL[i].intensity = (AQUA ? 2.6 : 6.5) * vk; TL[i].distance = AQUA ? 3.2 : 5.5; } // (Aqua: the lamps are on the tunnel wall outside the car; inside, they washed the walls pale blue)
      this.arcNext -= dt; this.arcT = (this.arcT || 0) - dt;
      if (this.arcNext <= 0 && this.rideV > 8) { this.arcNext = 6 + Math.random() * 10; this.arcT = 0.16 + Math.random() * 0.14; this.audio.play('zap', { vol: 0.8, wet: 0.3 }); this.audio.play('spark', { vol: 0.6, wet: 0.3, delay: 0.05 }); }
      if (this.arcT > 0) { flick = Math.sin(t * 90) > 0 ? 0.1 : 0.45; TL[1].position.set(TX - 1.75, 0.3, pl.pos.z + 2.5); TL[1].color.setRGB(0.55, 0.75, 1); TL[1].intensity = 30 * (0.5 + 0.5 * Math.sin(t * 140)); TL[1].distance = 9; }
    }
    if (riding && Math.sin(t * 2.1) > 0.988) flick *= 0.3;
    if (AQUA) {
      tr.update(dt, t, { accel: this.trainAcc, lateral: side * 0.6, speed: tv, jolt: this.jolt, flick, camera: g.camera }); for (const l of L.train) l.intensity = 0;
      // light from the platform through the open doors and windows; none in the tunnel
      const near = (St) => St && Math.abs(St.group.position.z - tr.z) < (St.HL || HL) + 8 ? (St.ambient ?? 1) : 0;
      this.trainOut = damp(this.trainOut || 0, 0.55 * Math.max(near(this.station), near(this.nextStation)), 3, dt); tr.setOutside(this.trainOut);
      // the inside's reflections: again once it has docked (the platform in the steel), and once in the tunnel (dark outside)
      if (riding && !this.trainInTunnel && this.lookTarget) { const cz2 = g.camera.position.z, inS = (St) => St && Math.abs(cz2 - St.group.position.z) < (St.HL || HL) + 10; if (!inS(this.station) && !inS(this.nextStation)) { this.trainInTunnel = true; this.trainEnvAt = 'tunnel'; } }
      if (!riding) this.trainInTunnel = false;
      if (this.trainEnvAt && this.mode !== 'loading') { const kind = this.trainEnvAt; this.trainEnvAt = null; this.captureTrainEnv(kind); }
    } else tr.update(dt, t, pl.pos, L.train, flick);
    const moving = this.trainState === 'arriving' || this.trainState === 'leaving' || riding;
    L.head.position.set(TX, 0.7, tr.z + FRONT_Z + 0.3); L.head.target.position.set(TX, 0.2, tr.z + FRONT_Z + 26); L.head.target.updateMatrixWorld(); L.head.intensity = this.trainState === 'away' ? 0 : AQUA ? (moving ? 110 : 45) : moving ? 320 : 140; // (the Aqua train has its own head lamps; the spot only throws their light ahead)
    // torch: dims itself when you face something close, and stays off inside the lit train
    this.flashT = (this.flashT || 0) - dt;
    if (this.flashT <= 0 && this.mode === 'play') { this.flashT = 0.12; g.camera.getWorldDirection(_n); const h = this.raycast(g.camera.position, _n, 12, true); this.flashNear = h ? h.t : 12; for (const z of this.horde.list) if (z.state === 'alive') { const d = Math.hypot(z.pos.x - pl.pos.x, z.pos.z - pl.pos.z) - 0.25; _v2.set(z.pos.x - pl.pos.x, 0, z.pos.z - pl.pos.z).normalize(); if (d < this.flashNear && _v2.dot(_n) > 0.3) this.flashNear = Math.max(0.3, d); } }
    const carDark = AQUA && this.aboard && this.train.lights && this.train.lights.average() < 0.35; // the torch works in a car on its batteries
    const wantFlash = this.flashOn && this.mode === 'play' && (!this.aboard || carDark) ? 9 * clamp(((this.flashNear ?? 12) - 0.5) / 5.5, 0.05, 1) : 0;
    this.flashI = damp(this.flashI ?? 0, wantFlash, 10, dt); L.flash.intensity = this.flashI; // (the damped value lives apart from the light: a station may move it to another light)
    if (AQUA) {
      const k = L.key[0]; if (this.station && this.station.torch && !riding) this.station.torch(L, g.camera, this.flashI); else if (k.userData.torch) k.intensity = 0;
      // how much light there is around the player (for the gun and hands, dust and smoke): the hall's strips, the emergency fittings, the torch
      const S3 = this.station, dark = S3 && !riding && !this.eyeInCar ? 1 - (S3.ambient ?? 1) : 0;
      AQUA_U.aquaVMFill.value.setRGB(1, 0.86, 0.68).multiplyScalar(dark * (0.11 * this.flashI + (S3 && S3.emergency ? 0.09 : 0.03)));
      this.light = { amb: this.eyeInCar ? Math.max(0.25, this.train.lights.average()) : S3 && !riding ? S3.ambient ?? 1 : 1, flashI: this.flashI, cam: g.camera }; // in a car: its own strips
    }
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
    // safety net: if the picture cannot keep up, first redraw the floor's reflection every other frame (Aqua Line), then
    // lower the render resolution a step (0.1, never below 0.6); step back up
    // when there is clear headroom. It looks at the share of late frames as well as the average (a fanless laptop warming
    // up over minutes shows as more and more late frames before the average moves). At most one change in 20 s, so it
    // never visibly pumps; a step down that buys nothing (the browser holding the frame rate, say) is undone and tried
    // again only after a longer and longer wait, never given up for good.
    if (this.adapt && this.mode === 'play' && !document.hidden && this.phaseT > 4) {
      this.slowAcc += raw; this.slowN++; if (raw > 0.02) this.slowLate = (this.slowLate || 0) + 1;
      if (!AQUA) { // the old stations keep the old rule (step down after three slow windows; one trial, then stop)
      if (this.slowN >= 120) {
        const avg = this.slowAcc / this.slowN * 1000; this.slowAcc = 0; this.slowN = 0; const g = this.gfx;
        this.slowHits = avg > 20 ? this.slowHits + 1 : 0; this.fastHits = avg < 17.1 ? (this.fastHits || 0) + 1 : 0;
        // if a step down bought nothing, the browser itself is holding the frame rate (for example Chrome's energy saver on low battery): undo it and stop trying
        if (this.trial) { if (avg > this.trial.avg - 1.5) { g.setScale(this.trial.scale); this.adapt = false; } this.trial = null; this.slowHits = 0; }
        else if (this.slowHits >= 3 && g.scale > 0.62) { this.trial = { avg, scale: g.scale }; if (this.steppedUp) this.scaleCap = +(g.scale - 0.1).toFixed(2); g.setScale(+(g.scale - 0.1).toFixed(2)); this.slowHits = 0; this.steppedUp = false; }
        else if (this.fastHits >= 8 && g.scale < (this.scaleCap ?? 1)) { g.setScale(+(g.scale + 0.1).toFixed(2)); this.fastHits = 0; this.steppedUp = true; }
      }
      } else if (this.slowN >= 120) {
        const avg = this.slowAcc / this.slowN * 1000, late = (this.slowLate || 0) / this.slowN, g = this.gfx; this.slowAcc = 0; this.slowN = 0; this.slowLate = 0;
        const now = this.time; this.adaptT = this.adaptT ?? -99; this.adaptWait = this.adaptWait ?? 20;
        this.slowHits = avg > 19 || late > 0.08 ? this.slowHits + 1 : 0; this.fastHits = avg < 17.2 && late < 0.015 ? (this.fastHits || 0) + 1 : 0;
        if (this.scaleCapT && now - this.scaleCapT > 120) { this.scaleCap = null; this.scaleCapT = 0; } // (a cap from an earlier see-saw lapses after two minutes)
        if (this.trial) {
          if (avg > this.trial.avg - 1 && late > this.trial.late * 0.75) { g.setScale(this.trial.scale); g.mirrorEvery = this.trial.mirror; this.adaptWait = Math.min(320, this.adaptWait * 2); } // bought nothing: undo, wait longer
          else this.adaptWait = 20;
          this.trial = null; this.slowHits = 0; this.adaptT = now;
        } else if (now - this.adaptT >= this.adaptWait) {
          // the first step costs no sharpness: the floor's reflection redrawn every other frame; only then the resolution
          if (this.slowHits >= 2 && g.mirrorEvery === 1) { this.trial = { avg, late, scale: g.scale, mirror: 1 }; g.mirrorEvery = 2; this.slowHits = 0; this.adaptT = now; }
          else if (this.slowHits >= 2 && g.scale > 0.65) { this.trial = { avg, late, scale: g.scale, mirror: g.mirrorEvery }; if (this.steppedUp) { this.scaleCap = +(g.scale - 0.1).toFixed(2); this.scaleCapT = now; } g.setScale(Math.max(0.6, +(g.scale - 0.1).toFixed(2))); this.slowHits = 0; this.steppedUp = false; this.adaptT = now; }
          else if (this.fastHits >= 10 && g.scale < (this.scaleCap ?? 1)) { g.setScale(+(g.scale + 0.1).toFixed(2)); this.fastHits = 0; this.steppedUp = true; this.adaptT = now; }
          else if (this.fastHits >= 10 && g.scale >= 1 && g.mirrorEvery === 2) { g.mirrorEvery = 1; this.fastHits = 0; this.adaptT = now; }
        }
      }
    } else { this.slowAcc = 0; this.slowN = 0; this.slowLate = 0; }
    const info = this.gfx.renderer.info; info.autoReset = false; info.reset();
    this.gfx.render(this.time);
    this.drawCalls = info.render.calls; this.tris = info.render.triangles;
    requestAnimationFrame((t) => this.frame(t));
  }
  run() { this.last = performance.now(); requestAnimationFrame((t) => this.frame(t)); }
}

const game = new Game(); window.__game = game; game.run();

// ---------------------------------------------------------------- scripted-test hooks (used with ?test=1)
if (TEST) game.test = { // (only with ?test=1: a real game has no way into god mode or the rest)
  state: () => { const g = game, p = g.player; return { mode: g.mode, phase: g.phase, wave: g.wave, stop: g.stationIndex, station: g.station ? g.station.cfg.name : null, stationType: g.station ? g.station.cfg.id : null, health: Math.round(p.health), alive: p.alive, zombies: g.horde ? g.horde.alive : 0, remaining: g.horde ? g.horde.remaining : 0, bodies: g.horde ? g.horde.list.length : 0, train: g.trainState, trainZ: +g.train.z.toFixed(2), doors: +g.train.door.toFixed(2), travel: +g.travel.toFixed(1), rideD: g.rideD, pos: [+p.pos.x.toFixed(2), +p.pos.z.toFixed(2)], aboard: !!g.aboard, fps: +g.fps.toFixed(1), weapon: g.weapons ? g.weapons.def.id : null, mag: g.weapons ? g.weapons.st.mag : 0, kills: g.stats.kills, errors: g.errors, calls: g.drawCalls, tris: g.tris, quality: g.gfx.qualityName, scale: g.gfx.scale, aqua: AQUA, zJumps: g.zJumps || 0, zJumpLog: g.zJumpLog || [] }; },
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
  spawn: (type, x, z, who) => { const h = game.horde; h.active = true; h.forceChar = who || null; try { return !!h.spawnOne(type, { x, z }); } finally { h.forceChar = null; } },
  // the cast: who is loaded, who is at this stop, and their maps' share of the GPU's memory (MB)
  cast: () => { const C = game.horde.cast; return C ? { loaded: [...C.chars.keys()], roster: C.roster.slice(), mb: C.mb, seen: [...(game.horde.seenEver || [])], madeInPlay: game.horde.madeInPlay || 0, pooled: Object.values(game.horde.pool).reduce((n, p) => n + p.length, 0) } : null; },
  prepareStop: (n, names) => game.horde.prepareStop(n, names), // (names: this stop's three besides commuter_01, for shots)
  // the zombies as drawn: level of detail, texture set, attack face, glint in the torch (commuter_01)
  zlooks: () => game.horde.list.map((z) => ({ type: z.type, who: z.V.name || null, state: z.state, lod: z.lod ?? null, set: z.lookId ?? null, face: z.faceK != null ? +z.faceK.toFixed(2) : null, shine: z.shine != null ? +z.shine.toFixed(2) : null, d: +Math.hypot(z.pos.x - game.player.pos.x, z.pos.z - game.player.pos.z).toFixed(2) })),
  nearest: () => { let b = null, bd = 1e9; const p = game.player.pos; for (const z of game.horde.list) { if (z.state !== 'alive') continue; const d = Math.hypot(z.pos.x - p.x, z.pos.z - p.z); if (d < bd) { bd = d; b = z; } } return b ? { x: b.pos.x, z: b.pos.z, d: bd, h: 1.45 * b.scale, type: b.type, hp: b.hp } : null; },
  sounds: () => ({ counts: game.audio.counts, stats: game.audio.stats, names: SOUND_NAMES, ctx: game.audio.ctx ? game.audio.ctx.state : 'none' }),
  frames: () => { const f = game.frameMs.slice().sort((a, b) => a - b); const n = f.length; return n ? { n, avg: +(f.reduce((a, b) => a + b, 0) / n).toFixed(2), p50: +f[n >> 1].toFixed(2), p95: +f[Math.floor(n * 0.95)].toFixed(2), p99: +f[Math.floor(n * 0.99)].toFixed(2), max: +f[n - 1].toFixed(2) } : null; },
  resetFrames: () => { game.frameMs.length = 0; },
  gpu: () => { const gl = game.gfx.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; },
  quality: (q) => game.setQuality(q),
  cam: (x, y, z, yaw, pitch = 0) => { game.mode = 'photo'; game.hud.menu(null); const c = game.gfx.camera; c.position.set(x, y, z); c.rotation.order = 'YXZ'; c.rotation.set(pitch, yaw, 0); },
  sit: () => { const p = game.player, s = game.train.seatNear && game.train.seatNear(p.pos.x, p.pos.z, 1.3); if (s) p.sit(s); return s ? { id: s.id, eye: [s.eye.x, s.eye.y, s.eye.z], yaw: s.yaw } : null; },
  stand: () => game.player.stand(),
  vm: (i, t, empty = true) => { const w = game.weapons; w.select(i, true); w.debugT = t; w.reloadEmpty = empty; w.reloadDur = 1; w.shellPhase = 'shell'; if (t === null) { w.reloading = false; w.tilt = [0, 0, 0, 0, 0, 0]; w.resetParts(w.models[w.def.id]); } },
  // put the current weapon on a stand in the station so it can be looked at from the side
  vmStand: (i, t, empty = true) => {
    const w = game.weapons; game.test.vm(i, t, empty); const m = w.models[w.def.id];
    if (!game._stand) { game._stand = new THREE.Group(); game._stand.position.set(6.3, 1.5, -5); game.scene.add(game._stand); }
    for (const o of Object.values(w.models)) { if (o.holder.parent === game._stand && o !== m) { w.root.add(o.holder); o.holder.scale.setScalar(0.22); o.holder.visible = false; } }
    w.update(0.016, game.input, game.player); game._stand.add(m.holder); m.holder.scale.setScalar(1); m.holder.position.multiplyScalar(1 / 0.22); m.holder.visible = true; game.mode = 'photo'; game.hud.menu(null);
  },
  announcements: () => game.pa.log.slice(),
  pa: () => (game.pa.report ? game.pa.report() : { log: game.pa.log.slice() }),
  rush: () => ({ log: game.rushLog || [], aboard: game.horde.list.filter((z) => z.rush && z.state === 'alive' && game.train.carAt(z.pos.x, z.pos.z) >= 0).length, rideZombies: game.rideZombies || 0 }),
  paSample: async (o) => game.pa.sample(o),
  explodeAt: (x, y, z) => { game.explode(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 1, 0), null); },
};

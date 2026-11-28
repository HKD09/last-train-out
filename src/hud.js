// Heads-up display and menus (plain HTML over the canvas).
import { WEAPONS } from './weapons.js';
import { QUALITY } from './gfx.js';

const $ = (sel, root = document) => root.querySelector(sel);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export class Hud {
  constructor(game) {
    this.game = game; const h = this.el = $('#hud');
    h.innerHTML = `
      <div id="plate"><span class="bullet" id="pl-b">A</span><div><div id="pl-name">Station</div><div id="pl-sub">Station 1</div></div></div>
      <div id="wave"><div id="wv-n">Wave 1</div><div id="wv-left"></div></div>
      <div id="banner"></div><div id="objective"></div><div id="toast"></div><div id="caption"></div>
      <div id="cross"><i class="l"></i><i class="r"></i><i class="u"></i><i class="d"></i><b></b><em id="hitm"></em></div>
      <div id="dmg"></div>
      <div id="health"><div class="lab">HEALTH</div><div class="bar"><i id="hp-fill"></i></div><div id="hp-n">100</div></div>
      <div id="weapon"><div id="slots"></div><div id="w-name">M9 Pistol</div><div id="ammo"><span id="am-mag">12</span><span id="am-res">/ ∞</span></div><div id="reload"></div></div>
      <div id="fps" class="hidden"></div>`;
    this.slots = $('#slots'); WEAPONS.forEach((w, i) => { const d = document.createElement('div'); d.className = 'slot'; d.innerHTML = `<kbd>${i + 1}</kbd><span>${w.name.split(' ').pop()}</span>`; this.slots.appendChild(d); });
    this.cache = {}; this.bannerT = 0; this.toastT = 0; this.hitT = 0; this.dmgT = 0; this.ammoFlash = 0;
    this.ov = $('#overlay');
  }
  set(id, v) { if (this.cache[id] !== v) { this.cache[id] = v; $('#' + id).textContent = v; } }
  show(v) { this.el.classList.toggle('hidden', !v); }
  station(cfg, index) { $('#pl-b').textContent = cfg.line.letter; $('#pl-b').style.background = hex(cfg.line.color); this.set('pl-name', cfg.name); this.set('pl-sub', `Stop ${index} · ${cfg.line.name}`); }
  banner(text, sub = '', secs = 3) { const b = $('#banner'); b.innerHTML = `<div class="big">${text}</div>${sub ? `<div class="sub">${sub}</div>` : ''}`; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); this.bannerT = secs; }
  // a key hint low in the middle ("G  sit down")
  prompt(text) { if (this.cache.prompt === text) return; this.cache.prompt = text; let p = document.getElementById('prompt'); if (!p) { p = document.createElement('div'); p.id = 'prompt'; Object.assign(p.style, { position: 'absolute', left: '50%', bottom: '27%', transform: 'translateX(-50%)', padding: '5px 12px', background: 'rgba(8,9,10,0.6)', color: '#f1f1ee', font: '600 clamp(12px, 1.1vw, 16px)/1.3 "Helvetica Neue", Helvetica, Arial, sans-serif', letterSpacing: '0.06em', pointerEvents: 'none', transition: 'opacity 0.2s' }); this.el.appendChild(p); } p.textContent = text; p.style.opacity = text ? '1' : '0'; }
  objective(text) { if (this.cache.obj === text) return; this.cache.obj = text; const o = $('#objective'); o.textContent = text; o.classList.toggle('show', !!text); }
  toast(text) { const t = $('#toast'); t.textContent = text; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); this.toastT = 2.2; }
  caption(text, secs = 4) { const c = $('#caption'); c.textContent = text; c.classList.add('show'); this.capT = secs; }
  hit(kill, head) { const h = $('#hitm'); h.className = kill ? 'kill' : head ? 'head' : 'on'; this.hitT = kill ? 0.28 : 0.14; }
  damage(angle) { const d = $('#dmg'); d.style.transform = `translate(-50%,-50%) rotate(${angle}rad)`; d.classList.remove('show'); void d.offsetWidth; d.classList.add('show'); }
  flashAmmo() { this.ammoFlash = 0.4; }
  update(dt) {
    const g = this.game, p = g.player, w = g.weapons;
    // health as a share of the most it can be, 0-100: the bar never leaves its box
    const hp = Math.max(0, Math.min(100, Math.ceil(100 * p.health / (p.maxHealth || 100)))); this.set('hp-n', hp); if (this.cache.hpw !== hp) { this.cache.hpw = hp; const f = $('#hp-fill'); f.style.width = hp + '%'; f.style.background = hp > 50 ? '#e9e6da' : hp > 25 ? '#e3a008' : '#d01c1c'; }
    const def = w.def, st = w.st; this.set('w-name', def.name); this.set('am-mag', st.mag); this.set('am-res', '/ ' + (st.reserve === Infinity ? '∞' : st.reserve));
    if (this.cache.cur !== w.cur) { this.cache.cur = w.cur; [...this.slots.children].forEach((c, i) => c.classList.toggle('on', i === w.cur)); }
    const key = w.state.map((s) => (s.mag + (s.reserve === Infinity ? 1 : s.reserve) > 0 ? 1 : 0)).join(''); if (this.cache.empt !== key) { this.cache.empt = key; [...this.slots.children].forEach((c, i) => c.classList.toggle('empty', key[i] === '0')); }
    const rl = w.reloading ? 'RELOADING' : st.mag === 0 && st.reserve === 0 ? 'NO AMMO' : st.mag <= Math.max(1, def.mag * 0.25) && def.mag > 1 ? 'R — RELOAD' : ''; this.set('reload', rl);
    $('#ammo').classList.toggle('low', (def.mag > 1 ? st.mag <= Math.max(1, def.mag * 0.25) : st.mag === 0) || this.ammoFlash > 0); if (this.ammoFlash > 0) this.ammoFlash -= dt;
    this.set('wv-n', g.phase === 'ride' ? 'In transit' : `Wave ${g.wave}`); this.set('wv-left', g.phase === 'wave' ? `${g.horde.remaining} left` : g.phase === 'ride' ? `Next stop: ${g.nextCfg ? g.nextCfg.name : ''}` : g.phase === 'intro' || g.phase === 'arrive' ? 'Get ready' : g.phase === 'dead' ? '' : 'Platform clear');
    // crosshair spread
    const gap = 6 + (w.bloom + def.spread * 0.5 + Math.min(0.02, p.speedNow * 0.003)) * 520; if (Math.abs((this.cache.gap || 0) - gap) > 0.5) { this.cache.gap = gap; $('#cross').style.setProperty('--gap', gap.toFixed(1) + 'px'); }
    const aimO = w.adsK > 0.5 ? '0' : '1'; if (this.cache.aimO !== aimO) { this.cache.aimO = aimO; for (const el of document.querySelectorAll('#cross i, #cross b')) el.style.opacity = aimO; }
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) $('#hitm').className = ''; }
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) $('#banner').classList.remove('show'); }
    const hideObj = this.bannerT > 0 ? 'hidden' : 'visible'; if (this.cache.hideObj !== hideObj) { this.cache.hideObj = hideObj; $('#objective').style.visibility = hideObj; } // one message at a time in the middle of the screen
    if (this.capT > 0) { this.capT -= dt; if (this.capT <= 0) $('#caption').classList.remove('show'); }
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) $('#toast').classList.remove('show'); }
    if (g.showFps) this.set('fps', `${g.fps.toFixed(0)} fps · ${g.gfx.qualityName} · ${g.drawCalls} calls · ${(g.tris / 1000).toFixed(0)}k tris`);
  }

  // ---------------- menus ----------------
  // a plain warning for visitors who cannot play it properly where they are
  deviceNote() {
    const touchOnly = window.matchMedia && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
    const note = touchOnly ? 'This game needs a computer with a keyboard and a mouse or trackpad. It will not work on a phone or tablet.' : !/Chrome\//.test(navigator.userAgent) ? 'Made for Google Chrome on a computer. It has not been tested in this browser.' : '';
    return note ? `<div class="note">${note}</div>` : '';
  }
  controlsHtml() {
    const rows = [['Move', '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>'], ['Look', 'Mouse or trackpad &nbsp;<span class="dim">(arrow keys also turn)</span>'], ['Fire', 'Click &nbsp;or hold&nbsp; <kbd>V</kbd> &nbsp;<span class="dim">(handy on a trackpad)</span>'], ['Aim', 'Hold right-click &nbsp;or press&nbsp; <kbd>E</kbd> to aim down the sights and back'], ['Reload', '<kbd>R</kbd>'], ['Weapons', '<kbd>1</kbd><kbd>2</kbd><kbd>3</kbd><kbd>4</kbd> &nbsp;or&nbsp; <kbd>Q</kbd> next &nbsp;<span class="dim">(two-finger scroll also works)</span>'], ['Jump', '<kbd class="wide">Space</kbd> &nbsp;·&nbsp; Crouch: hold <kbd>C</kbd> &nbsp;<span class="dim">(steadier aim, slower)</span>'], ['Sprint', 'Hold <kbd class="wide">Shift</kbd>'], ['Torch', '<kbd>F</kbd>'], ['Pause', '<kbd class="wide">Esc</kbd> &nbsp;·&nbsp; Mute <kbd>M</kbd> &nbsp;·&nbsp; Frame rate <kbd>P</kbd>']];
    return `<table class="keys">${rows.map(([a, b]) => `<tr><th>${a}</th><td>${b}</td></tr>`).join('')}</table>`;
  }
  settingsHtml() {
    const g = this.game;
    return `<div class="settings">
      <label>Picture quality <span class="seg" id="q-seg">${Object.entries(QUALITY).map(([k, q]) => `<button data-q="${k}" class="${g.gfx.qualityName === k ? 'on' : ''}">${q.label}</button>`).join('')}</span></label>
      <label>Look sensitivity <input type="range" id="sens" min="0.3" max="2.5" step="0.05" value="${g.player.sens}"></label>
      <label>Volume <input type="range" id="vol" min="0" max="1" step="0.02" value="${g.audio.volume}"></label></div>`;
  }
  bindSettings() {
    const g = this.game;
    this.ov.querySelectorAll('#q-seg button').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); g.setQuality(b.dataset.q); this.ov.querySelectorAll('#q-seg button').forEach((x) => x.classList.toggle('on', x === b)); g.audio.play('ui_click'); }));
    const s = $('#sens', this.ov), v = $('#vol', this.ov);
    if (s) { s.addEventListener('input', () => { g.player.sens = +s.value; g.saveSettings(); }); s.addEventListener('click', (e) => e.stopPropagation()); }
    if (v) { v.addEventListener('input', () => { g.audio.setVolume(+v.value); g.saveSettings(); }); v.addEventListener('click', (e) => e.stopPropagation()); }
  }
  menu(kind, data = {}) {
    const o = this.ov, g = this.game; o.className = kind ? 'show ' + kind : '';
    if (!kind) { o.innerHTML = ''; return; }
    if (kind === 'loading') { o.innerHTML = `<div class="card small"><div class="title">LAST TRAIN OUT</div><div class="loading">${data.text || 'Loading…'}</div></div>`; return; }
    if (kind === 'start') {
      o.innerHTML = `<div class="card">
        <div class="strip"><span class="bullet" style="background:${hex(data.line.color)}">${data.line.letter}</span><span>${data.line.name}</span><span class="right">Service suspended · Evacuation trains only</span></div>
        <div class="title">LAST TRAIN OUT</div>
        <p class="lede">The stations are overrun. Clear each platform, board the train when it pulls in, and ride to the next stop. Every stop is worse than the last. See how far down the line you get.</p>
        ${this.controlsHtml()}${this.settingsHtml()}
        ${this.deviceNote()}<button class="go" id="go">Click to start</button>
        <div class="foot">${data.best ? `Furthest so far: stop ${data.best.stop} (${data.best.name}), ${data.best.kills} kills` : 'Rockets damage the station and the train for good — mind where you stand.'}</div></div>`;
    } else if (kind === 'pause') {
      o.innerHTML = `<div class="card"><div class="title sm">PAUSED</div>${this.controlsHtml()}${this.settingsHtml()}<button class="go" id="go">Click to resume</button><div class="foot">The pointer hides while you play: the mouse turns your view. Esc brings the pointer back.<br><a href="#" id="restart">Restart from the first station</a></div></div>`;
    } else if (kind === 'over') {
      const s = data;
      o.innerHTML = `<div class="card"><div class="strip dead"><span class="bullet" style="background:${hex(s.line.color)}">${s.line.letter}</span><span>End of the line</span></div>
        <div class="title sm">YOU DIED AT ${s.name.toUpperCase()}</div>
        <div class="stats"><div><b>${s.stop}</b><span>stops reached</span></div><div><b>${s.waves}</b><span>waves cleared</span></div><div><b>${s.kills}</b><span>zombies killed</span></div><div><b>${s.headshots}</b><span>headshots</span></div><div><b>${s.accuracy}%</b><span>accuracy</span></div><div><b>${s.time}</b><span>time survived</span></div></div>
        <div class="route">${s.route.map((n, i) => `<span class="${i === s.route.length - 1 ? 'last' : ''}">${n}</span>`).join('<i></i>')}</div>
        ${s.newBest ? '<div class="best">New personal best</div>' : s.best ? `<div class="foot">Best: stop ${s.best.stop}, ${s.best.kills} kills</div>` : ''}
        <button class="go" id="go">Play again</button></div>`;
    }
    this.bindSettings();
    const go = $('#go', o); if (go) go.addEventListener('click', (e) => { e.stopPropagation(); g.onMenuGo(kind); });
    const rs = $('#restart', o); if (rs) rs.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); g.onMenuGo('restart'); });
  }
}

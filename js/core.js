/* ============================================================
   LANDFALL — core: math helpers, input, synthesized audio
   ============================================================ */
import * as THREE from 'three';

export const rand = (a, b) => a + Math.random() * (b - a);
export const randi = (a, b) => Math.floor(rand(a, b + 1));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
export const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
export const dampAngle = (a, b, k, dt) => a + angDiff(a, b) * (1 - Math.exp(-k * dt));
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const pad = (n, w = 6) => String(Math.max(0, Math.floor(n))).padStart(w, '0');

/* Cheap deterministic value noise (for terrain) */
function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
export function fbm(x, y, oct = 4) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += amp * noise2(x * f, y * f); f *= 2.03; amp *= 0.5; }
  return s;
}

/* Segment (p0->p1) vs sphere test */
const _d = new THREE.Vector3(), _m = new THREE.Vector3();
export function segSphere(p0, p1, c, r) {
  _d.subVectors(p1, p0);
  const len2 = _d.lengthSq();
  let t = 0;
  if (len2 > 1e-8) t = clamp(_m.subVectors(c, p0).dot(_d) / len2, 0, 1);
  _m.copy(p0).addScaledVector(_d, t);
  return _m.distanceToSquared(c) <= r * r;
}

/* ------------------------------------------------------------
   Input
   ------------------------------------------------------------ */
export const Input = {
  keys: new Set(),
  pressed: new Set(),
  mouse: { x: 0, y: 0, down: false, right: false, inside: false },
  aim: { x: 0, y: 0 },          // virtual aim stick, -1..1
  look: { x: 0, y: 0 },         // mouse motion this frame, in view widths/heights x2 (for turrets that turn without limit)
  wheel: 0,
  el: null,
  lockPref: localStorage.getItem('lf_mouselock') !== '0',   // capture the mouse during play
  get locked() { return !!this.el && document.pointerLockElement === this.el; },
  /* capture the pointer so it cannot drift onto another monitor; must run from a click or key press */
  lock() {
    if (!this.lockPref || !this.el || this.locked || !this.el.requestPointerLock) return;
    try { const p = this.el.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* retried on next canvas click */ }
  },
  unlock() { if (this.locked) document.exitPointerLock(); },
  init(el) {
    this.el = el;
    addEventListener('keydown', e => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouse.down = this.mouse.right = false; });
    el.addEventListener('mousemove', e => {
      const r = el.getBoundingClientRect();
      this.look.x += e.movementX * 2 / r.width; this.look.y -= e.movementY * 2 / r.height;
      if (this.locked) {
        // captured: move a virtual cursor by the relative motion, held inside the view
        this.mouse.x = clamp(this.mouse.x + e.movementX * 2 / r.width, -1, 1);
        this.mouse.y = clamp(this.mouse.y - e.movementY * 2 / r.height, -1, 1);
      } else {
        this.mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        this.mouse.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
      }
      this.aim.x = this.mouse.x; this.aim.y = this.mouse.y;
      this.mouse.inside = true;
    });
    el.addEventListener('mouseleave', () => { if (!this.locked) this.mouse.inside = false; });
    el.addEventListener('mousedown', e => {
      if (e.button === 0) this.mouse.down = true;
      if (e.button === 2) this.mouse.right = true;
    });
    addEventListener('mouseup', e => {
      if (e.button === 0) this.mouse.down = false;
      if (e.button === 2) this.mouse.right = false;
    });
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('wheel', e => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  },
  down(...codes) { return codes.some(c => this.keys.has(c)); },
  hit(code) { return this.pressed.has(code); },
  get fire() { return this.keys.has('Space') || this.mouse.down; },
  get alt() { return this.mouse.right || this.keys.has('KeyF'); },
  get left() { return this.down('KeyA', 'ArrowLeft'); },
  get right() { return this.down('KeyD', 'ArrowRight'); },
  get up() { return this.down('KeyW', 'ArrowUp'); },
  get back() { return this.down('KeyS', 'ArrowDown'); },
  /* arrow keys also nudge the virtual aim stick (keyboard-only play) */
  nudgeAim(dt, useArrows = true) {
    if (!useArrows) return;
    const s = 1.3 * dt;
    if (this.keys.has('ArrowLeft')) this.aim.x -= s;
    if (this.keys.has('ArrowRight')) this.aim.x += s;
    if (this.keys.has('ArrowUp')) this.aim.y += s;
    if (this.keys.has('ArrowDown')) this.aim.y -= s;
    this.aim.x = clamp(this.aim.x, -1, 1); this.aim.y = clamp(this.aim.y, -1, 1);
  },
  endFrame() { this.pressed.clear(); this.wheel = 0; this.look.x = this.look.y = 0; }
};

/* ------------------------------------------------------------
   Audio — everything synthesized with WebAudio
   ------------------------------------------------------------ */
export const Sfx = {
  ctx: null, master: null, muted: localStorage.getItem('lf_muted') === '1',
  engine: null, sea: null,
  ensure() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      this._noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
      const d = this._noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this._startBeds();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  setMuted(m) {
    this.muted = m; localStorage.setItem('lf_muted', m ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  },
  _startBeds() {
    const c = this.ctx;
    // ocean bed: slowly swelling filtered noise
    const src = c.createBufferSource(); src.buffer = this._noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const g = c.createGain(); g.gain.value = 0.0;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.11;
    const lfoG = c.createGain(); lfoG.gain.value = 0.025;
    lfo.connect(lfoG).connect(g.gain);
    src.connect(f).connect(g).connect(this.master);
    src.start(); lfo.start();
    this.sea = g;
    // engine bed: detuned saws through a lowpass
    const o1 = c.createOscillator(), o2 = c.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'sawtooth';
    o1.frequency.value = 45; o2.frequency.value = 45.7;
    const ef = c.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 260;
    const eg = c.createGain(); eg.gain.value = 0;
    o1.connect(ef); o2.connect(ef); ef.connect(eg).connect(this.master);
    o1.start(); o2.start();
    this.engine = { o1, o2, ef, g: eg };
  },
  setSea(level) { if (this.sea) this.sea.gain.setTargetAtTime(0.03 * level + 0.0001, this.ctx.currentTime, 0.4); },
  setEngine(freq, vol, cutoff = 260) {
    if (!this.engine) return;
    const t = this.ctx.currentTime;
    this.engine.o1.frequency.setTargetAtTime(freq, t, 0.1);
    this.engine.o2.frequency.setTargetAtTime(freq * 1.016, t, 0.1);
    this.engine.ef.frequency.setTargetAtTime(cutoff, t, 0.1);
    this.engine.g.gain.setTargetAtTime(vol, t, 0.15);
  },
  tone(freq, dur, type = 'square', vol = 0.1, slide = 0, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  },
  noise(dur, vol = 0.2, freq = 800, type = 'lowpass', delay = 0, q = 0.7) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource(); src.buffer = this._noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0, Math.random()); src.stop(t0 + dur + 0.05);
  },
  // distance attenuation helper (0..1)
  att(dist, ref = 120) { return clamp(ref / (ref + dist), 0.08, 1); },
  mg(a = 1)       { this.noise(0.06, 0.16 * a, 2600, 'bandpass', 0, 1.2); this.tone(180, 0.05, 'square', 0.05 * a, -80); },
  flak(a = 1)     { this.noise(0.25, 0.22 * a, 900); this.tone(110, 0.18, 'triangle', 0.1 * a, -60); },
  cannon(a = 1)   { this.noise(0.45, 0.34 * a, 520); this.tone(70, 0.35, 'triangle', 0.22 * a, -40); },
  bigGun(a = 1)   { this.noise(1.1, 0.42 * a, 300); this.tone(48, 0.9, 'sine', 0.35 * a, -20); },
  rocket(a = 1)   { this.noise(0.5, 0.18 * a, 1800, 'bandpass', 0, 0.6); this.tone(420, 0.35, 'sawtooth', 0.04 * a, -300); },
  boom(a = 1)     { this.noise(0.7, 0.4 * a, 420); this.tone(60, 0.55, 'sine', 0.28 * a, -30); },
  bigBoom(a = 1)  { this.noise(1.6, 0.5 * a, 260); this.tone(42, 1.2, 'sine', 0.4 * a, -18); this.noise(0.9, 0.2 * a, 1200, 'lowpass', 0.12); },
  splash(a = 1)   { this.noise(0.6, 0.18 * a, 1400, 'bandpass', 0, 0.5); },
  hit()           { this.tone(1400, 0.05, 'square', 0.05); this.noise(0.08, 0.1, 3800, 'highpass'); },
  hurt()          { this.noise(0.3, 0.3, 700); this.tone(90, 0.25, 'square', 0.12, -50); },
  click()         { this.tone(880, 0.04, 'square', 0.05); },
  beep(f = 1200)  { this.tone(f, 0.07, 'sine', 0.08); },
  alarm()         { this.tone(660, 0.16, 'square', 0.07); this.tone(495, 0.18, 'square', 0.07, 0, 0.18); },
  pickup()        { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.1, 'triangle', 0.08, 0, i * 0.07)); },
  clear()         { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.1, 0, i * 0.12)); },
  fail()          { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.1, 0, i * 0.18)); },
  sting()         { [196, 262, 330, 392].forEach((f, i) => this.tone(f, 0.25, 'sawtooth', 0.05, 0, i * 0.09)); }
};

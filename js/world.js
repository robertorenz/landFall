/* ============================================================
   LANDFALL — world: renderer, sky, ocean, lighting, FX,
   projectiles and procedural low-poly models
   ============================================================ */
import * as THREE from 'three';
import { rand, clamp, lerp, segSphere, Sfx } from './core.js';

/* ------------------------------------------------------------
   Materials & shared geometry caches
   ------------------------------------------------------------ */
const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.08, flatShading: true, ...opts });
    m.userData.keep = true;
    matCache.set(key, m);
  }
  return matCache.get(key);
}
export function glow(color) {
  const key = 'glow' + color;
  if (!matCache.has(key)) {
    const m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    m.userData.keep = true;
    matCache.set(key, m);
  }
  return matCache.get(key);
}
const keep = g => { g.userData.keep = true; return g; };
const GEO = {
  box: keep(new THREE.BoxGeometry(1, 1, 1)),
  sphere: keep(new THREE.IcosahedronGeometry(1, 1)),
  ball: keep(new THREE.SphereGeometry(1, 10, 8)),
  cyl: keep(new THREE.CylinderGeometry(1, 1, 1, 10)),
  cyl6: keep(new THREE.CylinderGeometry(1, 1, 1, 6)),
  cone: keep(new THREE.ConeGeometry(1, 1, 8)),
  rock: keep(new THREE.DodecahedronGeometry(1, 0)),
  tracer: keep(new THREE.BoxGeometry(0.22, 0.22, 1))
};

/* small builders */
function box(w, h, d, m, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(GEO.box, m);
  o.scale.set(w, h, d); o.position.set(x, y, z);
  o.castShadow = true; o.receiveShadow = true;
  return o;
}
function cyl(r, h, m, x = 0, y = 0, z = 0, axis = 'y', geo = GEO.cyl) {
  const o = new THREE.Mesh(geo, m);
  o.scale.set(r, h, r); o.position.set(x, y, z);
  if (axis === 'z') o.rotation.x = Math.PI / 2;
  if (axis === 'x') o.rotation.z = Math.PI / 2;
  o.castShadow = true;
  return o;
}
function ball(r, m, x = 0, y = 0, z = 0, geo = GEO.sphere) {
  const o = new THREE.Mesh(geo, m);
  o.scale.setScalar(r); o.position.set(x, y, z); o.castShadow = true;
  return o;
}
/* barrel pointing along -z, pivot at its base */
function barrel(r, len, m) {
  const g = new THREE.Group();
  const b = cyl(r, len, m, 0, 0, -len / 2, 'z');
  g.add(b);
  return g;
}

/* ------------------------------------------------------------
   Palette (no purple)
   ------------------------------------------------------------ */
export const PAL = {
  navy: 0x5E6B77, navyDark: 0x3E4954, deck: 0x8A7F68, deckDark: 0x6B624F,
  enemy: 0x4B4A44, enemyDark: 0x34332F, rust: 0x8E3B24, signal: 0xE4572E,
  amber: 0xFFC857, olive: 0x5F6B3A, oliveDark: 0x434C28, sand: 0xD8C793,
  khaki: 0x8B845E, concrete: 0x9A968A, concreteDark: 0x6F6C63, steel: 0x2A2F33,
  white: 0xEDE6D2, rock: 0x6E6A60, grass: 0x56703A, palm: 0x3F7A3A, trunk: 0x7A5A3A,
  pow: 0xE8A33D
};

/* ------------------------------------------------------------
   Ocean wave field — shared by water mesh and floating objects
   ------------------------------------------------------------ */
export const Ocean = {
  amp: 1, t: 0,
  height(x, z, t = this.t) {
    const a = this.amp;
    return a * (Math.sin(x * 0.045 + t * 1.1) * 0.6 +
                Math.sin(z * 0.06 - t * 1.4) * 0.5 +
                Math.sin((x + z) * 0.11 + t * 2.0) * 0.22);
  }
};

/* ------------------------------------------------------------
   Particle FX — pooled sprites
   ------------------------------------------------------------ */
function radialTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function puffTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 7; i++) {
    const x = 32 + rand(-10, 10), y = 32 + rand(-10, 10), r = rand(12, 20);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

class FX {
  constructor(world) {
    this.world = world;
    this.scene = world.scene;
    const glowTex = radialTexture(), puffTex = puffTexture();
    this.pools = { add: [], norm: [] };
    const mk = (n, tex, blending, pool) => {
      for (let i = 0; i < n; i++) {
        const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending, fog: true });
        const s = new THREE.Sprite(m);
        s.visible = false; s.userData.p = { life: 0 };
        this.scene.add(s); pool.push(s);
      }
    };
    mk(420, glowTex, THREE.AdditiveBlending, this.pools.add);
    mk(420, puffTex, THREE.NormalBlending, this.pools.norm);
    this.idx = { add: 0, norm: 0 };
    this.active = [];
    // debris chunks
    this.debris = [];
    const dm = mat(0x2B2A26);
    for (let i = 0; i < 80; i++) {
      const d = new THREE.Mesh(GEO.box, dm);
      d.visible = false; d.castShadow = true;
      this.scene.add(d);
      this.debris.push({ mesh: d, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 });
    }
    this.dIdx = 0;
    // flash light
    this.flash = new THREE.PointLight(0xFFB060, 0, 0, 2);
    this.scene.add(this.flash);
    this.flashI = 0;
    this.emitters = [];
    this._c0 = new THREE.Color(); this._c1 = new THREE.Color();
  }
  spawn(o) {
    const kind = o.add ? 'add' : 'norm';
    const pool = this.pools[kind];
    const s = pool[this.idx[kind]];
    this.idx[kind] = (this.idx[kind] + 1) % pool.length;
    const p = s.userData.p;
    if (p.life > 0) { const i = this.active.indexOf(s); if (i >= 0) this.active.splice(i, 1); }
    p.life = p.max = o.life ?? 1;
    p.vel = (p.vel || new THREE.Vector3()).copy(o.vel || { x: 0, y: 0, z: 0 });
    p.g = o.g ?? 0; p.drag = o.drag ?? 0;
    p.s0 = o.s0 ?? 1; p.s1 = o.s1 ?? p.s0;
    p.c0 = (p.c0 || new THREE.Color()).set(o.c0 ?? 0xffffff);
    p.c1 = (p.c1 || new THREE.Color()).set(o.c1 ?? (o.c0 ?? 0xffffff));
    p.a = o.a ?? 1;
    s.position.copy(o.pos);
    s.material.rotation = rand(0, Math.PI * 2);
    s.visible = true;
    this.active.push(s);
    return s;
  }
  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const s = this.active[i], p = s.userData.p;
      p.life -= dt;
      if (p.life <= 0) { s.visible = false; this.active.splice(i, 1); continue; }
      const t = 1 - p.life / p.max;
      p.vel.y -= p.g * dt;
      if (p.drag) p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      s.position.addScaledVector(p.vel, dt);
      const sc = lerp(p.s0, p.s1, Math.sqrt(t));
      s.scale.set(sc, sc, 1);
      s.material.color.copy(p.c0).lerp(p.c1, t);
      s.material.opacity = p.a * (1 - t) * (t < 0.08 ? t / 0.08 : 1);
    }
    for (const d of this.debris) {
      if (d.life <= 0) continue;
      d.life -= dt;
      d.vel.y -= 22 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.spin.x * dt; d.mesh.rotation.y += d.spin.y * dt;
      const floor = this.world.surface ? this.world.surface(d.mesh.position.x, d.mesh.position.z) : 0;
      if (d.mesh.position.y < floor) {
        d.mesh.position.y = floor; d.vel.multiplyScalar(0.3); d.vel.y = Math.abs(d.vel.y) * 0.3;
      }
      if (d.life <= 0) d.mesh.visible = false;
    }
    if (this.flashI > 0) {
      this.flashI = Math.max(0, this.flashI - dt * 6);
      this.flash.intensity = this.flashI * this.flashI * 9000;
    }
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      e.t -= dt;
      if (e.t <= 0 || (e.obj && !e.obj.parent)) { this.emitters.splice(i, 1); continue; }
      e.acc += dt * e.rate;
      while (e.acc > 1) {
        e.acc -= 1;
        const pos = e.obj ? e.obj.getWorldPosition(new THREE.Vector3()).add(e.off || new THREE.Vector3()) : e.pos;
        if (e.fire) this.spawn({ pos: pos.clone().add(new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).multiplyScalar(e.size)), vel: { x: rand(-1, 1), y: rand(4, 8), z: rand(-1, 1) }, life: rand(0.4, 0.8), s0: e.size * 2, s1: e.size * 0.6, c0: 0xFFC060, c1: 0xC03010, add: true });
        this.spawn({ pos: pos.clone(), vel: { x: rand(-1, 1) + (e.wind || 0), y: rand(5, 9), z: rand(-1, 1) }, life: rand(2, 3.5), s0: e.size * 1.5, s1: e.size * 6, c0: 0x3A3632, c1: 0x8A857C, a: 0.55, drag: 0.3 });
      }
    }
  }
  burn(obj, secs = 20, size = 2, fire = true, off = null) { this.emitters.push({ obj, t: secs, rate: 6, acc: 0, size, fire, off }); }
  smokeAt(pos, secs = 8, size = 2) { this.emitters.push({ pos: pos.clone(), t: secs, rate: 5, acc: 0, size, fire: true }); }
  lightFlash(pos, s = 1) {
    this.flash.position.copy(pos).y += 4;
    this.flashI = Math.min(1.4, Math.max(this.flashI, 0.6 * s));
  }
  explosion(pos, s = 1, opts = {}) {
    const P = pos.clone();
    this.spawn({ pos: P, life: 0.18, s0: 14 * s, s1: 22 * s, c0: 0xFFF2C0, c1: 0xFFB040, add: true });
    for (let i = 0; i < 10 * s + 4; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(0.2, 1.2), rand(-1, 1)).multiplyScalar(rand(4, 14) * Math.sqrt(s));
      this.spawn({ pos: P, vel: v, life: rand(0.4, 0.9), s0: rand(3, 6) * s, s1: rand(6, 10) * s, c0: 0xFFD27A, c1: 0xC2381A, add: true, drag: 2.5 });
    }
    for (let i = 0; i < 7 * s + 3; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(0.6, 1.6), rand(-1, 1)).multiplyScalar(rand(2, 7) * Math.sqrt(s));
      this.spawn({ pos: P.clone().add(v.clone().multiplyScalar(0.2)), vel: v, life: rand(1.8, 3.4), s0: rand(4, 7) * s, s1: rand(12, 20) * s, c0: 0x2A2624, c1: 0x77736C, a: 0.7, drag: 1.2 });
    }
    for (let i = 0; i < 14 * s; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(0.5, 1.5), rand(-1, 1)).normalize().multiplyScalar(rand(18, 40));
      this.spawn({ pos: P, vel: v, life: rand(0.4, 1.0), s0: 0.9, s1: 0.3, c0: 0xFFE7A0, c1: 0xFF7020, add: true, g: 26 });
    }
    if (!opts.noDebris) {
      for (let i = 0; i < 4 + 4 * s; i++) {
        const d = this.debris[this.dIdx]; this.dIdx = (this.dIdx + 1) % this.debris.length;
        d.mesh.visible = true; d.life = rand(1.5, 3);
        d.mesh.position.copy(P);
        const sz = rand(0.3, 0.9) * Math.sqrt(s);
        d.mesh.scale.set(sz, sz * rand(0.4, 1), sz * rand(0.5, 1.5));
        d.vel.set(rand(-1, 1), rand(0.8, 1.6), rand(-1, 1)).multiplyScalar(rand(10, 22));
        d.spin.set(rand(-9, 9), rand(-9, 9), 0);
      }
    }
    this.lightFlash(P, s);
    this.world.shakeFrom(P, 1.2 * s);
  }
  splash(pos, s = 1) {
    const P = pos.clone(); P.y = Math.max(P.y, Ocean.height(P.x, P.z));
    for (let i = 0; i < 16 * s + 4; i++) {
      const v = new THREE.Vector3(rand(-0.25, 0.25), 1, rand(-0.25, 0.25)).multiplyScalar(rand(10, 26) * Math.sqrt(s));
      this.spawn({ pos: P, vel: v, life: rand(0.9, 1.7) * Math.sqrt(s), s0: rand(1.5, 3) * s, s1: rand(4, 8) * s, c0: 0xF4F8FA, c1: 0xB8C8CE, a: 0.85, g: 24 });
    }
    for (let i = 0; i < 6 * s; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(0, 0.3), rand(-1, 1)).multiplyScalar(rand(3, 8));
      this.spawn({ pos: P, vel: v, life: rand(1.2, 2.2), s0: 3 * s, s1: 10 * s, c0: 0xE8F0F2, c1: 0xA0B4BC, a: 0.5, drag: 1 });
    }
  }
  plink(pos) { // bullet hits water
    for (let i = 0; i < 3; i++) this.spawn({ pos, vel: { x: rand(-1, 1), y: rand(5, 9), z: rand(-1, 1) }, life: 0.5, s0: 0.6, s1: 1.4, c0: 0xF0F6F8, a: 0.8, g: 20 });
  }
  dust(pos, s = 1, color = 0xC9B78A) {
    for (let i = 0; i < 6 * s + 2; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(0.5, 1.5), rand(-1, 1)).multiplyScalar(rand(2, 7) * s);
      this.spawn({ pos, vel: v, life: rand(0.8, 1.6), s0: 1.5 * s, s1: 5 * s, c0: color, c1: 0x9C9078, a: 0.75, g: 4, drag: 1.5 });
    }
  }
  sparks(pos, n = 5) {
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(0, 1), rand(-1, 1)).normalize().multiplyScalar(rand(8, 20));
      this.spawn({ pos, vel: v, life: rand(0.2, 0.45), s0: 0.6, s1: 0.2, c0: 0xFFF0B0, c1: 0xFF8030, add: true, g: 20 });
    }
  }
  muzzle(pos, s = 1) {
    this.spawn({ pos, life: 0.07, s0: 2.2 * s, s1: 3 * s, c0: 0xFFF0C0, c1: 0xFFA040, add: true });
  }
  trail(pos, s = 1, fire = false) {
    if (fire) this.spawn({ pos, life: 0.12, s0: 1.6 * s, s1: 0.5 * s, c0: 0xFFD080, c1: 0xFF6020, add: true });
    this.spawn({ pos, vel: { x: rand(-0.5, 0.5), y: rand(0.5, 1.5), z: rand(-0.5, 0.5) }, life: rand(0.8, 1.4), s0: 0.8 * s, s1: 3.2 * s, c0: 0xDAD6CE, c1: 0x8C8880, a: 0.45 });
  }
  wake(pos, s = 1) {
    this.spawn({ pos, vel: { x: rand(-1, 1), y: rand(0.3, 1.2), z: rand(-1, 1) }, life: rand(1.0, 1.6), s0: 1.0 * s, s1: 3.2 * s, c0: 0xF6FAFB, c1: 0xC6D6DC, a: 0.38 });
  }
  clear() {
    for (const s of this.active) { s.visible = false; s.userData.p.life = 0; }
    this.active.length = 0;
    for (const d of this.debris) { d.life = 0; d.mesh.visible = false; }
    this.emitters.length = 0;
    this.flashI = 0; this.flash.intensity = 0;
  }
}

/* ------------------------------------------------------------
   Projectiles
   ------------------------------------------------------------ */
class Shots {
  constructor(world) {
    this.world = world; this.list = [];
    this.pool = [];
  }
  _mesh(kind, color) {
    let m;
    if (kind === 'tracer') {
      m = new THREE.Mesh(GEO.tracer, glow(color));
    } else if (kind === 'rocket') {
      m = new THREE.Group();
      m.add(cyl(0.18, 1.6, mat(0x3C3E36), 0, 0, 0, 'z'));
      m.add(ball(0.25, glow(0xFFD080), 0, 0, 0.9));
    } else if (kind === 'bomb') {
      m = new THREE.Group();
      const b = ball(0.5, mat(0x2E302A), 0, 0, 0, GEO.ball); b.scale.set(0.45, 0.45, 1.3);
      m.add(b);
    } else { // shell
      m = new THREE.Mesh(GEO.ball, glow(color));
    }
    return m;
  }
  spawn(o) {
    const s = {
      pos: o.pos.clone(), prev: o.pos.clone(), vel: o.vel.clone(),
      g: o.g ?? 0, life: o.life ?? 3, team: o.team ?? 'p', dmg: o.dmg ?? 1,
      r: o.r ?? 0.6, kind: o.kind ?? 'tracer', len: o.len ?? 6, size: o.size ?? 0.6,
      color: o.color ?? 0xFFD070, splash: o.splash ?? 0, fuse: o.fuse ?? 0,
      trail: o.trail ?? false, data: o.data || {}, t: 0
    };
    s.mesh = this._mesh(s.kind, s.color);
    if (s.kind === 'tracer') s.mesh.scale.set(o.width ?? 1, o.width ?? 1, s.len);
    else if (s.kind === 'shell') s.mesh.scale.setScalar(s.size);
    s.mesh.position.copy(s.pos);
    this.world.scene.add(s.mesh);
    this.list.push(s);
    return s;
  }
  remove(s) {
    s.dead = true;
    this.world.scene.remove(s.mesh);
  }
  update(dt, stage) {
    const W = this.world, fx = W.fx, tmp = new THREE.Vector3();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      if (s.dead) { this.list.splice(i, 1); continue; }
      s.prev.copy(s.pos);
      s.vel.y -= s.g * dt;
      s.pos.addScaledVector(s.vel, dt);
      s.life -= dt; s.t += dt;
      s.mesh.position.copy(s.pos);
      tmp.copy(s.pos).add(s.vel);
      s.mesh.lookAt(tmp);
      if (s.trail && Math.random() < 0.9) fx.trail(s.pos, s.kind === 'rocket' ? 1 : 0.7, s.kind === 'rocket');
      // stage-specific hit tests
      if (stage && stage.hitShot && stage.hitShot(s)) { this.remove(s); this.list.splice(i, 1); continue; }
      // surface impact
      const h = W.surface(s.pos.x, s.pos.z);
      if (s.pos.y <= h) {
        s.pos.y = h;
        const water = W.isWater(s.pos.x, s.pos.z);
        if (stage && stage.onImpact) stage.onImpact(s, water);
        else W.defaultImpact(s, water);
        this.remove(s); this.list.splice(i, 1); continue;
      }
      if (s.life <= 0) {
        if (s.fuse) { if (stage && stage.onImpact) stage.onImpact(s, false, true); }
        this.remove(s); this.list.splice(i, 1);
      }
    }
  }
  clear() { for (const s of this.list) this.world.scene.remove(s.mesh); this.list.length = 0; }
}

/* ------------------------------------------------------------
   World
   ------------------------------------------------------------ */
export class World {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;

    const sc = this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 9000);
    sc.add(this.camera);
    sc.fog = new THREE.Fog(0x9FB4C2, 200, 1600);

    this.hemi = new THREE.HemisphereLight(0xCFE3F2, 0x3A4A3A, 1.0);
    sc.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xFFE6C4, 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sh = sun.shadow.camera;
    sh.left = -110; sh.right = 110; sh.top = 110; sh.bottom = -110; sh.near = 1; sh.far = 900;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.4;
    sc.add(sun); sc.add(sun.target);
    this.sunDir = new THREE.Vector3(0.4, 0.55, -0.7).normalize();

    this._buildSky();
    this._buildOcean();

    this.root = new THREE.Group();
    sc.add(this.root);
    this.fx = new FX(this);
    this.shots = new Shots(this);
    this.shake = 0;
    this.focus = new THREE.Vector3();  // shadow / ocean centre
    this.terrainH = null;               // (x,z) => height or null
    this.waterMask = null;              // (x,z) => true if sea
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(4000, 32, 16);
    this.skyU = {
      top: { value: new THREE.Color(0x2F5F8A) },
      horizon: { value: new THREE.Color(0xC9D7DE) },
      bottom: { value: new THREE.Color(0x24414F) },
      sunDir: { value: new THREE.Vector3(0.4, 0.55, -0.7).normalize() },
      sunCol: { value: new THREE.Color(0xFFE2B0) }
    };
    const m = new THREE.ShaderMaterial({
      uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top,horizon,bottom,sunDir,sunCol; varying vec3 vDir;
        void main(){
          float h = vDir.y;
          vec3 c = h > 0.0 ? mix(horizon, top, pow(clamp(h,0.0,1.0), 0.55)) : mix(horizon, bottom, pow(clamp(-h*4.0,0.0,1.0),0.6));
          float s = max(dot(vDir, normalize(sunDir)), 0.0);
          c += sunCol * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.28 + pow(s,3.0)*0.08);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
    this.sky = new THREE.Mesh(geo, m);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  _buildOcean() {
    const SIZE = 900, SEG = 90;
    this.oceanStep = SIZE / SEG;
    const g = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    g.rotateX(-Math.PI / 2);
    this.oceanBase = Float32Array.from(g.attributes.position.array);
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x1E5A6E, roughness: 0.22, metalness: 0.25, flatShading: true, transparent: true, opacity: 0.94 });
    this.ocean = new THREE.Mesh(g, this.waterMat);
    this.ocean.receiveShadow = true;
    this.ocean.frustumCulled = false;
    this.scene.add(this.ocean);
    // far ocean — flat skirt to the horizon
    const fg = new THREE.RingGeometry(420, 9000, 64, 1);
    fg.rotateX(-Math.PI / 2);
    this.farOcean = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ color: 0x1E5A6E, roughness: 0.35, metalness: 0.2 }));
    this.farOcean.position.y = -0.4;
    this.scene.add(this.farOcean);
  }

  setAtmosphere(a) {
    this.skyU.top.value.set(a.top); this.skyU.horizon.value.set(a.horizon); this.skyU.bottom.value.set(a.bottom ?? a.water);
    this.sunDir.copy(a.sunDir).normalize(); this.skyU.sunDir.value.copy(this.sunDir);
    this.skyU.sunCol.value.set(a.sunCol ?? 0xFFE2B0);
    this.sun.color.set(a.sunCol ?? 0xFFE6C4); this.sun.intensity = a.sunI ?? 2.6;
    this.hemi.color.set(a.hemiSky ?? 0xCFE3F2); this.hemi.groundColor.set(a.hemiGround ?? 0x3A4A3A);
    this.hemi.intensity = a.hemiI ?? 1.0;
    this.scene.fog.color.set(a.horizon); this.scene.fog.near = a.fogNear ?? 200; this.scene.fog.far = a.fogFar ?? 1600;
    this.waterMat.color.set(a.water); this.farOcean.material.color.set(a.water);
    Ocean.amp = a.waves ?? 1;
    this.renderer.toneMappingExposure = a.exposure ?? 1.05;
  }

  /* surface height: max(terrain, sea) */
  surface(x, z) {
    const sea = Ocean.height(x, z);
    if (!this.terrainH) return sea;
    const h = this.terrainH(x, z);
    return h > sea ? h : sea;
  }
  isWater(x, z) {
    if (!this.terrainH) return true;
    return this.terrainH(x, z) < Ocean.height(x, z);
  }
  defaultImpact(s, water) {
    if (water) { s.kind === 'tracer' ? this.fx.plink(s.pos) : this.fx.splash(s.pos, s.splash || 0.6); }
    else { s.kind === 'tracer' ? this.fx.dust(s.pos, 0.3) : this.fx.explosion(s.pos, s.splash || 0.6, { noDebris: true }); }
  }

  shakeFrom(pos, amt) {
    const d = this.camera.position.distanceTo(pos);
    this.shake = Math.min(2.2, this.shake + amt * clamp(60 / (d + 20), 0, 1.5));
  }

  /* raymarch the analytic surface from screen ndc; returns point or null */
  pick(ndcX, ndcY, maxDist = 1500) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    const o = rc.ray.origin, d = rc.ray.direction;
    let t = 0, step = 2;
    const p = new THREE.Vector3();
    for (let i = 0; i < 600 && t < maxDist; i++) {
      p.copy(o).addScaledVector(d, t);
      if (p.y <= this.surface(p.x, p.z)) {
        // refine
        let a = t - step, b = t;
        for (let k = 0; k < 8; k++) {
          const m = (a + b) / 2; p.copy(o).addScaledVector(d, m);
          if (p.y <= this.surface(p.x, p.z)) b = m; else a = m;
        }
        return p.copy(o).addScaledVector(d, b);
      }
      t += step; step = Math.min(12, step * 1.04);
    }
    return null;
  }

  clearStage() {
    this.shots.clear();
    this.fx.clear();
    const disposeList = [];
    this.root.traverse(o => {
      if (o.geometry && !o.geometry.userData.keep) disposeList.push(o.geometry);
      if (o.material && !Array.isArray(o.material) && !o.material.userData.keep && o.material.dispose) disposeList.push(o.material);
    });
    disposeList.forEach(d => d.dispose());
    this.scene.remove(this.root);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.terrainH = null;
    this.camera.fov = 60; this.camera.updateProjectionMatrix();
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  update(dt) {
    Ocean.t += dt;
    // ocean grid follows focus (snapped so the wave field stays world-anchored)
    const st = this.oceanStep;
    const ox = Math.round(this.focus.x / st) * st, oz = Math.round(this.focus.z / st) * st;
    this.ocean.position.set(ox, 0, oz);
    this.farOcean.position.x = ox; this.farOcean.position.z = oz;
    const pos = this.ocean.geometry.attributes.position, arr = pos.array, base = this.oceanBase;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 1] = Ocean.height(base[i] + ox, base[i + 2] + oz);
    }
    pos.needsUpdate = true;
    // sun shadow box tracks focus
    this.sun.position.copy(this.focus).addScaledVector(this.sunDir, 400);
    this.sun.target.position.copy(this.focus);
    this.fx.update(dt);
  }

  render(dt) {
    const cam = this.camera;
    this.sky.position.copy(cam.position);
    let ox = 0, oy = 0;
    if (this.shake > 0.01) {
      ox = rand(-1, 1) * this.shake * 0.35; oy = rand(-1, 1) * this.shake * 0.35;
      cam.position.x += ox; cam.position.y += oy;
      this.shake = Math.max(0, this.shake - dt * 3.5);
    }
    this.renderer.render(this.scene, cam);
    cam.position.x -= ox; cam.position.y -= oy;
  }
}

/* ------------------------------------------------------------
   Terrain (analytic heightfield → flat-shaded mesh with colours)
   ------------------------------------------------------------ */
export function makeTerrain(w, d, segW, segD, cx, cz, heightFn, colorFn) {
  const g = new THREE.PlaneGeometry(w, d, segW, segD);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const cols = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + cx, z = p.getZ(i) + cz;
    const y = heightFn(x, z);
    p.setY(i, y);
    colorFn(x, z, y, c);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true }));
  m.position.set(cx, 0, cz);
  m.receiveShadow = true; m.castShadow = true;
  return m;
}

/* ------------------------------------------------------------
   Models — forward is -Z everywhere
   ------------------------------------------------------------ */
function hullGeo(L, W, H, sink = 0.45) {
  const s = new THREE.Shape();
  s.moveTo(-W * 0.42, -L / 2);
  s.lineTo(W * 0.42, -L / 2);
  s.quadraticCurveTo(W * 0.5, -L / 2, W * 0.5, -L * 0.3);
  s.lineTo(W * 0.5, L * 0.12);
  s.quadraticCurveTo(W * 0.48, L * 0.38, 0, L / 2);
  s.quadraticCurveTo(-W * 0.48, L * 0.38, -W * 0.5, L * 0.12);
  s.lineTo(-W * 0.5, -L * 0.3);
  s.quadraticCurveTo(-W * 0.5, -L / 2, -W * 0.42, -L / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: H, bevelEnabled: false, curveSegments: 5 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -H * sink, 0);
  return g;
}

export const Models = {
  ship(type = 'destroyer', enemy = false) {
    const S = {
      patrol: { L: 22, W: 5, H: 3 }, destroyer: { L: 62, W: 8, H: 5 },
      cruiser: { L: 92, W: 12, H: 6 }, battleship: { L: 128, W: 19, H: 8 },
      carrier: { L: 170, W: 26, H: 10 }, transport: { L: 70, W: 13, H: 7 }
    }[type];
    const g = new THREE.Group();
    const hullC = enemy ? PAL.enemy : PAL.navy, darkC = enemy ? PAL.enemyDark : PAL.navyDark;
    const hull = new THREE.Mesh(hullGeo(S.L, S.W, S.H), mat(hullC));
    hull.castShadow = true; hull.receiveShadow = true;
    g.add(hull);
    const deckY = S.H * 0.55;
    // waterline stripe
    const stripe = new THREE.Mesh(hullGeo(S.L * 1.005, S.W * 1.01, 0.5, 0), mat(enemy ? PAL.rust : 0x7A3328));
    stripe.position.y = -0.2; g.add(stripe);
    g.userData.turrets = [];
    const turret = (z, big = 1) => {
      const t = new THREE.Group();
      t.position.set(0, deckY, z);
      t.add(cyl(2.2 * big, 1.6 * big, mat(darkC), 0, 0.8 * big, 0, 'y', GEO.cyl6));
      const bg = new THREE.Group(); bg.position.set(0, 1.0 * big, -1.2 * big);
      const n = big > 1.2 ? 3 : 2;
      for (let i = 0; i < n; i++) bg.add(cyl(0.22 * big, 6 * big, mat(PAL.steel), (i - (n - 1) / 2) * 0.7 * big, 0, -3 * big, 'z'));
      t.add(bg); t.userData.barrels = bg;
      g.add(t); g.userData.turrets.push(t);
      return t;
    };
    if (type === 'carrier') {
      g.add(box(S.W * 1.15, 1, S.L * 0.98, mat(PAL.deck), 0, deckY + 0.5, 0));
      g.add(box(0.4, 0.05, S.L * 0.9, glow(0xE8E2CC), 0, deckY + 1.03, 0));
      const isl = box(5, 12, 22, mat(hullC), S.W * 0.42, deckY + 7, 10);
      g.add(isl);
      g.add(box(2, 6, 3, mat(darkC), S.W * 0.42, deckY + 15, 6));
      g.userData.deckY = deckY + 1;
      // helipad marks
      for (const z of [-50, 40]) {
        const pad = new THREE.Mesh(new THREE.RingGeometry(5, 6, 24), glow(0xF2C14E));
        pad.rotation.x = -Math.PI / 2; pad.position.set(-2, deckY + 1.04, z); g.add(pad);
      }
    } else if (type === 'transport') {
      g.add(box(S.W * 0.85, 3, S.L * 0.5, mat(PAL.deckDark), 0, deckY + 1.5, -6));
      g.add(box(S.W * 0.7, 9, 12, mat(hullC), 0, deckY + 4.5, S.L * 0.3));
      g.add(cyl(1.6, 6, mat(darkC), 0, deckY + 11, S.L * 0.3));
    } else if (type === 'patrol') {
      g.add(box(S.W * 0.6, 2.4, 6, mat(hullC), 0, deckY + 1.2, 2));
      g.add(box(S.W * 0.4, 1, 3, mat(0x22282C), 0, deckY + 2.6, 1.8));
      const t = new THREE.Group(); t.position.set(0, deckY + 0.6, -6);
      t.add(cyl(0.7, 0.8, mat(darkC)));
      const bg = new THREE.Group(); bg.position.y = 0.5; bg.add(cyl(0.12, 3, mat(PAL.steel), 0, 0, -1.5, 'z'));
      t.add(bg); t.userData.barrels = bg;
      g.add(t); g.userData.turrets.push(t);
    } else {
      g.add(box(S.W * 0.9, 0.4, S.L * 0.9, mat(PAL.deck), 0, deckY + 0.1, 0));
      const sup = box(S.W * 0.55, S.H * 1.2, S.L * 0.18, mat(hullC), 0, deckY + S.H * 0.6, -S.L * 0.05);
      g.add(sup);
      g.add(box(S.W * 0.38, S.H * 0.9, S.L * 0.08, mat(hullC), 0, deckY + S.H * 1.6, -S.L * 0.07));
      g.add(box(S.W * 0.4, 0.6, S.L * 0.04, mat(0x1E2428), 0, deckY + S.H * 1.75, -S.L * 0.11));
      g.add(cyl(S.W * 0.13, S.H * 1.1, mat(darkC), 0, deckY + S.H * 1.3, S.L * 0.1));
      g.add(cyl(0.2, S.H * 2.2, mat(PAL.steel), 0, deckY + S.H * 2.4, -S.L * 0.06));
      const big = type === 'battleship' ? 1.6 : type === 'cruiser' ? 1.2 : 0.8;
      turret(-S.L * 0.3, big);
      if (type !== 'destroyer') turret(-S.L * 0.18, big).position.y += 1.2 * big;
      const aft = turret(S.L * 0.28, big); aft.rotation.y = Math.PI;
    }
    g.userData.L = S.L; g.userData.W = S.W; g.userData.H = S.H;
    return g;
  },

  boat(color = PAL.olive) { // player fast attack craft
    const g = new THREE.Group();
    const hull = new THREE.Mesh(hullGeo(16, 4.6, 2.2, 0.35), mat(0x4E5A62)); hull.castShadow = true;
    g.add(hull);
    g.add(box(3.6, 0.2, 13, mat(PAL.deck), 0, 1.35, 0.5));
    g.add(box(2.8, 1.6, 3.6, mat(0x5E6B77), 0, 2.2, 2.2));
    g.add(box(2.6, 0.8, 0.2, mat(0x1E2830, { roughness: 0.2, metalness: 0.6 }), 0, 2.5, 0.35));
    g.add(cyl(0.08, 2.5, mat(PAL.steel), 0, 4.2, 3));
    const t = new THREE.Group(); t.position.set(0, 1.9, -3.6);
    t.add(cyl(0.6, 0.6, mat(PAL.navyDark)));
    t.add(cyl(0.1, 2.4, mat(PAL.steel), -0.25, 0.3, -1.2, 'z'));
    t.add(cyl(0.1, 2.4, mat(PAL.steel), 0.25, 0.3, -1.2, 'z'));
    g.add(t); g.userData.gun = t;
    g.add(box(4.7, 0.3, 0.3, mat(color), 0, 1.0, -2));
    return g;
  },

  jet(enemy = true) {
    const g = new THREE.Group();
    const body = enemy ? 0x5A6250 : 0x6B7782, accent = enemy ? PAL.signal : PAL.amber;
    g.add(cyl(0.8, 11, mat(body), 0, 0, 0, 'z', GEO.cyl6));
    const nose = new THREE.Mesh(GEO.cone, mat(body)); nose.scale.set(0.8, 3, 0.8); nose.rotation.x = -Math.PI / 2; nose.position.z = -7; g.add(nose);
    g.add(box(1, 0.6, 2.6, mat(0x1C2A30, { roughness: 0.15, metalness: 0.7 }), 0, 0.7, -3));
    const wing = box(12, 0.25, 3.2, mat(body), 0, -0.1, 0.8); g.add(wing);
    g.add(box(0.8, 0.27, 1.2, mat(accent), 5.6, -0.1, 0.8));
    g.add(box(0.8, 0.27, 1.2, mat(accent), -5.6, -0.1, 0.8));
    g.add(box(4.8, 0.2, 1.6, mat(body), 0, 0, 5));
    g.add(box(0.2, 2.4, 1.8, mat(body), 0, 1.3, 4.8));
    const exh = ball(0.55, glow(0xFF9A40), 0, 0, 5.6, GEO.ball); g.add(exh);
    return g;
  },

  bomber() {
    const g = new THREE.Group();
    const c = 0x6A6652;
    g.add(cyl(1.3, 16, mat(c), 0, 0, 0, 'z', GEO.cyl6));
    const nose = new THREE.Mesh(GEO.sphere, mat(0x22303A, { roughness: 0.2, metalness: 0.5 })); nose.scale.set(1.3, 1.3, 2); nose.position.z = -8; g.add(nose);
    g.add(box(24, 0.4, 3.6, mat(c), 0, 0.3, -1));
    for (const x of [-5, 5, -9, 9]) {
      g.add(cyl(0.7, 3, mat(PAL.enemyDark), x, 0, -2.4, 'z'));
      const prop = box(3.2, 0.1, 0.2, mat(0x111111), x, 0, -4); prop.userData.spin = true; g.add(prop);
    }
    g.add(box(8, 0.3, 2, mat(c), 0, 0.6, 7.5));
    g.add(box(0.3, 3.2, 2.4, mat(c), 0, 2, 7.6));
    g.add(box(1.5, 0.3, 1.5, mat(PAL.signal), 10.5, 0.3, -1));
    g.add(box(1.5, 0.3, 1.5, mat(PAL.signal), -10.5, 0.3, -1));
    return g;
  },

  heli(player = true) {
    const g = new THREE.Group();
    const c = player ? 0x55613A : 0x4B4A44;
    const body = ball(1, mat(c), 0, 0, 0, GEO.sphere); body.scale.set(1.8, 1.7, 3.4); g.add(body);
    const glass = ball(1, mat(0x1C2A30, { roughness: 0.1, metalness: 0.7 }), 0, 0.3, -2.4, GEO.sphere); glass.scale.set(1.3, 1.1, 1.3); g.add(glass);
    g.add(cyl(0.45, 7, mat(c), 0, 0.4, 5.5, 'z'));
    g.add(box(0.2, 2.2, 1.4, mat(c), 0, 1.4, 8.8));
    const tr = new THREE.Group(); tr.position.set(0.35, 1.4, 8.9);
    tr.add(box(0.08, 2.4, 0.3, mat(0x1A1A1A))); g.add(tr); g.userData.tailRotor = tr;
    g.add(cyl(0.3, 1, mat(PAL.steel), 0, 1.9, 0));
    const rotor = new THREE.Group(); rotor.position.set(0, 2.4, 0);
    rotor.add(box(15, 0.08, 0.5, mat(0x1A1A1A)));
    rotor.add(box(0.5, 0.08, 15, mat(0x1A1A1A)));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(7.5, 24), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
    disc.rotation.x = -Math.PI / 2; rotor.add(disc);
    g.add(rotor); g.userData.rotor = rotor;
    for (const x of [-1.4, 1.4]) {
      g.add(box(0.2, 0.2, 5.5, mat(PAL.steel), x, -2.1, -0.3));
      g.add(box(0.12, 0.8, 0.12, mat(PAL.steel), x, -1.7, -1.5));
      g.add(box(0.12, 0.8, 0.12, mat(PAL.steel), x, -1.7, 1));
    }
    for (const x of [-2, 2]) g.add(cyl(0.3, 2.2, mat(0x3A3E30), x, -0.5, -0.4, 'z'));
    if (player) g.add(box(0.3, 0.6, 1.5, mat(PAL.amber), 0, 1.25, 8.2));
    return g;
  },

  tank(player = true) {
    const g = new THREE.Group();
    const c = player ? 0x6E7445 : 0x5A564C, d = player ? 0x4A4F2E : 0x3E3B35;
    g.add(box(3.4, 1.1, 6.4, mat(c), 0, 1.25, 0));
    { const gl = box(3.0, 0.6, 1.2, mat(c), 0, 1.55, -3.0); gl.rotation.x = 0.4; g.add(gl); }
    for (const x of [-1.85, 1.85]) {
      g.add(box(0.9, 1.2, 6.8, mat(0x26261F), x, 0.65, 0));
      for (let z = -2.6; z <= 2.6; z += 1.3) g.add(cyl(0.45, 0.95, mat(0x3A3A32), x, 0.55, z, 'x'));
    }
    const tur = new THREE.Group(); tur.position.set(0, 1.85, 0.3);
    const tb = box(2.6, 1.0, 3.2, mat(d), 0, 0.5, 0.2); tur.add(tb);
    tur.add(cyl(0.5, 0.35, mat(d), 0.7, 1.15, 0.6));
    const gunP = new THREE.Group(); gunP.position.set(0, 0.55, -1.3);
    gunP.add(cyl(0.17, 4.8, mat(PAL.steel), 0, 0, -2.4, 'z'));
    gunP.add(cyl(0.26, 0.8, mat(PAL.steel), 0, 0, -4.7, 'z'));
    tur.add(gunP);
    if (player) tur.add(box(0.5, 0.06, 0.5, mat(PAL.amber), 0, 1.02, 0.9));
    g.add(tur);
    g.userData.turret = tur; g.userData.gun = gunP;
    return g;
  },

  bunker() {
    const g = new THREE.Group();
    const base = box(10, 4.2, 9, mat(PAL.concrete), 0, 2.1, 0); g.add(base);
    const roof = box(11.5, 1.2, 10.5, mat(PAL.concreteDark), 0, 4.6, 0); g.add(roof);
    g.add(box(6, 0.9, 0.6, mat(0x15171A), 0, 3, -4.55));
    const gun = new THREE.Group(); gun.position.set(0, 3, -3.8);
    gun.add(cyl(0.22, 3.2, mat(PAL.steel), 0, 0, -1.6, 'z'));
    g.add(gun); g.userData.gun = gun;
    // sandbags
    for (let i = -2; i <= 2; i++) g.add(box(1.8, 0.7, 1.1, mat(0xA8996E), i * 2, 0.35, -6));
    return g;
  },

  atGun() {
    const g = new THREE.Group();
    const piv = new THREE.Group(); piv.position.y = 1.1;
    piv.add(box(2.6, 1.6, 0.15, mat(0x5A5D46), 0, 0.4, -0.6));
    piv.add(cyl(0.12, 4, mat(PAL.steel), 0, 0.3, -2.4, 'z'));
    piv.add(box(0.5, 0.5, 2, mat(0x4A4D38), 0, 0, 0.4));
    g.add(piv);
    for (const x of [-1.1, 1.1]) g.add(cyl(0.55, 0.25, mat(0x222222), x, 0.55, 0, 'x'));
    for (const a of [-0.4, 0.4]) { const t = box(0.2, 0.2, 3, mat(0x4A4D38), Math.sin(a) * 1.2, 0.4, 1.8); t.rotation.y = a; g.add(t); }
    g.userData.gun = piv;
    return g;
  },

  aaSite() {
    const g = new THREE.Group();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const b = box(1.9, 0.9, 1.1, mat(0xA8996E), Math.cos(a) * 3.2, 0.45, Math.sin(a) * 3.2);
      b.rotation.y = -a; g.add(b);
    }
    const tur = new THREE.Group(); tur.position.y = 1.2;
    tur.add(cyl(0.9, 0.8, mat(0x4E5040)));
    const gun = new THREE.Group(); gun.position.y = 0.6;
    gun.add(cyl(0.1, 3.4, mat(PAL.steel), -0.3, 0, -1.7, 'z'));
    gun.add(cyl(0.1, 3.4, mat(PAL.steel), 0.3, 0, -1.7, 'z'));
    tur.add(gun); g.add(tur);
    g.userData.turret = tur; g.userData.gun = gun;
    return g;
  },

  soldier(color = 0x6B6A4A, helmet = 0x4B4E33) {
    const g = new THREE.Group();
    const b = new THREE.Mesh(GEO.cyl6, mat(color)); b.scale.set(0.32, 1.0, 0.32); b.position.y = 0.9; b.castShadow = true; g.add(b);
    g.add(ball(0.25, mat(0xC9A27E), 0, 1.6, 0));
    { const hm = ball(0.29, mat(helmet), 0, 1.72, 0); hm.scale.y = 0.18; g.add(hm); }
    const l1 = box(0.16, 0.7, 0.16, mat(0x3A3A2E), -0.13, 0.35, 0), l2 = box(0.16, 0.7, 0.16, mat(0x3A3A2E), 0.13, 0.35, 0);
    g.add(l1, l2); g.userData.legs = [l1, l2];
    return g;
  },

  mine() {
    const g = new THREE.Group();
    g.add(ball(1.2, mat(0x3A2E26, { metalness: 0.4, roughness: 0.6 }), 0, 0, 0, GEO.ball));
    for (let i = 0; i < 8; i++) {
      const s = cyl(0.08, 0.7, mat(0x6A5A48));
      const v = new THREE.Vector3(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize();
      s.position.copy(v).multiplyScalar(1.3);
      s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
      g.add(s);
    }
    g.add(ball(0.18, glow(0xFF4020), 0, 1.25, 0, GEO.ball));
    return g;
  },

  landMine() {
    const g = new THREE.Group();
    const m = cyl(0.7, 0.25, mat(0x5B5240)); m.position.y = 0.05; g.add(m);
    g.add(ball(0.1, glow(0xFF5030), 0, 0.2, 0, GEO.ball));
    return g;
  },

  hedgehog() {
    const g = new THREE.Group();
    const m = mat(0x3C3832, { metalness: 0.5, roughness: 0.6 });
    const a = box(0.35, 0.35, 3.6, m, 0, 1.1, 0); a.rotation.x = 0.6; g.add(a);
    const b = box(0.35, 0.35, 3.6, m, 0, 1.1, 0); b.rotation.x = -0.6; b.rotation.y = Math.PI / 2; g.add(b);
    const c = box(3.6, 0.35, 0.35, m, 0, 1.1, 0); c.rotation.z = 0.6; c.rotation.y = 0.8; g.add(c);
    return g;
  },

  landingCraft() {
    const g = new THREE.Group();
    g.add(box(7, 2.6, 13, mat(PAL.navyDark), 0, 0.6, 0));
    g.add(box(6, 0.3, 11.5, mat(PAL.deckDark), 0, 0.2, 0));
    g.add(box(2.4, 2, 2, mat(PAL.navy), 0, 2.6, 5.5));
    const ramp = new THREE.Group(); ramp.position.set(0, -0.6, -6.5);
    ramp.add(box(6.6, 3, 0.3, mat(PAL.navy), 0, 1.5, 0));
    g.add(ramp); g.userData.ramp = ramp;
    return g;
  },

  palm(h = 8) {
    const g = new THREE.Group();
    let x = 0, y = 0, lean = rand(-0.25, 0.25);
    for (let i = 0; i < 5; i++) {
      const s = cyl(0.32 - i * 0.03, h / 5 + 0.2, mat(PAL.trunk), x, y + h / 10, 0);
      s.rotation.z = -lean * (i + 1) * 0.3; g.add(s);
      x += Math.sin(lean * (i + 1) * 0.3) * h / 5; y += h / 5;
    }
    for (let i = 0; i < 6; i++) {
      const lf = new THREE.Mesh(GEO.cone, mat(PAL.palm));
      lf.scale.set(0.9, 4, 0.25);
      lf.position.set(x, y, 0);
      lf.rotation.set(Math.PI / 2 - 0.5, (i / 6) * Math.PI * 2, 0, 'YXZ');
      lf.translateY(2); lf.castShadow = true;
      g.add(lf);
    }
    return g;
  },

  rock(s = 3, color = PAL.rock) {
    const r = new THREE.Mesh(GEO.rock, mat(color));
    r.scale.set(s * rand(0.8, 1.4), s * rand(0.5, 1), s * rand(0.8, 1.3));
    r.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
    r.castShadow = true; r.receiveShadow = true;
    return r;
  },

  crate() {
    const g = new THREE.Group();
    g.add(box(2, 2, 2, mat(0x6F6A3E), 0, 1, 0));
    g.add(box(2.05, 0.5, 0.6, glow(0xEDE6D2), 0, 1, 0));
    g.add(box(0.6, 0.5, 2.05, glow(0xEDE6D2), 0, 1, 0));
    g.add(box(0.6, 2.05, 0.5, glow(0xE4572E), 0, 1, 0));
    return g;
  },

  hut(c = 0x7E6C50) {
    const g = new THREE.Group();
    g.add(box(7, 3.2, 5, mat(c), 0, 1.6, 0));
    const roof = new THREE.Mesh(GEO.cone, mat(0x5B4A33)); roof.scale.set(5.6, 2.2, 4.4); roof.rotation.y = Math.PI / 4; roof.position.y = 4.3; roof.castShadow = true;
    g.add(roof);
    g.add(box(1.2, 2, 0.1, mat(0x2A231B), 0, 1, -2.55));
    return g;
  },

  tower() {
    const g = new THREE.Group();
    for (const [x, z] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) g.add(box(0.25, 9, 0.25, mat(PAL.trunk), x, 4.5, z));
    g.add(box(3.6, 0.3, 3.6, mat(0x5B4A33), 0, 9, 0));
    g.add(box(3.6, 1.2, 0.15, mat(0x6B5A43), 0, 9.7, -1.75));
    g.add(box(3.6, 1.2, 0.15, mat(0x6B5A43), 0, 9.7, 1.75));
    const roof = new THREE.Mesh(GEO.cone, mat(0x4A3B28)); roof.scale.set(3, 1.6, 3); roof.rotation.y = Math.PI / 4; roof.position.y = 11.6; g.add(roof);
    g.add(cyl(0.25, 0.6, glow(0xFFE9A0), 0, 10.5, -1.9, 'z'));
    return g;
  },

  fortGate() {
    const g = new THREE.Group();
    g.add(box(60, 18, 10, mat(PAL.concrete), 0, 9, 0));
    g.add(box(16, 12, 3, mat(0x3C3E36, { metalness: 0.5 }), 0, 6, -5.2));
    for (const x of [-30, 30]) g.add(box(12, 24, 14, mat(PAL.concreteDark), x, 12, 0));
    for (let x = -26; x <= 26; x += 4) g.add(box(2, 2, 10, mat(PAL.concreteDark), x, 19, 0));
    g.add(box(10, 1.2, 0.3, glow(0xFF6A3A), 0, 13.5, -5.3));
    return g;
  },

  flag(color = PAL.signal) {
    const g = new THREE.Group();
    g.add(cyl(0.1, 8, mat(0xCCCCCC), 0, 4, 0));
    const f = box(2.6, 1.6, 0.05, mat(color), 1.3, 7, 0); g.add(f);
    g.userData.cloth = f;
    return g;
  },

  torpedo() {
    const g = new THREE.Group();
    g.add(cyl(0.35, 5, mat(0x2B2F2A), 0, 0, 0, 'z'));
    return g;
  },

  dropship() { // enemy assault boat for intro scenes
    const g = new THREE.Group();
    g.add(box(5, 2, 10, mat(PAL.enemy), 0, 0.5, 0));
    return g;
  }
};

export { GEO, box, cyl, ball };

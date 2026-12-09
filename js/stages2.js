/* ============================================================
   LANDFALL — campaign part two: five more stages and the
   full ten-stage running order
   ============================================================ */
import * as THREE from 'three';
import { rand, clamp, lerp, damp, dampAngle, angDiff, smooth, fbm, pick, segSphere, V3, Input, Sfx } from './core.js';
import { Models, makeTerrain, Ocean, PAL, mat, glow, box, cyl, ball, GEO } from './world.js';
import { Stage, fwd, rightOf, yawTo, ballistic, StraitRun, SkyShield, Broadside, Landfall, Extraction } from './stages.js';

const moveToward = (a, b, step) => a < b ? Math.min(b, a + step) : Math.max(b, a - step);
const firstPersonGun = () => {
  const vm = new THREE.Group();
  vm.add(box(0.9, 0.55, 2.2, mat(0x3E463A), 0, -0.1, 0.3));
  vm.add(cyl(0.13, 3.2, mat(0x262A2E), 0, 0.05, -2.2, 'z'));
  vm.add(cyl(0.22, 1.4, mat(0x30363C), 0, 0.05, -1.2, 'z'));
  vm.add(box(1.4, 1.0, 0.1, mat(0x55613A), 0, 0.15, 0.9));
  vm.add(box(0.12, 0.5, 0.12, mat(0x1E2226), 0, -0.55, 0.6));
  vm.traverse(o => { o.castShadow = false; });
  vm.scale.setScalar(0.55);
  vm.position.set(0.35, -0.75, -1.5);
  return vm;
};

/* ============================================================
   STAGE 3 — DEEP WATER
   Destroyer against a submarine pack: sonar contacts, depth
   charges set by depth, and torpedo spreads to dodge.
   ============================================================ */
function subModel() {
  const g = new THREE.Group();
  const m = mat(0x2C3335), d = mat(0x20262A);
  g.add(cyl(2.4, 40, m, 0, 0, 0, 'z'));
  const nose = ball(1, m, 0, 0, -20, GEO.ball); nose.scale.set(2.4, 2.4, 5); g.add(nose);
  const tail = new THREE.Mesh(GEO.cone, m); tail.scale.set(2.4, 9, 2.4); tail.rotation.x = Math.PI / 2; tail.position.z = 24.4; g.add(tail);
  g.add(box(1.8, 5, 8, d, 0, 4.2, -5));
  g.add(box(7, 0.3, 1.6, d, 0, 4.6, -6));
  g.add(box(9, 0.3, 2, d, 0, 0, 23));
  g.add(box(0.3, 7, 2, d, 0, 0, 24));
  const scope = new THREE.Group();
  scope.add(cyl(0.16, 5.2, mat(PAL.steel), 0, 2.6, 0));
  scope.add(box(0.35, 0.35, 0.8, mat(PAL.steel), 0, 5.2, -0.2));
  scope.position.set(0, 6.6, -6); g.add(scope);
  g.userData.scope = scope;
  return g;
}
const TELE = ['ASTERN', 'STOP', 'SLOW', 'HALF', 'FULL', 'FLANK'];
const TELE_V = [-4, 0, 6, 11, 16, 20];
const DEPTHS = [15, 30, 45, 60];

export class DeepWater extends Stage {
  static meta = {
    code: 'DEEP WATER', name: 'Submarine Hunt',
    brief: 'A submarine pack is stalking the convoy lanes. Take the destroyer out and hunt them. Sonar pings show each contact and its depth. Once sonar has a contact, right click (or T) fires a homing torpedo at the contact nearest your aim: it locks on and runs the sub down by itself. Depth charges still work too: set them to the contact depth (Q / E), then run over it and roll them off the stern, or throw them to the sides with the K-guns. When a sub comes up to periscope depth to fire, its torpedo wakes give it away: turn into them or away. The deck gun can hit a raised periscope.',
    controls: [['W / S', 'Engine telegraph'], ['A / D', 'Rudder'], ['Q / E', 'Charge depth'], ['Right click / T', 'Homing torpedo at a contact'], ['Space', 'Roll stern charges'], ['F', 'K-guns, both sides'], ['Mouse + Click', 'Deck gun']],
    health: 'HULL', atmos: {
      top: 0x3E5F7A, horizon: 0xB9C6CC, water: 0x285F72, sunDir: V3(-0.5, 0.5, 0.55), sunCol: 0xF2E6CF, sunI: 2.1,
      fogNear: 260, fogFar: 1800, waves: 1.5, hemiI: 0.9
    }
  };
  build() {
    this.ship = this.add(Models.ship('destroyer'));
    this.pos = V3(0, 0, 0); this.yaw = 0; this.speed = 8; this.tele = 3; this.depthI = 1;
    this.subs = []; this.charges = []; this.torps = []; this.fish = []; this.fishCD = 0; this.lock = null;
    this.need = Math.round(4 * this.D.count + 0.3); this.spawned = 0; this.sunk = 0;
    this.spawnT = 3; this.pingT = 2; this.rackCD = 0; this.kCD = 0; this.gunCD = 0; this.firstContact = false;
    this.decor = [];
    for (const [x, z, t, y] of [[-340, -260, 'transport', 0.4], [320, 180, 'transport', -0.3], [-280, 330, 'destroyer', 0.2], [420, -380, 'cruiser', 1.2]]) {
      const o = this.add(Models.ship(t)); o.position.set(x, 0, z); o.rotation.y = y; this.decor.push(o);
    }
    this.playerR = 6;
    this.focus.copy(this.pos); this.previewR = 120; this.previewH = 40;
  }
  spawnSub() {
    const a = rand(0, Math.PI * 2), d = rand(460, 600);
    const c = V3(this.pos.x + Math.sin(a) * d, -rand(28, 50), this.pos.z + Math.cos(a) * d);
    const obj = this.add(subModel());
    const e = {
      obj, c, hp: 3, r: 10, alive: true, hittable: false, pts: 1500,
      heading: yawTo(this.pos.x - c.x, this.pos.z - c.z), speed: rand(4, 6.5), tgtDepth: c.y,
      fireT: rand(7, 12) / this.D.aggr, state: 'stalk', side: Math.random() < 0.5 ? -1 : 1, seen: 0, known: null
    };
    obj.position.copy(c);
    this.subs.push(e); this.spawned++;
  }
  fireTorps(e) {
    const P = this.pos;
    const d = e.c.distanceTo(P);
    const lead = P.clone().addScaledVector(fwd(this.yaw), this.speed * d / 22);
    const base = yawTo(lead.x - e.c.x, lead.z - e.c.z);
    const n = this.D.aggr > 1.15 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const o = this.add(Models.torpedo());
      const p = e.c.clone().addScaledVector(fwd(e.heading), -4); p.y = -1.3;
      this.torps.push({ obj: o, pos: p, yaw: base + (i - (n - 1) / 2) * 0.08, life: 32 });
    }
    e.known = e.c.clone(); e.seen = 5;
    this.g.toast('TORPEDOES IN THE WATER'); Sfx.alarm();
  }
  dropCharge(pos, vel, inWater) {
    const o = this.add(cyl(0.55, 1.2, mat(0x2B2F2A)));
    o.position.copy(pos);
    this.charges.push({ obj: o, pos: pos.clone(), vel, inWater, depth: DEPTHS[this.depthI] });
  }
  detonate(c) {
    const S = V3(c.pos.x, 0, c.pos.z);
    const fx = this.fx;
    fx.splash(S, 3.2);
    for (let i = 0; i < 10; i++) fx.spawn({ pos: S.clone().add(V3(rand(-4, 4), 0, rand(-4, 4))), vel: V3(rand(-2, 2), rand(14, 30), rand(-2, 2)), life: rand(1.4, 2.4), s0: 4, s1: 9, c0: 0xF6FAFB, c1: 0xBCCCD2, a: 0.8, g: 18 });
    Sfx.bigBoom(Sfx.att(S.distanceTo(this.W.camera.position), 160));
    this.W.shakeFrom(S, 1.4);
    for (const e of this.subs) {
      if (!e.alive) continue;
      const d = c.pos.distanceTo(e.c);
      if (d < 14) this.hurtSub(e, 3, S);
      else if (d < 28) this.hurtSub(e, 1, S);
    }
    const own = Math.hypot(S.x - this.pos.x, S.z - this.pos.z);
    if (own < 16 && c.depth <= 15) { this.damage(10, S); this.g.toast('TOO SHALLOW — CHARGE UNDER OUR OWN STERN'); }
  }
  hurtSub(e, n, at) {
    e.hp -= n;
    if (e.hp <= 0) {
      e.alive = false; this.sunk++;
      e.obj.visible = false;
      const S = V3(e.c.x, 0.4, e.c.z);
      this.fx.explosion(S, 1.6, { noDebris: true });
      this.fx.smokeAt(S, 10, 2.2);
      for (let i = 0; i < 8; i++) this.fx.spawn({ pos: S.clone().add(V3(rand(-8, 8), 0, rand(-8, 8))), life: 6, s0: 6, s1: 16, c0: 0x2A2C26, c1: 0x1B1D19, a: 0.55 });
      this.score(e.pts, S);
      this.g.banner('SUBMARINE DESTROYED', `${this.sunk} of ${this.need}`);
      if (this.sunk >= this.need) { this.score(Math.round(this.health) * 40, S); this.win(); }
    } else {
      e.known = e.c.clone(); e.seen = 8;
      e.state = 'evade'; e.tgtDepth = -rand(40, 60); e.evadeT = rand(8, 12); e.side *= -1;
      this.score(200, at);
      this.g.toast('HIT — SUB DAMAGED AND LEAKING');
      Sfx.hit();
    }
  }
  update(dt) {
    this.t += dt;
    const W = this.W, fx = this.fx, cam = W.camera, on = !this.over;
    // telegraph + rudder
    if (on && (Input.hit('KeyW') || Input.hit('ArrowUp'))) { this.tele = Math.min(5, this.tele + 1); Sfx.beep(900); }
    if (on && (Input.hit('KeyS') || Input.hit('ArrowDown'))) { this.tele = Math.max(0, this.tele - 1); Sfx.beep(700); }
    if (on && Input.hit('KeyE')) { this.depthI = Math.min(DEPTHS.length - 1, this.depthI + 1); Sfx.click(); }
    if (on && Input.hit('KeyQ')) { this.depthI = Math.max(0, this.depthI - 1); Sfx.click(); }
    const vT = this.failed ? 0 : TELE_V[this.tele];
    this.speed = damp(this.speed, vT, 0.35, dt);
    const turn = on ? (Input.left ? 1 : 0) - (Input.right ? 1 : 0) : 0;
    this.yaw += turn * 0.3 * clamp(Math.abs(this.speed) / 12, 0.25, 1.25) * Math.sign(this.speed || 1) * dt;
    const F = fwd(this.yaw), R = rightOf(this.yaw);
    this.pos.addScaledVector(F, this.speed * dt);
    const rr = Math.hypot(this.pos.x, this.pos.z);
    if (rr > 1100) this.pos.multiplyScalar(1100 / rr);
    this.ship.position.set(this.pos.x, Ocean.height(this.pos.x, this.pos.z) * 0.5, this.pos.z);
    this.ship.rotation.set(Math.sin(this.t * 0.7) * 0.012, this.yaw, -turn * 0.04 * Math.abs(this.speed) / 20 + Math.sin(this.t * 0.9) * 0.02, 'YXZ');
    this.playerC.set(this.pos.x, 4, this.pos.z);
    this.focus.copy(this.pos);
    if (Math.abs(this.speed) > 2) {
      if (Math.random() < 0.7) fx.wake(this.pos.clone().addScaledVector(F, -30).setY(0.4), 1.4 + this.speed * 0.06);
      if (Math.random() < 0.5) fx.wake(this.pos.clone().addScaledVector(F, 28).addScaledVector(R, rand(-4, 4)).setY(0.6), 1.2);
    }
    Sfx.setEngine(30 + Math.abs(this.speed) * 2.2, 0.06, 160 + Math.abs(this.speed) * 10);
    for (const o of this.decor) o.position.y = Ocean.height(o.position.x, o.position.z) * 0.5;

    // deck gun aim
    this.aim = Input.mouse.inside ? W.pick(Input.mouse.x, Input.mouse.y, 900) : null;
    const tur = this.ship.userData.turrets[0];
    if (this.aim) {
      const tw = tur.getWorldPosition(V3());
      tur.rotation.y = angDiff(this.yaw, yawTo(this.aim.x - tw.x, this.aim.z - tw.z));
    }
    this.gunCD -= dt; this.rackCD -= dt; this.kCD -= dt;
    if (on && Input.mouse.down && this.aim && this.gunCD <= 0) {
      this.gunCD = 1.4;
      const muzzle = V3(0, 0, -5).applyMatrix4(tur.userData.barrels.matrixWorld);
      const tgt = this.aim.clone();
      const d = Math.hypot(tgt.x - muzzle.x, tgt.z - muzzle.z);
      if (d > 650) tgt.sub(muzzle).multiplyScalar(650 / d).add(muzzle);
      const b = ballistic(muzzle, tgt, 20, 200);
      W.shots.spawn({ pos: muzzle, vel: b.vel, g: 20, life: 8, team: 'p', kind: 'shell', size: 0.4, color: 0xFFD070, dmg: 1, trail: true });
      fx.muzzle(muzzle, 3); Sfx.cannon(); W.shake += 0.3;
    }
    // depth charges
    if (on && Input.down('Space') && this.rackCD <= 0) {
      this.rackCD = 0.9;
      const p = this.pos.clone().addScaledVector(F, -31).addScaledVector(R, rand(-1.5, 1.5)); p.y = 0.5;
      this.dropCharge(p, V3(F.x * this.speed * 0.2, -8, F.z * this.speed * 0.2), true);
      fx.splash(p, 0.4); Sfx.splash(0.6);
    }
    // homing torpedo: locks on the known contact nearest the aim point
    this.fishCD -= dt;
    this.lock = null;
    let bestD = 1e9;
    for (const e of this.subs) {
      if (!e.alive || !e.known) continue;
      const ref = this.aim || this.pos;
      const d = Math.hypot(e.known.x - ref.x, e.known.z - ref.z);
      if (e.c.distanceTo(this.pos) < 750 && d < bestD) { bestD = d; this.lock = e; }
    }
    if (on && (Input.mouse.right || Input.down('KeyT')) && this.fishCD <= 0) {
      if (this.lock) {
        this.fishCD = 4.5;
        const side = Math.sign(R.dot(V3(this.lock.c.x - this.pos.x, 0, this.lock.c.z - this.pos.z))) || 1;
        const p = this.pos.clone().addScaledVector(F, -4).addScaledVector(R, side * 5); p.y = 0.5;
        const o = this.add(Models.torpedo());
        this.fish.push({ obj: o, pos: p, yaw: this.yaw + side * 0.9, tgt: this.lock, life: 30, armT: 0.8 });
        fx.splash(p, 0.8); Sfx.splash(0.7); Sfx.tone(520, 0.3, 'square', 0.04, -200);
        this.g.toast('TORPEDO AWAY — HOMING');
      } else if (Input.mouse.right || Input.hit('KeyT')) {
        this.fishCD = 0.8;
        this.g.toast('NO CONTACT — WAIT FOR A SONAR PING');
      }
    }
    for (let i = this.fish.length - 1; i >= 0; i--) {
      const t = this.fish[i], tg = t.tgt;
      t.life -= dt; t.armT -= dt;
      if (tg && tg.alive) {
        const want = yawTo(tg.c.x - t.pos.x, tg.c.z - t.pos.z);
        t.yaw = dampAngle(t.yaw, want, t.armT > 0 ? 0.4 : 1.6, dt);
        t.pos.y = moveToward(t.pos.y, Math.max(tg.c.y, -60), 9 * dt);
      }
      t.pos.addScaledVector(fwd(t.yaw), 28 * dt);
      t.obj.position.copy(t.pos); t.obj.rotation.set(0, t.yaw, 0);
      if (t.pos.y > -14 && Math.random() < 0.7) fx.wake(t.pos.clone().setY(0.3), 0.6);
      if (tg && tg.alive && t.armT <= 0 && t.pos.distanceTo(tg.c) < 10) {
        const S = V3(t.pos.x, 0, t.pos.z);
        fx.splash(S, 3); this.W.shakeFrom(S, 1.2); Sfx.bigBoom(Sfx.att(S.distanceTo(cam.position), 160));
        this.hurtSub(tg, 2, S);
        W.root.remove(t.obj); this.fish.splice(i, 1); continue;
      }
      if (t.life <= 0 || !tg || !tg.alive) { W.root.remove(t.obj); this.fish.splice(i, 1); }
    }
    if (on && Input.down('KeyF') && this.kCD <= 0) {
      this.kCD = 4;
      for (const s of [-1, 1]) {
        const p = this.pos.clone().addScaledVector(F, -12).addScaledVector(R, s * 4); p.y = 4;
        this.dropCharge(p, R.clone().multiplyScalar(s * 22).add(V3(0, 14, 0)).addScaledVector(F, this.speed), false);
      }
      Sfx.flak(); fx.muzzle(this.pos.clone().addScaledVector(F, -12).setY(4), 2);
    }
    for (let i = this.charges.length - 1; i >= 0; i--) {
      const c = this.charges[i];
      if (!c.inWater) {
        c.vel.y -= 20 * dt; c.pos.addScaledVector(c.vel, dt);
        if (c.pos.y <= Ocean.height(c.pos.x, c.pos.z)) { c.inWater = true; c.vel.set(c.vel.x * 0.1, -8, c.vel.z * 0.1); fx.splash(c.pos, 0.5); Sfx.splash(0.4); }
      } else {
        c.pos.addScaledVector(c.vel, dt);
        if (c.pos.y <= -c.depth) { this.detonate(c); W.root.remove(c.obj); this.charges.splice(i, 1); continue; }
      }
      c.obj.position.copy(c.pos); c.obj.rotation.x += dt * 3;
    }

    // sonar
    this.pingT -= dt;
    if (this.pingT <= 0 && on) {
      this.pingT = 4;
      Sfx.tone(1180, 0.9, 'sine', 0.05); Sfx.tone(1180, 0.6, 'sine', 0.02, 0, 0.35);
      let got = false;
      for (const e of this.subs) if (e.alive && e.c.distanceTo(this.pos) < 460) { e.known = e.c.clone(); e.seen = 4.5; got = true; }
      if (got && !this.firstContact) { this.firstContact = true; this.g.toast('SONAR CONTACT — CHECK DEPTH ON THE MARKER'); }
    }
    // spawn
    const live = this.subs.filter(e => e.alive).length;
    const maxLive = 2 + Math.round((this.D.aggr - 1) * 3);
    this.spawnT -= dt;
    if (on && this.spawned < this.need && live < maxLive && this.spawnT <= 0) { this.spawnSub(); this.spawnT = rand(8, 14); }

    // submarines
    const P = this.pos;
    for (const e of this.subs) {
      if (!e.alive) continue;
      const to = V3(P.x - e.c.x, 0, P.z - e.c.z), d = to.length();
      let want = yawTo(to.x, to.z);
      if (e.state === 'stalk') {
        if (d < 280) want += 1.25 * e.side;
        e.fireT -= dt * this.D.aggr;
        if (e.fireT <= 0 && d < 400 && on) { e.state = 'rise'; e.tgtDepth = -9; }
      } else if (e.state === 'rise') {
        want += e.side * 0.7;
        if (e.c.y > -10) { e.state = 'aim'; e.aimT = 2.4; }
      } else if (e.state === 'aim') {
        want = e.heading;
        e.aimT -= dt;
        if (e.aimT <= 0) { this.fireTorps(e); e.state = 'evade'; e.tgtDepth = -rand(30, 58); e.evadeT = rand(10, 15); e.side *= -1; }
      } else if (e.state === 'evade') {
        want += Math.PI * 0.6 * e.side;
        e.evadeT -= dt;
        if (e.evadeT <= 0) { e.state = 'stalk'; e.fireT = rand(8, 13); }
      }
      e.heading = dampAngle(e.heading, want, 0.3, dt);
      e.c.addScaledVector(fwd(e.heading), e.speed * dt);
      e.c.y = moveToward(e.c.y, e.tgtDepth, 3.2 * dt);
      e.obj.position.copy(e.c);
      e.obj.rotation.set(clamp((e.tgtDepth - e.c.y) * 0.02, -0.15, 0.15), e.heading, 0, 'YXZ');
      const up = e.c.y > -12;
      e.obj.userData.scope.visible = up;
      if (up) {
        e.known = e.c.clone(); e.seen = Math.max(e.seen, 1);
        if (Math.random() < 0.4) fx.wake(e.c.clone().addScaledVector(fwd(e.heading), -6).setY(0.4), 0.8);
      }
      e.seen -= dt;
      if (e.seen <= 0) e.known = null;
    }

    // torpedoes
    for (let i = this.torps.length - 1; i >= 0; i--) {
      const t = this.torps[i];
      const tf = fwd(t.yaw);
      t.pos.addScaledVector(tf, 22 * dt);
      t.life -= dt;
      t.obj.position.copy(t.pos); t.obj.rotation.y = t.yaw;
      if (Math.random() < 0.6) fx.wake(t.pos.clone().setY(0.3), 0.7);
      const rel = t.pos.clone().sub(this.ship.position);
      const lz = rel.dot(F), lx = rel.dot(R);
      if (on && Math.abs(lx) < 5.5 && Math.abs(lz) < 31) {
        fx.explosion(t.pos.clone().setY(1.5), 2); fx.splash(t.pos, 2.4); Sfx.bigBoom();
        this.damage(24, t.pos);
        W.root.remove(t.obj); this.torps.splice(i, 1); continue;
      }
      if (t.life <= 0) { W.root.remove(t.obj); this.torps.splice(i, 1); }
    }

    // camera
    const cp = this.pos.clone().addScaledVector(F, -88); cp.y = 42;
    cam.position.lerp(cp, 1 - Math.exp(-2.5 * dt));
    cam.lookAt(this.pos.clone().addScaledVector(F, 50).setY(0));
  }
  hitShot(s) { return s.team === 'p' ? false : super.hitShot(s); }
  onImpact(s, water) {
    if (s.kind !== 'shell') return this.W.defaultImpact(s, water);
    this.fx.splash(s.pos, 1.1);
    Sfx.splash(Sfx.att(s.pos.distanceTo(this.W.camera.position), 120));
    for (const e of this.subs) if (e.alive && e.c.y > -12 && Math.hypot(e.c.x - s.pos.x, e.c.z - s.pos.z) < 9) { this.fx.explosion(s.pos, 0.9, { noDebris: true }); this.hurtSub(e, 1, s.pos); }
    for (let i = this.torps.length - 1; i >= 0; i--) {
      const t = this.torps[i];
      if (t.pos.distanceTo(s.pos.clone().setY(t.pos.y)) < 5) {
        this.fx.explosion(t.pos.clone().setY(0.5), 1); Sfx.boom();
        this.W.root.remove(t.obj); this.torps.splice(i, 1);
        this.score(250, t.pos);
      }
    }
  }
  hud() {
    const marks = [];
    if (this.aim) marks.push({ pos: this.aim, kind: 'aim' });
    for (const e of this.subs) if (e.alive && e.known) marks.push({ pos: V3(e.known.x, 2, e.known.z), kind: e === this.lock ? 'lead' : 'target', label: (e === this.lock ? 'LOCK · ' : '') + (e.known.y > -12 ? 'PERISCOPE' : `SUB · ${Math.round(-e.known.y)} m`) });
    let near = 1e9;
    for (const t of this.torps) { marks.push({ pos: t.pos.clone().setY(1), kind: 'warn', label: 'TORP' }); near = Math.min(near, t.pos.distanceTo(this.pos)); }
    return {
      objective: 'Hunt down the submarine pack',
      progress: this.sunk / this.need, progressLabel: `${this.sunk} / ${this.need} sunk`,
      stats: [['ENGINE', TELE[this.tele]], ['SPEED', `${Math.round(Math.abs(this.speed) * 1.94)} kn`], ['CHARGE DEPTH', `${DEPTHS[this.depthI]} m`], ['SONAR', this.subs.some(e => e.alive && e.known) ? 'CONTACT' : 'searching'], ['K-GUNS', this.kCD > 0 ? 'reloading' : 'ready']],
      meter: this.fishCD > 0
        ? { label: 'TORPEDO RELOADING', value: 1 - clamp(this.fishCD / 4.5, 0, 1) }
        : { label: this.lock ? 'TORPEDO READY · LOCKED' : 'TORPEDO READY · NO CONTACT', value: 1, good: !!this.lock },
      heading: this.yaw,
      blips: [...this.subs.filter(e => e.alive && e.known).map(e => ({ x: e.known.x, z: e.known.z, c: '#E4572E', big: true })),
              ...this.torps.map(t => ({ x: t.pos.x, z: t.pos.z, c: '#FFC857' }))],
      radarRange: 600, cross: 'mouse', marks, warn: near < 220 ? 'TORPEDO' : null
    };
  }
}

/* ============================================================
   STAGE 6 — COVERING FIRE
   A heavy machine gun on the ridge covers the squad as it
   bounds from cover to cover to blow the compound wall.
   ============================================================ */
const CF_ROWS = [10, -22, -56, -90, -122, -150];
const CF_WALL = -182, CF_WALLBASE = -174;
function fieldH(x, z) {
  let h = fbm(x * 0.03 + 7, z * 0.03) * 2.2 + 0.6;
  h += smooth(12, 48, z) * 9;
  h += smooth(-200, -240, z) * 5 + smooth(-240, -300, z) * 30 * fbm(x * 0.01, 3);
  h += smooth(120, 200, Math.abs(x)) * 22 * fbm(x * 0.02, z * 0.02 + 4);
  return h;
}

export class CoveringFire extends Stage {
  static meta = {
    code: 'COVERING FIRE', name: 'The Inner Wall',
    brief: 'The beach is ours, but the compound wall still stands. Your squad has to cross the open field and set charges at its base. Man the heavy machine gun on the ridge and keep the enemy\'s heads down: riflemen pop up on the wall and in the trench, and the MG nests need grenades. Smoke (Q) blocks their line of fire. E holds the squad in cover or sends them forward. Get enough of them to the wall.',
    controls: [['Mouse', 'Aim'], ['Click / Space', 'Machine gun'], ['Right click / F', 'Rifle grenade'], ['Q', 'Smoke screen (3)'], ['E', 'Squad: hold / advance'], ['Shift / Wheel', 'Zoom']],
    health: 'NEST', atmos: {
      top: 0x5D7E96, horizon: 0xD9D2BC, water: 0x2E6470, sunDir: V3(0.55, 0.45, 0.4), sunCol: 0xFFE6C0,
      fogNear: 160, fogFar: 900, waves: 0.3, hemiGround: 0x5C5A40
    }
  };
  build() {
    const W = this.W;
    W.terrainH = fieldH;
    this.add(makeTerrain(440, 400, 110, 100, 0, -110, fieldH, (x, z, y, c) => {
      const n = fbm(x * 0.09, z * 0.09);
      c.set(0x7E8A4C).lerp(new THREE.Color(0xA89A6A), n);
      if (z < -165 && z > -200) c.lerp(new THREE.Color(0x8F8468), 0.6);
      if (y > 14) c.lerp(new THREE.Color(0x5E6A3E), 0.5);
    }));
    const place = (o, x, z, yo = 0) => { o.position.set(x, fieldH(x, z) + yo, z); this.add(o); return o; };
    // wall in three sections; the middle one is blown at the end
    const wy = fieldH(0, CF_WALL);
    this.wallTop = wy + 9;
    this.wallMid = new THREE.Group();
    for (const [x0, x1, grp] of [[-150, -45, null], [-45, 45, this.wallMid], [45, 150, null]]) {
      const target = grp || this.W.root;
      const w = x1 - x0, cx = (x0 + x1) / 2;
      target.add(box(w, 12, 6, mat(PAL.concrete), cx, wy + 3, CF_WALL));
      for (let x = x0 + 2; x < x1; x += 5) target.add(box(2.6, 1.4, 1.4, mat(PAL.concreteDark), x, wy + 9.7, CF_WALL + 2.2));
    }
    this.add(this.wallMid);
    for (const x of [-150, -45, 45, 150]) place(box(8, 16, 9, mat(PAL.concreteDark)), x, CF_WALL, 4);
    // cover rows: sandbags, rocks, craters
    this.lanes = [];
    const n = 10;
    for (let i = 0; i < n; i++) this.lanes.push(-54 + i * 12 + rand(-2, 2));
    CF_ROWS.forEach((z, ri) => {
      for (const lx of this.lanes) {
        const x = lx + rand(-2.5, 2.5), cz = z - 2;
        if (ri % 2 === 0) { for (let k = -1; k <= 1; k++) place(box(1.8, 0.8, 1.1, mat(0xA8996E)), x + k * 1.7, cz, 0.3).rotation.y = rand(-0.2, 0.2); }
        else place(Models.rock(rand(1.3, 2), 0x77735F), x, cz, 0.1);
      }
    });
    for (let i = 0; i < 40; i++) place(Models.hedgehog(), rand(-120, 120), rand(-160, 0), -0.4).rotation.y = rand(0, 3);
    for (let i = 0; i < 30; i++) place(Models.rock(rand(1, 3), 0x7A7668), rand(-180, 180), rand(-170, 40), -0.4);
    // trench line
    for (let x = -100; x <= 100; x += 2.2) place(box(2, 0.8, 1.2, mat(0x9C8E64)), x, -138, 0.2);
    // our nest on the ridge
    this.nest = V3(0, fieldH(0, 36) + 2.4, 36);
    for (let i = 0; i < 9; i++) { const a = -0.9 + i * 0.22; place(box(1.9, 0.9, 1.1, mat(0xA8996E)), Math.sin(a) * 3.2, 36 - Math.cos(a) * 3.2, 0.4).rotation.y = a; }
    this.playerC.copy(this.nest); this.playerR = 2.2;

    // enemies
    const C = this.D.count;
    const nw = Math.round(8 * C), nt = Math.round(5 * C);
    for (let i = 0; i < nw; i++) this.addRifleman(-100 + (200 * (i + 0.5)) / nw + rand(-6, 6), CF_WALL + 1.5, this.wallTop - 1.9, true);
    for (let i = 0; i < nt; i++) { const x = -90 + (180 * (i + 0.5)) / nt + rand(-6, 6); this.addRifleman(x, -139.5, fieldH(x, -139.5) - 1.9, false); }
    const nests = C > 1.05 ? [-80, -28, 28, 80] : [-60, 0, 60];
    for (const x of nests) {
      const o = place(Models.bunker(), x, -146, -1.5); o.scale.setScalar(0.6);
      const e = { type: 'nest', obj: o, hp: 8, r: 4, alive: true, hittable: true, c: V3(x, fieldH(x, -146) + 1.3, -146), fireT: rand(3, 6), burst: 0, pts: 800, boom: 1.8 };
      e.onKill = en => { this.fx.burn(en.obj, 40, 1.6, true, V3(0, 2, 0)); en.obj.children.forEach(ch => ch.material = mat(0x403E39)); };
      this.ents.push(e);
    }
    // squad
    this.total = 10; this.need = Math.min(8, Math.round(4 + C));
    this.squad = this.lanes.map(x => {
      const o = place(Models.soldier(0x5E6B3A, 0x3F4A2A), x, CF_ROWS[0]);
      return { obj: o, x, z: CF_ROWS[0], row: 0, state: 'cover', wait: rand(1.5, 6), ph: rand(0, 6), tx: x, tz: 0 };
    });
    this.order = 'adv'; this.smokes = []; this.smokeLeft = 3; this.arrived = 0; this.blowT = -1; this.winT = -1;
    this.yaw = 0; this.pitch = -0.08; this.heat = 0; this.overheat = false; this.fireCD = 0; this.nadeCD = 0; this.zoom = false;
    this.vm = firstPersonGun(); this.W.camera.add(this.vm);
    this.focus.set(0, 5, -70); this.previewR = 130; this.previewH = 50;
  }
  dispose() { this.W.camera.remove(this.vm); }
  addRifleman(x, z, y, onWall) {
    const o = this.add(Models.soldier(0x6A6450, 0x4A4636));
    o.position.set(x, y, z); o.rotation.y = Math.PI;
    const e = { type: 'rifle', obj: o, hp: 1, r: 1.1, alive: true, hittable: false, baseY: y, up: 0, timer: rand(1, 5), c: V3(x, y + 2.8, z), fireT: 0, pts: 100, boom: 0, onWall };
    e.onKill = en => { en.obj.visible = false; en.respawn = rand(9, 15) / this.D.aggr; this.fx.dust(en.c, 0.4, 0x8C8676); };
    this.ents.push(e);
  }
  soldierCenter(s) { return V3(s.x, fieldH(s.x, s.z) + (s.state === 'run' ? 1.0 : 0.55), s.z); }
  liveSquad() { return this.squad.filter(s => s.state === 'cover' || s.state === 'run'); }
  pickTarget() {
    const live = this.liveSquad();
    if (!live.length || Math.random() < 0.22) return 'p';
    const run = live.filter(s => s.state === 'run');
    return run.length && Math.random() < 0.75 ? pick(run) : pick(live);
  }
  smokeBlocks(a, b) { return this.smokes.some(s => segSphere(a, b, s.pos, 11)); }
  /* every shot rolls its hit chance up front, then flies true or wide; that keeps the squad's odds tunable */
  enemyShoot(from, tgt, burst = false) {
    const A = this.D.aggr;
    const p = tgt === 'p' ? 0.3 * A : tgt.state === 'run' ? (burst ? 0.028 : 0.04) * A : 0.008 * A;
    const hit = Math.random() < p;
    const c = tgt === 'p' ? this.playerC.clone() : this.soldierCenter(tgt);
    const miss = () => { const a = rand(0, Math.PI * 2), m = rand(1.6, 3.2); return V3(Math.cos(a) * m, Math.abs(Math.sin(a)) * m * 0.6 + 0.3, rand(-1, 1)); };
    const to = hit ? c : c.add(tgt === 'p' ? miss().multiplyScalar(1.5) : miss());
    if (this.smokeBlocks(from, to)) return false;
    const v = to.sub(from).normalize().multiplyScalar(230);
    this.W.shots.spawn({ pos: from, vel: v, life: 2.4, team: 'e', dmg: tgt === 'p' ? 1.2 : 0, color: 0xFF8A50, len: 3, width: 0.7, r: 0.2, data: { tgt } });
    return true;
  }
  soldierHit(s) {
    s.state = 'dead';
    s.obj.rotation.x = -Math.PI / 2; s.obj.position.y = fieldH(s.x, s.z) + 0.3;
    this.fx.dust(this.soldierCenter(s), 0.4, 0x8E3B24);
    this.g.toast('MAN DOWN');
    if (this.blowT < 0 && this.arrived + this.liveSquad().length < this.need) {
      this.failed = 'Too few of the squad are left to reach the wall.';
      Sfx.alarm();
    }
  }
  suppress(s) { // near misses keep heads down: that is what covering fire is for
    for (const e of this.ents) {
      if (!e.alive) continue;
      if (e.type === 'rifle' && e.up && segSphere(s.prev, s.pos, e.c, 3.5)) { e.up = 0; e.timer = rand(2.2, 3.4); e.supp = 0.6; }
      else if (e.type === 'nest' && segSphere(s.prev, s.pos, e.c, 5.5)) { if (e.burst > 0) e.burst = 0; e.fireT = Math.max(e.fireT, 1.6); e.supp = 0.6; }
    }
  }
  grenadeBoom(pos) {
    this.fx.explosion(pos, 1.1, { noDebris: true }); Sfx.boom(Sfx.att(pos.distanceTo(this.W.camera.position), 120));
    this.blast(pos, 7, 3, 'p');
    for (const s of this.liveSquad()) if (this.soldierCenter(s).distanceTo(pos) < 5) { this.soldierHit(s); this.g.toast('FRIENDLY FIRE — WATCH YOUR GRENADES'); }
  }
  update(dt) {
    this.t += dt;
    const W = this.W, fx = this.fx, cam = W.camera, on = !this.over;
    // aim
    Input.nudgeAim(dt);
    if (Input.wheel) this.zoomT = !this.zoomT;
    this.zoom = Input.down('ShiftLeft', 'ShiftRight') || this.zoomT;
    const fovT = this.zoom ? 24 : 60;
    if (Math.abs(cam.fov - fovT) > 0.1) { cam.fov = damp(cam.fov, fovT, 10, dt); cam.updateProjectionMatrix(); }
    const k = cam.fov / 60;
    this.yaw = damp(this.yaw, -Input.aim.x * 0.85, 9, dt);
    this.pitch = damp(this.pitch, -0.07 + Input.aim.y * 0.24, 9, dt);
    cam.position.copy(this.nest);
    cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    W.focus.set(0, 0, -60);
    const dir = V3(0, 0, -1).applyEuler(cam.rotation);
    // machine gun
    this.fireCD -= dt; this.nadeCD -= dt;
    this.heat = Math.max(0, this.heat - dt * (this.overheat ? 0.4 : 0.32));
    if (this.overheat && this.heat < 0.3) this.overheat = false;
    this.vm.position.z = damp(this.vm.position.z, -1.5, 14, dt);
    if (on && Input.fire && this.fireCD <= 0 && !this.overheat) {
      this.fireCD = 0.075; this.heat += 0.035;
      if (this.heat >= 1) { this.overheat = true; Sfx.alarm(); this.g.toast('BARREL OVERHEATED'); }
      const tip = V3(0.35, -0.7, -3.2).applyMatrix4(cam.matrixWorld);
      const conv = cam.position.clone().addScaledVector(dir, 220);
      const v = conv.sub(tip).normalize().multiplyScalar(700);
      v.x += rand(-5, 5) * k; v.y += rand(-4, 4) * k;
      W.shots.spawn({ pos: tip, vel: v, life: 1.2, team: 'p', dmg: 1, r: 0.35, color: 0xFFC857, len: 8, width: 1.1, data: { mg: true } });
      fx.muzzle(tip, 0.7); Sfx.mg(0.9);
      this.vm.position.z = -1.3;
    }
    const centerPick = () => W.pick(0, 0, 400);
    if (on && Input.alt && this.nadeCD <= 0) {
      const p = centerPick();
      if (p) {
        this.nadeCD = 2.2;
        const from = V3(0.35, -0.5, -3).applyMatrix4(cam.matrixWorld);
        const b = ballistic(from, p, 20, 95);
        W.shots.spawn({ pos: from, vel: b.vel, g: 20, life: 8, team: 'p', kind: 'shell', size: 0.3, color: 0xFFE39A, dmg: 3, trail: true });
        Sfx.flak();
      }
    }
    if (on && Input.hit('KeyQ') && this.smokeLeft > 0) {
      const p = centerPick();
      if (p) { this.smokeLeft--; this.smokes.push({ pos: p.clone().add(V3(0, 4, 0)), t: 12 }); Sfx.noise(0.6, 0.2, 600); this.g.toast('SMOKE OUT'); }
    }
    if (on && Input.hit('KeyE')) { this.order = this.order === 'adv' ? 'hold' : 'adv'; this.g.toast(this.order === 'adv' ? 'SQUAD — ADVANCE' : 'SQUAD — HOLD IN COVER'); Sfx.beep(this.order === 'adv' ? 1300 : 800); }
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i]; s.t -= dt;
      if (s.t <= 0) { this.smokes.splice(i, 1); continue; }
      if (Math.random() < dt * 14) fx.spawn({ pos: s.pos.clone().add(V3(rand(-8, 8), rand(-4, 2), rand(-5, 5))), vel: V3(rand(-1, 1), rand(0.3, 1.2), rand(-1, 1)), life: 3.2, s0: 7, s1: 15, c0: 0xE0DCD2, c1: 0xA9A59B, a: 0.6, drag: 0.8 });
    }

    // squad
    for (const s of this.squad) {
      if (s.state === 'cover') {
        s.wait -= dt;
        const legs = s.obj.userData.legs; legs[0].rotation.x = legs[1].rotation.x = 0;
        s.obj.scale.y = 0.6;
        if (on && this.order === 'adv' && s.wait <= 0 && this.blowT < 0) {
          s.state = 'run'; s.row++;
          s.tz = s.row < CF_ROWS.length ? CF_ROWS[s.row] : CF_WALLBASE;
          s.tx = clamp(s.x + rand(-4, 4), -70, 70);
        }
      } else if (s.state === 'run') {
        s.obj.scale.y = 1;
        const dx = s.tx - s.x, dz = s.tz - s.z, d = Math.hypot(dx, dz);
        const st = Math.min(d, 5.4 * dt);
        if (d > 0.3) { s.x += dx / d * st; s.z += dz / d * st; s.obj.rotation.y = yawTo(dx, dz); }
        const sw = Math.sin(this.t * 11 + s.ph) * 0.7;
        s.obj.userData.legs[0].rotation.x = sw; s.obj.userData.legs[1].rotation.x = -sw;
        if (d <= 0.3) {
          if (s.row >= CF_ROWS.length) {
            s.state = 'wall'; this.arrived++; s.obj.scale.y = 0.6; s.obj.rotation.y = 0;
            this.score(500, this.soldierCenter(s)); Sfx.pickup();
            this.g.toast(`AT THE WALL ${this.arrived} / ${this.need}`);
            if (this.arrived >= this.need && this.blowT < 0) { this.blowT = 4; this.g.banner('CHARGES SET', 'Keep them covered'); }
          } else { s.state = 'cover'; s.wait = rand(3, 7) / Math.max(0.8, 1.5 - this.D.aggr * 0.4); s.obj.rotation.y = 0; }
        }
      }
      if (s.state !== 'dead') s.obj.position.set(s.x, fieldH(s.x, s.z), s.z);
    }
    // wall demolition
    if (this.blowT >= 0) {
      this.blowT -= dt;
      if (this.blowT < 0 && this.winT < 0) {
        this.winT = 2.5;
        for (let i = 0; i < 7; i++) fx.explosion(V3(rand(-40, 40), this.wallTop - rand(2, 8), CF_WALL + rand(-2, 3)), 2.8);
        Sfx.bigBoom(); Sfx.bigBoom(0.7);
        this.wallMid.visible = false;
        for (const e of this.ents) if (e.alive && e.type === 'rifle' && e.onWall && Math.abs(e.c.x) < 45) this.kill(e);
        this.g.banner('THE WALL IS DOWN', 'The compound is open');
        this.score(this.arrived * 300 + Math.round(this.health) * 30, V3(0, this.wallTop, CF_WALL));
      }
    }
    if (this.winT >= 0) { this.winT -= dt; if (this.winT < 0) this.win(); }

    // enemies
    for (const e of this.ents) {
      if (e.type === 'rifle') {
        if (!e.alive) {
          if (e.respawn !== undefined && this.blowT < 0) { e.respawn -= dt; if (e.respawn <= 0) { e.alive = true; e.hp = 1; e.obj.visible = true; e.up = 0; e.timer = rand(2, 4); e.respawn = undefined; } }
          continue;
        }
        e.timer -= dt * this.D.aggr;
        if (e.up) {
          e.hittable = true;
          e.fireT -= dt * this.D.aggr;
          if (on && e.fireT <= 0) {
            e.fireT = rand(1.4, 2.4);
            const from = e.c.clone().add(V3(0, -0.4, 1.2));
            if (this.enemyShoot(from, this.pickTarget())) { fx.muzzle(from, 0.6); Sfx.mg(0.25); }
          }
          if (e.timer <= 0) { e.up = 0; e.timer = rand(2, 5); }
        } else {
          e.hittable = false;
          if (e.timer <= 0 && this.blowT < 0) { e.up = 1; e.timer = rand(2.2, 3.8); e.fireT = rand(0.5, 1.0); }
        }
        const y = e.baseY + (e.up ? 1.9 : 0);
        e.obj.position.y = damp(e.obj.position.y, y, 10, dt);
        e.c.y = e.obj.position.y + 1.1;
      } else if (e.type === 'nest' && e.alive) {
        e.fireT -= dt * this.D.aggr;
        if (on && e.fireT <= 0 && e.burst <= 0) { e.burst = 6; e.tgt = this.pickTarget(); e.bt = 0; }
        if (e.burst > 0) {
          e.bt -= dt;
          if (e.bt <= 0) {
            e.bt = 0.1; e.burst--;
            const from = e.c.clone().add(V3(0, 0.6, 2.4));
            if (e.tgt !== 'p' && e.tgt.state !== 'cover' && e.tgt.state !== 'run') e.tgt = this.pickTarget();
            if (this.enemyShoot(from, e.tgt, true)) { fx.muzzle(from, 1); Sfx.mg(0.35); }
            if (e.burst <= 0) e.fireT = rand(2.5, 4.5);
          }
          const tp = e.tgt === 'p' ? this.playerC : this.soldierCenter(e.tgt);
          e.obj.userData.gun.rotation.y = angDiff(0, yawTo(tp.x - e.c.x, tp.z - e.c.z));
        }
      }
    }
    if (this.blowT < 0 && this.winT < 0 && this.ents.filter(e => e.type === 'nest' && e.alive).length === 0 && !this.nestMsg) { this.nestMsg = true; this.g.banner('MG NESTS SILENCED', 'Push the squad forward'); }
  }
  hitShot(s) {
    if (s.team === 'p') {
      for (const e of this.ents) {
        if (!e.alive || !e.hittable) continue;
        if (segSphere(s.prev, s.pos, e.c, e.r)) {
          if (s.kind === 'shell') { this.grenadeBoom(s.pos); return true; }
          this.hurt(e, e.type === 'nest' ? 0.25 : 1, s);
          return true;
        }
      }
      if (s.data.mg) this.suppress(s);
      return false;
    }
    const t = s.data.tgt;
    if (t === 'p') return super.hitShot(s);
    if (t && (t.state === 'run' || t.state === 'cover') && segSphere(s.prev, s.pos, this.soldierCenter(t), t.state === 'run' ? 0.7 : 0.45)) { this.soldierHit(t); return true; }
    return false;
  }
  onImpact(s, water) {
    if (s.kind === 'shell' && s.team === 'p') this.grenadeBoom(s.pos);
    else this.W.defaultImpact(s, water);
  }
  hud() {
    const marks = [];
    for (const e of this.ents) if (e.alive && (e.type === 'nest' || e.up)) marks.push({ pos: e.c.clone().add(V3(0, e.type === 'nest' ? 3 : 1.4, 0)), kind: 'target', label: e.type === 'nest' ? 'MG' : '' });
    for (const s of this.squad) if (s.state === 'run' || s.state === 'cover') marks.push({ pos: this.soldierCenter(s).add(V3(0, 2.2, 0)), kind: 'ally' });
    const live = this.liveSquad().length;
    return {
      objective: this.blowT >= 0 || this.winT >= 0 ? 'Charges set — hold them off' : 'Cover the squad to the wall',
      progress: this.arrived / this.need, progressLabel: `${this.arrived} / ${this.need} at the wall`,
      stats: [['SQUAD', `${live + this.arrived} / ${this.total}`], ['ORDERS', this.order === 'adv' ? 'ADVANCE' : 'HOLD'], ['SMOKE', `${this.smokeLeft}`], ['GRENADE', this.nadeCD > 0 ? 'loading' : 'ready']],
      meter: { label: this.overheat ? 'OVERHEATED' : 'BARREL HEAT', value: this.heat, warn: this.heat > 0.75 },
      heading: this.yaw,
      blips: [...this.ents.filter(e => e.alive && (e.type === 'nest' || e.up)).map(e => ({ x: e.c.x, z: e.c.z, c: '#E4572E' })),
              ...this.squad.filter(s => s.state !== 'dead').map(s => ({ x: s.x, z: s.z, c: '#7FD1AE' }))],
      radarRange: 240, cross: 'center', marks, warn: this.health < 30 ? 'NEST UNDER HEAVY FIRE' : null
    };
  }
}

/* ============================================================
   STAGE 7 — GAUNTLET
   Night prison break: guide the prisoners one at a time
   across the yard, past searchlights, a patrol car, a timed
   gate and a tower gun, while you snipe the guards.
   ============================================================ */
const G_START = -92, G_SAFE = 92, G_GATE = 48, G_ROAD = -18;
const gyardH = (x, z) => 0.6 + fbm(x * 0.05, z * 0.05) * 0.4 + smooth(70, 110, Math.abs(z)) * 14;

function truckModel() {
  const g = new THREE.Group();
  g.add(box(3, 2.6, 3, mat(0x55613A), 0, 1.8, -4));
  g.add(box(3.1, 0.8, 8, mat(0x3E472A), 0, 0.9, 1));
  const tarp = box(3.1, 2.4, 6.5, mat(0x6B7445), 0, 2.6, 1.6); g.add(tarp);
  for (const z of [-4, 0, 3.5]) for (const x of [-1.5, 1.5]) g.add(cyl(0.55, 0.4, mat(0x1C1C1A), x, 0.55, z, 'x'));
  g.add(box(2.6, 0.3, 0.1, glow(0xFFE9A0), 0, 1.5, -5.55));
  return g;
}
function carModel() {
  const g = new THREE.Group();
  g.add(box(3, 1.6, 6, mat(0x4B4A44), 0, 1.2, 0));
  g.add(box(2.4, 1, 3, mat(0x3A3934), 0, 2.4, 0.6));
  g.add(cyl(0.12, 2, mat(PAL.steel), 0, 2.7, -1.2, 'z'));
  for (const z of [-2, 2]) for (const x of [-1.5, 1.5]) g.add(cyl(0.6, 0.45, mat(0x1C1C1A), x, 0.6, z, 'x'));
  for (const x of [-0.9, 0.9]) g.add(box(0.5, 0.3, 0.1, glow(0xFFF0C0), x, 1.4, -3.05));
  const beam = new THREE.Mesh(GEO.cone, new THREE.MeshBasicMaterial({ color: 0xFFF0C0, transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending }));
  beam.scale.set(3, 14, 2); beam.rotation.x = -Math.PI / 2; beam.position.set(0, 1.2, -10);
  g.add(beam);
  return g;
}

export class Gauntlet extends Stage {
  static meta = {
    code: 'GAUNTLET', name: 'Prison Break',
    brief: 'Our captured troops are held in the stockade behind the wall. Tonight they run for the truck one at a time, and you guide each runner. Searchlights spot anyone standing in the beam, so get down when the light comes round. The patrol car runs the road, the electric gate only opens for a moment, and the tower gun sweeps the last stretch. Crouching lets bullets pass over you. Use the sniper rifle to take out guards, or shoot out a searchlight for a while.',
    controls: [['D / →', 'Run'], ['A / ←', 'Back up'], ['S / ↓ / C', 'Get down (hold)'], ['Mouse + Click', 'Sniper rifle'], ['R', 'Reload']],
    health: 'PRISONERS', atmos: {
      top: 0x0E1B28, horizon: 0x324452, water: 0x13242E, bottom: 0x13242E, sunDir: V3(-0.4, 0.7, 0.3), sunCol: 0xA9BEDE, sunI: 1.1,
      fogNear: 90, fogFar: 420, waves: 0.2, hemiSky: 0x7088A0, hemiGround: 0x2A2E30, hemiI: 0.9, exposure: 1.2
    }
  };
  build() {
    const W = this.W;
    W.terrainH = gyardH;
    this.add(makeTerrain(320, 260, 80, 65, 0, 0, gyardH, (x, z, y, c) => {
      c.set(0x6E6754).lerp(new THREE.Color(0x585A44), fbm(x * 0.1, z * 0.1));
      if (Math.abs(z) < 2.2) c.lerp(new THREE.Color(0x8A7E62), 0.5);
      if (Math.abs(x - G_ROAD) < 3.5) c.set(0x3E3C36);
    }));
    const place = (o, x, z, yo = 0) => { o.position.set(x, gyardH(x, z) + yo, z); this.add(o); return o; };
    // walls & fences
    for (let x = -140; x <= 140; x += 10) {
      place(box(10.2, 7, 1.2, mat(0x6F6C63)), x, -34, 3.5);
      if (Math.abs(x - G_ROAD) > 6) place(box(10.2, 0.1, 0.1, mat(0x8A8A84)), x, 26, 3.2);
    }
    for (let x = -140; x <= 140; x += 5) if (Math.abs(x - G_ROAD) > 6) place(box(0.2, 3.4, 0.2, mat(0x55534E)), x, 26, 1.7);
    // stockade & truck
    place(Models.hut(0x6A5A44), G_START - 8, 0, 0).rotation.y = -Math.PI / 2;
    place(Models.hut(0x5E5040), G_START - 8, -18, 0);
    place(Models.hut(0x5E5040), G_START - 8, 18, 0);
    this.truck = place(truckModel(), G_SAFE + 5, 0, 0); this.truck.rotation.y = Math.PI / 2;
    // cover / scenery
    for (const [x, z] of [[-60, 6], [-30, -5], [8, 5], [30, -6], [68, 3], [70, -3]]) place(box(4, 1.1, 1.2, mat(0x8C8060)), x, z + Math.sign(z) * 2.5, 0.5);
    for (let i = 0; i < 18; i++) { const x = rand(-130, 130); if (Math.abs(x - G_ROAD) < 6) continue; place(box(2.2, 2, 2.2, mat(0x5E5A44)), x, rand(-30, -8) * (Math.random() < 0.5 ? 1 : -0.7), 1).rotation.y = rand(0, 3); }
    for (let x = G_START + 6; x < G_SAFE; x += 8) place(box(0.25, 0.08, 0.25, glow(0x8A6A30)), x, 2.6, 0.05);
    // searchlights
    this.lights = [[-56, -26, -78, -36, 0.5, 0], [16, -26, -2, 38, 0.7, 2.1]].map(([x, z, lo, hi, sp, ph]) => {
      const tw = place(Models.tower(), x, z); tw.rotation.y = Math.PI;
      const lamp = V3(x, gyardH(x, z) + 11.5, z + 1.6);
      const spot = new THREE.SpotLight(0xFFF2D0, 2600, 0, 0.2, 0.45, 2);
      spot.position.copy(lamp); spot.castShadow = false;
      this.add(spot); this.add(spot.target);
      const coneM = new THREE.MeshBasicMaterial({ color: 0xFFF2D0, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const cone = this.add(new THREE.Mesh(new THREE.ConeGeometry(1, 1, 24, 1, true), coneM));
      const disc = this.add(new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0xFFF2C8, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending })));
      disc.rotation.x = -Math.PI / 2;
      const head = this.add(ball(0.6, glow(0xFFF6DA), lamp.x, lamp.y, lamp.z));
      return { lamp, lo, hi, sp, ph, spot, cone, disc, head, r: 6.5, pos: V3(), off: 0, fireCD: 0, spotted: 0 };
    });
    // tower gun
    this.tgun = { pos: V3(74, gyardH(74, -28) + 11.5, -26), t: rand(3, 5), burst: 0, warn: 0 };
    { const tw = place(Models.tower(), 74, -28); tw.rotation.y = Math.PI; }
    this.tgunLamp = this.add(ball(0.45, glow(0x7FD1AE), 74, this.tgun.pos.y + 0.8, -26));
    // patrol car
    this.car = this.add(carModel()); this.carZ = -60; this.carDir = 1; this.carWait = 0;
    // gate
    this.gateL = place(box(0.6, 3.2, 3.2, mat(0x44474A, { metalness: 0.6 })), G_GATE, -1.6, 1.6);
    this.gateR = place(box(0.6, 3.2, 3.2, mat(0x44474A, { metalness: 0.6 })), G_GATE, 1.6, 1.6);
    this.gateBar = place(box(0.3, 0.2, 6.6, glow(0xE4572E)), G_GATE, 0, 3.4);
    for (const z of [-4, 4]) place(box(1, 4.4, 1, mat(0x5A5852)), G_GATE, z, 2.2);
    this.gateT = 0; this.gateOpen = 0;
    // guards
    this.guardPosts = [{ x: 30, z0: -18, z1: 14 }, { x: 62, z0: -20, z1: 18 }];
    if (this.D.count > 1.05) this.guardPosts.push({ x: -44, z0: -16, z1: 16 });
    this.guardPosts.forEach(p => this.spawnGuard(p, rand(p.z0, p.z1)));
    // prisoners
    this.total = 10; this.need = Math.min(9, Math.round(5 + this.D.count)); this.rescued = 0; this.lost = 0;
    this.runner = null; this.nextT = 0.5;
    this.ammo = 5; this.reloadT = 0; this.rifleCD = 0;
    this.camX = G_START + 10;
    this.focus.set(0, 0, 0); this.previewR = 110; this.previewH = 45;
    this.refreshHealth();
    this.update(0);
  }
  spawnGuard(post, z) {
    const o = this.add(Models.soldier(0x4B4A44, 0x2E2D29));
    const e = { type: 'guard', obj: o, post, x: post.x, z, dir: 1, hp: 1, r: 1.0, alive: true, hittable: true, c: V3(post.x, 1, z), react: 0, fireCD: 0, pts: 250, boom: 0, ph: rand(0, 6) };
    e.onKill = en => { en.obj.rotation.x = -Math.PI / 2; en.obj.position.y += 0.3; en.respawn = rand(13, 18) / this.D.aggr; this.fx.dust(en.c, 0.4, 0x8E3B24); };
    o.position.set(post.x, gyardH(post.x, z), z);
    this.ents.push(e);
  }
  refreshHealth() {
    const remaining = this.total - this.rescued - this.lost;
    this.health = 100 * (this.rescued + remaining) / this.total;
  }
  newRunner() {
    if (this.rescued + this.lost >= this.total) return;
    const o = this.add(Models.soldier(PAL.pow, 0x7A6A50));
    o.userData.legs.forEach(l => l.material = mat(0x6B5A3E));
    this.runner = { obj: o, x: G_START, state: 'idle', ph: 0, crouch: false };
    this.g.toast(`PRISONER ${this.rescued + this.lost + 1} OF ${this.total} — GO WHEN IT'S CLEAR`);
  }
  runnerCenter(r = this.runner) { return V3(r.x, gyardH(r.x, 0) + (r.crouch ? 0.55 : 1.05), 0); }
  killRunner(reason) {
    const r = this.runner;
    if (!r || r.state === 'dead') return;
    r.state = 'dead'; r.obj.rotation.z = Math.PI / 2; r.obj.position.y += 0.3;
    this.fx.dust(this.runnerCenter(r), 0.5, 0x8E3B24);
    this.lost++; this.refreshHealth();
    this.g.toast(reason); Sfx.hurt(); this.g.hurt(18, this.runnerCenter(r));
    this.nextT = 2.2;
    if (this.rescued + (this.total - this.rescued - this.lost) < this.need) { this.failed = 'Too many prisoners were lost in the yard.'; }
  }
  die(reason) { if (!this.over) this.failed = reason; }
  shootAt(from, err = 0.25) {
    const tgt = this.runnerCenter().add(V3(rand(-err, err) * 2, 0.55 + rand(-err, err), rand(-err, err)));
    const v = tgt.sub(from).normalize().multiplyScalar(240);
    this.W.shots.spawn({ pos: from, vel: v, life: 1.6, team: 'e', dmg: 0, color: 0xFF8A50, len: 3, width: 0.7, r: 0.2 });
    this.fx.muzzle(from, 0.7); Sfx.mg(0.35);
  }
  update(dt) {
    this.t += dt;
    const W = this.W, fx = this.fx, cam = W.camera, on = !this.over;
    // runner
    if (!this.runner || this.runner.state === 'dead' || this.runner.state === 'safe') {
      this.nextT -= dt;
      if (on && this.nextT <= 0) {
        if (this.runner) W.root.remove(this.runner.obj);
        this.runner = null; this.newRunner();
      }
    }
    const r = this.runner;
    if (r && (r.state === 'idle' || r.state === 'run')) {
      const fwdIn = on && Input.down('KeyD', 'ArrowRight', 'KeyW', 'ArrowUp');
      const backIn = on && Input.down('KeyA', 'ArrowLeft');
      r.crouch = on && Input.down('KeyS', 'ArrowDown', 'KeyC') && !fwdIn;
      let v = r.crouch ? 0 : fwdIn ? 6.2 : backIn ? -3 : 0;
      let nx = r.x + v * dt;
      // gate blocks when shut
      if (this.gateOpen < 0.95 && r.x <= G_GATE - 2.2 && nx > G_GATE - 2.2) { nx = G_GATE - 2.2; v = 0; }
      r.x = clamp(nx, G_START, G_SAFE);
      r.state = v !== 0 ? 'run' : 'idle';
      r.moving = v !== 0;
      const legs = r.obj.userData.legs;
      if (r.moving) { r.ph += dt * Math.abs(v) * 1.9; const s = Math.sin(r.ph) * 0.7; legs[0].rotation.x = s; legs[1].rotation.x = -s; }
      else legs[0].rotation.x = legs[1].rotation.x = 0;
      r.obj.scale.y = r.crouch ? 0.55 : 1;
      r.obj.rotation.y = v < 0 ? Math.PI / 2 : -Math.PI / 2;
      r.obj.position.set(r.x, gyardH(r.x, 0), 0);
      if (r.x >= G_SAFE) {
        r.state = 'safe'; r.obj.visible = false; this.rescued++; this.refreshHealth();
        this.score(800, this.truck.position.clone().add(V3(0, 3, 0))); Sfx.pickup();
        this.g.banner('PRISONER SAFE', `${this.rescued} of ${this.need} needed`);
        this.nextT = 1.4;
        if (on && this.rescued >= this.need) { this.score(this.rescued * 300 + (this.lost === 0 ? 3000 : 0), V3(G_SAFE, 3, 0)); this.win(); }
      }
    }
    if (r) this.playerC.copy(this.runnerCenter(r));
    const alive = r && (r.state === 'idle' || r.state === 'run');

    // searchlights
    for (const L of this.lights) {
      L.off -= dt;
      const lit = L.off <= 0;
      const mid = (L.lo + L.hi) / 2, half = (L.hi - L.lo) / 2;
      const ph = this.t * L.sp + L.ph;
      L.pos.set(mid + half * Math.sin(ph + 0.4 * Math.sin(ph * 0.37)), 0, 7 * Math.sin(ph * 1.7));
      L.pos.y = gyardH(L.pos.x, L.pos.z);
      L.spot.visible = L.cone.visible = L.disc.visible = lit;
      L.head.material = glow(lit ? 0xFFF6DA : 0x3A3A36);
      if (lit) {
        L.spot.target.position.copy(L.pos);
        L.disc.position.copy(L.pos).y += 0.08; L.disc.scale.setScalar(L.r);
        const dvec = L.pos.clone().sub(L.lamp), len = dvec.length();
        L.cone.position.copy(L.lamp).addScaledVector(dvec, 0.5);
        L.cone.scale.set(L.r, len, L.r);
        L.cone.quaternion.setFromUnitVectors(V3(0, -1, 0), dvec.normalize());
      }
      L.fireCD -= dt;
      const inBeam = lit && alive && Math.hypot(r.x - L.pos.x, L.pos.z) < L.r && !r.crouch;
      L.spotted = inBeam ? L.spotted + dt : Math.max(0, L.spotted - dt * 2);
      if (on && inBeam && L.spotted > 0.35 / this.D.aggr && L.fireCD <= 0) { L.fireCD = 0.16; this.shootAt(L.lamp.clone().add(V3(0, -0.6, 0.8)), 0.15); if (L.spotted < 0.5) Sfx.alarm(); }
    }
    // patrol car
    if (this.carWait > 0) this.carWait -= dt;
    else {
      this.carZ += this.carDir * 15 * this.D.aggr * dt;
      if (Math.abs(this.carZ) > 64) { this.carDir *= -1; this.carZ = Math.sign(this.carZ) * 64; this.carWait = rand(0.5, 2.5); }
    }
    this.car.position.set(G_ROAD, gyardH(G_ROAD, this.carZ), this.carZ);
    this.car.rotation.y = this.carDir > 0 ? Math.PI : 0;
    if (on && alive && Math.abs(r.x - G_ROAD) < 2.6 && Math.abs(this.carZ) < 4.2) this.killRunner('RUN DOWN BY THE PATROL CAR');
    // gate cycle
    this.gateT += dt;
    const P = 6.5 / Math.max(0.85, this.D.aggr * 0.9), openFor = 2.7;
    const gp = this.gateT % P;
    const wantOpen = gp < openFor ? 1 : 0;
    this.gateOpen = moveToward(this.gateOpen, wantOpen, dt * 2.6);
    this.gateL.position.z = -1.6 - this.gateOpen * 3.0;
    this.gateR.position.z = 1.6 + this.gateOpen * 3.0;
    this.gateBar.material = glow(this.gateOpen > 0.95 ? 0x7FD1AE : 0xE4572E);
    if (on && alive && this.gateOpen < 0.6 && Math.abs(r.x - G_GATE) < 1.6) {
      fx.sparks(this.runnerCenter(), 14); Sfx.noise(0.4, 0.3, 3000, 'highpass');
      this.killRunner('CAUGHT IN THE ELECTRIC GATE');
    }
    if (this.gateOpen < 0.05 && Math.random() < dt * 3) fx.sparks(V3(G_GATE, gyardH(G_GATE, 0) + rand(0.5, 3), rand(-1.5, 1.5)), 3);
    // tower gun sweeps the last stretch
    const tg = this.tgun;
    tg.t -= dt * this.D.aggr;
    if (tg.t <= 0 && tg.burst <= 0 && tg.warn <= 0) { tg.warn = 1.2; Sfx.alarm(); }
    if (tg.warn > 0) { tg.warn -= dt; this.tgunLamp.material = glow(Math.sin(this.t * 30) > 0 ? 0xE4572E : 0x3A1A12); if (tg.warn <= 0) { tg.burst = 1.7; tg.cd = 0; } }
    else if (tg.burst <= 0) this.tgunLamp.material = glow(0x7FD1AE);
    if (tg.burst > 0) {
      tg.burst -= dt; tg.cd -= dt;
      if (tg.cd <= 0) {
        tg.cd = 0.09;
        if (alive && r.x > 52) this.shootAt(tg.pos, 0.2);
        else { const sx = lerp(54, 90, 1 - tg.burst / 1.7); const to = V3(sx, 1.1, rand(-1, 1)); W.shots.spawn({ pos: tg.pos, vel: to.sub(tg.pos).normalize().multiplyScalar(240), life: 1.6, team: 'e', dmg: 0, color: 0xFF8A50, len: 3, width: 0.7, r: 0.2 }); fx.muzzle(tg.pos, 0.7); Sfx.mg(0.35); }
      }
      if (tg.burst <= 0) tg.t = rand(3.5, 6);
    }
    // guards
    for (const e of this.ents) {
      if (e.type !== 'guard') continue;
      if (!e.alive) {
        if (e.respawn !== undefined) { e.respawn -= dt; if (e.respawn <= 0) { W.root.remove(e.obj); const i = this.ents.indexOf(e); this.ents.splice(i, 1); this.spawnGuard(e.post, e.post.z0); break; } }
        continue;
      }
      const sees = alive && !r.crouch && Math.hypot(r.x - e.x, e.z) < 22 && (r.moving || Math.hypot(r.x - e.x, e.z) < 9);
      if (sees) {
        e.react += dt;
        e.obj.rotation.y = yawTo(r.x - e.x, -e.z);
        e.fireCD -= dt;
        if (on && e.react > 0.75 / this.D.aggr && e.fireCD <= 0) { e.fireCD = 0.9; this.shootAt(e.c.clone().add(V3(0, 0.3, 0)), 0.35); }
        e.obj.userData.legs[0].rotation.x = e.obj.userData.legs[1].rotation.x = 0;
      } else {
        e.react = Math.max(0, e.react - dt);
        e.z += e.dir * 2.4 * dt;
        if (e.z > e.post.z1) e.dir = -1; if (e.z < e.post.z0) e.dir = 1;
        e.obj.rotation.y = e.dir > 0 ? Math.PI : 0;
        const s = Math.sin(this.t * 7 + e.ph) * 0.5; e.obj.userData.legs[0].rotation.x = s; e.obj.userData.legs[1].rotation.x = -s;
      }
      e.obj.position.set(e.x, gyardH(e.x, e.z), e.z);
      e.c.set(e.x, e.obj.position.y + 1.1, e.z);
    }
    // sniper rifle
    this.rifleCD -= dt;
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) { this.ammo = 5; Sfx.click(); } }
    if (on && Input.hit('KeyR') && this.ammo < 5 && this.reloadT <= 0) { this.reloadT = 2; Sfx.click(); }
    if (on && Input.mouse.down && Input.mouse.inside && this.rifleCD <= 0 && this.ammo > 0 && this.reloadT <= 0) {
      this.rifleCD = 0.8; this.ammo--;
      if (this.ammo === 0) this.reloadT = 2;
      const rc = new THREE.Raycaster(); rc.setFromCamera({ x: Input.mouse.x, y: Input.mouse.y }, cam);
      let best = null, bd = 1e9; const hp = V3();
      for (const e of this.ents) if (e.alive && rc.ray.intersectSphere(new THREE.Sphere(e.c, 1.2), hp)) { const d = hp.distanceTo(cam.position); if (d < bd) { bd = d; best = e; } }
      let bestL = null;
      for (const L of this.lights) if (L.off <= 0 && rc.ray.intersectSphere(new THREE.Sphere(L.lamp, 1.4), hp)) { const d = hp.distanceTo(cam.position); if (d < bd) { bd = d; best = null; bestL = L; } }
      const end = best ? best.c.clone() : bestL ? bestL.lamp.clone() : (W.pick(Input.mouse.x, Input.mouse.y, 400) || cam.position.clone().addScaledVector(rc.ray.direction, 300));
      const from = cam.position.clone().add(V3(0, -3, 0));
      W.shots.spawn({ pos: from, vel: end.clone().sub(from).normalize().multiplyScalar(900), life: 1, team: 'v', color: 0xFFE39A, len: 6, width: 0.8 });
      Sfx.cannon(0.35); Sfx.noise(0.2, 0.2, 2400, 'bandpass');
      if (best) { this.hurt(best, 1, null); }
      if (bestL) { bestL.off = 12; fx.sparks(bestL.lamp, 16); Sfx.hit(); this.score(300, bestL.lamp); this.g.toast('SEARCHLIGHT OUT'); }
    }
    // camera
    if (r) this.camX = damp(this.camX, clamp(r.x, -70, 70), 2.2, dt);
    cam.position.lerp(V3(this.camX + 4, 30, 44), 1 - Math.exp(-3 * dt));
    cam.lookAt(this.camX + 8, 0, -6);
    W.focus.set(this.camX, 0, 0);
  }
  hitShot(s) {
    if (s.team === 'v' || s.team === 'p') return false;
    const r = this.runner;
    if (!this.over && r && (r.state === 'idle' || r.state === 'run') && segSphere(s.prev, s.pos, this.runnerCenter(r), r.crouch ? 0.42 : 0.6)) {
      this.killRunner('PRISONER SHOT');
      return true;
    }
    return false;
  }
  hud() {
    const r = this.runner, alive = r && (r.state === 'idle' || r.state === 'run');
    const marks = [];
    for (const e of this.ents) if (e.alive && e.type === 'guard') marks.push({ pos: e.c.clone().add(V3(0, 1.5, 0)), kind: 'target', label: '' });
    for (const L of this.lights) if (L.off <= 0) marks.push({ pos: L.lamp, kind: 'target', label: 'LIGHT' });
    marks.push({ pos: V3(G_GATE, 5, 0), kind: this.gateOpen > 0.95 ? 'goal' : 'warn', label: this.gateOpen > 0.95 ? 'GATE OPEN' : 'GATE LIVE' });
    marks.push({ pos: V3(G_SAFE + 5, 6, 0), kind: 'goal', label: 'TRUCK' });
    if (alive) marks.push({ pos: this.runnerCenter().add(V3(0, 1.6, 0)), kind: 'ally' });
    const inLight = alive && this.lights.some(L => L.off <= 0 && Math.hypot(r.x - L.pos.x, L.pos.z) < L.r + 1.5);
    const remaining = this.total - this.rescued - this.lost;
    return {
      objective: 'Get the prisoners to the truck',
      progress: this.rescued / this.need, progressLabel: `${this.rescued} / ${this.need} rescued`,
      stats: [['RESCUED', `${this.rescued}`], ['WAITING', `${Math.max(0, remaining - (alive ? 1 : 0))}`], ['RIFLE', this.reloadT > 0 ? 'reloading' : `${this.ammo} / 5`], ['RUNNER', !alive ? '—' : r.crouch ? 'DOWN' : r.moving ? 'RUNNING' : 'STILL']],
      meter: { label: 'RUNNER PROGRESS', value: alive ? (r.x - G_START) / (G_SAFE - G_START) : 0, good: true },
      heading: 0,
      blips: [...this.ents.filter(e => e.alive).map(e => ({ x: e.c.x, z: e.c.z, c: '#E4572E' })), { x: G_ROAD, z: this.carZ, c: '#FFC857', big: true }, ...(alive ? [{ x: r.x, z: 0, c: '#7FD1AE' }] : [])],
      radarRange: 110, radarCenter: V3(this.camX, 0, 0), cross: 'mouse', marks,
      warn: inLight ? (r.crouch ? 'IN THE LIGHT — STAY DOWN' : 'IN THE LIGHT — GET DOWN') : this.tgun.warn > 0 ? 'TOWER GUN' : null
    };
  }
}

/* ============================================================
   STAGE 9 — CANYON RUN
   Gunship pursuit down a twisting canyon: stop the
   commander's armoured train before it reaches the tunnel.
   ============================================================ */
const cxC = z => 70 * Math.sin(z * 0.0023) + 28 * Math.sin(z * 0.0061 + 1.3);
const hwC = z => 46 + 14 * Math.sin(z * 0.0047 + 0.7);
const CR_END = -3240, CR_FACE = -3300;
function canyonH(x, z) {
  const d = Math.abs(x - cxC(z)) - hwC(z);
  let h;
  if (d < 0) h = 2 + fbm(x * 0.05, z * 0.05) * 1.2 * smooth(0, -10, d);
  else h = 2 + smooth(0, 24, d) * (60 + 55 * fbm(x * 0.01, z * 0.01)) + fbm(x * 0.07, z * 0.07) * 6 * smooth(0, 8, d);
  return h + smooth(CR_FACE + 10, CR_FACE - 40, z) * 170;
}
const pathYaw = z => yawTo(cxC(z - 1) - cxC(z), -1);
function locoModel() {
  const g = new THREE.Group();
  g.add(box(3.4, 3.2, 11, mat(0x34352F), 0, 2.4, 0));
  g.add(box(3.6, 1.2, 12, mat(0x24251F), 0, 0.6, 0));
  g.add(box(3.5, 0.5, 11.2, mat(PAL.rust), 0, 1.6, 0));
  g.add(box(3.2, 1.6, 3, mat(0x2A2B26), 0, 4.6, 3.6));
  g.add(cyl(0.6, 2, mat(0x1E1F1B), 0, 4.8, -3.4));
  g.add(box(2.4, 0.4, 0.1, glow(0xFFE9A0), 0, 2.8, -5.55));
  return g;
}
function wagonModel(type) {
  const g = new THREE.Group();
  g.add(box(3.6, 1, 12, mat(0x2E2F2A), 0, 0.9, 0));
  if (type === 'aa') {
    for (const z of [-5, 5]) g.add(box(3.4, 1, 0.5, mat(0xA8996E), 0, 1.9, z));
    const tur = new THREE.Group(); tur.position.set(0, 1.6, 0);
    tur.add(cyl(1, 0.8, mat(0x4E5040)));
    const gun = new THREE.Group(); gun.position.y = 0.6; gun.rotation.x = 0.5;
    gun.add(cyl(0.12, 3.4, mat(PAL.steel), -0.3, 0, -1.7, 'z')); gun.add(cyl(0.12, 3.4, mat(PAL.steel), 0.3, 0, -1.7, 'z'));
    tur.add(gun); g.add(tur); g.userData.turret = tur;
  } else if (type === 'coach') {
    g.add(box(3.4, 3.2, 11, mat(0x4A3B2E), 0, 3, 0));
    g.add(box(3.5, 0.4, 11.2, mat(PAL.signal), 0, 4.2, 0));
    for (const z of [-3.5, 0, 3.5]) for (const x of [-1.72, 1.72]) g.add(box(0.05, 0.8, 1.6, glow(0xFFE0A0), x, 3.4, z));
  } else {
    g.add(box(3.4, 3, 11, mat(0x6E4A34), 0, 2.9, 0));
  }
  return g;
}

export class CanyonRun extends Stage {
  static meta = {
    code: 'CANYON RUN', name: 'The Pursuit',
    brief: 'The enemy commander has escaped the compound on an armoured train heading for the mountain tunnel. Take the gunship down the canyon and stop it: destroy the locomotive before the train reaches the tunnel. Its flak wagons fight back and there are guns on the rims. Fly low between the walls, and watch for the steel cables strung across the canyon.',
    controls: [['W / S', 'Climb / descend'], ['A / D', 'Slide left / right'], ['Shift / C', 'Boost / brake'], ['Mouse', 'Aim'], ['Click / Space', 'Chain gun'], ['Right click / F', 'Rockets']],
    health: 'AIRFRAME', atmos: {
      top: 0x4C7EA4, horizon: 0xE8CFA4, water: 0x6B5A44, sunDir: V3(0.5, 0.5, 0.4), sunCol: 0xFFE2B8,
      fogNear: 260, fogFar: 1300, waves: 0.0, hemiGround: 0x7A4E34
    }
  };
  build() {
    const W = this.W;
    W.terrainH = canyonH;
    this.add(makeTerrain(560, 3760, 112, 752, 0, -1560, canyonH, (x, z, y, c) => {
      const n = fbm(x * 0.06, z * 0.06);
      if (y < 4) c.set(0xB79468).lerp(new THREE.Color(0x9C7A55), n);
      else {
        const band = 0.5 + 0.5 * Math.sin(y * 0.45 + n * 3);
        c.set(0xA35E3A).lerp(new THREE.Color(0xC8956A), band * 0.8);
        if (y > 70) c.lerp(new THREE.Color(0x7E7F4E), smooth(70, 95, y));
      }
    }));
    // track bed (instanced)
    const segs = [];
    for (let z = 200; z > CR_FACE; z -= 12) segs.push(z);
    const bed = new THREE.InstancedMesh(GEO.box, mat(0x4E463E), segs.length);
    const rails = new THREE.InstancedMesh(GEO.box, mat(0x8A8A84, { metalness: 0.7, roughness: 0.4 }), segs.length * 2);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = V3();
    segs.forEach((z, i) => {
      const x = cxC(z), y = canyonH(x, z), yaw = pathYaw(z);
      q.setFromEuler(new THREE.Euler(0, yaw, 0));
      m4.compose(V3(x, y + 0.15, z), q, sc.set(3.6, 0.35, 12.6)); bed.setMatrixAt(i, m4);
      const R = rightOf(yaw);
      for (const s of [-1, 1]) { m4.compose(V3(x + R.x * s * 0.8, y + 0.4, z + R.z * s * 0.8), q, sc.set(0.15, 0.18, 12.6)); rails.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), m4); }
    });
    bed.receiveShadow = true; this.add(bed); this.add(rails);
    // tunnel portal
    { const zf = CR_FACE + 8, x = cxC(zf), y = canyonH(x, zf + 30);
      const p = this.add(new THREE.Group()); p.position.set(x, y, zf); p.rotation.y = pathYaw(zf);
      p.add(box(16, 16, 6, mat(PAL.concrete), 0, 8, 0)); p.add(box(8, 9, 6.2, mat(0x0E0F10), 0, 4.5, 0)); p.add(box(16, 1, 0.3, glow(0xE4572E), 0, 14, -3.2)); }
    // scenery: rocks & scrub on the floor
    for (let i = 0; i < 160; i++) {
      const z = rand(150, CR_FACE + 40), side = Math.random() < 0.5 ? -1 : 1;
      const x = cxC(z) + side * rand(8, hwC(z) - 4);
      const o = this.add(Models.rock(rand(1.5, 4), 0x8E6A4C)); o.position.set(x, canyonH(x, z) - 0.5, z);
    }
    // cables
    this.cables = [];
    for (let z = -260; z > CR_END + 100; z -= rand(280, 380)) {
      const hc = rand(14, 46), x = cxC(z), span = (hwC(z) + 45) * 2;
      const g = this.add(new THREE.Group());
      g.add(cyl(0.22, span, mat(0x1E1E1E), 0, 0, 0, 'x'));
      for (const k of [-0.3, -0.1, 0.1, 0.3]) g.add(ball(0.7, glow(k % 0.2 ? 0xE4572E : 0xEDE6D2), k * span, 0, 0, GEO.ball));
      g.position.set(x, hc, z);
      for (const s of [-1, 1]) { const px = x + s * span / 2; const pole = this.add(box(0.6, 12, 0.6, mat(0x3A3A36))); pole.position.set(px, Math.max(hc, canyonH(px, z)) - 4, z); }
      this.cables.push({ obj: g, z, hc, x, alive: true });
    }
    // rim guns
    const C = this.D.count;
    let side = 1;
    for (let z = -150; z > CR_END + 100; z -= 250 / C) {
      side *= -1;
      const x = cxC(z) + side * (hwC(z) + rand(16, 30)), y = canyonH(x, z);
      const o = this.add(Models.aaSite()); o.position.set(x, y, z);
      const e = { type: 'rim', obj: o, hp: 3, r: 4, alive: true, hittable: true, c: V3(x, y + 1.8, z), fireT: rand(1, 3), burst: 0, pts: 400, boom: 1.4 };
      e.onKill = en => { en.obj.children.forEach(ch => ch.material = mat(0x2C2B28)); this.fx.burn(en.obj, 20, 1.4, true, V3(0, 1, 0)); };
      this.ents.push(e);
    }
    // train
    const order = ['loco', 'aa', 'box', 'coach', 'aa', 'box', 'aa'];
    this.train = order.map((type, i) => {
      const o = this.add(type === 'loco' ? locoModel() : wagonModel(type));
      const hp = { loco: 16, aa: 5, box: 5, coach: 8 }[type];
      const e = { type: 'car', kind: type, obj: o, hp, max: hp, r: 7, alive: true, hittable: true, c: V3(), idx: i, fireT: rand(1, 3), burst: 0, pts: type === 'loco' ? 2500 : type === 'aa' ? 700 : 400, boom: 2.2 };
      e.onKill = en => { en.obj.children.forEach(ch => { if (ch.material && ch.material.isMeshStandardMaterial) ch.material = mat(0x2C2B28); }); this.fx.burn(en.obj, 120, 2.4, true, V3(0, 3, 0)); if (en.kind === 'loco') this.locoDown(); };
      this.ents.push(e);
      return e;
    });
    this.loco = this.train[0];
    this.tz = -420; this.tzStart = this.tz; this.vt = 26 + 4 * this.D.aggr; this.trainV = this.vt;
    // gunship
    this.heli = this.add(Models.heli(true));
    this.hz = 90; this.lat = 0; this.hy = 24; this.v = 46; this.vlat = 0; this.vy = 0; this.bumpCD = 0;
    this.mgCD = 0; this.rkCD = 0; this.pod = 1;
    this.playerR = 3.6; this.winT = -1;
    this.focus.set(cxC(40), 20, 40); this.previewR = 70; this.previewH = 26;
    this.update(0);
  }
  locoDown() {
    this.stopped = true;
    for (let i = 0; i < 5; i++) this.fx.explosion(this.loco.c.clone().add(V3(rand(-4, 4), rand(0, 4), rand(-6, 6))), 2.2);
    Sfx.bigBoom();
    this.g.banner('TRAIN STOPPED', 'The commander is fleeing into the gorge on foot');
    this.score(Math.round(this.health) * 40, this.loco.c);
    this.winT = 3;
  }
  update(dt) {
    this.t += dt;
    const W = this.W, fx = this.fx, cam = W.camera, on = !this.over;
    // flight
    const boost = on && Input.down('ShiftLeft', 'ShiftRight'), brake = on && Input.down('KeyC', 'ControlLeft');
    this.v = damp(this.v, this.failed ? 20 : boost ? 70 : brake ? 26 : 46, 1.2, dt);
    const latIn = on ? (Input.right ? 1 : 0) - (Input.left ? 1 : 0) : 0;
    const upIn = on ? (Input.up ? 1 : 0) - (Input.back ? 1 : 0) : 0;
    this.vlat = damp(this.vlat, latIn * 26, 3, dt);
    this.vy = damp(this.vy, this.failed ? -14 : upIn * 18, 3, dt);
    const prevZ = this.hz;
    this.hz -= this.v * dt; this.hz = Math.max(this.hz, CR_FACE + 60);
    this.lat = clamp(this.lat + this.vlat * dt, -(hwC(this.hz) + 50), hwC(this.hz) + 50);
    this.hy = clamp(this.hy + this.vy * dt, 4, 150);
    let x = cxC(this.hz) + this.lat;
    const gH = Math.max(canyonH(x, this.hz), canyonH(x - 4, this.hz), canyonH(x + 4, this.hz), canyonH(x, this.hz - 6));
    this.bumpCD -= dt;
    if (this.hy < gH + 3) {
      if (on && this.bumpCD <= 0) { this.bumpCD = 0.7; this.damage(13, V3(x, this.hy, this.hz)); fx.dust(V3(x, gH, this.hz), 1.2, 0xB08460); Sfx.hurt(); W.shake += 0.8; }
      this.hy = gH + 3.5; this.vy = Math.max(this.vy, 5);
      if (gH > 10) { this.lat *= 0.85; this.vlat = -this.vlat * 0.4; }
      x = cxC(this.hz) + this.lat;
    }
    // cables
    for (const cb of this.cables) {
      if (!cb.alive) continue;
      if (prevZ > cb.z && this.hz <= cb.z && Math.abs(this.hy - cb.hc) < 3.4) {
        cb.alive = false; cb.obj.visible = false;
        fx.sparks(V3(x, cb.hc, cb.z), 20); Sfx.hit(); Sfx.hurt();
        if (on) { this.damage(28, V3(x, cb.hc, cb.z)); this.g.toast('CABLE STRIKE'); }
      }
    }
    const yaw = pathYaw(this.hz);
    const pos = V3(x, this.hy, this.hz);
    this.heli.position.copy(pos);
    this.heli.rotation.set(-0.12 - (this.v - 46) * 0.004 + this.vy * 0.004, yaw, -this.vlat * 0.018, 'YXZ');
    this.heli.userData.rotor.rotation.y += dt * 32; this.heli.userData.tailRotor.rotation.x += dt * 40;
    this.playerC.copy(pos);
    this.focus.copy(pos);
    Sfx.setEngine(52 + this.v * 0.4, 0.08, 300 + this.v * 4);
    if (this.hy - gH < 12 && Math.random() < 0.5) fx.dust(V3(x + rand(-4, 4), gH + 0.5, this.hz + rand(-4, 4)), 0.5, 0xC09A70);

    // aim & weapons
    let aim = Input.mouse.inside ? W.pick(Input.mouse.x, Input.mouse.y, 900) : null;
    if (!aim) {
      const rc = new THREE.Raycaster(); rc.setFromCamera({ x: Input.mouse.inside ? Input.mouse.x : 0, y: Input.mouse.inside ? Input.mouse.y : 0 }, cam);
      aim = cam.position.clone().addScaledVector(rc.ray.direction, 400);
    }
    this.aim = aim;
    this.mgCD -= dt; this.rkCD -= dt;
    const hv = fwd(yaw).multiplyScalar(this.v);
    if (on && Input.fire && this.mgCD <= 0) {
      this.mgCD = 0.07;
      const m = this.heli.localToWorld(V3(0, -1.4, -4));
      const v = aim.clone().add(V3(rand(-1.5, 1.5), rand(-1.5, 1.5), rand(-1.5, 1.5))).sub(m).normalize().multiplyScalar(420).add(hv);
      W.shots.spawn({ pos: m, vel: v, life: 2.2, team: 'p', dmg: 0.35, color: 0xFFC857, len: 6, r: 0.5 });
      fx.muzzle(m, 0.7); Sfx.mg(0.7);
    }
    if (on && Input.alt && this.rkCD <= 0) {
      this.rkCD = 0.45; this.pod *= -1;
      const m = this.heli.localToWorld(V3(this.pod * 2, -0.6, -1));
      const v = aim.clone().sub(m).normalize().multiplyScalar(200).add(hv);
      W.shots.spawn({ pos: m, vel: v, life: 4, team: 'p', kind: 'rocket', dmg: 3, r: 1.2, trail: true, splash: 1, data: { rocket: true } });
      Sfx.rocket();
    }

    // train
    if (this.stopped) this.trainV = damp(this.trainV, 0, 0.8, dt);
    this.tz -= this.trainV * dt;
    for (const e of this.train) {
      const z = this.tz + e.idx * 13.2, tx = cxC(z), ty = canyonH(tx, z) + 0.5;
      e.obj.position.set(tx, ty, z); e.obj.rotation.y = pathYaw(z);
      e.c.set(tx, ty + 2.4, z);
      if (e.kind === 'loco' && e.alive && Math.random() < 0.7) fx.spawn({ pos: e.obj.localToWorld(V3(0, 6, -3.4)), vel: V3(rand(-1, 1), rand(4, 7), rand(-1, 1)).addScaledVector(fwd(e.obj.rotation.y), -this.trainV * 0.6), life: 2.4, s0: 2, s1: 7, c0: 0x3A3834, c1: 0x8A857C, a: 0.6, drag: 0.6 });
    }
    if (on && !this.stopped && this.tz <= CR_END) this.failed = 'The train reached the tunnel and the commander escaped.';
    if (this.winT >= 0) { this.winT -= dt; if (this.winT < 0) this.win(); }

    // enemy guns
    const P = this.playerC;
    const pv = fwd(yaw).multiplyScalar(this.v).add(V3(rightOf(yaw).x * this.vlat, this.vy, rightOf(yaw).z * this.vlat));
    const high = this.hy - canyonH(x, this.hz) > 85;
    for (const e of this.ents) {
      if (!e.alive || (e.type === 'car' && e.kind !== 'aa')) continue;
      const d = e.c.distanceTo(P);
      const range = e.type === 'rim' ? 340 : 280;
      if (e.obj.userData.turret) e.obj.userData.turret.rotation.y = angDiff(e.obj.rotation.y, yawTo(P.x - e.c.x, P.z - e.c.z));
      e.fireT -= dt * this.D.aggr * (high ? 2 : 1);
      if (on && e.fireT <= 0 && e.burst <= 0 && d < range) { e.burst = 5; e.bt = 0; }
      if (e.burst > 0) {
        e.bt -= dt;
        if (e.bt <= 0) {
          e.bt = 0.12; e.burst--;
          const from = e.c.clone().add(V3(0, 1, 0));
          const tof = d / 260;
          const lead = P.clone().addScaledVector(pv, tof).add(V3(rand(-7, 7), rand(-7, 7), rand(-7, 7)));
          W.shots.spawn({ pos: from, vel: lead.sub(from).normalize().multiplyScalar(260), life: 2.2, team: 'e', dmg: 1.1, color: 0xFF8A50, len: 4, width: 0.9, r: 0.3 });
          fx.muzzle(from, 0.9); Sfx.flak(0.4 * Sfx.att(d, 120));
          if (e.burst <= 0) e.fireT = rand(2.5, 4.5);
        }
      }
    }

    // camera
    const F = fwd(yaw);
    const cp = pos.clone().addScaledVector(F, -28); cp.y += 12;
    cp.y = Math.max(cp.y, canyonH(cp.x, cp.z) + 3);
    cam.position.lerp(cp, 1 - Math.exp(-4 * dt));
    cam.lookAt(pos.clone().addScaledVector(F, 45).add(V3(0, -1, 0)));
  }
  hitShot(s) {
    if (s.team === 'p' && s.data.rocket) {
      for (const e of this.ents) {
        if (!e.alive || !e.hittable) continue;
        if (segSphere(s.prev, s.pos, e.c, e.r)) { this.fx.explosion(s.pos, 1.2); Sfx.boom(); this.hurt(e, s.dmg, s); this.blast(s.pos, 6, 1, 'p'); return true; }
      }
      return false;
    }
    return super.hitShot(s);
  }
  onImpact(s, water) {
    if (s.kind === 'rocket') {
      this.fx.explosion(s.pos, 1, { noDebris: true }); Sfx.boom(Sfx.att(s.pos.distanceTo(this.W.camera.position), 90));
      this.blast(s.pos, 7, 2, 'p');
    } else this.W.defaultImpact(s, water);
  }
  hud() {
    const marks = [];
    if (this.aim) marks.push({ pos: this.aim, kind: 'aim' });
    let cableWarn = null;
    for (const cb of this.cables) {
      if (!cb.alive) continue;
      const ahead = this.hz - cb.z;
      if (ahead > 0 && ahead < 320) {
        marks.push({ pos: V3(cb.x, cb.hc, cb.z), kind: 'warn', label: `CABLE ${Math.round(cb.hc)} m` });
        if (ahead < 140 && Math.abs(this.hy - cb.hc) < 8) cableWarn = 'CABLE AHEAD — CHANGE ALTITUDE';
      }
    }
    for (const e of this.train) if (e.alive && e.c.distanceTo(this.playerC) < 700) marks.push({ pos: e.c.clone().add(V3(0, 4, 0)), kind: 'target', label: e.kind === 'loco' ? `LOCO ${Math.round(e.hp / e.max * 100)}%` : e.kind === 'aa' ? 'FLAK' : '' });
    for (const e of this.ents) if (e.alive && e.type === 'rim' && e.c.distanceTo(this.playerC) < 380) marks.push({ pos: e.c.clone().add(V3(0, 3, 0)), kind: 'target', label: 'GUN' });
    const ground = canyonH(this.heli.position.x, this.hz);
    const left = Math.max(0, Math.round(this.tz - CR_END));
    return {
      objective: this.stopped ? 'Train stopped' : 'Stop the train before the tunnel',
      progress: 1 - this.loco.hp / this.loco.max, progressLabel: this.stopped ? 'Locomotive destroyed' : `Train ${left} m from the tunnel`,
      stats: [['SPEED', `${Math.round(this.v * 3.6)} km/h`], ['ALT', `${Math.round(this.hy - ground)} m`], ['GAP', `${Math.round(this.hz - this.tz)} m`], ['ROCKETS', this.rkCD > 0 ? 'loading' : 'ready']],
      meter: { label: 'TRAIN TO TUNNEL', value: clamp((this.tz - CR_END) / (this.tzStart - CR_END), 0, 1), warn: (this.tz - CR_END) / (this.tzStart - CR_END) < 0.25 },
      heading: pathYaw(this.hz),
      blips: this.ents.filter(e => e.alive).map(e => ({ x: e.c.x, z: e.c.z, c: e.type === 'car' ? (e.kind === 'loco' ? '#FFC857' : '#E4572E') : '#C97A4E', big: e.kind === 'loco' })),
      radarRange: 700, cross: 'mouse', marks,
      warn: cableWarn || (this.hy - ground > 85 ? 'TOO HIGH — RADAR LOCK' : null)
    };
  }
}

/* ============================================================
   STAGE 10 — RAVINE DUEL
   The final confrontation: you and the commander on opposite
   ledges of a gorge, throwing knives across the river.
   ============================================================ */
const LX = [11.3, 15.9, 20.5], LY = [3, 8, 13];
function duelH(x, z) {
  const az = Math.abs(z);
  const ax = Math.abs(x) + (fbm(z * 0.06 + (x > 0 ? 9 : 0), 1.7) - 0.5) * 6 * smooth(6, 30, az);
  let h = -5 + smooth(8.6, 9.3, ax) * 8 + smooth(13.3, 13.9, ax) * 5 + smooth(17.8, 18.4, ax) * 5 + smooth(22.6, 25, ax) * (18 + 16 * fbm(x * 0.05, z * 0.05));
  h += fbm(x * 0.2, z * 0.2) * 1.4 * smooth(5, 14, az);
  h -= smooth(6, 16, z) * Math.max(0, h + 4) * 0.85; // the gorge opens out toward the viewer
  return h;
}
function duelist(coat, accent, hat) {
  const g = new THREE.Group();
  const legM = mat(0x2E2C26);
  const l1 = box(0.22, 0.9, 0.22, legM, 0, 0.45, -0.15), l2 = box(0.22, 0.9, 0.22, legM, 0, 0.45, 0.15);
  g.add(l1, l2);
  const upper = new THREE.Group(); upper.position.y = 0.9; g.add(upper);
  upper.add(box(0.36, 0.8, 0.62, mat(coat), 0, 0.4, 0));
  upper.add(box(0.38, 0.1, 0.64, mat(accent), 0, 0.06, 0));
  upper.add(ball(0.2, mat(0xC9A27E), 0, 1.0, 0));
  const h = cyl(0.24, 0.14, mat(hat), 0, 1.16, 0); upper.add(h);
  const arm = side => {
    const p = new THREE.Group(); p.position.set(0, 0.72, side * 0.4);
    p.add(box(0.16, 0.7, 0.16, mat(coat), 0, -0.35, 0));
    upper.add(p); return p;
  };
  const armR = arm(1), armL = arm(-1);
  const knife = new THREE.Group();
  knife.add(box(0.05, 0.42, 0.03, mat(0xD8DCDC, { metalness: 0.8, roughness: 0.25 }), 0, -0.25, 0));
  knife.add(box(0.07, 0.16, 0.05, mat(0x3A2A1E), 0, 0.02, 0));
  knife.position.y = -0.7; armR.add(knife);
  g.scale.setScalar(1.35);
  g.userData = { legs: [l1, l2], upper, armR, armL, knife };
  return g;
}
function knifeModel() {
  const g = new THREE.Group();
  g.add(box(0.75, 0.07, 0.04, mat(0xDDE2E2, { metalness: 0.8, roughness: 0.2 }), 0.25, 0, 0));
  g.add(box(0.28, 0.1, 0.07, mat(0x3A2A1E), -0.25, 0, 0));
  g.scale.setScalar(1.5);
  return g;
}

export class RavineDuel extends Stage {
  static meta = {
    code: 'RAVINE DUEL', name: 'The Last Stand',
    brief: 'The commander has run out of road. You face each other across the gorge, each on a cliff of three ledges, with only knives left. Pick a ledge to throw at, hold to wind up and release to throw. A harder throw flies faster and flatter, but takes longer to wind up. When a knife comes at your ledge, duck under it or climb to another ledge. Knives that meet in the air knock each other away.',
    controls: [['W / S', 'Climb / drop a ledge'], ['Mouse / Q / E', 'Choose target ledge'], ['Hold & release Click / Space', 'Throw'], ['Right click / Shift / C', 'Duck (hold)']],
    health: 'STAMINA', atmos: {
      top: 0x34546E, horizon: 0xE9A46A, water: 0x2A5560, sunDir: V3(-0.35, 0.3, 0.9), sunCol: 0xFFB878, sunI: 2.4,
      fogNear: 70, fogFar: 420, waves: 0.18, hemiSky: 0xD8C0A0, hemiGround: 0x4A3A2E, hemiI: 0.9, exposure: 1.1
    }
  };
  build() {
    const W = this.W;
    W.terrainH = duelH;
    this.add(makeTerrain(240, 260, 480, 130, 0, -60, duelH, (x, z, y, c) => {
      const n = fbm(x * 0.12, z * 0.12);
      c.set(0x8A6E54).lerp(new THREE.Color(0x6E5A48), n);
      if (y > 18) c.lerp(new THREE.Color(0x6A7044), smooth(18, 30, y) * 0.8);
      if (Math.abs(z) < 5 && [3, 8, 13].some(l => Math.abs(y - l) < 0.05)) c.lerp(new THREE.Color(0xB09474), 0.4);
    }));
    for (let i = 0; i < 40; i++) {
      const s = Math.random() < 0.5 ? -1 : 1, x = s * rand(26, 70), z = rand(-120, 30);
      if (Math.abs(z) < 12) continue;
      const p = this.add(Models.palm(rand(6, 10))); p.position.set(x, duelH(x, z), z);
    }
    for (let i = 0; i < 30; i++) {
      const x = (Math.random() < 0.5 ? -1 : 1) * rand(10, 40), z = rand(-120, 20);
      if (Math.abs(z) < 7) continue;
      const r = this.add(Models.rock(rand(1, 3), 0x7A6450)); r.position.set(x, duelH(x, z) - 0.3, z);
    }
    // rope bridge remains, for drama
    for (const z of [-24]) {
      const g = this.add(new THREE.Group());
      g.add(box(40, 0.15, 2.2, mat(0x6B5034), 0, 10.6, z));
      for (let x = -19; x <= 19; x += 1.4) g.add(box(0.3, 0.18, 2.4, mat(0x5A4028), x, 10.6 + Math.cos(x * 0.08) * 0.0, z));
      g.children.forEach(ch => { ch.position.y -= Math.cos(ch.position.x / 20 * Math.PI / 2) * 1.8; });
      g.rotation.z = 0.12;
    }
    const mk = (side, coat, accent, hat) => {
      const o = this.add(duelist(coat, accent, hat));
      if (side > 0) o.rotation.y = Math.PI;
      return { side, obj: o, ledge: 1, from: 1, moveT: 0, crouch: false, charge: 0, cd: 0.8, hp: 5, max: 5, hitT: 0, throwT: 0, fallen: false, x: 0, y: 0 };
    };
    this.pl = mk(-1, 0x55613A, 0x3E472A, 0x3E472A);
    this.en = mk(1, 0x34363A, PAL.signal, 0x8E3B24);
    this.pl.hp = this.pl.max = this.D.dmg < 0.8 ? 6 : 5;
    this.en.hp = this.en.max = 5 + (this.g.tour - 1);
    this.en.ai = { throwT: 2.5, want: 0.6, moveT: rand(3, 6), dodge: null };
    this.knives = []; this.target = 1; this.lastMouse = { x: 9, y: 9 };
    this.endT = -1;
    this.health = 100;
    this.focus.set(0, 8, 0);
    this.updateFighter(this.pl, 0); this.updateFighter(this.en, 0);
  }
  preview(dt) {
    this.t += dt;
    const cam = this.W.camera;
    cam.position.set(Math.sin(this.t * 0.25) * 10, 12 + Math.sin(this.t * 0.2) * 2, 30);
    cam.lookAt(0, 8, 0);
    this.W.focus.set(0, 0, 0);
  }
  die(reason) { if (!this.over) this.failed = reason; }
  fighterPos(f) {
    const k = f.moveT > 0 ? 1 - f.moveT / 0.45 : 1;
    const x = lerp(LX[f.from], LX[f.ledge], k) * f.side;
    const y = lerp(LY[f.from], LY[f.ledge], k) + Math.sin(k * Math.PI) * 1.6;
    return V3(x, y, 0);
  }
  spheres(f) {
    const p = this.fighterPos(f);
    if (f.crouch) return [V3(p.x - f.side * 0.6, p.y + 1.0, 0), 0.65];
    return [V3(p.x, p.y + 1.75, 0), 0.8, V3(p.x, p.y + 2.65, 0), 0.38];
  }
  ready(f) { return f.moveT <= 0 && !f.crouch && f.cd <= 0 && !f.fallen && !this.over; }
  move(f, dir) {
    const nl = clamp(f.ledge + dir, 0, 2);
    if (nl === f.ledge || f.moveT > 0 || f.fallen) return;
    f.from = f.ledge; f.ledge = nl; f.moveT = 0.45; f.charge = 0;
    Sfx.noise(0.15, 0.08, 900);
  }
  throwKnife(f, ledge, power) {
    const p = this.fighterPos(f);
    const from = V3(p.x - f.side * 0.6, p.y + 2.5, 0.5);
    const to = V3(-f.side * LX[ledge], LY[ledge] + 1.75, 0.5);
    const T = lerp(1.35, 0.55, power);
    const g = 18;
    const vel = V3((to.x - from.x) / T, (to.y - from.y + 0.5 * g * T * T) / T, 0);
    const o = this.add(knifeModel());
    o.position.copy(from);
    this.knives.push({ obj: o, pos: from, prev: from.clone(), vel, g, owner: f, tl: ledge, T, t: 0, state: 'fly', spin: -f.side * rand(14, 18) });
    f.cd = 0.55; f.throwT = 0.25; f.charge = 0;
    Sfx.noise(0.3, 0.12, 1800, 'bandpass', 0, 1.4);
  }
  hitFighter(f, k) {
    f.hp--; f.hitT = 0.4;
    const sp = this.spheres(f)[0];
    this.fx.dust(sp, 0.5, 0x8E3B24); this.fx.sparks(sp, 4);
    if (f === this.pl) { this.g.hurt(20, sp); this.health = 100 * f.hp / f.max; }
    else { Sfx.hit(); Sfx.tone(160, 0.25, 'square', 0.1, -60); this.score(300, sp.clone().add(V3(0, 1.5, 0))); }
    if (f.hp <= 0) {
      f.fallen = true; f.fallV = V3(-f.side * 7, 5, 0); f.fallP = this.fighterPos(f);
      if (f === this.en) { this.g.banner('THE COMMANDER FALLS', 'The war is over'); this.score(2000 + this.pl.hp * 400, sp); this.endT = 3; }
      else { this.endT = 2; }
    }
  }
  updateFighter(f, dt) {
    f.cd -= dt; f.throwT -= dt; f.hitT -= dt;
    if (f.moveT > 0) f.moveT = Math.max(0, f.moveT - dt);
    const ud = f.obj.userData;
    if (f.fallen) {
      f.fallV.y -= 18 * dt; f.fallP.addScaledVector(f.fallV, dt);
      f.obj.position.copy(f.fallP);
      f.obj.rotation.z += dt * 3 * -f.side;
      if (f.fallP.y < 0 && !f.splashed) { f.splashed = true; this.fx.splash(V3(f.fallP.x, 0, 0), 1.4); Sfx.splash(); }
      if (f.fallP.y < -6) f.obj.visible = false;
      return;
    }
    const p = this.fighterPos(f);
    f.obj.position.copy(p);
    ud.upper.position.y = damp(ud.upper.position.y, f.crouch ? 0.42 : 0.9, 18, dt);
    ud.upper.rotation.z = damp(ud.upper.rotation.z, (f.crouch ? -1.05 : 0) + (f.hitT > 0 ? 0.35 : 0), 16, dt);
    for (const l of ud.legs) { l.scale.y = damp(l.scale.y, f.crouch ? 0.45 : 0.9, 18, dt); l.position.y = l.scale.y / 2; }
    let armZ = 0.15;
    if (f.charge > 0) armZ = -(0.6 + f.charge * 2.0);
    else if (f.throwT > 0) armZ = 1.3;
    ud.armR.rotation.z = damp(ud.armR.rotation.z, armZ, 20, dt);
    ud.knife.visible = f.cd <= 0.2;
  }
  update(dt) {
    this.t += dt;
    const W = this.W, fx = this.fx, cam = W.camera, on = !this.over;
    const pl = this.pl, en = this.en;
    // player input
    if (on && !pl.fallen) {
      if (Input.hit('KeyW') || Input.hit('ArrowUp')) this.move(pl, 1);
      if (Input.hit('KeyS') || Input.hit('ArrowDown')) this.move(pl, -1);
      pl.crouch = Input.alt || Input.down('ShiftLeft', 'ShiftRight', 'KeyC');
      if (pl.crouch) pl.charge = 0;
      if (Input.hit('KeyE')) this.target = Math.min(2, this.target + 1);
      if (Input.hit('KeyQ')) this.target = Math.max(0, this.target - 1);
      if (Input.mouse.inside && (Math.abs(Input.mouse.x - this.lastMouse.x) + Math.abs(Input.mouse.y - this.lastMouse.y) > 0.002)) {
        this.lastMouse = { x: Input.mouse.x, y: Input.mouse.y };
        let best = 1, bd = 1e9;
        for (let i = 0; i < 3; i++) {
          const v = V3(LX[i], LY[i] + 1.75, 0).project(cam);
          const d = Math.abs(v.y - Input.mouse.y) + Math.abs(v.x - Input.mouse.x) * 0.3;
          if (d < bd) { bd = d; best = i; }
        }
        this.target = best;
      }
      if (Input.fire && (this.ready(pl) || pl.charge > 0) && !pl.crouch && pl.moveT <= 0) pl.charge = Math.min(1, pl.charge + dt / 0.85);
      else if (pl.charge > 0) { this.throwKnife(pl, this.target, Math.max(0.12, pl.charge)); }
    }
    // commander AI
    if (on && !en.fallen) {
      const ai = en.ai, A = this.D.aggr;
      // dodge incoming
      for (const k of this.knives) {
        if (k.owner !== pl || k.state !== 'fly' || k.seen) continue;
        k.seen = true;
        if (k.tl !== en.ledge) continue;
        const left = k.T - k.t;
        if (Math.random() < clamp(0.25 + 0.32 * A - (1 - left) * 0.2, 0.1, 0.88)) {
          const react = rand(0.15, 0.4) / A;
          ai.dodge = { t: react, kind: left - react > 0.5 && Math.random() < 0.45 ? 'move' : 'duck', until: k };
        }
      }
      if (ai.dodge) {
        ai.dodge.t -= dt;
        if (ai.dodge.t <= 0 && !ai.dodge.done) {
          ai.dodge.done = true;
          if (ai.dodge.kind === 'move') this.move(en, en.ledge === 2 ? -1 : en.ledge === 0 ? 1 : (Math.random() < 0.5 ? -1 : 1));
          else en.crouch = true;
          en.charge = 0;
        }
        if (ai.dodge.done && ai.dodge.until.state !== 'fly') { en.crouch = false; ai.dodge = null; }
      }
      if (!ai.dodge) {
        ai.moveT -= dt;
        if (ai.moveT <= 0 && en.charge === 0) { ai.moveT = rand(2.5, 6) / A; this.move(en, Math.random() < 0.5 ? -1 : 1); }
        ai.throwT -= dt * A;
        if (ai.throwT <= 0 && (this.ready(en) || en.charge > 0)) {
          en.charge = Math.min(1, en.charge + dt / 0.85);
          if (en.charge >= ai.want) {
            let tl = pl.ledge;
            if (Math.random() < 0.2 / A) tl = clamp(tl + (Math.random() < 0.5 ? -1 : 1), 0, 2);
            this.throwKnife(en, tl, en.charge);
            ai.throwT = rand(1.3, 2.6); ai.want = rand(0.3, 0.95);
          }
        }
      }
    }
    this.updateFighter(pl, dt); this.updateFighter(en, dt);

    // knives
    for (let i = this.knives.length - 1; i >= 0; i--) {
      const k = this.knives[i];
      k.t += dt;
      if (k.state === 'stuck') { if (k.t > 4) { W.root.remove(k.obj); this.knives.splice(i, 1); } continue; }
      k.prev.copy(k.pos);
      k.vel.y -= k.g * dt;
      k.pos.addScaledVector(k.vel, dt);
      k.obj.position.copy(k.pos);
      k.obj.rotation.z += k.spin * dt;
      if (k.state === 'fly') {
        const tgt = k.owner === pl ? en : pl;
        if (!tgt.fallen) {
          const s = this.spheres(tgt);
          let hit = false;
          for (let j = 0; j < s.length; j += 2) if (segSphere(k.prev, k.pos, s[j], s[j + 1])) hit = true;
          if (hit) { this.hitFighter(tgt, k); W.root.remove(k.obj); this.knives.splice(i, 1); continue; }
        }
        for (const o of this.knives) {
          if (o === k || o.state !== 'fly' || o.owner === k.owner) continue;
          if (o.pos.distanceTo(k.pos) < 0.9) {
            for (const q of [o, k]) { q.state = 'tumble'; q.vel.set(-q.vel.x * 0.2, 6, rand(-2, 2)); q.spin *= 2; }
            fx.sparks(k.pos, 14); Sfx.tone(2600, 0.18, 'triangle', 0.09, -900); Sfx.tone(3400, 0.12, 'triangle', 0.05, -1200);
            if (on) { this.score(250, k.pos); this.g.toast('KNIVES CLASH'); }
          }
        }
      }
      if (k.pos.y < duelH(k.pos.x, 0) + 0.1 && k.pos.y > 0.2) { k.state = 'stuck'; k.t = 0; fx.dust(k.pos, 0.25, 0x9A7A5A); Sfx.tone(900, 0.06, 'square', 0.05); continue; }
      if (k.pos.y < 0) { fx.plink(k.pos); W.root.remove(k.obj); this.knives.splice(i, 1); }
    }
    // outcome
    if (this.endT >= 0 && on) {
      this.endT -= dt;
      if (this.endT < 0) { if (en.fallen) this.win(); else this.failed = 'You were struck down in the gorge.'; }
    }
    // camera
    const px = this.fighterPos(pl).x * 0.12;
    cam.position.set(px + Math.sin(this.t * 0.3) * 0.5, 9.5, 24);
    cam.lookAt(px * 0.5, 8.2, 0);
    W.focus.set(0, 0, 0);
  }
  hitShot() { return false; }
  hud() {
    const pl = this.pl, en = this.en;
    const marks = [{ pos: V3(LX[this.target], LY[this.target] + 1.75, 0), kind: 'aim' }];
    let incoming = false;
    for (const k of this.knives) if (k.owner === en && k.state === 'fly' && k.tl === pl.ledge) incoming = true;
    return {
      objective: 'Defeat the commander',
      progress: (en.max - en.hp) / en.max, progressLabel: `${en.max - en.hp} / ${en.max} hits landed`,
      stats: [['YOU', '◆'.repeat(Math.max(0, pl.hp))], ['COMMANDER', '◆'.repeat(Math.max(0, en.hp))], ['LEDGE', ['LOW', 'MIDDLE', 'HIGH'][pl.ledge]], ['TARGET', ['LOW', 'MIDDLE', 'HIGH'][this.target]]],
      meter: { label: pl.charge > 0 ? 'WIND-UP' : 'THROW POWER', value: pl.charge, good: pl.charge > 0.7 },
      heading: 0, blips: [{ x: en.obj.position.x, z: 0, c: '#E4572E', big: true }], radarRange: 40, radarCenter: V3(0, 0, 0),
      cross: 'none', marks, warn: incoming ? (pl.crouch ? 'INCOMING — STAY DOWN' : 'INCOMING — DUCK OR MOVE') : null
    };
  }
}

/* ------------------------------------------------------------
   The full ten-stage running order
   ------------------------------------------------------------ */
export const CAMPAIGN = [StraitRun, SkyShield, DeepWater, Broadside, Landfall, CoveringFire, Gauntlet, Extraction, CanyonRun, RavineDuel];

/* ============================================================
   LANDFALL — the campaign, part one: base stage and stages 1, 2, 4, 5, 8
   ============================================================ */
import * as THREE from 'three';
import { rand, randi, clamp, lerp, damp, dampAngle, angDiff, smooth, fbm, pick, segSphere, V3, Input, Sfx } from './core.js';
import { Models, makeTerrain, Ocean, PAL, mat, glow, box, cyl } from './world.js';

const fwd = yaw => V3(-Math.sin(yaw), 0, -Math.cos(yaw));
const rightOf = yaw => V3(Math.cos(yaw), 0, -Math.sin(yaw));
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

/* ballistic launch from a to b with horizontal speed hs and gravity g */
function ballistic(a, b, g, hs) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  const t = Math.max(0.25, dist / hs);
  const vy = (b.y - a.y + 0.5 * g * t * t) / t;
  return { vel: V3(dx / t, vy, dz / t), t };
}

/* ------------------------------------------------------------
   Base stage
   ------------------------------------------------------------ */
class Stage {
  constructor(game) {
    this.g = game; this.W = game.world; this.fx = this.W.fx; this.D = game.D;
    this.health = 100; this.complete = false; this.failed = null;
    this.t = 0; this.ents = []; this.focus = V3();
    this.playerC = V3(); this.playerR = 3;
    this.kills = 0;
  }
  add(o) { this.W.root.add(o); return o; }
  get over() { return this.complete || this.failed; }
  damage(n, pos) {
    if (this.over) return;
    this.health -= n * this.D.dmg;
    this.g.hurt(n, pos);
    if (this.health <= 0) { this.health = 0; this.die(); }
  }
  heal(n) { this.health = Math.min(100, this.health + n); }
  die(reason = 'Your unit was destroyed.') {
    if (this.over) return;
    this.failed = reason;
    this.fx.explosion(this.playerC, 2.2);
    Sfx.bigBoom();
  }
  win() {
    if (this.over) return;
    this.complete = true;
    Sfx.clear();
  }
  score(n, pos) { this.g.addScore(n, pos); }
  /* default player-shot vs entity / enemy-shot vs player test */
  hitShot(s) {
    if (s.team === 'p') {
      for (const e of this.ents) {
        if (!e.alive || !e.hittable) continue;
        if (segSphere(s.prev, s.pos, e.c, e.r)) { this.hurt(e, s.dmg, s); return !s.pierce; }
      }
    } else if (!this.over && segSphere(s.prev, s.pos, this.playerC, this.playerR)) {
      this.fx.sparks(s.pos, 6); Sfx.hit();
      if (s.kind === 'shell') { this.fx.explosion(s.pos, 0.9, { noDebris: true }); Sfx.boom(); }
      this.damage(s.dmg, s.pos);
      return true;
    }
    return false;
  }
  hurt(e, dmg, s) {
    e.hp -= dmg;
    this.fx.sparks(s ? s.pos : e.c, 4);
    if (e.hp <= 0) this.kill(e);
    else Sfx.hit();
  }
  kill(e) {
    e.alive = false; this.kills++;
    if (e.boom !== 0) {
      this.fx.explosion(e.c.clone(), e.boom ?? 1.2);
      Sfx.boom(Sfx.att(e.c.distanceTo(this.W.camera.position), 200));
    }
    if (e.pts) this.score(e.pts, e.c);
    if (e.onKill) e.onKill(e);
    else if (e.obj) { e.obj.visible = false; }
  }
  blast(pos, radius, dmg, team = 'e') {
    if (team === 'e') {
      const d = pos.distanceTo(this.playerC);
      if (d < radius) this.damage(dmg * (1 - d / radius * 0.6), pos);
    } else {
      for (const e of this.ents) {
        if (!e.alive || !e.hittable) continue;
        const d = pos.distanceTo(e.c);
        if (d < radius + e.r * 0.5) this.hurt(e, dmg * (1 - clamp(d / (radius + e.r), 0, 0.7)), null);
      }
    }
  }
  preview(dt) {
    this.t += dt;
    const a = this.t * 0.12 + 0.6, cam = this.W.camera;
    const R = this.previewR ?? 60, H = this.previewH ?? 22;
    cam.position.set(this.focus.x + Math.sin(a) * R, this.focus.y + H, this.focus.z + Math.cos(a) * R);
    cam.lookAt(this.focus);
    this.W.focus.copy(this.focus);
  }
  blipsFrom(list, color, range) {
    const out = [];
    for (const e of list) if (e.alive) out.push({ x: e.c.x, z: e.c.z, c: color });
    return out;
  }
}

/* ============================================================
   STAGE 1 — STRAIT RUN
   Fast attack craft runs a fortified channel: mines, patrol
   boats, cliff batteries and torpedo spreads.
   ============================================================ */
const chanX = z => 55 * Math.sin(z * 0.0045) + 25 * Math.sin(z * 0.013 + 1);
const chanHW = z => 50 + 14 * Math.sin(z * 0.007 + 2) + smooth(-160, 80, z) * 220 + smooth(-2050, -2300, z) * 260;
function straitH(x, z) {
  const d = Math.abs(x - chanX(z)) - chanHW(z);
  if (d < 0) return -7;
  return -7 + smooth(0, 26, d) * (24 + 42 * fbm(x * 0.012, z * 0.012)) + fbm(x * 0.08, z * 0.08) * 3 * smooth(0, 12, d);
}

export class StraitRun extends Stage {
  static meta = {
    code: 'STRAIT RUN', name: 'The Narrows',
    brief: 'The only way into the bay is a fortified channel between the cliffs. Take the fast attack craft through it. Expect drifting mines, patrol boats and cliff batteries. Torpedo tubes hidden in the coves fire salvos across the channel, aimed where you will be: watch for the wakes, then speed up, slow down or turn to slip through. Reach the harbor mouth to clear the way for the fleet.',
    controls: [['W / S', 'Throttle'], ['A / D', 'Steer'], ['Mouse', 'Traverse the bow gun'], ['Space / Click', 'Fire'], ['Torpedo wakes', 'change speed or turn to dodge']],
    health: 'HULL', atmos: {
      top: 0x2E5C86, horizon: 0xC4D3D8, water: 0x1D5466, sunDir: V3(0.5, 0.35, -0.8), sunCol: 0xFFDDB0,
      fogNear: 120, fogFar: 900, waves: 0.55, hemiGround: 0x3E4A36
    }
  };
  build() {
    const W = this.W;
    W.terrainH = straitH;
    this.LEN = 2150;
    this.add(makeTerrain(560, 2700, 112, 540, 0, -1100, straitH, (x, z, y, c) => {
      const n = fbm(x * 0.05, z * 0.05);
      if (y < 0.6) c.set(0x7C7158);
      else if (y < 3.2) c.set(0xC9B88A);
      else if (y > 20 + n * 14) c.set(n > 0.5 ? 0x5A7340 : 0x4C6436);
      else c.set(0x77726A).lerp(new THREE.Color(0x5A564E), n);
    }));
    // shoreline rocks
    for (let z = 60; z > -2350; z -= rand(14, 30)) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const x = chanX(z) + side * (chanHW(z) + rand(2, 10));
      const r = Models.rock(rand(2, 5)); r.position.set(x, rand(-2, 0), z); this.add(r);
    }
    // destination: friendly transports waiting at the harbor mouth
    for (let i = 0; i < 4; i++) {
      const s = Models.ship(i % 2 ? 'transport' : 'destroyer');
      s.position.set(chanX(-2380) + (i - 1.5) * 70, 0, -2380 - (i % 2) * 60);
      this.add(s);
    }
    const beacon = Models.flag(PAL.amber); beacon.position.set(chanX(-this.LEN), 0, -this.LEN); this.add(beacon);

    // player
    this.boat = this.add(Models.boat(PAL.amber));
    this.pos = V3(chanX(20), 0, 20);
    this.yaw = 0; this.speed = 18; this.throttle = 0.4; this.gunYaw = 0; this.fireCD = 0; this.barrel = 1;
    this.bumpCD = 0; this.roll = 0;
    this.focus.copy(this.pos);
    this.previewR = 34; this.previewH = 12;

    // enemies along the route
    const C = this.D.count;
    for (let z = -160; z > -2000; z -= rand(38, 64) / C) {
      const k = (-z) / 2000;
      const r = Math.random();
      const hw = chanHW(z) * 0.75;
      if (r < 0.42) this.spawnMine(chanX(z) + rand(-hw, hw), z);
      else if (r < 0.60 + k * 0.08) this.spawnPatrol(z);
      else this.spawnBattery(z);
      if (Math.random() < 0.35) this.spawnMine(chanX(z - 20) + rand(-hw, hw), z - 20);
    }
    // supply buoys
    for (const z of [-650, -1250, -1750]) {
      const cr = this.add(Models.crate());
      this.ents.push({ type: 'crate', obj: cr, alive: true, hittable: false, c: V3(chanX(z) + rand(-20, 20), 0, z), r: 4 });
    }
    // torpedo zones: tubes in the coves fire salvos across the channel
    this.torps = [];
    [[-380, -1], [-800, 1], [-1180, -1], [-1520, 1], [-1860, -1]].forEach(([z, side], i) => {
      this.spawnTube(z, side);
      if (i >= 2 && Math.random() < 0.35 + 0.3 * (C - 1)) this.spawnTube(z - 45, -side); // later zones: a crossfire
    });
  }
  spawnTube(z, side) {
    const x = chanX(z) + side * (chanHW(z) + 9);
    const o = this.add(Models.bunker());
    o.scale.setScalar(0.75);
    o.position.set(x, Math.max(straitH(x, z), -0.4) - 0.8, z);
    o.rotation.y = yawTo(-side, 0);
    const e = { type: 'tube', obj: o, hp: 7, r: 6, alive: true, hittable: true, c: V3(x, 1.5, z), side, fireT: rand(0.6, 1.4), warned: false, pts: 350, boom: 1.8 };
    e.onKill = en => { this.fx.burn(en.obj, 12, 2, true, V3(0, 3, 0)); en.obj.children.forEach(ch => ch.material = mat(0x3A3834)); };
    this.ents.push(e);
  }
  /* a spread of torpedoes from a tube, led onto where the boat will be */
  fireTubes(e) {
    const P = this.pos, Vp = fwd(this.yaw).multiplyScalar(this.speed);
    const z0 = e.c.z, from = V3(chanX(z0) + e.side * chanHW(z0) * 0.96, 0, z0);
    const TS = 30 * (0.9 + 0.1 * this.D.aggr);
    let t = 2;
    for (let k = 0; k < 4; k++) t = P.clone().addScaledVector(Vp, t).setY(0).distanceTo(from) / TS;
    const aim = P.clone().addScaledVector(Vp, t * rand(0.85, 1.1)).setY(0);
    const along = this.speed > 1 ? Vp.clone().setY(0).normalize() : V3(0, 0, -1);
    const n = 2 + (Math.random() < 0.5 * this.D.count ? 1 : 0) + (Math.random() < 0.2 * this.D.count ? 1 : 0);
    const gap = 17;
    for (let i = 0; i < n; i++) {
      const tgt = aim.clone().addScaledVector(along, (i - (n - 1) / 2) * gap);
      const dir = tgt.sub(from).setY(0).normalize();
      const o = this.add(Models.torpedo());
      o.rotation.y = yawTo(dir.x, dir.z);
      this.torps.push({ obj: o, alive: true, c: from.clone().addScaledVector(along, (i - (n - 1) / 2) * 4), dir, v: TS, life: 0 });
    }
    this.fx.splash(from.clone().setY(0.2), 1.6);
    Sfx.splash(Sfx.att(from.distanceTo(this.playerC), 120));
  }
  spawnMine(x, z) {
    const m = this.add(Models.mine());
    m.position.set(x, 0, z);
    this.ents.push({ type: 'mine', obj: m, hp: 1, r: 2.6, alive: true, hittable: true, c: m.position, pts: 50, boom: 1.4, ph: rand(0, 6) });
  }
  spawnPatrol(z) {
    const o = this.add(Models.ship('patrol', true));
    const e = { type: 'patrol', obj: o, hp: 5, r: 6, alive: true, hittable: true, c: V3(chanX(z), 1.5, z), z0: z, ph: rand(0, 6), fireT: rand(1, 3), pts: 250, boom: 1.6 };
    o.position.copy(e.c);
    e.onKill = en => { this.fx.burn(en.obj, 6, 2); en.sinking = true; };
    this.ents.push(e);
  }
  spawnBattery(z) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = chanX(z) + side * (chanHW(z) + 14);
    const y = straitH(x, z);
    const o = this.add(Models.bunker());
    o.position.set(x, y - 0.6, z);
    o.rotation.y = yawTo(chanX(z) - x, 0);
    const e = { type: 'battery', obj: o, hp: 8, r: 7, alive: true, hittable: true, c: V3(x, y + 3, z), fireT: rand(1, 4), pts: 400, boom: 2 };
    e.onKill = en => { this.fx.burn(en.obj, 30, 2.5, true, V3(0, 4, 0)); en.obj.children.forEach(ch => ch.material = mat(0x3A3834)); };
    this.ents.push(e);
  }
  update(dt) {
    this.t += dt;
    const fx = this.fx, W = this.W;
    if (!this.over) {
      if (Input.up) this.throttle = Math.min(1, this.throttle + dt * 0.7);
      if (Input.back) this.throttle = Math.max(0.15, this.throttle - dt * 0.9);
    }
    const tgtSpeed = lerp(9, 44, this.throttle) * (this.failed ? 0 : 1);
    this.speed = damp(this.speed, tgtSpeed, 1.2, dt);
    const steer = this.over ? 0 : (Input.left ? 1 : 0) - (Input.right ? 1 : 0);
    const yawRate = steer * (0.55 + this.speed / 44 * 0.55);
    this.yaw += yawRate * dt;
    this.roll = damp(this.roll, -steer * 0.22 * (this.speed / 40), 4, dt);
    const F = fwd(this.yaw);
    this.pos.addScaledVector(F, this.speed * dt);

    // cliff collision
    this.bumpCD -= dt;
    const bow = this.pos.clone().addScaledVector(F, 7);
    if (straitH(bow.x, bow.z) > -1.2 || straitH(this.pos.x, this.pos.z) > -1.2) {
      const cx = chanX(this.pos.z);
      this.pos.x += Math.sign(cx - this.pos.x) * 18 * dt;
      this.yaw = dampAngle(this.yaw, yawTo(cx - this.pos.x, -40), 3, dt);
      this.speed *= 0.97;
      if (this.bumpCD <= 0) { this.bumpCD = 0.7; this.damage(8, bow); fx.dust(bow, 1, 0x8A8274); Sfx.hurt(); }
    }

    // float on the waves
    const h = Ocean.height(this.pos.x, this.pos.z);
    const hf = Ocean.height(bow.x, bow.z);
    this.boat.position.set(this.pos.x, h + 0.2, this.pos.z);
    this.boat.rotation.set(Math.atan2(hf - h, 7) + this.speed * 0.003, this.yaw, this.roll, 'YXZ');
    this.playerC.set(this.pos.x, h + 1.6, this.pos.z);
    this.playerR = 3.2;
    this.focus.copy(this.pos);
    // wake
    const stern = this.pos.clone().addScaledVector(F, -8);
    if (this.speed > 6) {
      fx.wake(stern.clone().addScaledVector(rightOf(this.yaw), rand(-2, 2)).setY(h), 1 + this.speed / 30);
      if (Math.random() < 0.5) fx.wake(this.pos.clone().addScaledVector(F, 6).addScaledVector(rightOf(this.yaw), rand(-2.5, 2.5)).setY(h + 0.4), 0.7);
    }
    Sfx.setEngine(36 + this.speed * 1.6, 0.05, 200 + this.speed * 8);

    // gun
    const aimX = Input.mouse.inside ? Input.mouse.x : 0;
    this.gunYaw = damp(this.gunYaw, -aimX * 0.5, 8, dt);
    this.boat.userData.gun.rotation.y = this.gunYaw;
    this.fireCD -= dt;
    if (!this.over && Input.fire && this.fireCD <= 0) {
      this.fireCD = 0.09; this.barrel *= -1;
      const gy = this.yaw + this.gunYaw, gd = fwd(gy);
      const mz = this.boat.userData.gun.getWorldPosition(V3()).addScaledVector(gd, 2.6).addScaledVector(rightOf(gy), this.barrel * 0.25);
      mz.y += 0.4;
      this.W.shots.spawn({ pos: mz, vel: gd.clone().multiplyScalar(240).addScaledVector(F, this.speed).add(V3(0, 4, 0)), g: 6, life: 1.4, team: 'p', dmg: 1, r: 0.4, color: 0xFFD070, len: 7 });
      fx.muzzle(mz, 1.2); Sfx.mg(0.8);
    }

    // entities
    const P = this.pos;
    for (const e of this.ents) {
      if (!e.alive && !e.sinking) continue;
      const dz = P.z - e.c.z; // >0: entity ahead of player
      if (dz > 900 || dz < -200) continue;
      switch (e.type) {
        case 'mine': {
          e.obj.position.y = Ocean.height(e.c.x, e.c.z) + Math.sin(this.t * 2 + e.ph) * 0.3;
          e.obj.rotation.y += dt * 0.3;
          if (!this.over && e.c.distanceTo(this.playerC) < 5) { this.kill(e); this.damage(22, e.c); }
          break;
        }
        case 'crate': {
          e.obj.position.set(e.c.x, Ocean.height(e.c.x, e.c.z) - 0.6, e.c.z);
          e.obj.rotation.y += dt;
          if (!this.over && e.c.distanceTo(this.playerC) < 7) { e.alive = false; e.obj.visible = false; this.heal(25); Sfx.pickup(); this.g.toast('HULL PATCHED +25'); }
          break;
        }
        case 'patrol': {
          if (e.sinking) {
            e.obj.position.y -= dt * 0.8; e.obj.rotation.z += dt * 0.15;
            if (e.obj.position.y < -8) { e.sinking = false; e.obj.visible = false; }
            break;
          }
          const hw = chanHW(e.c.z) * 0.6;
          if (dz < 650) e.c.z += 7 * dt; // move toward the player
          const tx = chanX(e.c.z) + Math.sin(this.t * 0.35 + e.ph) * hw;
          const oldX = e.c.x;
          e.c.x = damp(e.c.x, tx, 0.8, dt);
          e.obj.position.set(e.c.x, Ocean.height(e.c.x, e.c.z), e.c.z);
          e.obj.rotation.y = dampAngle(e.obj.rotation.y, yawTo(e.c.x - oldX, (dz < 650 ? 7 : 0.01) * dt), 2, dt);
          // turret tracks player
          const t = e.obj.userData.turrets[0];
          t.rotation.y = angDiff(e.obj.rotation.y, yawTo(P.x - e.c.x, P.z - e.c.z));
          if (Math.random() < 0.4) fx.wake(e.c.clone().setY(0.2), 0.7);
          e.fireT -= dt * this.D.aggr;
          if (!this.over && e.fireT <= 0 && dz < 320 && dz > -40) {
            e.fireT = rand(2.2, 3.4);
            for (let i = 0; i < 3; i++) setTimeout(() => this.enemyBurst(e), i * 120);
          }
          break;
        }
        case 'battery': {
          if (!e.alive) break;
          e.fireT -= dt * this.D.aggr;
          if (!this.over && e.fireT <= 0 && dz < 380 && dz > -60) {
            e.fireT = rand(3.6, 5.2);
            const lead = this.playerC.clone().addScaledVector(F, this.speed * 2.2 * rand(0.6, 1.1));
            lead.x += rand(-10, 10); lead.z += rand(-10, 10); lead.y = 0;
            const from = e.c.clone(); from.y += 1;
            const b = ballistic(from, lead, 22, 110);
            this.W.shots.spawn({ pos: from, vel: b.vel, g: 22, life: 8, team: 'e', kind: 'shell', size: 0.7, color: 0xFF8A50, dmg: 14, splash: 1.1, r: 1, trail: true });
            fx.muzzle(from, 3); fx.dust(from, 1, 0x9A968A);
            Sfx.cannon(Sfx.att(dz, 150));
          }
          break;
        }
        case 'tube': {
          if (!e.alive || this.over) break;
          if (dz < 330 && dz > 20) {
            e.fireT -= dt * this.D.aggr;
            if (!e.warned && e.fireT < 1.3) {
              e.warned = true; Sfx.alarm();
              this.g.toast(`TORPEDO TUBES · ${e.side < 0 ? 'PORT' : 'STARBOARD'}`);
            }
            if (e.fireT <= 0) { this.fireTubes(e); e.fireT = rand(4.2, 5.8); e.warned = false; }
          }
          break;
        }
      }
    }
    // torpedoes run just under the surface: only the wake shows, and they cannot be shot
    const bowP = P.clone().addScaledVector(F, 7).setY(0), sternP = P.clone().addScaledVector(F, -7).setY(0);
    this.torpNear = false;
    for (const tp of this.torps) {
      if (!tp.alive) continue;
      tp.life += dt;
      tp.c.addScaledVector(tp.dir, tp.v * dt);
      const sea = Ocean.height(tp.c.x, tp.c.z);
      tp.obj.position.set(tp.c.x, sea - 1.1, tp.c.z);
      if (Math.random() < 0.9) fx.wake(tp.c.clone().setY(sea + 0.05), 0.55);
      const flat = tp.c.clone().setY(0);
      if (!this.over && segSphere(sternP, bowP, flat, 2.4)) {
        tp.alive = false; tp.obj.visible = false;
        fx.explosion(flat.clone().setY(sea + 0.5), 1.4, { noDebris: true }); fx.splash(flat.clone().setY(sea), 2.2);
        Sfx.boom(); this.damage(28, flat);
        continue;
      }
      if (straitH(tp.c.x, tp.c.z) > -2 || tp.life > 14) {
        tp.alive = false; tp.obj.visible = false;
        fx.splash(flat.clone().setY(sea), 1.4); Sfx.splash(Sfx.att(flat.distanceTo(this.playerC), 120));
        continue;
      }
      if (flat.distanceTo(P) < 140) this.torpNear = true;
    }

    // finish line
    if (!this.over && -P.z >= this.LEN) {
      this.score(Math.round(this.health) * 20, this.playerC);
      this.win();
    }

    // camera
    const cam = this.W.camera;
    const cp = P.clone().addScaledVector(F, -24 - this.speed * 0.12); cp.y = 9.5 + this.speed * 0.05;
    cam.position.lerp(cp, 1 - Math.exp(-4 * dt));
    const look = P.clone().addScaledVector(fwd(this.yaw + this.gunYaw * 0.4), 40); look.y = 2;
    cam.lookAt(look);
  }
  enemyBurst(e) {
    if (!e.alive || this.over) return;
    const from = e.c.clone(); from.y += 2;
    const tgt = this.playerC.clone().addScaledVector(fwd(this.yaw), this.speed * 0.35).add(V3(rand(-3, 3), rand(-1, 1), rand(-3, 3)));
    const v = tgt.sub(from).normalize().multiplyScalar(150);
    this.W.shots.spawn({ pos: from, vel: v, life: 2.2, team: 'e', dmg: 3, color: 0xFF5A3A, len: 5, r: 0.4 });
    this.fx.muzzle(from); Sfx.mg(0.5 * Sfx.att(from.distanceTo(this.playerC), 120));
  }
  onImpact(s, water) {
    if (s.kind === 'shell') {
      water ? this.fx.splash(s.pos, 1.2) : this.fx.explosion(s.pos, 0.9, { noDebris: true });
      Sfx.splash(Sfx.att(s.pos.distanceTo(this.playerC), 80));
      if (s.team === 'e') this.blast(s.pos, 10, s.dmg);
    } else this.W.defaultImpact(s, water);
  }
  hud() {
    const prog = clamp(-this.pos.z / this.LEN, 0, 1);
    return {
      objective: 'Run the channel to the harbor mouth',
      progress: prog, progressLabel: `${Math.round((1 - prog) * this.LEN)} m to go`,
      stats: [['SPEED', `${Math.round(this.speed * 1.94)} kn`], ['THROTTLE', `${Math.round(this.throttle * 100)}%`]],
      heading: this.yaw,
      blips: this.ents.filter(e => e.alive && e.hittable).map(e => ({ x: e.c.x, z: e.c.z, c: e.type === 'mine' ? '#FFC857' : '#E4572E' }))
        .concat(this.blipsFrom(this.torps, '#EDE6D2')),
      marks: this.torps.filter(t => t.alive && t.c.distanceTo(this.pos) < 220).map(t => ({ pos: t.c.clone().setY(0.5), kind: 'warn', label: 'TORPEDO' })),
      warn: this.torpNear && !this.over ? 'TORPEDO WAKES · CHANGE SPEED' : null,
      radarRange: 400, cross: 'none'
    };
  }
}

/* ============================================================
   STAGE 2 — SKY SHIELD
   Man the carrier's twin AA mount. Waves of fighters, dive
   bombers and torpedo planes go for the fleet.
   ============================================================ */
export class SkyShield extends Stage {
  static meta = {
    code: 'SKY SHIELD', name: 'Air Defense',
    brief: 'The fleet has cleared the narrows and enemy air power has found it. Man the twin AA mount on the carrier and break four waves of attackers. The first waves come in from one side, and the banner tells you which. The last strike comes from every quarter. Watch the barrel heat. Proximity-fuzed flak (right click or F) bursts near aircraft, and lead markers show you where to aim.',
    controls: [['Mouse / Arrows', 'Aim the mount'], ['Click / Space', 'Twin cannons'], ['Right click / F', 'Flak burst'], ['Torpedoes', 'can be shot in the water']],
    health: 'FLEET', atmos: {
      top: 0x285A88, horizon: 0xD2DCE0, water: 0x1F5B70, sunDir: V3(-0.3, 0.6, -0.75), sunCol: 0xFFF0D0,
      fogNear: 300, fogFar: 2600, waves: 1.0
    }
  };
  build() {
    const add = (type, x, z, yaw = 0) => {
      const o = this.add(Models.ship(type)); o.position.set(x, 0, z); o.rotation.y = yaw;
      const s = { obj: o, c: o.position, L: o.userData.L, Wd: o.userData.W, H: o.userData.H, fires: 0 };
      this.fleet.push(s); return s;
    };
    this.fleet = [];
    this.carrier = add('carrier', 0, 0);
    add('destroyer', -150, -170); add('cruiser', 160, -70); add('transport', 90, 170); add('destroyer', -120, 190); add('transport', -200, 40);
    const dy = this.carrier.obj.userData.deckY;
    this.mount = V3(-12, dy + 2.6, -58);
    this.yaw = this.yawT = 0; this.pitch = this.pitchT = 0.25;
    this.heat = 0; this.overheat = false; this.fireCD = 0; this.flakCD = 0; this.side = 1;
    this.focus.set(0, 10, 0); this.previewR = 230; this.previewH = 70;
    // view-model gun
    const vm = this.vm = new THREE.Group();
    vm.add(box(1.8, 0.5, 1.6, mat(0x4B5560), 0, -0.2, 0.4));
    for (const x of [-0.45, 0.45]) {
      vm.add(cyl(0.11, 3.6, mat(0x262A2E), x, 0, -1.6, 'z'));
      vm.add(cyl(0.17, 0.9, mat(0x30363C), x, 0, -0.1, 'z'));
    }
    vm.add(box(1.2, 0.9, 0.1, mat(0x5E6B77), 0, 0.1, 0.9));
    vm.position.set(0, -1.05, -1.6); vm.scale.setScalar(0.55);
    vm.traverse(o => { o.castShadow = false; });
    this.W.camera.add(vm);
    this.planes = []; this.torps = [];
    // waves
    const base = [
      { name: 'FIGHTER SWEEP', list: 'ffffff' },
      { name: 'DIVE BOMBERS', list: 'ddfddfd' },
      { name: 'TORPEDO RUN', list: 'ttftftf' },
      { name: 'ALL-OUT STRIKE', list: 'dtfdftdfdtf' }
    ];
    this.waves = base.map(w => {
      const l = w.list.split('');
      const extra = Math.round(l.length * (this.D.count - 1));
      for (let i = 0; i < extra; i++) l.push(pick(['f', 'd', 't']));
      return { name: w.name, list: l };
    });
    this.waveI = -1; this.queue = []; this.spawnT = 3; this.breakT = 0;
    this.totalPlanes = this.waves.reduce((a, w) => a + w.list.length, 0);
    this.nextWave();
  }
  dispose() { this.W.camera.remove(this.vm); }
  nextWave() {
    this.waveI++;
    if (this.waveI >= this.waves.length) { this.score(Math.round(this.health) * 30, this.mount); this.win(); return; }
    this.queue = [...this.waves[this.waveI].list];
    this.spawnT = 3.5;
    // each early wave comes in from one sector, so it can be met head on; later waves widen,
    // and the all-out strike comes from every quarter. Harder difficulties and tours widen it too.
    const half = [0.32, 0.45, 0.7, 1.8][this.waveI] * this.D.count;
    this.sectorW = Math.min(half, 1.8);
    this.sectorA = Math.PI + (this.waveI === 0 || this.sectorW >= 1.8 ? 0 : rand(-0.9, 0.9));
    this.focused = this.sectorW < 1.2;
    const off = this.sectorA - Math.PI;
    const from = !this.focused ? 'ALL QUARTERS' : Math.abs(off) < 0.3 ? 'DEAD AHEAD' : `${off > 0 ? 'STARBOARD' : 'PORT'} ${Math.abs(off) > 0.75 ? 'BEAM' : 'BOW'}`;
    this.g.banner(`WAVE ${this.waveI + 1} / ${this.waves.length}`, `${this.waves[this.waveI].name} · ${from}`);
    Sfx.alarm();
  }
  spawnPlane(type) {
    const a = this.sectorA + rand(-this.sectorW, this.sectorW); // ahead is −z
    const d = 1500;
    const alt = type === 'd' ? 320 : type === 't' ? 60 : rand(150, 240);
    const pos = V3(Math.sin(a) * d * -1, alt, Math.cos(a) * d);
    const obj = this.add(type === 't' ? Models.bomber() : Models.jet(true));
    const e = {
      type, obj, pos, c: pos, dir: V3().sub(pos).setY(0).normalize(), alive: true, hittable: true,
      hp: type === 't' ? 7 : type === 'd' ? 4 : 3, r: type === 't' ? 10 : 7,
      speed: type === 'f' ? 115 : type === 'd' ? 90 : 72, state: 'in', target: this.pickTarget(), fireT: 0, bank: 0, st: 0,
      pts: type === 't' ? 400 : type === 'd' ? 300 : 200,
      home: V3(Math.sin(a) * -1100, 0, Math.cos(a) * 1100)   // where it regroups after a run
    };
    e.onKill = en => { en.alive = false; en.state = 'down'; en.hittable = false; this.fx.burn(en.obj, 8, 2.2, true); };
    this.planes.push(e); this.ents.push(e);
  }
  pickTarget() { return Math.random() < 0.45 ? this.carrier : pick(this.fleet); }
  steer(e, target, turn, dt) {
    const want = target.clone().sub(e.pos).normalize();
    const old = e.dir.clone();
    e.dir.lerp(want, clamp(turn * dt, 0, 1)).normalize();
    const yawRate = old.clone().cross(e.dir).y / Math.max(dt, 1e-3);
    e.bank = damp(e.bank, clamp(yawRate * 1.6, -1.3, 1.3), 3, dt);
  }
  update(dt) {
    this.t += dt;
    const W = this.W, fx = this.fx, cam = W.camera;
    // fleet bobbing + fires
    for (const s of this.fleet) {
      s.obj.position.y = Ocean.height(s.c.x, s.c.z) * (s === this.carrier ? 0.25 : 0.6);
      s.obj.rotation.z = Math.sin(this.t * 0.6 + s.c.x) * 0.012;
    }
    // aim
    // the mount turns with mouse motion (no edge to hit), so it can follow a plane all the way round
    let tx = Input.look.x, ty = Input.look.y;
    if (Input.down('ArrowLeft')) tx -= 1.3 * dt;
    if (Input.down('ArrowRight')) tx += 1.3 * dt;
    if (Input.down('ArrowUp')) ty += 1.3 * dt;
    if (Input.down('ArrowDown')) ty -= 1.3 * dt;
    this.yawT -= tx * 1.9;
    this.pitchT = clamp(this.pitchT + ty * 0.525, 0.06, 1.11);
    this.yaw = damp(this.yaw, this.yawT, 14, dt); this.pitch = damp(this.pitch, this.pitchT, 14, dt);
    cam.position.copy(this.mount); cam.position.y += this.carrier.obj.position.y;
    cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    W.focus.set(cam.position.x, 0, cam.position.z - 60);
    this.playerC.copy(this.carrier.c); this.playerR = 0.01;
    const dir = V3(0, 0, -1).applyEuler(cam.rotation);

    // guns
    this.fireCD -= dt; this.flakCD -= dt;
    this.heat = Math.max(0, this.heat - dt * (this.overheat ? 0.42 : 0.3));
    if (this.overheat && this.heat < 0.3) this.overheat = false;
    this.vm.position.z = damp(this.vm.position.z, -1.6, 14, dt); this.vm.position.y = -0.75;
    if (!this.over && Input.fire && this.fireCD <= 0 && !this.overheat) {
      this.fireCD = 0.075; this.side *= -1;
      this.heat += 0.04;
      if (this.heat >= 1) { this.overheat = true; Sfx.alarm(); this.g.toast('BARRELS OVERHEATED'); }
      const tip = V3(this.side * 0.25, -0.75, -3.4).applyMatrix4(cam.matrixWorld);
      const conv = cam.position.clone().addScaledVector(dir, 400);
      const v = conv.sub(tip).normalize().multiplyScalar(560);
      v.x += rand(-4, 4); v.y += rand(-4, 4); v.z += rand(-4, 4);
      W.shots.spawn({ pos: tip, vel: v, g: 9.8, life: 3.2, team: 'p', dmg: 1, r: 0.3, color: 0xFFC857, len: 10, width: 1.3 });
      fx.muzzle(tip, 0.8); Sfx.mg(0.9);
      this.vm.position.z = -1.35;
    }
    if (!this.over && Input.alt && this.flakCD <= 0) {
      this.flakCD = 0.9;
      const tip = V3(0, -0.9, -5).applyMatrix4(cam.matrixWorld);
      W.shots.spawn({ pos: tip, vel: dir.clone().multiplyScalar(360), g: 9.8, life: 4, team: 'p', kind: 'shell', size: 0.35, color: 0xFFE39A, dmg: 3, fuse: 1, data: { flak: true }, r: 0.5 });
      fx.muzzle(tip, 2); Sfx.flak();
      this.vm.position.z = -1.2;
    }

    // waves
    const wave = this.waves[this.waveI];
    if (wave && !this.over) {
      const live = this.planes.filter(p => p.alive).length;
      this.spawnT -= dt;
      if (this.queue.length && this.spawnT <= 0 && live < 3 + this.waveI) {
        this.spawnPlane(this.queue.shift());
        this.spawnT = rand(1.6, 3.2) / this.D.aggr;
      }
      if (!this.queue.length && live === 0 && !this.planes.some(p => p.state === 'down' && !p.gone)) {
        this.breakT += dt;
        if (this.breakT > 2.5) { this.breakT = 0; this.nextWave(); }
      }
    }

    // aircraft
    for (const e of this.planes) {
      if (e.gone) continue;
      e.st += dt;
      const tp = e.target.c;
      const hd = Math.hypot(tp.x - e.pos.x, tp.z - e.pos.z);
      if (e.state === 'down') {
        e.dir.y = Math.max(-0.9, e.dir.y - dt * 0.5); e.dir.normalize();
        e.bank += dt * 2.5;
        e.pos.addScaledVector(e.dir, e.speed * dt);
        if (e.pos.y <= Ocean.height(e.pos.x, e.pos.z)) {
          e.gone = true; e.obj.visible = false;
          fx.splash(e.pos, 2); fx.explosion(e.pos, 1.4, { noDebris: true });
          Sfx.splash(Sfx.att(e.pos.distanceTo(cam.position), 300));
        }
      } else if (this.over && !this.failed) {
        this.steer(e, e.pos.clone().add(e.dir.clone().setY(0.3).multiplyScalar(500)), 0.8, dt);
        e.pos.addScaledVector(e.dir, e.speed * dt);
      } else if (e.state === 'in') {
        let wp;
        if (e.type === 'f') wp = V3(tp.x, 60, tp.z);
        else if (e.type === 'd') wp = V3(tp.x, 330, tp.z);
        else wp = V3(tp.x, 26, tp.z);
        this.steer(e, wp, e.type === 't' ? 0.5 : 0.9, dt);
        e.pos.addScaledVector(e.dir, e.speed * dt);
        if (e.type === 'f' && hd < 650) e.state = 'attack';
        if (e.type === 'd' && hd < 230) e.state = 'attack';
        if (e.type === 't' && hd < 380) {
          this.dropTorpedo(e);
          e.state = 'out'; e.st = 0;
        }
      } else if (e.state === 'attack') {
        const aim = tp.clone(); aim.y = e.type === 'f' ? 6 : 4;
        this.steer(e, aim, e.type === 'd' ? 2.2 : 1.4, dt);
        e.pos.addScaledVector(e.dir, e.speed * (e.type === 'd' ? 1.35 : 1) * dt);
        const dist = e.pos.distanceTo(aim);
        if (e.type === 'f') {
          e.fireT -= dt;
          if (e.fireT <= 0 && dist < 520 && dist > 90) {
            e.fireT = 0.1 / this.D.aggr;
            const from = e.pos.clone().addScaledVector(e.dir, 8);
            const v = aim.clone().add(V3(rand(-8, 8), 0, rand(-14, 14))).sub(from).normalize().multiplyScalar(420);
            W.shots.spawn({ pos: from, vel: v, life: 2.5, team: 'e', dmg: 0.35, color: 0xFF5A3A, len: 7, data: { strafe: e.target } });
            if (Math.random() < 0.3) Sfx.mg(0.4 * Sfx.att(dist, 200));
          }
          if (dist < 110) { e.state = 'out'; e.st = 0; }
        } else if (e.type === 'd' && (e.pos.y < 130 || dist < 130)) {
          W.shots.spawn({ pos: e.pos.clone().add(V3(0, -2, 0)), vel: e.dir.clone().multiplyScalar(e.speed * 1.1), g: 26, life: 10, team: 'e', kind: 'bomb', dmg: 7, data: { bomb: true } });
          Sfx.tone(900, 0.6, 'sine', 0.05, -600);
          e.state = 'out'; e.st = 0;
        }
      } else if (e.state === 'out') {
        let away;
        if (this.focused) {
          // turn back out the way it came, so the next run comes from the same side
          away = e.home.clone(); away.y = e.type === 't' ? 80 : 280;
        } else {
          away = e.pos.clone().add(V3(e.dir.x, 0, e.dir.z).normalize().multiplyScalar(400)); away.y = e.type === 't' ? 80 : 280;
        }
        this.steer(e, away, this.focused ? 1.3 : 1.0, dt);
        e.pos.addScaledVector(e.dir, e.speed * dt);
        const back = this.focused ? Math.hypot(e.pos.x - e.home.x, e.pos.z - e.home.z) < 350 || e.st > 12 : e.st > 7 || e.pos.length() > 1500;
        if (back) { e.state = 'in'; e.target = this.pickTarget(); }
      }
      e.pos.y = Math.max(e.pos.y, e.state === 'down' ? -50 : 8);
      e.obj.position.copy(e.pos);
      e.obj.lookAt(e.pos.clone().sub(e.dir));
      e.obj.rotateZ(e.bank);
      if (e.type === 't') e.obj.children.forEach(ch => { if (ch.userData.spin) ch.rotation.z += dt * 40; });
      if (e.alive && e.hp < (e.type === 't' ? 4 : 2) && Math.random() < 0.5) fx.trail(e.pos, 1.5, false);
    }
    // torpedoes
    for (const tp of this.torps) {
      if (!tp.alive) continue;
      tp.c.addScaledVector(tp.dir, 30 * dt);
      tp.c.y = Ocean.height(tp.c.x, tp.c.z) - 0.3;
      tp.obj.position.copy(tp.c);
      if (Math.random() < 0.85) fx.wake(tp.c.clone(), 0.7);
      const s = tp.target, lp = tp.c.clone().sub(s.c).applyAxisAngle(V3(0, 1, 0), -s.obj.rotation.y);
      if (Math.abs(lp.x) < s.Wd / 2 + 1 && Math.abs(lp.z) < s.L / 2) {
        tp.alive = false; tp.obj.visible = false;
        this.shipHit(s, tp.c, 10);
        fx.splash(tp.c, 2.5);
      }
      if (tp.c.length() > 1200) { tp.alive = false; tp.obj.visible = false; }
    }

    // ocean & ambient
    Sfx.setEngine(30, 0.0);
  }
  dropTorpedo(e) {
    const o = this.add(Models.torpedo());
    const p = e.pos.clone(); p.y = 0;
    const tdir = e.target.c.clone().sub(p).setY(0).normalize();
    o.rotation.y = yawTo(tdir.x, tdir.z);
    const tp = { type: 'torp', obj: o, hp: 1, r: 3, alive: true, hittable: true, c: p, dir: tdir, target: e.target, pts: 100, boom: 1 };
    tp.onKill = t => { t.obj.visible = false; this.fx.splash(t.c, 1.4); };
    this.fx.splash(p, 0.9);
    this.torps.push(tp); this.ents.push(tp);
    this.g.toast('TORPEDO DROPPED — SHOOT IT');
  }
  shipHit(s, pos, dmg) {
    this.fx.explosion(pos.clone().setY(s.obj.userData.deckY ?? s.H * 0.6), 1.6);
    Sfx.bigBoom(Sfx.att(pos.distanceTo(this.W.camera.position), 200));
    if (s.fires < 3) { s.fires++; this.fx.burn(s.obj, 60, 2.6, true, V3(rand(-s.Wd / 3, s.Wd / 3), s.H, rand(-s.L / 3, s.L / 3))); }
    this.damage(dmg, pos);
  }
  shipAt(pos, pad = 1) {
    for (const s of this.fleet) {
      const lp = pos.clone().sub(s.c).applyAxisAngle(V3(0, 1, 0), -s.obj.rotation.y);
      if (Math.abs(lp.x) < s.Wd / 2 * 1.15 + pad && Math.abs(lp.z) < s.L / 2 + pad && pos.y < s.H * 2.4) return s;
    }
    return null;
  }
  hitShot(s) {
    if (s.team === 'p') {
      if (s.data.flak) {
        for (const e of this.planes) if (e.alive && e.pos.distanceTo(s.pos) < 15) { this.flakBurst(s); return true; }
        return false;
      }
      return super.hitShot(s);
    }
    if (s.kind === 'bomb' || s.data.strafe) {
      const ship = this.shipAt(s.pos, 0.5);
      if (ship) {
        if (s.kind === 'bomb') this.shipHit(ship, s.pos, s.dmg);
        else { this.fx.sparks(s.pos, 3); if (Math.random() < 0.3) Sfx.hit(); this.damage(s.dmg, s.pos); }
        return true;
      }
    }
    return false;
  }
  flakBurst(s) {
    const fx = this.fx;
    fx.spawn({ pos: s.pos, life: 0.15, s0: 10, s1: 14, c0: 0xFFF0C0, c1: 0xFF9040, add: true });
    for (let i = 0; i < 8; i++) fx.spawn({ pos: s.pos, vel: V3(rand(-6, 6), rand(-3, 6), rand(-6, 6)), life: rand(2, 3), s0: 4, s1: 11, c0: 0x2A2724, c1: 0x5A5652, a: 0.8, drag: 1.4 });
    fx.sparks(s.pos, 10);
    Sfx.flak(Sfx.att(s.pos.distanceTo(this.W.camera.position), 200));
    for (const e of this.planes) {
      if (!e.alive) continue;
      const d = e.pos.distanceTo(s.pos);
      if (d < 20) this.hurt(e, 3 * (1 - d / 30), null);
    }
  }
  onImpact(s, water, airburst) {
    if (s.data.flak) { if (airburst) this.flakBurst(s); else this.fx.splash(s.pos, 0.5); return; }
    if (s.kind === 'bomb') { this.fx.splash(s.pos, 2.2); Sfx.splash(Sfx.att(s.pos.distanceTo(this.W.camera.position), 200)); return; }
    this.W.defaultImpact(s, water);
  }
  hud() {
    const cam = this.W.camera, marks = [];
    // lead marker on the aircraft nearest to the crosshair
    const dir = V3(0, 0, -1).applyEuler(cam.rotation);
    let best = null, bestA = 0.35;
    for (const e of this.planes) {
      if (!e.alive) continue;
      const to = e.pos.clone().sub(cam.position);
      const dist = to.length();
      const a = to.normalize().angleTo(dir);
      marks.push({ pos: e.pos, kind: 'target', label: `${Math.round(dist)}` });
      if (a < bestA && dist < 1400) { bestA = a; best = { e, dist }; }
    }
    for (const t of this.torps) if (t.alive) marks.push({ pos: t.c, kind: 'warn', label: 'TORP' });
    if (best) {
      const tof = best.dist / 560;
      const lead = best.e.pos.clone().addScaledVector(best.e.dir, best.e.speed * tof);
      lead.y += 0.5 * 9.8 * tof * tof;
      marks.push({ pos: lead, kind: 'lead' });
    }
    const wave = this.waves[Math.min(this.waveI, this.waves.length - 1)];
    const killed = this.planes.filter(p => !p.alive).length;
    return {
      objective: `Defend the fleet: ${wave.name.toLowerCase()}`,
      progress: killed / this.totalPlanes, progressLabel: `${killed} / ${this.totalPlanes} aircraft`,
      stats: [['WAVE', `${this.waveI + 1}/${this.waves.length}`], ['FLAK', this.flakCD <= 0 ? 'READY' : '…']],
      meter: { label: this.overheat ? 'OVERHEAT' : 'BARREL HEAT', value: this.heat, warn: this.overheat || this.heat > 0.75 },
      heading: this.yaw,
      blips: this.planes.filter(p => p.alive).map(p => ({ x: p.pos.x, z: p.pos.z, c: '#E4572E' }))
        .concat(this.torps.filter(t => t.alive).map(t => ({ x: t.c.x, z: t.c.z, c: '#FFC857' }))),
      radarCenter: cam.position, radarRange: 1500, cross: 'center', marks
    };
  }
}

/* ============================================================
   STAGE 3 — BROADSIDE
   Long-range gunnery duel. Set bearing and range, lead your
   salvo, and walk the enemy's bracketing fire.
   ============================================================ */
const G3 = 40, V3S = 300;
/* exact low-angle elevation to land `dist` metres away from a muzzle `h0` above the sea */
function solveElev(dist, h0) {
  const rangeAt = th => { const vs = V3S * Math.sin(th); const t = (vs + Math.sqrt(vs * vs + 2 * G3 * h0)) / G3; return [V3S * Math.cos(th) * t, t]; };
  let lo = -0.1, hi = Math.PI / 4;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (rangeAt(m)[0] < dist) lo = m; else hi = m; }
  const elev = (lo + hi) / 2, [R, tof] = rangeAt(elev);
  return { elev, R, tof };
}
export class Broadside extends Stage {
  static meta = {
    code: 'BROADSIDE', name: 'Gunnery Duel',
    brief: 'An enemy battle group blocks the approach to the beaches. Take the battleship\'s main battery and sink every ship. The ring on the water is where your salvo will land. The time of flight is long, so lead your targets. The enemy walks its fire onto you, so kill the ships that have your range first.',
    controls: [['Mouse X / A,D', 'Bearing'], ['Mouse Y / W,S', 'Range'], ['Click / Space', 'Fire salvo'], ['Right click / F', 'Rangefinder zoom']],
    health: 'HULL', atmos: {
      top: 0x3A6A90, horizon: 0xE0D6C2, water: 0x24596B, sunDir: V3(0.15, 0.22, -1), sunCol: 0xFFC890, sunI: 2.4,
      fogNear: 600, fogFar: 4200, waves: 1.1, exposure: 1.1
    }
  };
  build() {
    this.ship = this.add(Models.ship('battleship'));
    this.ship.position.set(0, 0, 0);
    this.aimAz = 0; this.range = 900; this.reload = 0; this.reloadT = 3.0; this.zoom = 0;
    this.focus.set(0, 8, 0); this.previewR = 140; this.previewH = 40;
    this.playerR = 0.01;
    // aiming ring
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: 0xFFB347, transparent: true, opacity: 0.85, depthTest: false, toneMapped: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.renderOrder = 5;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.12, 12), ring.material); dot.rotation.x = -Math.PI / 2; dot.renderOrder = 5;
    this.ring = this.add(new THREE.Group()); this.ring.add(ring, dot);
    // escorts for scenery
    const esc = this.add(Models.ship('destroyer')); esc.position.set(-110, 0, 160); esc.rotation.y = 0.1;
    // enemy group
    const types = ['destroyer', 'destroyer', 'cruiser', 'cruiser', 'destroyer', 'battleship'];
    const extra = Math.round((this.D.count - 1) * 4);
    for (let i = 0; i < extra; i++) types.splice(randi(0, types.length), 0, 'destroyer');
    this.enemies = types.map((type, i) => {
      const obj = this.add(Models.ship(type, true));
      const az = lerp(-0.9, 0.9, (i + 0.5) / types.length) + rand(-0.08, 0.08);
      const r = rand(650, 1500);
      const pos = V3(-Math.sin(az) * r, 0, -Math.cos(az) * r);
      const yaw = az + Math.PI / 2 * (Math.random() < 0.5 ? 1 : -1);
      const hp = type === 'battleship' ? 4 : type === 'cruiser' ? 3 : 2;
      const e = {
        type, obj, c: pos, yaw, speed: type === 'battleship' ? 6 : type === 'cruiser' ? 9 : 13, turnT: rand(6, 12), tgtYaw: yaw,
        hp, maxHp: hp, alive: true, hittable: false, r: 0, fireT: rand(4, 10), salvos: 0, L: obj.userData.L, Wd: obj.userData.W, H: obj.userData.H,
        pts: hp * 400, sink: 0
      };
      obj.position.copy(pos); obj.rotation.y = yaw;
      return e;
    });
    this.ents = this.enemies;
    this.inFlight = 0;
  }
  aimPoint() {
    return V3(-Math.sin(this.aimAz) * this.range, 0, -Math.cos(this.aimAz) * this.range);
  }
  update(dt) {
    this.t += dt;
    const W = this.W, fx = this.fx, cam = W.camera;
    this.ship.position.y = Ocean.height(0, 0) * 0.3;
    this.ship.rotation.z = Math.sin(this.t * 0.5) * 0.01;
    // aim input
    Input.nudgeAim(dt);
    if (Input.down('KeyA')) Input.aim.x = clamp(Input.aim.x - dt * 0.6, -1, 1);
    if (Input.down('KeyD')) Input.aim.x = clamp(Input.aim.x + dt * 0.6, -1, 1);
    if (Input.down('KeyW')) Input.aim.y = clamp(Input.aim.y + dt * 0.6, -1, 1);
    if (Input.down('KeyS')) Input.aim.y = clamp(Input.aim.y - dt * 0.6, -1, 1);
    if (Input.wheel) Input.aim.y = clamp(Input.aim.y - Input.wheel * 0.04, -1, 1);
    this.aimAz = damp(this.aimAz, -Input.aim.x * 1.25, 6, dt);
    this.range = damp(this.range, lerp(300, 2050, (Input.aim.y + 1) / 2), 6, dt);
    // exact low-angle solution from a muzzle ~13 m above the sea
    const { elev, R, tof } = solveElev(this.range - 30, 13);
    this.tof = tof;
    const ap = this.aimPoint();
    this.ring.position.set(ap.x, 0.8, ap.z);
    this.ring.scale.setScalar(clamp(R * 0.022, 8, 40));
    // turrets
    for (const t of this.ship.userData.turrets) {
      const tw = t.getWorldPosition(V3());
      const want = yawTo(ap.x - tw.x, ap.z - tw.z);
      const isAft = t.rotation.y > Math.PI / 2;
      if (!isAft) t.rotation.y = dampAngle(t.rotation.y, want, 3, dt);
      t.userData.barrels.rotation.x = damp(t.userData.barrels.rotation.x, elev, 3, dt);
    }
    // fire
    this.reload -= dt;
    if (!this.over && Input.fire && this.reload <= 0) {
      this.reload = this.reloadT;
      let n = 0;
      for (const t of this.ship.userData.turrets) {
        if (t.rotation.y > Math.PI / 2) continue;
        for (const b of t.userData.barrels.children) {
          const muzzle = V3(0, 0, -3.1).applyMatrix4(b.matrixWorld);
          const sol = solveElev(Math.hypot(ap.x - muzzle.x, ap.z - muzzle.z), muzzle.y);
          const hs = V3S * Math.cos(sol.elev), vs = V3S * Math.sin(sol.elev);
          const az = yawTo(ap.x - muzzle.x, ap.z - muzzle.z) + rand(-0.004, 0.004), sp = rand(0.994, 1.006);
          const v = fwd(az).multiplyScalar(hs * sp); v.y = vs * sp;
          W.shots.spawn({ pos: muzzle, vel: v, g: G3, life: 30, team: 'p', kind: 'shell', size: 0.55, color: 0xFFC060, trail: true, dmg: 1, data: { main: true } });
          fx.muzzle(muzzle, 6);
          for (let i = 0; i < 4; i++) fx.spawn({ pos: muzzle, vel: v.clone().normalize().multiplyScalar(rand(8, 20)).add(V3(rand(-2, 2), rand(0, 3), rand(-2, 2))), life: rand(1.5, 2.5), s0: 5, s1: 16, c0: 0x8A847A, c1: 0xC8C4BA, a: 0.6, drag: 1.5 });
          n++;
        }
      }
      this.inFlight += 1;
      W.shake = Math.min(2, W.shake + 1.4);
      Sfx.bigGun();
    }
    // enemies
    for (const e of this.enemies) {
      if (!e.alive) {
        if (e.sink < 1) {
          e.sink += dt / 9;
          e.obj.position.y = -e.sink * e.H * 3;
          e.obj.rotation.z = e.sink * 0.5; e.obj.rotation.x = e.sink * 0.12;
          if (e.sink >= 1) e.obj.visible = false;
        }
        continue;
      }
      e.turnT -= dt;
      const d = e.c.length(), az = Math.atan2(-e.c.x, -e.c.z);
      if (e.turnT <= 0) { e.turnT = rand(7, 14); e.tgtYaw = e.yaw + rand(-0.9, 0.9); }
      if (d < 500) e.tgtYaw = yawTo(e.c.x, e.c.z);             // too close: open the range
      if (d > 1850) e.tgtYaw = yawTo(-e.c.x, -e.c.z);          // too far: close in
      if (Math.abs(az) > 1.1) e.tgtYaw = yawTo(-e.c.x, -e.c.z - 800);
      e.yaw = dampAngle(e.yaw, e.tgtYaw, 0.25, dt);
      e.c.addScaledVector(fwd(e.yaw), e.speed * dt);
      e.obj.position.set(e.c.x, Ocean.height(e.c.x, e.c.z) * 0.5, e.c.z);
      e.obj.rotation.y = e.yaw;
      if (Math.random() < 0.6) fx.wake(e.c.clone().addScaledVector(fwd(e.yaw), -e.L / 2).setY(0.3), 1.6);
      // turrets look at us
      for (const t of e.obj.userData.turrets) t.rotation.y = dampAngle(t.rotation.y, angDiff(e.yaw, yawTo(-e.c.x, -e.c.z)), 1.5, dt);
      e.fireT -= dt * this.D.aggr;
      if (!this.over && e.fireT <= 0 && d < 1700) {
        e.fireT = rand(11, 16);
        e.salvos++;
        const pHit = Math.min(0.12 + e.salvos * 0.09, 0.5);
        const hit = Math.random() < pHit;
        const errR = hit ? rand(0, 14) : rand(45, 160) / Math.sqrt(e.salvos);
        const ea = rand(0, Math.PI * 2);
        const tgt = V3(Math.cos(ea) * errR * 0.4, 0, Math.sin(ea) * errR * 1.4);
        const n = e.type === 'battleship' ? 3 : 2;
        for (let i = 0; i < n; i++) {
          const from = e.c.clone().add(V3(rand(-4, 4), e.H * 1.2, rand(-4, 4)));
          const tt = tgt.clone().add(V3(rand(-12, 12), 0, rand(-20, 20)));
          const b = ballistic(from, tt, G3, 180);
          W.shots.spawn({ pos: from, vel: b.vel, g: G3, life: 30, team: 'e', kind: 'shell', size: 0.5, color: 0xFF6A40, trail: true, dmg: e.type === 'battleship' ? 7 : 5, data: { main: true } });
          fx.muzzle(from, 5);
        }
        Sfx.cannon(0.35);
        if (e.salvos === 3) this.g.toast('ENEMY HAS OUR RANGE');
      }
    }
    if (!this.over && this.enemies.every(e => !e.alive)) { this.score(Math.round(this.health) * 40, V3()); this.win(); }

    // camera — over the forward turret, looking down range
    this.zoom = damp(this.zoom, Input.alt ? 1 : 0, 6, dt);
    const dirA = fwd(this.aimAz);
    const cp = V3(0, 27, -52).addScaledVector(dirA, -8);
    cam.position.lerp(cp, 1 - Math.exp(-5 * dt));
    const look = ap.clone(); look.y = lerp(30, 0, this.zoom);
    cam.lookAt(look);
    cam.fov = lerp(55, 12, this.zoom); cam.updateProjectionMatrix();
    W.focus.set(0, 0, -40).addScaledVector(dirA, 60);
    this.playerC.set(0, 6, 0);
    Sfx.setEngine(28, 0.025, 160);
  }
  hitShot(s) { return false; }
  onImpact(s, water) {
    const fx = this.fx, p = s.pos;
    if (s.team === 'p') {
      this.inFlight = Math.max(0, this.inFlight - 1 / 6);
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const lp = p.clone().sub(e.c).applyAxisAngle(V3(0, 1, 0), -e.yaw);
        if (Math.abs(lp.x) < e.Wd / 2 + 3 && Math.abs(lp.z) < e.L / 2 + 3) {
          e.hp -= s.dmg;
          fx.explosion(p.clone().setY(e.H * 0.8), 2.2);
          Sfx.bigBoom(0.7);
          this.fx.burn(e.obj, 120, 3, true, V3(rand(-e.Wd / 4, e.Wd / 4), e.H, lp.z * 0.8));
          this.g.toast(e.hp <= 0 ? `${e.type.toUpperCase()} SUNK` : 'DIRECT HIT');
          if (e.hp <= 0) {
            e.alive = false;
            this.score(e.pts, e.c.clone().setY(10));
            setTimeout(() => { fx.explosion(e.c.clone().setY(e.H), 3.5); Sfx.bigBoom(0.8); }, 700);
          } else this.score(100, e.c.clone().setY(10));
          return;
        }
        const d = Math.hypot(lp.x / (e.Wd / 2 + 30), lp.z / (e.L / 2 + 30));
        if (d < 1) { this.g.toast('STRADDLE'); this.score(20, null); }
      }
      fx.splash(p, 3.2);
      Sfx.splash(0.4);
    } else {
      const lp = p.clone().sub(V3(0, 0, 0));
      if (Math.abs(lp.x) < 19 / 2 + 2 && Math.abs(lp.z) < 128 / 2 + 2) {
        fx.explosion(p.clone().setY(6), 2);
        this.fx.burn(this.ship, 40, 2.5, true, V3(lp.x * 0.5, 8, lp.z * 0.7));
        Sfx.bigBoom(1);
        this.damage(s.dmg, p);
      } else {
        fx.splash(p, 3);
        Sfx.splash(Sfx.att(p.length(), 150));
        if (p.length() < 140) this.W.shake += 0.5;
      }
    }
  }
  hud() {
    const marks = [];
    for (const e of this.enemies) if (e.alive) {
      marks.push({ pos: e.c.clone().setY(e.H * 2.5), kind: 'target', label: `${e.type.slice(0, 2).toUpperCase()} ${Math.round(e.c.length())}m · ${'■'.repeat(e.hp)}${'□'.repeat(e.maxHp - e.hp)}` });
    }
    const alive = this.enemies.filter(e => e.alive).length;
    return {
      objective: 'Sink the enemy battle group',
      progress: 1 - alive / this.enemies.length, progressLabel: `${this.enemies.length - alive} / ${this.enemies.length} sunk`,
      stats: [['BEARING', `${(((-this.aimAz * 180 / Math.PI) + 360) % 360).toFixed(0).padStart(3, '0')}°`], ['RANGE', `${Math.round(this.range)} m`], ['FLIGHT', `${this.tof.toFixed(1)} s`]],
      meter: { label: this.reload > 0 ? 'RELOADING' : 'GUNS READY', value: 1 - clamp(this.reload / this.reloadT, 0, 1), good: this.reload <= 0 },
      heading: this.aimAz,
      blips: this.enemies.filter(e => e.alive).map(e => ({ x: e.c.x, z: e.c.z, c: '#E4572E' })),
      radarRange: 2000, radarCenter: V3(), cross: 'none', marks
    };
  }
}

/* ============================================================
   STAGE 4 — LANDFALL
   Drive the tank off the landing craft, break the bunker line
   and blow the fortress gate.
   ============================================================ */
function beachH(x, z) {
  let h;
  if (z > 40) h = -0.7 - (z - 40) * 0.045;
  else if (z > -20) h = lerp(1, -0.7, (z + 20) / 60);
  else h = 1 + smooth(-20, -380, z) * 9 + fbm(x * 0.03, z * 0.03) * 4 * smooth(-20, -80, z);
  // bluff with a road cut
  const cut = smooth(34, 18, Math.abs(x));
  const bluff = smooth(-400, -440, z) * 24;
  h += bluff * (1 - cut * 0.9) + (z < -400 ? cut * smooth(-400, -470, z) * 2 : 0);
  // side cliffs
  h += smooth(130, 175, Math.abs(x)) * 40;
  return h;
}
export class Landfall extends Stage {
  static meta = {
    code: 'LANDFALL', name: 'The Beach',
    brief: 'The guns have gone quiet. Take the tank off the landing craft and break the bunker line. Watch for anti-tank guns and buried mines: the detector beeps when you get close to one. Blow the fortress gate at the top of the bluff to take the beach.',
    controls: [['W / S', 'Drive'], ['A / D', 'Turn hull'], ['Mouse', 'Aim turret'], ['Click / Space', 'Main gun'], ['Right click / F', 'Coax machine gun']],
    health: 'ARMOR', atmos: {
      top: 0x4E7898, horizon: 0xE6D8BC, water: 0x2B6470, sunDir: V3(-0.5, 0.5, 0.6), sunCol: 0xFFE0B8,
      fogNear: 180, fogFar: 1100, waves: 0.45, hemiGround: 0x6B5F48
    }
  };
  build() {
    const W = this.W;
    W.terrainH = beachH;
    this.add(makeTerrain(380, 720, 126, 240, 0, -200, beachH, (x, z, y, c) => {
      const n = fbm(x * 0.07, z * 0.07);
      if (y < -0.5) c.set(0x9A8A64);
      else if (y < 1.6 && z > -40) c.set(0xD8C793).lerp(new THREE.Color(0xC2AE7C), n);
      else if (y > 18) c.set(0x6E6A60).lerp(new THREE.Color(0x58704A), n);
      else if (z < -150) c.set(0x7A8A4E).lerp(new THREE.Color(0xB4A577), n * 0.8);
      else c.set(0xCDBB88).lerp(new THREE.Color(0x9AA060), smooth(-60, -160, z) * n);
    }));
    const place = (o, x, z, yOff = 0) => { o.position.set(x, beachH(x, z) + yOff, z); this.add(o); return o; };
    // fortress gate
    this.gate = place(Models.fortGate(), 0, -478, -1);
    this.gateE = { type: 'gate', obj: this.gate, hp: 26, r: 14, alive: true, hittable: true, c: V3(0, beachH(0, -478) + 8, -472), pts: 3000, boom: 4 };
    this.gateE.onKill = e => this.gateDown();
    this.ents.push(this.gateE);
    // landing craft & friendly boats
    this.lc = place(Models.landingCraft(), 0, 64, 0);
    this.lc.position.y = 0.4;
    this.lc.userData.ramp.rotation.x = -1.2;
    for (let i = 0; i < 5; i++) { const o = Models.landingCraft(); o.position.set(rand(-120, 120), 0.2, rand(130, 260)); o.rotation.y = rand(-0.3, 0.3); this.add(o); }
    const bs = this.add(Models.ship('battleship')); bs.position.set(-260, 0, 520); bs.rotation.y = 1.2;
    const cr = this.add(Models.ship('cruiser')); cr.position.set(240, 0, 430); cr.rotation.y = -1.4;
    // obstacles
    this.obstacles = [];
    for (let i = 0; i < 34; i++) {
      const x = rand(-120, 120), z = rand(-60, 30);
      if (Math.abs(x) < 10 && z > 0) continue;
      place(Models.hedgehog(), x, z, -0.3).rotation.y = rand(0, 3);
      this.obstacles.push({ x, z, r: 2.2 });
    }
    for (let i = 0; i < 40; i++) {
      const x = rand(-160, 160), z = rand(-380, -60);
      if (Math.abs(x) < 40 && z < -350) continue;
      const r = rand(1.5, 4);
      const rk = place(Models.rock(r, 0x8C8676), x, z, -0.5);
      this.obstacles.push({ x, z, r: r * 0.9 });
    }
    for (let i = 0; i < 30; i++) { const x = rand(-170, 170), z = rand(-400, -180); place(Models.palm(rand(7, 11)), x, z); }
    // bunker line
    const C = this.D.count;
    const bunkerSpots = [[-90, -150], [60, -175], [-30, -240], [110, -270], [-120, -300], [20, -340], [-60, -385], [75, -390]];
    bunkerSpots.slice(0, Math.round(6 * C)).forEach(([x, z]) => {
      const o = place(Models.bunker(), x, z, -1.2);
      const e = { type: 'bunker', obj: o, hp: 6, r: 7, alive: true, hittable: true, c: V3(x, beachH(x, z) + 2.5, z), fireT: rand(2, 5), pts: 600, boom: 2.2 };
      e.onKill = en => { this.fx.burn(en.obj, 60, 2.6, true, V3(0, 4, 0)); en.obj.children.forEach(ch => ch.material = mat(0x403E39)); };
      this.ents.push(e);
      this.obstacles.push({ x, z, r: 6 });
    });
    for (let i = 0; i < Math.round(5 * C); i++) {
      const x = rand(-130, 130), z = rand(-100, -360);
      const o = place(Models.atGun(), x, z);
      const e = { type: 'at', obj: o, hp: 3, r: 3.2, alive: true, hittable: true, c: V3(x, beachH(x, z) + 1.4, z), fireT: rand(2, 5), pts: 350, boom: 1.4 };
      e.onKill = en => { en.obj.rotation.z = 0.5; en.obj.children.forEach(ch => ch.material = mat(0x2C2B28)); this.fx.burn(en.obj, 12, 1.2, false); };
      this.ents.push(e);
    }
    // infantry
    for (let i = 0; i < Math.round(18 * C); i++) {
      const hx = rand(-120, 120), hz = rand(-80, -390);
      const o = place(Models.soldier(0x6A6450, 0x4A4636), hx, hz);
      const e = { type: 'inf', obj: o, hp: 1, r: 1.6, alive: true, hittable: true, c: V3(hx, beachH(hx, hz) + 1, hz), home: V3(hx, 0, hz), tgt: V3(hx, 0, hz), fireT: rand(1, 4), pts: 50, boom: 0.4, ph: rand(0, 6) };
      e.onKill = en => { en.obj.rotation.x = -Math.PI / 2; en.obj.position.y += 0.3; en.dead = 0; };
      this.ents.push(e);
    }
    // mines
    this.mines = [];
    for (let i = 0; i < Math.round(22 * C); i++) {
      const x = rand(-125, 125), z = rand(-20, -330);
      const o = place(Models.landMine(), x, z, -0.05);
      o.visible = false;
      this.mines.push({ obj: o, x, z, alive: true });
    }
    // repair crates
    this.crates = [[-70, -110], [90, -230], [-20, -320]].map(([x, z]) => ({ obj: place(Models.crate(), x, z), x, z, alive: true }));
    // player tank
    this.tank = this.add(Models.tank(true));
    this.pos = V3(0, 0, 50); this.yaw = 0; this.speed = 0; this.turretYaw = 0;
    this.reload = 0; this.mgCD = 0; this.bumpCD = 0; this.mineBeep = 0;
    this.focus.copy(this.pos); this.previewR = 36; this.previewH = 14;
    this.playerR = 3.4;
    this.gateMsg = false;
  }
  gateDown() {
    const fx = this.fx;
    this.gate.children.forEach(ch => { if (ch.scale.x === 16) ch.visible = false; });
    for (let i = 0; i < 6; i++) setTimeout(() => { fx.explosion(this.gateE.c.clone().add(V3(rand(-20, 20), rand(-4, 8), rand(-2, 4))), 3); Sfx.bigBoom(); }, i * 260);
    fx.burn(this.gate, 60, 4, true, V3(0, 12, 0));
    setTimeout(() => { this.score(Math.round(this.health) * 50, this.pos); this.win(); }, 1800);
  }
  update(dt) {
    this.t += dt;
    const W = this.W, fx = this.fx, cam = W.camera;
    // drive
    const thr = this.over ? 0 : (Input.down('KeyW', 'ArrowUp') ? 1 : 0) - (Input.down('KeyS', 'ArrowDown') ? 1 : 0);
    const turn = this.over ? 0 : (Input.down('KeyA', 'ArrowLeft') ? 1 : 0) - (Input.down('KeyD', 'ArrowRight') ? 1 : 0);
    const inWater = beachH(this.pos.x, this.pos.z) < -0.8;
    const maxF = inWater ? 7 : 15;
    this.speed = damp(this.speed, thr > 0 ? maxF : thr < 0 ? -6 : 0, thr ? 1.4 : 2.5, dt);
    this.yaw += turn * (1.0 - Math.abs(this.speed) * 0.02) * dt;
    const F = fwd(this.yaw);
    const next = this.pos.clone().addScaledVector(F, this.speed * dt);
    // slope limit + obstacles
    const hNow = beachH(this.pos.x, this.pos.z), hNext = beachH(next.x, next.z);
    let blocked = (hNext - hNow) / Math.max(0.01, Math.abs(this.speed * dt)) > 0.75;
    for (const o of this.obstacles) if (Math.hypot(next.x - o.x, next.z - o.z) < o.r + 2.6) { blocked = true; break; }
    if (!this.gateE.alive ? false : next.z < -462) blocked = true;
    next.x = clamp(next.x, -150, 150); next.z = clamp(next.z, -500, 62);
    if (blocked) {
      if (Math.abs(this.speed) > 6 && this.bumpCD <= 0) { this.bumpCD = 0.8; Sfx.click(); fx.dust(next.clone().setY(hNext), 0.8); }
      this.speed *= -0.25;
    } else this.pos.copy(next);
    this.bumpCD -= dt;
    // terrain fit
    const R = rightOf(this.yaw);
    const sF = this.pos.clone().addScaledVector(F, 2.6), sB = this.pos.clone().addScaledVector(F, -2.6);
    const sL = this.pos.clone().addScaledVector(R, -1.8), sRr = this.pos.clone().addScaledVector(R, 1.8);
    const hF = beachH(sF.x, sF.z), hB = beachH(sB.x, sB.z), hL = beachH(sL.x, sL.z), hR = beachH(sRr.x, sRr.z);
    const y = (hF + hB + hL + hR) / 4;
    this.pos.y = y;
    this.tank.position.copy(this.pos);
    this.tank.rotation.set(Math.atan2(hF - hB, 5.2), this.yaw, Math.atan2(hR - hL, 3.6), 'YXZ');
    this.playerC.set(this.pos.x, y + 1.8, this.pos.z);
    this.focus.copy(this.pos);
    if (Math.abs(this.speed) > 2 && Math.random() < 0.6) fx.dust(sB.clone().setY(y + 0.3), 0.35, inWater ? 0xE6EEF0 : 0xCDBB88);
    Sfx.setEngine(32 + Math.abs(this.speed) * 3, 0.07, 180 + Math.abs(this.speed) * 20);

    // turret aim
    let aim = null;
    if (Input.mouse.inside) aim = W.pick(Input.mouse.x, Input.mouse.y, 700);
    if (!aim) { // keyboard assist: nearest enemy in front
      let best = null, bd = 260;
      for (const e of this.ents) if (e.alive && e.type !== 'inf') {
        const to = e.c.clone().sub(this.pos); const d = to.length();
        if (d < bd && Math.abs(angDiff(this.yaw, yawTo(to.x, to.z))) < 0.5) { bd = d; best = e; }
      }
      aim = best ? best.c.clone() : this.pos.clone().addScaledVector(F, 120).setY(beachH(this.pos.x + F.x * 120, this.pos.z + F.z * 120));
    }
    this.aim = aim;
    const want = yawTo(aim.x - this.pos.x, aim.z - this.pos.z);
    this.turretYaw = dampAngle(this.turretYaw, want, 4, dt);
    this.tank.userData.turret.rotation.y = this.turretYaw - this.yaw;
    // main gun
    this.reload -= dt; this.mgCD -= dt;
    const gun = this.tank.userData.gun;
    gun.position.z = damp(gun.position.z, -1.3, 6, dt);
    if (!this.over && Input.fire && this.reload <= 0) {
      this.reload = 1.15;
      const muzzle = V3(0, 0, -5.2).applyMatrix4(gun.matrixWorld);
      const tgt = aim.clone();
      const d = Math.hypot(tgt.x - muzzle.x, tgt.z - muzzle.z);
      if (d > 340) tgt.sub(muzzle).multiplyScalar(340 / d).add(muzzle);
      const b = ballistic(muzzle, tgt, 20, 160);
      W.shots.spawn({ pos: muzzle, vel: b.vel, g: 20, life: 6, team: 'p', kind: 'shell', size: 0.35, color: 0xFFD070, dmg: 2, splash: 1, trail: true, data: { he: true } });
      fx.muzzle(muzzle, 3.5); fx.dust(muzzle.clone().setY(y + 0.5), 1);
      gun.position.z = -0.6;
      Sfx.cannon(); W.shake += 0.4;
    }
    if (!this.over && Input.alt && this.mgCD <= 0) {
      this.mgCD = 0.08;
      const m = V3(0.5, 0.2, -2.6).applyMatrix4(gun.matrixWorld);
      const v = aim.clone().add(V3(rand(-1, 1), rand(0, 1), rand(-1, 1))).sub(m).normalize().multiplyScalar(260);
      W.shots.spawn({ pos: m, vel: v, life: 1.4, team: 'p', dmg: 0.34, color: 0xFFE08A, len: 4, r: 0.4, data: { mg: true } });
      Sfx.mg(0.5);
    }

    // mines
    let nearMine = 1e9;
    for (const m of this.mines) {
      if (!m.alive) continue;
      const d = Math.hypot(m.x - this.pos.x, m.z - this.pos.z);
      nearMine = Math.min(nearMine, d);
      m.obj.visible = d < 20;
      if (!this.over && d < 3) {
        m.alive = false; m.obj.visible = false;
        fx.explosion(m.obj.position.clone(), 1.6); Sfx.bigBoom();
        this.damage(22, m.obj.position);
      }
    }
    this.mineBeep -= dt;
    if (nearMine < 20 && this.mineBeep <= 0 && !this.over) { this.mineBeep = clamp(nearMine / 20, 0.12, 1); Sfx.beep(1500); }
    this.nearMine = nearMine;
    // crates
    for (const c of this.crates) if (c.alive) {
      c.obj.rotation.y += dt;
      if (Math.hypot(c.x - this.pos.x, c.z - this.pos.z) < 4.5) { c.alive = false; c.obj.visible = false; this.heal(35); Sfx.pickup(); this.g.toast('FIELD REPAIRS +35'); }
    }

    // enemies
    const P = this.playerC;
    for (const e of this.ents) {
      if (!e.alive) {
        if (e.type === 'inf' && e.dead !== undefined && e.dead < 3) { e.dead += dt; if (e.dead > 3) e.obj.visible = false; }
        continue;
      }
      const d = e.c.distanceTo(P);
      if (e.type === 'bunker') {
        const g = e.obj.userData.gun;
        g.rotation.y = angDiff(e.obj.rotation.y, yawTo(P.x - e.c.x, P.z - e.c.z)) * 0.5;
        e.fireT -= dt * this.D.aggr;
        if (!this.over && e.fireT <= 0 && d < 240) {
          e.fireT = rand(3.2, 4.6);
          const from = e.c.clone().add(V3(0, 0.6, 0)).addScaledVector(V3(P.x - e.c.x, 0, P.z - e.c.z).normalize(), 5);
          const lead = P.clone().addScaledVector(F, this.speed * 1.4).add(V3(rand(-6, 6), 0, rand(-6, 6)));
          const b = ballistic(from, lead, 20, 95);
          W.shots.spawn({ pos: from, vel: b.vel, g: 20, life: 8, team: 'e', kind: 'shell', size: 0.45, color: 0xFF7040, dmg: 12, splash: 1, trail: true });
          fx.muzzle(from, 2.5); Sfx.cannon(Sfx.att(d, 120));
        }
      } else if (e.type === 'at') {
        const gyaw = yawTo(P.x - e.c.x, P.z - e.c.z);
        e.obj.rotation.y = dampAngle(e.obj.rotation.y, gyaw, 1.2, dt);
        e.fireT -= dt * this.D.aggr;
        if (!this.over && e.fireT <= 0 && d < 200 && Math.abs(angDiff(e.obj.rotation.y, gyaw)) < 0.2) {
          e.fireT = rand(2.4, 3.6);
          const from = e.c.clone().add(V3(0, 0.3, 0)).addScaledVector(fwd(e.obj.rotation.y), 3.5);
          const v = P.clone().add(V3(rand(-1.5, 1.5), 0, rand(-1.5, 1.5))).sub(from).normalize().multiplyScalar(130);
          W.shots.spawn({ pos: from, vel: v, life: 3, team: 'e', dmg: 9, color: 0xFF8040, len: 3, width: 2, r: 0.6 });
          fx.muzzle(from, 2); Sfx.cannon(0.5 * Sfx.att(d, 120));
        }
      } else if (e.type === 'inf') {
        const ex = e.c.x, ez = e.c.z;
        if (d < 120) { // take cover toward the nearest bunker side / keep distance
          if (Math.hypot(e.tgt.x - ex, e.tgt.z - ez) < 2) e.tgt.set(e.home.x + rand(-14, 14), 0, e.home.z + rand(-10, 10));
        } else if (Math.random() < 0.005) e.tgt.set(e.home.x + rand(-10, 10), 0, e.home.z + rand(-10, 10));
        const mv = V3(e.tgt.x - ex, 0, e.tgt.z - ez);
        const ml = mv.length();
        if (ml > 0.5) {
          mv.multiplyScalar(Math.min(ml, 3.2 * dt) / ml);
          e.c.x += mv.x; e.c.z += mv.z;
          e.obj.rotation.y = yawTo(mv.x, mv.z);
          const s = Math.sin(this.t * 10 + e.ph) * 0.6;
          e.obj.userData.legs[0].rotation.x = s; e.obj.userData.legs[1].rotation.x = -s;
        }
        e.c.y = beachH(e.c.x, e.c.z) + 1;
        e.obj.position.set(e.c.x, e.c.y - 1, e.c.z);
        e.fireT -= dt * this.D.aggr;
        if (!this.over && e.fireT <= 0 && d < 110) {
          e.fireT = rand(2.5, 4.5);
          e.obj.rotation.y = yawTo(P.x - e.c.x, P.z - e.c.z);
          const from = e.c.clone().add(V3(0, 0.6, 0));
          const v = P.clone().add(V3(rand(-2, 2), rand(-1, 1), rand(-2, 2))).sub(from).normalize().multiplyScalar(170);
          W.shots.spawn({ pos: from, vel: v, life: 1.5, team: 'e', dmg: 0.8, color: 0xFF9A60, len: 2.5, width: 0.6, r: 0.2 });
        }
        if (!this.over && Math.abs(this.speed) > 3 && Math.hypot(e.c.x - this.pos.x, e.c.z - this.pos.z) < 3.4) this.kill(e);
      }
    }
    if (!this.gateMsg && this.ents.filter(e => e.type === 'bunker' && e.alive).length === 0) {
      this.gateMsg = true; this.g.banner('BUNKER LINE BROKEN', 'Push up the road and blow the gate');
    }

    // camera
    const cp = this.pos.clone().addScaledVector(F, -19); cp.y = Math.max(y + 11, beachH(cp.x, cp.z) + 4);
    cam.position.lerp(cp, 1 - Math.exp(-3.5 * dt));
    cam.lookAt(this.pos.clone().addScaledVector(F, 16).add(V3(0, 3, 0)));
  }
  onImpact(s, water) {
    const fx = this.fx;
    if (s.kind === 'shell') {
      water ? fx.splash(s.pos, 1.2) : fx.explosion(s.pos, 1, { noDebris: s.team === 'e' });
      Sfx.boom(Sfx.att(s.pos.distanceTo(this.W.camera.position), 90));
      if (s.team === 'p') this.blast(s.pos, 7, 2, 'p');
      else this.blast(s.pos, 6, s.dmg);
    } else this.W.defaultImpact(s, water);
  }
  hitShot(s) {
    if (s.team === 'p' && s.data.mg) {
      for (const e of this.ents) {
        if (!e.alive || !e.hittable) continue;
        if (segSphere(s.prev, s.pos, e.c, e.r)) {
          if (e.type === 'inf' || e.type === 'at') this.hurt(e, s.dmg * (e.type === 'inf' ? 3 : 1), s);
          else { this.fx.sparks(s.pos, 2); }
          return true;
        }
      }
      return false;
    }
    if (s.team === 'p' && s.kind === 'shell') {
      for (const e of this.ents) {
        if (!e.alive || !e.hittable) continue;
        if (segSphere(s.prev, s.pos, e.c, e.r)) {
          this.fx.explosion(s.pos, 1.2);
          Sfx.boom();
          this.hurt(e, s.dmg, s);
          this.blast(s.pos, 6, 1, 'p');
          return true;
        }
      }
      return false;
    }
    return super.hitShot(s);
  }
  hud() {
    const left = this.ents.filter(e => (e.type === 'bunker' || e.type === 'at') && e.alive).length;
    const total = this.ents.filter(e => e.type === 'bunker' || e.type === 'at').length;
    const marks = [];
    if (this.aim) marks.push({ pos: this.aim, kind: 'aim' });
    if (this.gateMsg && this.gateE.alive) marks.push({ pos: this.gateE.c, kind: 'warn', label: `GATE ${Math.round(this.gateE.hp / 26 * 100)}%` });
    for (const e of this.ents) if (e.alive && e.type !== 'inf' && e.type !== 'gate' && e.c.distanceTo(this.playerC) < 300) marks.push({ pos: e.c.clone().add(V3(0, 4, 0)), kind: 'target', label: e.type === 'at' ? 'AT' : 'BNK' });
    return {
      objective: this.gateMsg ? 'Destroy the fortress gate' : 'Break the bunker line',
      progress: this.gateMsg ? 0.75 + 0.25 * (1 - this.gateE.hp / 26) : (1 - left / total) * 0.75,
      progressLabel: this.gateMsg ? 'Gate exposed' : `${total - left} / ${total} positions`,
      stats: [['SPEED', `${Math.round(Math.abs(this.speed) * 3.6)} km/h`], ['MINE DET', this.nearMine < 20 ? `${Math.round(this.nearMine)} m` : 'clear']],
      meter: { label: this.reload > 0 ? 'LOADING' : 'GUN READY', value: 1 - clamp(this.reload / 1.15, 0, 1), good: this.reload <= 0 },
      heading: this.yaw,
      blips: this.ents.filter(e => e.alive).map(e => ({ x: e.c.x, z: e.c.z, c: e.type === 'inf' ? '#C9B78A' : e.type === 'gate' ? '#FFC857' : '#E4572E' })),
      radarRange: 260, cross: 'mouse', marks, warn: this.nearMine < 10 ? 'MINE' : null
    };
  }
}

/* ============================================================
   STAGE 5 — EXTRACTION
   Fly a rescue helicopter onto the island, knock out the guard
   towers, land at the camps and carry the prisoners home.
   ============================================================ */
const ISLAND = { x: 0, z: -620 };
const CAMPS = [{ x: -170, z: -520 }, { x: 150, z: -780 }];
function islandH(x, z) {
  const dx = (x - ISLAND.x) / 400, dz = (z - ISLAND.z) / 430;
  const r = Math.sqrt(dx * dx + dz * dz) + (fbm(x * 0.004, z * 0.004) - 0.5) * 0.25;
  let h = -10 + smooth(1.05, 0.78, r) * 13 + fbm(x * 0.011, z * 0.011) * 70 * smooth(0.85, 0.35, r);
  for (const c of CAMPS) {
    const d = Math.hypot(x - c.x, z - c.z);
    const ch = 6 + fbm(c.x * 0.011, c.z * 0.011) * 20;
    h = lerp(ch, h, smooth(32, 55, d));
  }
  return h;
}
export class Extraction extends Stage {
  static meta = {
    code: 'EXTRACTION', name: 'Prisoner Rescue',
    brief: 'Allied prisoners are held in two camps on the island. Fly in, destroy each camp\'s guard tower to open the gate, and land beside the camp. The prisoners run to you, up to 8 per trip. Bring them back to the carrier deck. AA guns fire flak and SAM sites launch missiles. Drop flares (X) to break a missile lock.',
    controls: [['W / S', 'Forward / back'], ['A / D', 'Turn'], ['E / Q', 'Climb / descend'], ['Mouse + Click', 'Rockets'], ['Right click / F', 'Chin gun'], ['X', 'Flares']],
    health: 'AIRFRAME', atmos: {
      top: 0x2C5C88, horizon: 0xEBCFA4, water: 0x1F5D6E, sunDir: V3(0.7, 0.18, -0.6), sunCol: 0xFFB070, sunI: 2.3,
      fogNear: 250, fogFar: 1700, waves: 0.8, hemiGround: 0x4A4A36, exposure: 1.08
    }
  };
  build() {
    const W = this.W;
    W.terrainH = islandH;
    this.add(makeTerrain(1000, 1000, 160, 160, 0, -620, islandH, (x, z, y, c) => {
      const n = fbm(x * 0.04, z * 0.04);
      if (y < 1.2) c.set(0xD2C08C);
      else if (y > 45) c.set(0x7A766A).lerp(new THREE.Color(0x9A968A), n);
      else c.set(0x4E6B36).lerp(new THREE.Color(0x6E8044), n);
      for (const cp of CAMPS) if (Math.hypot(x - cp.x, z - cp.z) < 36) c.set(0x9A8660).lerp(new THREE.Color(0x857250), n);
    }));
    const place = (o, x, z, yo = 0) => { o.position.set(x, islandH(x, z) + yo, z); this.add(o); return o; };
    // vegetation
    for (let i = 0; i < 110; i++) {
      const x = rand(-380, 380), z = rand(-1000, -240), h = islandH(x, z);
      if (h < 1.5 || h > 40 || CAMPS.some(c => Math.hypot(x - c.x, z - c.z) < 50)) continue;
      place(Models.palm(rand(7, 12)), x, z, -0.3);
    }
    // carrier
    this.carrier = this.add(Models.ship('carrier'));
    this.carrier.position.set(0, 0, 260);
    this.deckY = this.carrier.userData.deckY;
    this.pad = V3(-2, this.deckY, 260 - 50);
    // camps
    this.camps = CAMPS.map((c, i) => {
      const y = islandH(c.x, c.z);
      const hut = place(Models.hut(), c.x - 8, c.z - 10); hut.rotation.y = 0.3;
      place(Models.hut(0x6E5E44), c.x + 10, c.z - 6).rotation.y = -0.4;
      // fence
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * Math.PI * 2;
        const fx = c.x + Math.cos(a) * 22, fz = c.z + Math.sin(a) * 22;
        place(box(0.25, 2.6, 0.25, mat(PAL.trunk)), fx, fz, 1.3);
        const rail = place(box(0.08, 0.08, 5, mat(0x9A9A9A)), fx, fz, 2.2); rail.rotation.y = -a;
      }
      const tw = place(Models.tower(), c.x + 18, c.z + 16);
      const tE = { type: 'tower', obj: tw, hp: 4, r: 4, alive: true, hittable: true, c: V3(c.x + 18, y + 9.5, c.z + 16), pts: 500, boom: 1.8, camp: i };
      tE.onKill = e => { e.obj.rotation.z = 1.2; e.obj.position.y -= 2; this.fx.burn(e.obj, 20, 1.6, true); this.g.banner('GATE OPEN', `Camp ${'AB'[e.camp]}: land beside the compound`); };
      this.ents.push(tE);
      const pows = [];
      for (let k = 0; k < 6; k++) {
        const px = c.x + rand(-10, 10), pz = c.z + rand(-6, 10);
        const o = place(Models.soldier(PAL.pow, 0xDDD2B4), px, pz);
        pows.push({ obj: o, pos: V3(px, y, pz), state: 'wait', ph: rand(0, 6) });
      }
      const fl = place(Models.flag(0xEDE6D2), c.x, c.z + 2);
      return { ...c, y, tower: tE, pows, flag: fl };
    });
    // AA + SAM
    const C = this.D.count;
    const aaSpots = [[-60, -320], [90, -360], [-220, -640], [10, -600], [230, -560], [-80, -840], [60, -950], [260, -820], [-300, -480], [160, -460]];
    aaSpots.slice(0, Math.round(7 * C)).forEach(([x, z]) => {
      const o = place(Models.aaSite(), x, z, -0.2);
      const e = { type: 'aa', obj: o, hp: 4, r: 4, alive: true, hittable: true, c: V3(x, islandH(x, z) + 1.5, z), fireT: rand(1, 3), pts: 400, boom: 1.6 };
      e.onKill = en => { en.obj.userData.turret.visible = false; this.fx.burn(en.obj, 25, 1.8, true); };
      this.ents.push(e);
    });
    [[-20, -720], [200, -680], [-200, -900]].slice(0, Math.round(2 * C)).forEach(([x, z]) => {
      const o = place(Models.aaSite(), x, z, -0.2);
      o.userData.gun.children.forEach(ch => { ch.scale.set(0.45, 2.2, 0.45); ch.material = mat(0xD8D2C0); });
      const e = { type: 'sam', obj: o, hp: 5, r: 4.5, alive: true, hittable: true, c: V3(x, islandH(x, z) + 1.5, z), fireT: rand(5, 9), pts: 700, boom: 2 };
      e.onKill = en => { en.obj.userData.turret.visible = false; this.fx.burn(en.obj, 30, 2.2, true); };
      this.ents.push(e);
    });
    this.missiles = [];
    // helicopter
    this.heli = this.add(Models.heli(true));
    this.pos = this.pad.clone().add(V3(0, 2.2, 0));
    this.vel = V3(); this.yaw = 0; this.vy = 0; this.tilt = { x: 0, z: 0 };
    this.aboard = 0; this.rescued = 0; this.cap = 8; this.need = 12;
    this.rocketCD = 0; this.gunCD = 0; this.side = 1; this.flares = 4; this.flareCD = 0; this.flaresActive = 0;
    this.landed = true; this.boardT = 0;
    this.focus.copy(this.pos); this.previewR = 40; this.previewH = 14;
    this.playerR = 4.5;
  }
  update(dt) {
    this.t += dt;
    const W = this.W, fx = this.fx, cam = W.camera;
    this.carrier.position.y = Ocean.height(0, 260) * 0.2;
    // controls
    const on = !this.over;
    const thr = on ? (Input.down('KeyW', 'ArrowUp') ? 1 : 0) - (Input.down('KeyS', 'ArrowDown') ? 1 : 0) : 0;
    const turn = on ? (Input.down('KeyA', 'ArrowLeft') ? 1 : 0) - (Input.down('KeyD', 'ArrowRight') ? 1 : 0) : 0;
    let climb = on ? (Input.down('KeyE', 'PageUp') ? 1 : 0) - (Input.down('KeyQ', 'PageDown') ? 1 : 0) : 0;
    if (Input.wheel) climb -= Input.wheel * 4;
    this.yaw += turn * 1.4 * dt;
    const F = fwd(this.yaw);
    const acc = F.clone().multiplyScalar(thr * 26);
    this.vel.addScaledVector(acc, dt);
    this.vel.multiplyScalar(Math.exp(-0.9 * dt));
    if (this.vel.length() > 48) this.vel.setLength(48);
    const ground = this.groundAt(this.pos.x, this.pos.z);
    const settle = (!climb && this.pos.y - ground < 5 && this.vel.length() < 8) ? -3 : 0; // auto-settle when low and slow
    this.vy = damp(this.vy, climb * 14 + settle - (this.failed ? 18 : 0), 3, dt);
    this.pos.addScaledVector(this.vel, dt);
    this.pos.y += this.vy * dt;
    this.pos.y = Math.min(this.pos.y, 220);
    const g2 = this.groundAt(this.pos.x, this.pos.z);
    this.landed = false;
    if (this.pos.y < g2 + 2.25) {
      const impact = -this.vy;
      if (impact > 10 && on) this.damage(impact * 1.2, this.pos);
      if (this.vel.length() > 12 && on && g2 > 0.5) { this.damage(10, this.pos); this.vel.multiplyScalar(-0.3); Sfx.hurt(); }
      this.pos.y = g2 + 2.2; this.vy = Math.max(0, this.vy);
      this.landed = this.vel.length() < 5;
      if (this.landed) this.vel.multiplyScalar(Math.exp(-4 * dt));
    }
    this.pos.x = clamp(this.pos.x, -700, 700); this.pos.z = clamp(this.pos.z, -1300, 600);
    // visuals
    const local = this.vel.clone().applyAxisAngle(V3(0, 1, 0), -this.yaw);
    this.tilt.x = damp(this.tilt.x, clamp(local.z / 48, -1, 1) * 0.35 - thr * 0.12, 3, dt);
    this.tilt.z = damp(this.tilt.z, -turn * 0.2 - clamp(local.x / 48, -1, 1) * 0.3, 3, dt);
    this.heli.position.copy(this.pos);
    this.heli.rotation.set(this.tilt.x, this.yaw, this.tilt.z, 'YXZ');
    this.heli.userData.rotor.rotation.y += dt * 28;
    this.heli.userData.tailRotor.rotation.x += dt * 40;
    this.playerC.copy(this.pos);
    this.focus.copy(this.pos);
    if (this.pos.y - ground < 18 && Math.random() < 0.7) {
      const p = this.pos.clone().add(V3(rand(-6, 6), 0, rand(-6, 6))); p.y = ground + 0.3;
      W.isWater(p.x, p.z) ? fx.wake(p, 1.2) : fx.dust(p, 0.4);
    }
    if (this.health < 35 && Math.random() < 0.5) fx.trail(this.pos.clone().add(V3(0, 1, 0)), 1.2);
    Sfx.setEngine(26 + this.vel.length() * 0.4 + Math.abs(this.vy) * 0.6, 0.08, 220);

    // weapons
    this.rocketCD -= dt; this.gunCD -= dt; this.flareCD -= dt; this.flaresActive -= dt;
    let aim = Input.mouse.inside ? W.pick(Input.mouse.x, Input.mouse.y, 900) : null;
    if (!aim) aim = this.pos.clone().addScaledVector(F, 120).add(V3(0, -30, 0));
    this.aim = aim;
    if (on && Input.fire && this.rocketCD <= 0) {
      this.rocketCD = 0.32; this.side *= -1;
      const from = this.pos.clone().addScaledVector(rightOf(this.yaw), 2.1 * this.side).add(V3(0, -0.5, 0));
      const v = aim.clone().sub(from).normalize().multiplyScalar(150).add(this.vel);
      W.shots.spawn({ pos: from, vel: v, g: 2, life: 5, team: 'p', kind: 'rocket', dmg: 2, splash: 0.9, trail: true, r: 0.8 });
      Sfx.rocket();
    }
    if (on && Input.alt && this.gunCD <= 0) {
      this.gunCD = 0.07;
      const from = this.pos.clone().addScaledVector(F, 3).add(V3(0, -1.4, 0));
      const v = aim.clone().add(V3(rand(-1.5, 1.5), 0, rand(-1.5, 1.5))).sub(from).normalize().multiplyScalar(300);
      W.shots.spawn({ pos: from, vel: v, life: 2, team: 'p', dmg: 0.4, color: 0xFFE08A, len: 5, r: 0.4 });
      fx.muzzle(from, 0.8); Sfx.mg(0.5);
    }
    if (on && Input.hit('KeyX') && this.flares > 0 && this.flareCD <= 0) {
      this.flares--; this.flareCD = 1; this.flaresActive = 3;
      for (let i = 0; i < 8; i++) fx.spawn({ pos: this.pos.clone(), vel: V3(rand(-14, 14), rand(-4, 8), rand(-14, 14)), life: 2.6, s0: 3, s1: 1.4, c0: 0xFFF6D0, c1: 0xFF8A30, add: true, g: 6 });
      Sfx.tone(1800, 0.4, 'sawtooth', 0.05, -1200);
      for (const m of this.missiles) if (m.alive) m.decoy = this.pos.clone().add(V3(rand(-30, 30), -20, rand(-30, 30)));
    }

    // camps & prisoners
    for (const c of this.camps) {
      c.flag.userData.cloth.rotation.y = Math.sin(this.t * 3) * 0.3;
      const nearCamp = Math.hypot(this.pos.x - c.x, this.pos.z - c.z) < 60;
      for (const p of c.pows) {
        if (p.state === 'wait') {
          p.obj.rotation.y = Math.sin(this.t * 0.5 + p.ph) * 0.8;
          if (!c.tower.alive && this.landed && nearCamp && this.aboard < this.cap && on) {
            const running = c.pows.filter(q => q.state === 'run').length;
            if (running + this.aboard < this.cap && Math.random() < dt * 2) p.state = 'run';
          } else if (!c.tower.alive && Math.random() < dt * 0.6) p.obj.position.y = p.pos.y + Math.abs(Math.sin(this.t * 6 + p.ph)) * 0.4; // waving
        } else if (p.state === 'run') {
          if (!(this.landed && nearCamp)) { p.state = 'wait'; continue; }
          const to = V3(this.pos.x - p.pos.x, 0, this.pos.z - p.pos.z);
          const d = to.length();
          if (d < 3) { p.state = 'aboard'; p.obj.visible = false; this.aboard++; Sfx.pickup(); this.score(150, this.pos); continue; }
          to.multiplyScalar(Math.min(d, 5 * dt) / d);
          p.pos.add(to); p.pos.y = islandH(p.pos.x, p.pos.z);
          p.obj.position.copy(p.pos);
          p.obj.rotation.y = yawTo(to.x, to.z);
          const s = Math.sin(this.t * 12 + p.ph) * 0.7;
          p.obj.userData.legs[0].rotation.x = s; p.obj.userData.legs[1].rotation.x = -s;
        }
      }
    }
    // unloading on the carrier
    const onDeck = this.landed && Math.abs(this.pos.x - this.carrier.position.x) < 16 && Math.abs(this.pos.z - this.carrier.position.z) < 80 && this.pos.y > 5;
    if (onDeck && on) {
      if (this.aboard > 0) {
        this.boardT += dt;
        if (this.boardT > 0.35) {
          this.boardT = 0; this.aboard--; this.rescued++;
          Sfx.pickup(); this.score(500, this.pos);
          if (this.rescued >= this.need) { this.score(Math.round(this.health) * 60, this.pos); this.win(); }
          else if (this.aboard === 0) this.g.banner(`${this.rescued} / ${this.need} RESCUED`, 'Refueled and repaired. Head back to the island.');
        }
      }
      if (this.health < 100) this.heal(dt * 12);
      if (this.flares < 4 && Math.random() < dt * 0.5) this.flares++;
    }

    // enemies
    const P = this.pos;
    for (const e of this.ents) {
      if (!e.alive) continue;
      const d = e.c.distanceTo(P);
      if (e.type === 'aa') {
        const tur = e.obj.userData.turret;
        tur.rotation.y = dampAngle(tur.rotation.y, yawTo(P.x - e.c.x, P.z - e.c.z), 3, dt);
        e.obj.userData.gun.rotation.x = Math.atan2(P.y - e.c.y, Math.hypot(P.x - e.c.x, P.z - e.c.z));
        e.fireT -= dt * this.D.aggr;
        if (on && e.fireT <= 0 && d < 380 && P.y - this.groundAt(P.x, P.z) > 3) {
          e.fireT = rand(1.8, 2.8);
          const tof = d / 220;
          const lead = P.clone().addScaledVector(this.vel, tof).add(V3(rand(-10, 10), rand(-6, 6), rand(-10, 10)));
          const from = e.c.clone().add(V3(0, 1, 0));
          const v = lead.sub(from).normalize().multiplyScalar(220);
          W.shots.spawn({ pos: from, vel: v, life: tof + rand(-0.1, 0.2), team: 'e', kind: 'shell', size: 0.3, color: 0xFF7A50, dmg: 6, fuse: 1, data: { flak: true } });
          fx.muzzle(from, 1.5); Sfx.flak(0.4 * Sfx.att(d, 150));
        }
      } else if (e.type === 'sam') {
        const tur = e.obj.userData.turret;
        tur.rotation.y = dampAngle(tur.rotation.y, yawTo(P.x - e.c.x, P.z - e.c.z), 2, dt);
        e.obj.userData.gun.rotation.x = 0.7;
        e.fireT -= dt * this.D.aggr;
        if (on && e.fireT <= 0 && d < 520 && P.y - this.groundAt(P.x, P.z) > 6) {
          e.fireT = rand(9, 13);
          const o = this.add(new THREE.Group());
          o.add(cyl(0.25, 3, mat(0xD8D2C0), 0, 0, 0, 'z'));
          const m = { obj: o, pos: e.c.clone().add(V3(0, 3, 0)), dir: V3(0, 1, 0), speed: 40, alive: true, life: 9, decoy: null, hp: 1 };
          this.missiles.push(m);
          Sfx.rocket(1); Sfx.alarm();
          this.g.toast('MISSILE LAUNCH — FLARES (X)');
        }
      }
    }
    // missiles
    for (const m of this.missiles) {
      if (!m.alive) continue;
      m.life -= dt; m.speed = Math.min(95, m.speed + 60 * dt);
      const tgt = m.decoy || P;
      const want = tgt.clone().sub(m.pos).normalize();
      m.dir.lerp(want, clamp(1.7 * dt, 0, 1)).normalize();
      m.pos.addScaledVector(m.dir, m.speed * dt);
      m.obj.position.copy(m.pos); m.obj.lookAt(m.pos.clone().add(m.dir));
      fx.trail(m.pos, 1.2, true);
      const hitG = m.pos.y < this.groundAt(m.pos.x, m.pos.z);
      if (m.decoy && m.pos.distanceTo(m.decoy) < 6) m.life = 0;
      if (!this.over && m.pos.distanceTo(P) < 5) { m.alive = false; this.fx.explosion(m.pos, 1.8); Sfx.bigBoom(); this.damage(22, m.pos); }
      else if (m.life <= 0 || hitG) { m.alive = false; this.fx.explosion(m.pos, 1, { noDebris: true }); Sfx.boom(Sfx.att(m.pos.distanceTo(P), 150)); }
      if (!m.alive) this.W.root.remove(m.obj);
    }
    // camera
    const cp = this.pos.clone().addScaledVector(F, -26); cp.y += 9;
    cp.y = Math.max(cp.y, this.groundAt(cp.x, cp.z) + 4);
    cam.position.lerp(cp, 1 - Math.exp(-3 * dt));
    cam.lookAt(this.pos.clone().addScaledVector(F, 14).add(V3(0, -2, 0)));
  }
  groundAt(x, z) {
    const cx = this.carrier.position.x, cz = this.carrier.position.z;
    if (Math.abs(x - cx) < 15 && Math.abs(z - cz) < 84) return this.deckY + this.carrier.position.y;
    return this.W.surface(x, z);
  }
  hitShot(s) {
    if (s.team === 'e' && s.data.flak) {
      if (s.pos.distanceTo(this.pos) < 9) { this.flak(s); return true; }
      return false;
    }
    if (s.team === 'p') {
      for (const m of this.missiles) if (m.alive && segSphere(s.prev, s.pos, m.pos, 2.5)) {
        m.alive = false; this.W.root.remove(m.obj); this.fx.explosion(m.pos, 0.8, { noDebris: true }); this.score(200, m.pos); return true;
      }
    }
    if (s.team === 'p' && s.kind === 'rocket') {
      for (const e of this.ents) if (e.alive && e.hittable && segSphere(s.prev, s.pos, e.c, e.r)) {
        this.fx.explosion(s.pos, 1); this.hurt(e, s.dmg, s); this.blast(s.pos, 6, 1, 'p'); Sfx.boom(); return true;
      }
      return false;
    }
    return super.hitShot(s);
  }
  flak(s) {
    const fx = this.fx;
    fx.spawn({ pos: s.pos, life: 0.15, s0: 8, s1: 11, c0: 0xFFF0C0, c1: 0xFF9040, add: true });
    for (let i = 0; i < 5; i++) fx.spawn({ pos: s.pos, vel: V3(rand(-5, 5), rand(-2, 5), rand(-5, 5)), life: rand(1.5, 2.5), s0: 3, s1: 9, c0: 0x2A2724, c1: 0x55514C, a: 0.8, drag: 1.4 });
    Sfx.flak(Sfx.att(s.pos.distanceTo(this.pos), 60));
    const d = s.pos.distanceTo(this.pos);
    if (d < 12) this.damage(s.dmg * (1 - d / 16), s.pos);
  }
  onImpact(s, water, airburst) {
    if (s.data.flak) { if (airburst) this.flak(s); return; }
    if (s.kind === 'rocket') {
      water ? this.fx.splash(s.pos, 1) : this.fx.explosion(s.pos, 1, { noDebris: true });
      Sfx.boom(Sfx.att(s.pos.distanceTo(this.pos), 80));
      this.blast(s.pos, 7, 1.4, 'p');
      return;
    }
    this.W.defaultImpact(s, water);
  }
  hud() {
    const marks = [];
    if (this.aim && Input.mouse.inside) marks.push({ pos: this.aim, kind: 'aim' });
    for (const c of this.camps) {
      const waiting = c.pows.filter(p => p.state !== 'aboard').length;
      if (waiting) marks.push({ pos: V3(c.x, c.y + 14, c.z), kind: c.tower.alive ? 'warn' : 'goal', label: c.tower.alive ? `CAMP · TOWER UP` : `CAMP · ${waiting} WAITING` });
    }
    if (this.aboard > 0 || this.rescued > 0) marks.push({ pos: this.pad.clone().add(V3(0, 10, 0)), kind: 'goal', label: 'CARRIER' });
    for (const m of this.missiles) if (m.alive) marks.push({ pos: m.pos, kind: 'warn', label: 'MSL' });
    for (const e of this.ents) if (e.alive && (e.type === 'aa' || e.type === 'sam') && e.c.distanceTo(this.pos) < 450) marks.push({ pos: e.c.clone().add(V3(0, 4, 0)), kind: 'target', label: e.type === 'sam' ? 'SAM' : 'AA' });
    const alt = this.pos.y - this.groundAt(this.pos.x, this.pos.z) + 0;
    return {
      objective: this.aboard >= this.cap ? 'Cabin full: return to the carrier' : 'Rescue the prisoners',
      progress: this.rescued / this.need, progressLabel: `${this.rescued} / ${this.need} rescued · ${this.aboard} aboard`,
      stats: [['ALT', `${Math.max(0, Math.round(alt - 2.2))} m`], ['SPEED', `${Math.round(this.vel.length() * 1.94)} kn`], ['FLARES', `${this.flares}`], ['CABIN', `${this.aboard}/${this.cap}`]],
      heading: this.yaw,
      blips: this.ents.filter(e => e.alive).map(e => ({ x: e.c.x, z: e.c.z, c: e.type === 'tower' ? '#FFC857' : '#E4572E' }))
        .concat(this.camps.map(c => ({ x: c.x, z: c.z, c: '#7FD1AE', big: true })))
        .concat([{ x: this.carrier.position.x, z: this.carrier.position.z, c: '#9FC3E0', big: true }])
        .concat(this.missiles.filter(m => m.alive).map(m => ({ x: m.pos.x, z: m.pos.z, c: '#FFFFFF' }))),
      radarRange: 700, cross: 'mouse', marks,
      warn: this.missiles.some(m => m.alive && !m.decoy) ? 'MISSILE' : this.landed && !this.camps.every(c => c.tower.alive) ? null : null
    };
  }
}

/* ------------------------------------------------------------
   Attract-mode scene for the title screen
   ------------------------------------------------------------ */
export class Attract extends Stage {
  static meta = { atmos: { top: 0x24507A, horizon: 0xE9C99A, water: 0x1C5568, sunDir: V3(0.2, 0.08, -1), sunCol: 0xFFA860, sunI: 2.0, fogNear: 300, fogFar: 2600, waves: 1.0, exposure: 1.1 } };
  build() {
    this.ships = [];
    const list = [['carrier', 0, 0], ['battleship', -160, -60], ['cruiser', 150, -120], ['destroyer', -90, 160], ['destroyer', 220, 120], ['transport', 40, 240], ['transport', -240, 150]];
    for (const [t, x, z] of list) { const s = this.add(Models.ship(t)); s.position.set(x, 0, z); s.rotation.y = 0.05; this.ships.push(s); }
    this.jets = [0, 1, 2].map(i => { const j = this.add(Models.jet(false)); return j; });
  }
  update(dt) {
    this.t += dt;
    for (const s of this.ships) {
      s.position.z -= dt * 6; s.position.y = Ocean.height(s.position.x, s.position.z) * 0.4;
      if (Math.random() < 0.3) this.fx.wake(s.position.clone().add(V3(0, 0.3, s.userData.L / 2)), 1.6);
    }
    const c = this.ships[0].position;
    this.jets.forEach((j, i) => {
      const a = this.t * 0.25 + i * 0.35;
      j.position.set(c.x + Math.sin(a) * 300, 140 + i * 8, c.z + Math.cos(a) * 300 - i * 20);
      j.lookAt(c.x + Math.sin(a + 0.05) * 300, 140 + i * 8, c.z + Math.cos(a + 0.05) * 300 - i * 20);
      j.rotateY(Math.PI); j.rotateZ(-0.5);
    });
    const cam = this.W.camera, a = this.t * 0.04 + 2.2;
    cam.position.set(c.x + Math.sin(a) * 320, 60, c.z + Math.cos(a) * 320);
    cam.lookAt(c.x, 20, c.z);
    this.W.focus.copy(c);
  }
  preview(dt) { this.update(dt); }
  hud() { return null; }
}

export const STAGES = [StraitRun, SkyShield, Broadside, Landfall, Extraction];
export { Stage, fwd, rightOf, yawTo, ballistic };

/**
 * Car physics: suspension, tyre grip, gearbox and aerodynamics, stepped 240 times a second.
 */
import * as THREE from 'three';
import { collideWithScenery } from './collision.js';
import { handlingOf } from '../config/handling.js';
import { clamp, damp, lerp, smoothstep } from '../core/math.js';
import { SURFACE, SURFACE_INFO } from '../world/constants.js';
import { ground, groundWithNormal } from '../world/ground.js';
import { terrainHeight } from '../world/heightfield.js';
import { environment, puddleAt } from '../world/puddles.js';
import { rampAt } from '../world/ramps.js';

const vec = () => new THREE.Vector3();

const probe = {};

const n = vec();

const a = vec();

const b = vec();

const r = vec();

const F = vec();

const T = vec();

const vp = vec();

const fw = vec();

const lt = vec();

const hub = vec();

const dq = new THREE.Quaternion();

const qi = new THREE.Quaternion();

const UP = new THREE.Vector3(0, 1, 0);

const GRAVITY = 10.4;
const NITRO_SECONDS = 4.5; // a full bottle, before upgrades
const NITRO_SPARE = [0.25, 24]; // how far past its top speed nitro takes a car: a share of it, and at most this many m/s
const NITRO_GRIP = 0.4; // extra tyre grip while it burns, so the car still turns as the speed climbs
/**
 * Drifting. The handbrake throws the tail out and scrubs off speed, and the car then swings round
 * the corner: the harder it is steered in, the tighter. Forces are in m/s2, angles in radians.
 */
const DRIFT = {
  angle: 0.42, // tail out with the wheel straight
  steered: 0.28, // more with the wheel turned right in
  pull: [8.5, 8], // sideways: a fixed part, and a part for each unit of tyre grip
  straight: 0.25, // share of that pull left with the wheel straight
  scrub: 11, // slowing by the handbrake
  sustain: 3.6, // push from the throttle that keeps a slide going
  release: 3, // how soon it ends once the wheel is let go
};
/** How firmly the nose is held to the line the car is taking, which must grow with speed (m/s). */
const CALM = { slow: 4, fast: 28, from: 10, to: 45, rivals: 2.6 };
const WATER_CHECK = 6; // physics steps between looks at the puddles

/** Share of its grip each surface loses when soaked. */
const MUD = Object.fromEntries(Object.values(SURFACE).map(id => [id, 0.14]));
MUD[SURFACE.SNOW] = MUD[SURFACE.ICE] = 0;

/**
 * A crash bends metal; it does not store energy. For a moment after one, the car may leave the
 * ground and roll no faster than this, on top of whatever the slope it is climbing gives it.
 */
const WRECK = { lift: 1.7, tumble: 2.2, perSpeed: 0.09, longest: 1.6 };
const BODY_REBOUND = 0.5; // m/s upwards at which the ground stops pushing on the bodywork

const HARD_LANDING = 6; // m/s into the ground above which a landing, or a hillside, counts as a crash

/** Metres a car settles into soft ground. */
const SINK = { [SURFACE.SNOW]: 0.075, [SURFACE.SAND]: 0.045 };

export class Vehicle {
  constructor(c) {
    this.setSpec(c);
    this.p = vec();
    this.q = new THREE.Quaternion();
    this.v = vec();
    this.w = vec();
    this.fwd = vec();
    this.up = vec();
    this.left = vec();
    this.in = { t: 0, b: 0, s: 0, h: 0, n: 0 };
    this.steer = 0;
    this.cmd = null;
    this.gear = 1;
    this.rpm = 0.2;
    this.shift = 0;
    this.nitro = 1;
    this.nos = 0; // burning now?
    this.nosFor = 0; // seconds since it was lit
    this.nosGlow = 0; // the same, eased, for the camera and the lights
    this.stall = 0; // seconds until the engine picks up again after a crash
    this.assist = 1;
    this.wrecked = 0; // seconds left in which a crash is still settling
    this.afloat = 0; // share of the car riding on water, 0..1
    this.air = 0;
    this.grounded = 4;
    this.hit = 0;
    this.boost = 1;
    this.fuel = 1; // share of a tank left
    this.bent = null; // how far each wheel is knocked out of line, 0..1, when it affects driving
    this.basis();
  }
  setSpec(c) {
    this.c = c;
    const H = (this.H = handlingOf(c));
    const m = (this.m = c.mass);
    this.W = [0, 1, 2, 3].map(i => ({
      x: (i % 2 ? -1 : 1) * c.tw,
      y: c.rw - c.hcg,
      z: c.wb[i >> 1],
      front: i < 2,
      off: 0,
      spin: 0,
      slip: 0,
      s: 0,
      water: 0, // depth of the puddle it is in, 0..1
      load: 0,
      on: false,
      c: vec(),
      n: vec(),
      comp: 0,
      ang: 0,
    }));
    const l = c.L * 2;
    const w = c.hw * 2;
    const h = 1.2;

    this.I = vec().set(
      ((m * (h * h + l * l)) / 12) * 1.05,
      (m * (w * w + l * l)) / 12,
      ((m * (w * w + h * h)) / 12) * 1.35,
    );
    this.k = (m * GRAVITY) / 4 / (0.1 * (c.trav || 1));
    this.cd = 2 * Math.sqrt((this.k * m) / 4) * (0.42 / Math.sqrt(H.bounce));
    this.sag = (m * GRAVITY) / 4 / this.k;
    const N = 6;
    this.gt = [...Array(N)].map(
      (_, i) => c.top * Math.pow((i + 1.15) / (N + 0.15), 0.86) * (i === 0 ? 0.92 : 1),
    );
    this.P = c.hp * 746;
  }
  basis() {
    this.fwd.set(0, 0, 1).applyQuaternion(this.q);
    this.up.set(0, 1, 0).applyQuaternion(this.q);
    this.left.set(1, 0, 0).applyQuaternion(this.q);
    this.vl = this.v.dot(this.fwd);
    this.vs = this.v.dot(this.left);
    this.speed = this.v.length();
    this.beta = this.speed > 3 && this.vl > 0 ? Math.atan2(this.vs, this.vl) : 0;
  }
  place(x, z, yaw, sp = 0) {
    ground(x, z, probe);
    this.q.setFromAxisAngle(UP, yaw);
    groundWithNormal(x, z, probe, n);
    dq.setFromUnitVectors(UP, n);
    this.q.premultiply(dq);
    this.p.set(x, probe.h, z).addScaledVector(n, this.c.hcg + 0.03);
    this.w.set(0, 0, 0);
    this.basis();
    this.v.copy(this.fwd).multiplyScalar(sp);
    this.gear = 1;
    this.steer = 0;
    this.rev = false;
    this.basis();
    for (const w of this.W) w.ang = sp / this.c.rw;
  }
  force(f, at) {
    F.add(f);
    T.add(r.copy(at).sub(this.p).cross(f));
  }
  impulse(j, at) {
    this.v.addScaledVector(j, 1 / this.m);
    r.copy(at).sub(this.p).cross(j);
    this.addW(r, 1);
  }
  /** A wheel at the end of its travel moves with the ground: springs alone cannot turn a fast car up a ramp. */
  bottomOut(at, closing, depth) {
    this.p.y += depth * 0.2;
    if (rampAt(at.x, at.z))
      this.wrecked = 0; // a stunt ramp is meant to throw the car
    else if (closing > HARD_LANDING) this.absorb(closing);
    this.impulse(b.copy(n).multiplyScalar(closing * this.m * 0.25), at);
  }
  /** Called for every contact with something solid, with the speed it was hit at. */
  absorb(closing) {
    if (closing < 3) return;
    this.wrecked = Math.max(this.wrecked, Math.min(closing * WRECK.perSpeed, WRECK.longest));
  }
  /** Keeps a car that has just crashed on the ground, however the contacts added up. */
  settleWreck(h) {
    this.wrecked -= h;
    let climb = 0;
    for (const { on, n: slope } of this.W) {
      if (on && slope.y > 0.85) climb = Math.max(climb, -(this.v.x * slope.x + this.v.z * slope.z) / slope.y);
    }
    this.v.y = Math.min(this.v.y, climb + WRECK.lift);
    const spin = this.w.dot(this.up);
    a.copy(this.w).addScaledVector(this.up, -spin); // pitch and roll, without the turn
    const tumble = a.length();
    if (tumble > WRECK.tumble) this.w.addScaledVector(a, WRECK.tumble / tumble - 1);
  }
  addW(t, h) {
    qi.copy(this.q).invert();
    t.applyQuaternion(qi);
    t.set(t.x / this.I.x, t.y / this.I.y, t.z / this.I.z)
      .multiplyScalar(h)
      .applyQuaternion(this.q);
    this.w.add(t);
  }
  /** Acceleration from nitro, m/s2. It shoves the whole car, so it never just spins the wheels. */
  nitroPush(strength) {
    const { top } = this.c;
    const limit = top + Math.min(top * NITRO_SPARE[0], NITRO_SPARE[1]);
    const kick = 1 + 0.9 * Math.exp(-this.nosFor * 2.5);
    const cornering = 1 - 0.5 * Math.abs(this.in.s); // leaves time to turn
    return (7 + 3 * strength) * kick * cornering * (1 - smoothstep(limit - 14, limit + 4, this.vl));
  }
  /** Carries a drifting car round the corner instead of letting it plough straight on. */
  swing(gripped, throttle) {
    const { H, m, speed, drift } = this;
    const side = this.dOn || -Math.sign(this.beta); // 1 for a left-hander
    const into = this.in.s * side;
    a.crossVectors(this.up, this.v).normalize().multiplyScalar(side); // toward the inside of the corner
    const most = (DRIFT.pull[0] + DRIFT.pull[1] * gripped) * Math.sqrt(H.drift);
    const wanted = most * (into > 0 ? lerp(DRIFT.straight, 1, into) : DRIFT.straight * (1 + into));
    const share = this.dOn ? drift : drift * 0.5;
    F.addScaledVector(a, (wanted * m - F.dot(a)) * share);
    if (!this.dOn) return;
    let push = 0;
    if (this.in.h) push = -DRIFT.scrub * smoothstep(5, 14, speed);
    else if (speed < this.c.top * 0.55)
      push = (throttle * DRIFT.sustain * H.drift + 0.4) * (1 - 0.85 * clamp(into));
    F.addScaledVector(this.v, (m * push * drift) / speed);
  }
  step(h) {
    const c = this.c;
    const H = this.H;
    const m = this.m;
    const I = this.in;
    const wet = environment.wet;

    this.basis();
    if (environment.wet > 0.1 && (this.waterCheck = ((this.waterCheck || 0) + 1) % WATER_CHECK) === 0) {
      for (const w of this.W) w.water = w.on ? puddleAt(w.c.x, w.c.z) : 0;
    } else if (environment.wet <= 0.1) for (const w of this.W) w.water = 0;
    F.set(0, -GRAVITY * m, 0);
    T.set(0, 0, 0);
    const sp = this.speed;
    const vl = this.vl;
    const wy = this.w.dot(this.up);
    const asphalt = this.W[2].s === SURFACE.ASPHALT;

    // Steering. The wheels caster toward the direction the front axle is really travelling, and the driver's input
    // asks for a slip angle on top of that. Counter-steer and drift balance come out of this, with no fighting.
    const L = c.wb[0] - c.wb[1];
    const full = 0.56;

    let tgt;
    let bf0 = 0;
    if (this.cmd !== null) tgt = clamp(this.cmd, -full, full);
    else {
      const k = clamp((sp - 5) / 9);
      const bf = vl > 2 ? clamp(Math.atan2(this.vs + wy * c.wb[0], vl), -0.75, 0.75) : 0;
      const over = I.s * -this.beta > 0 ? clamp((Math.abs(this.beta) - 0.42) / 0.4) : 0;
      const pk = (asphalt ? 0.135 : 0.21) * H.reach * (1 - over);

      if (this.hurt) bf0 = (this.pull || 0) * this.hurt * 0.035 * k;
      tgt = clamp(bf0 + lerp(I.s * full * (1 - 0.35 * k), bf + I.s * pk, k), -0.72, 0.72);
    }

    const swing = h * (5.2 - 2.2 * clamp(sp / 60)) * (this.cmd === null ? H.turn : 1);
    this.steer += clamp(tgt - this.steer, -swing, swing);
    // gearbox: reverse only after a deliberate stop
    let thr = I.t;
    let brk = I.b;
    if (this.rev) {
      if (I.t > 0.1 || I.b < 0.1) {
        if (vl > -1 || I.t < 0.1) this.rev = false;
      }
    } else if (vl < 0.8 && I.b > 0.1 && I.t < 0.1) {
      this.rt = (this.rt || 0) + h;
      if (this.rt > 0.22) this.rev = true;
    } else this.rt = 0;
    const rev = this.rev;
    if (rev) {
      thr = I.b;
      brk = I.t;
    } else if (vl < -1 && I.t > 0.1) {
      brk = I.t;
      thr = 0;
    }

    const dF = c.drive;
    const W = this.W;
    const wd = (((W[0].ang + W[1].ang) * dF + (W[2].ang + W[3].ang) * (1 - dF)) / 2) * c.rw || 0;
    const top = rev ? 14 : this.gt[this.gear - 1];

    this.shift = Math.max(0, this.shift - h);
    this.since = (this.since || 0) + h;
    const x = Math.abs(wd) / top;
    if (!rev && this.shift <= 0) {
      const spinning = wd > vl * 1.25 + 3;
      if (x > 0.975 && this.gear < 6 && thr > 0 && this.since > 0.3 && (!spinning || x > 1.02)) {
        this.gear++;
        this.shift = 0.16;
        this.since = 0;
        this.shifted = 1;
      } else if (
        this.gear > 1 &&
        this.since > 0.25 &&
        Math.abs(vl) < this.gt[this.gear - 2] * (0.62 + 0.2 * thr)
      ) {
        this.gear--;
        this.shift = 0.09;
        this.since = 0;
        this.shifted = -1;
      }
    }

    const xe = Math.max(x, 0.22 + thr * 0.2 * clamp(1 - sp / 9));
    const tq = xe > 1.03 ? 0 : 0.62 + 1.28 * xe - 0.92 * xe * xe + H.punch * 0.4 * (1 - Math.min(xe, 1));

    let drive = this.shift > 0 ? 0 : ((thr * tq * this.P) / (top * 0.86)) * 0.84 * this.boost;
    if (this.hurt) drive *= this.hurt >= 1 ? 0 : 1 - 0.5 * this.hurt;
    if (rev) drive *= -0.45;
    if (this.stall > 0) {
      this.stall -= h; // knocked dead by a crash, for a moment
      drive = 0;
    }
    // once it runs dry the button does nothing until a little has built up again
    if (I.n && this.nitro > (this.nos ? 0 : 0.05) && thr > 0 && !rev && this.stall <= 0) {
      this.nosFor = this.nos ? this.nosFor + h : 0;
      if (this.grounded) F.addScaledVector(this.fwd, m * this.nitroPush(c.nos || 1));
      this.nitro = Math.max(0, this.nitro - h / NITRO_SECONDS / (c.nos || 1));
      this.nos = 1;
    } else this.nos = 0;
    this.nosGlow = damp(this.nosGlow, this.nos, this.nos ? 9 : 4, h);
    if (thr < 0.05) drive -= Math.sign(vl) * m * 0.75 * clamp(x) * clamp(Math.abs(vl) / 3);
    this.thr = thr;
    this.brk = brk;
    let maxSlip = 0;
    let gnd = 0;
    let spin = 0;
    let afloat = 0;
    let gripped = 0; // tyre grip, averaged over the wheels on the ground
    const afloatFrom = this.cmd === null ? H.float : 20; // rivals steer around the worst of it
    const wI = m * 0.0011 + 1.1;
    const ang = [W[0].ang || 0, W[1].ang || 0, W[2].ang || 0, W[3].ang || 0];

    for (let i = 0; i < 4; i++) {
      const w = W[i];
      const r0 = c.rw;

      hub.set(w.x, w.y, w.z).applyQuaternion(this.q).add(this.p);
      groundWithNormal(hub.x, hub.z, probe, n);
      w.s = probe.s;
      const tr = 0.14 * (c.trav || 1);
      const d = (probe.h + r0 - hub.y) * n.y;
      const comp = this.sag + d;

      w.on = comp > 0;
      w.off = damp(w.off, clamp(d, -tr, tr * 0.8), 45, h);
      w.n.copy(n);
      w.c.set(hub.x, probe.h, hub.z);
      w.comp = Math.max(0, comp);
      const hb = !w.front && I.h;
      const share = (w.front ? dF : 1 - dF) / 2;

      let Td = drive * share * r0;
      if (share > 0) Td += (ang[i ^ 1] - ang[i]) * m * 0.035; // limited-slip coupling
      let Tb =
        brk * (c.brk || 1) * m * GRAVITY * (w.front ? 0.4 : 0.235) * r0 * 1.22 +
        (hb ? m * GRAVITY * 0.9 * r0 : 0);
      w.ang = ang[i];
      if (!w.on) {
        w.load = 0;
        w.slip *= 0.92;
        w.ang += (h * Td) / (wI * 2);
        const bs = (h * Tb) / wI;
        w.ang = Math.abs(w.ang) < bs ? 0 : w.ang - Math.sign(w.ang) * bs;
        w.spin += w.ang * h;
        continue;
      }

      gnd++;
      vp.copy(this.w).cross(r.copy(w.c).sub(this.p)).add(this.v);
      const o = W[i ^ 1];
      const arb = (w.comp - o.comp) * this.k * (w.front ? 0.34 : 0.26) * (2 / (1 + H.roll));
      const vn = vp.dot(n);
      if (d > tr * 1.15 && vn < 0) this.bottomOut(w.c, -vn, d - tr);

      let N = this.k * comp - vn * this.cd * (vn < 0 ? 0.85 : 1.15) + arb;
      if (d > tr * 0.7 && vn < 0) N += (d - tr * 0.7) * this.k * 6;
      N = clamp(N, 0, m * GRAVITY * 2.2);
      w.load = N;
      const st = w.front ? this.steer * (1 + (this.steer * w.x > 0 ? 0.1 : -0.06)) : 0;
      const cs = Math.cos(st);
      const sn = Math.sin(st);

      fw.copy(this.fwd).multiplyScalar(cs).addScaledVector(this.left, sn);
      fw.addScaledVector(n, -fw.dot(n)).normalize();
      lt.crossVectors(n, fw);
      const Vl = vp.dot(fw);
      const Vt = vp.dot(lt);
      const hard = w.s === SURFACE.ASPHALT;
      const N0 = (m * GRAVITY) / 4;
      // in deep water at speed the tyre rides up on it and stops steering, braking and driving
      const pool = hard ? w.water : 0;
      const floating = pool * smoothstep(afloatFrom, afloatFrom + 22, sp);
      afloat += floating / 4;
      // tarmac turns slippery, soft ground turns to mud
      const soaked = hard ? 1 - (1 - H.wet) * wet : 1 - MUD[w.s] * wet;

      let mu =
        SURFACE_INFO[w.s].mu *
        c.grip *
        soaked *
        (hard ? 1.2 * (1 - (this.cmd === null ? 0.62 : 0.4) * floating) : 1.14 * (c.loose || 1));
      mu *= 1.1 - 0.1 * clamp(N / N0, 0, 2.2);
      if (this.cmd === null) mu *= w.front ? 1 - H.balance : 1 + H.balance;
      if (!w.front) mu *= 1.05 - 0.33 * (this.drift || 0);
      if (this.cmd === null) mu *= 1 + NITRO_GRIP * this.nosGlow;
      const bent = this.bent ? this.bent[i] : 0;
      mu *= 1 - 0.3 * bent;
      gripped += mu / 4;
      const cap = mu * N;
      // combined slip: longitudinal and lateral slip share one friction budget
      const a0 = hard ? 0.125 : 0.21;
      const k0 = hard ? 0.1 : 0.17;
      const tail = hard ? 0.84 - (this.cmd === null ? 0.08 * wet : 0) : 0.9; // a wet tyre that lets go stays gone for longer
      const vr = Math.max(Math.abs(Vl), Math.abs(w.ang * r0) * 0.6, 2.6);

      if ((this.assist && this.cmd === null) || this.cmd !== null) {
        const kn = (w.ang * r0 - Vl) / vr;
        if (Tb > 0 && !hb && kn * Math.sign(Vl) < -k0 * 1.05 && Math.abs(Vl) > 3) Tb *= 0.12;
        const lim =
          this.cmd !== null
            ? 0.9
            : I.h || this.dOn
              ? 5
              : (1.35 + 0.3 * wet * H.spin + Math.abs(I.s) * (1.1 * H.spin - 0.35 * (1 - H.spin))) *
                (1 + 0.25 * H.punch * H.spin);
        if (kn * Math.sign(Td) > k0 * lim) Td *= 0.22;
      }

      const C = ((cap * 1.5) / (k0 * vr)) * r0 * r0;
      const kap = (w.ang * r0 - Vl) / vr;
      const kx0 = kap / k0;
      const ky = Vt / vr / a0;
      const r1 = Math.hypot(kx0, ky);
      const cur = q => (q < 1 ? q * (1.5 - 0.5 * q * q) : tail + (1 - tail) / (1 + (q - 1) * (q - 1) * 0.55));
      const f0 = r1 > 1e-4 ? (cap * cur(r1)) / r1 : cap * 1.5;

      let na = w.ang + (h * (Td - f0 * kx0 * r0)) / (wI + h * C * (r1 > 1 ? 0.4 : 1));
      const bs = (h * Tb) / (wI + h * C * (r1 > 1 ? 0.4 : 1));
      na = Math.abs(na) < bs ? 0 : na - Math.sign(na) * bs;
      if (!isFinite(na)) na = Vl / r0;
      w.ang = na;
      const kx = (na * r0 - Vl) / vr / k0;
      const rr = Math.hypot(kx, ky);
      const f = rr > 1e-4 ? (cap * cur(rr)) / rr : 0;

      let fx = f * kx;
      let fy = -f * ky;
      const lm = ((m * 0.25) / h) * 0.7;
      fx = clamp(
        fx,
        -Math.max(Math.abs(Vl), Math.abs(na * r0)) * lm,
        Math.max(Math.abs(Vl), Math.abs(na * r0)) * lm,
      );
      fy = clamp(fy, -Math.abs(Vt) * lm, Math.abs(Vt) * lm);
      fx -=
        Math.sign(Vl) *
        Math.min(
          Math.abs(Vl) * 60,
          N *
            (0.012 +
              0.1 * bent +
              pool * Math.min(sp, 45) * (this.cmd === null ? 0.0058 : 0.0035) +
              SURFACE_INFO[w.s].drag * (0.045 + Math.min(sp, 50) * 0.0022)),
        );
      const sv = Math.hypot(na * r0 - Vl, Vt);
      w.slip = clamp((rr - 1.25) * 0.55) * clamp(sv / 3.5);
      maxSlip = Math.max(maxSlip, w.slip);
      if (!w.front) spin = Math.max(spin, kx);
      w.spin += na * h;
      a.copy(n).multiplyScalar(N);
      this.force(a, w.c);
      a.copy(fw).multiplyScalar(fx).addScaledVector(lt, fy);
      b.copy(w.c).addScaledVector(this.up, c.hcg * 0.3);
      this.force(a, b);
    }

    this.grounded = gnd;
    this.slip = maxSlip;
    this.afloat = damp(this.afloat, afloat, 12, h);
    this.air = gnd ? 0 : this.air + h;
    this.rpm = damp(
      this.rpm,
      clamp(Math.max(0.13 + thr * (sp < 4 ? 0.45 : 0.04), x), 0, 1.04),
      this.shift > 0 ? 9 : 22,
      h,
    );
    // aero
    const cd = (this.P * 0.9) / Math.pow(c.top, 3);
    F.addScaledVector(this.v, -cd * sp);
    if (gnd) F.addScaledVector(this.up, -Math.min(sp * sp, 6400) * m * 0.0011 * c.grip);
    // light aids: they only catch a car that is about to spin
    // slip-angle damper, plus a drift balance: throttle keeps the rear loose, steering chooses the angle
    const Iy = this.I.y;
    const be = this.beta;

    {
      // Drift: a tap of the handbrake while turning starts it. Throttle keeps it going, steering picks the angle (countersteer makes it shallower), lifting off or a long countersteer ends it.
      const D = this.drift || 0;
      const can = this.cmd === null && gnd > 2 && vl > 0 && sp > 4.5;
      if (!this.dOn) {
        if (can && I.h && Math.abs(I.s) > 0.1) {
          this.dOn = Math.sign(I.s);
          this.dT = 0;
          this.dX = 0;
        }
      } else {
        this.dT += h;
        const into = I.s * this.dOn;
        const out = !can
          ? 9
          : I.h
            ? 0
            : (thr < 0.2 ? 2.6 : 0) +
              (Math.abs(I.s) < 0.15 ? DRIFT.release : 0) +
              (into < -0.8 ? 1.7 : 0) +
              (this.dT > 0.7 && be * -this.dOn < 0.1 ? 4 : 0);

        this.dX = out ? this.dX + out * h : Math.max(0, this.dX - h * 3);
        if (I.h && into < -0.3) {
          this.dOn = Math.sign(I.s);
          this.dT = 0;
        }

        if (this.dX > 1) this.dOn = 0;
      }

      this.drift = damp(D, this.dOn ? 1 : 0, this.dOn ? 10 : 3, h);
    }

    if (gnd > 1) {
      let q = 0;
      if (sp > 5 && vl > 0) {
        if (this.drift > 0.02 && this.cmd === null) this.swing(gripped, thr);
        const path = F.dot(this.left) / m / sp;
        const k = clamp((sp - 5) / 10);
        // the aids can only work with the grip there is, so the car moves about more in the rain
        const as = (this.assist ? 1 : 0.5) * (this.cmd === null ? 1 - 0.45 * wet : 1);

        // the faster it goes, the more a car wants to swing past the line it was asked for and back again
        const calm =
          this.cmd === null ? lerp(CALM.slow, CALM.fast, smoothstep(CALM.from, CALM.to, sp)) : CALM.rivals;
        q += (path - wy) * calm * k * as * (this.cmd === null ? H.turn : 1) * (1 - this.drift);
        const ds = this.dOn || -Math.sign(be);
        const fast = 1 - 0.3 * smoothstep(30, 60, sp); // shallower at speed
        const bt = -ds * fast * (DRIFT.angle + 0.08 * H.drift + DRIFT.steered * I.s * ds + (I.h ? 0.08 : 0));

        q += (path + clamp((be - bt) * 3.6, -2.4, 2.4) - wy) * 7 * this.drift * as;
        const ex =
          Math.abs(be) -
          (this.dOn ? 0.98 : this.assist ? 0.26 + 0.16 * H.spin + 0.08 * H.drift + 0.1 * wet * H.spin : 0.95);
        if (ex > 0) q += Math.sign(be) * ex * 11;
      } else q -= wy * 0.6;
      T.addScaledVector(this.up, q * Iy);
    } else T.addScaledVector(this.w, -m * 0.9);
    if (gnd < 3 && (this.air > 0.12 || this.up.y < 0.8)) {
      a.copy(this.up).cross(UP);
      T.addScaledVector(a, m * (this.up.y < 0.8 ? 4.5 : 1.4));
      if (!gnd) T.addScaledVector(this.left, I.b * -m * 0.8 + I.t * m * 0.25);
    }

    // body against ground
    const gh = terrainHeight(this.p.x, this.p.z);
    if (this.p.y - gh < 3.5 && (this.up.y < 0.85 || this.p.y - gh < 0.2 || gnd < 4)) {
      for (let i = 0; i < 8; i++) {
        a.set(
          i & 1 ? c.hw * 0.85 : -c.hw * 0.85,
          i & 2 ? 0.72 : -c.hcg + 0.2,
          i & 4 ? c.L * 0.92 : -c.L * 0.92,
        )
          .applyQuaternion(this.q)
          .add(this.p);
        ground(a.x, a.z, probe);
        const d = (this.up.y > 0.75 ? probe.b : probe.h) - a.y;
        if (d > 0) {
          vp.copy(this.w).cross(r.copy(a).sub(this.p)).add(this.v);
          // firm on the way in, fading to nothing on the way out, so it never throws the car
          const give = clamp(1 - vp.y / BODY_REBOUND);
          const N = Math.min(d * m * 95 + Math.max(0, -vp.y) * m * 3.2, m * 45) * give;
          b.set(-vp.x, 0, -vp.z);
          const s = b.length();
          if (s > 0.01) b.multiplyScalar(Math.min(N * 0.42, ((s * m) / 8 / h) * 0.4) / s);
          b.y = N;
          if (vp.y < -3) this.onHit?.(-vp.y * 0.6, a, true);
          this.force(b, a.clone());
        }
      }
    }

    this.v.addScaledVector(F, h / m);
    this.addW(T, h);
    if (this.wrecked > 0) this.settleWreck(h);
    const wl = this.w.length();
    if (wl > 7) this.w.multiplyScalar(7 / wl);
    this.p.addScaledVector(this.v, h);
    dq.set(this.w.x * h * 0.5, this.w.y * h * 0.5, this.w.z * h * 0.5, 0).multiply(this.q);
    this.q.set(this.q.x + dq.x, this.q.y + dq.y, this.q.z + dq.z, this.q.w + dq.w).normalize();
    if (!isFinite(this.p.x + this.v.x + this.q.x)) {
      this.place(...this.safe());
    }

    if (gnd > 2) this.ok = [this.p.x, this.p.z];
    collideWithScenery(this);
  }
  safe() {
    const s = this.ok || [0, 60];
    return [s[0], s[1], 0];
  }
  snap() {
    return [
      this.p.clone(),
      this.q.clone(),
      this.v.clone(),
      this.w.clone(),
      this.gear,
      this.nitro,
      this.steer,
      this.W.map(w => w.spin),
      this.W.map(w => w.off),
      this.brk > 0.1 || this.in.h ? 1 : 0,
    ];
  }
  restore(s) {
    this.p.copy(s[0]);
    this.q.copy(s[1]);
    this.v.copy(s[2]);
    this.w.copy(s[3]);
    for (const w of this.W) w.ang = this.v.dot(a.set(0, 0, 1).applyQuaternion(this.q)) / this.c.rw;
    this.gear = s[4];
    this.nitro = s[5];
    this.basis();
  }
  pose(g, al = 0) {
    g.position.copy(this.p).addScaledVector(this.v, al).addScaledVector(this.up, -this.c.hcg);
    const soft = this.W.reduce((sum, w) => sum + (w.on ? SINK[w.s] || 0 : 0), 0) / 4;
    this.sunk = lerp(this.sunk || 0, soft, 0.08);
    g.position.addScaledVector(this.up, -this.sunk);
    g.quaternion.copy(this.q);
    const W = g.userData.wheels;
    const B = g.userData.body;

    const knocked = g.userData.dmg?.bent;
    const lf = this.W;
    const dr = ((lf[0].off + lf[2].off - lf[1].off - lf[3].off) * 0.25) / this.c.tw;
    const dp = ((lf[2].off + lf[3].off - lf[0].off - lf[1].off) * 0.25) / this.c.wb[0];

    const lean = this.H.roll;
    B.rotation.set(
      clamp(-dp * 0.9 * lean, -0.05 * lean, 0.05 * lean),
      0,
      clamp(-dr * 0.95 * lean, -0.085 * lean, 0.085 * lean),
    );
    for (let i = 0; i < 4; i++) {
      const w = this.W[i];
      const p = W[i];

      p.position.y = this.c.rw + w.off;
      const camber = (i % 2 ? -1 : 1) * (knocked?.[i] || 0); // a bent wheel leans in and toes out
      p.rotation.y = (i < 2 ? this.steer : 0) + camber * 0.22;
      p.rotation.z = camber * 0.3;
      p.userData.w.rotation.x = w.spin % 6.28318;
    }
  }
}

/**
 * People on the pavements. They stroll, jog, turn corners, stop to look at their phones, sit, and
 * stand talking in groups; look before crossing and wait for the lights; keep out of each other's way
 * and go round stopped cars. They run or dive from cars coming at them, fear spreads to those nearby, and
 * they stay on edge for a while. After a crash some stare, film or call for help. Anyone hit goes
 * limp, and gets up again if they can.
 */
import * as THREE from 'three';
import { boxContact } from './cars.js';
import { carComing, listMovers, looseCars, stepRoundCars } from './crossing-street.js';
import { BAG, HAIR, HELD, INSTANCE, OUTFIT, personGeometry, personMaterial } from './person-model.js';
import { signalState } from './signals.js';
import { cityStreets, nearestNode, nearestOn, pointAt } from './streets.js';
import { clamp, damp, lerp } from '../core/math.js';
import { uniforms } from '../render/uniforms.js';
import { KERB_HEIGHT } from '../world/constants.js';
import { obstaclesAt } from '../world/obstacles.js';
import { inRing, pavementNear } from '../world/pavement.js';

const COUNT = 330;
const SPAWN_RADIUS = 152;
const VISIBLE_RADIUS = 110;
const DETAIL_RADIUS = 25;
const STREET_Y = 21.04;
const PAVEMENT_Y = 21.02 + KERB_HEIGHT;
const LYING_Y = 0.17; // centre of a body lying down
const STANDING_Y = 0.9; // centre of one upright

const CORNER_TURNERS = 0.4; // share of people who turn when they reach a corner
const CROSSING_REACH = 13; // metres of road looked at before stepping off the kerb
const STUCK_AFTER = 2.5; // seconds of getting nowhere before trying another way
const HORN_REACH = 24; // metres
const PATIENCE = 14; // seconds at a kerb before settling for a smaller gap

const DO = { WALK: 0, STAND: 1, SIT: 2, WATCH: 3, FLEE: 4, FLY: 5, LIE: 6, RISE: 7 };
const ON_FEET = DO.FLEE; // states up to here are upright

/** Arm poses: right shoulder, right elbow, left shoulder, left elbow, in radians forward. */
const ARMS = {
  free: [0, 0, 0, 0],
  phone: [0.5, 1.75, 0, 0],
  call: [0.75, 2.45, 0, 0],
  film: [1.15, 0.75, 0.95, 1.05],
  umbrella: [0.42, 1.65, 0, 0],
  folded: [0.55, 1.85, 0.5, 1.9],
  lap: [0.55, 0.75, 0.55, 0.75],
  panic: [1.7, 1.7, 1.6, 1.8],
};

const SKIN = ['#c98f6b', '#8a5a3c', '#e2b594', '#5b3a28', '#f0c8a8', '#a8714c'];
const TOPS = [
  '#1c2733',
  '#7a1f2b',
  '#d8d4c8',
  '#3c4a3a',
  '#b0762a',
  '#22242a',
  '#5a5f73',
  '#c2453a',
  '#2f6d8c',
  '#e0b84c',
  '#8c6a8f',
  '#4f7f6a',
  '#b9c4cc',
];
const BOTTOMS = ['#1a1c22', '#2b3650', '#4a4238', '#5d6168', '#15161a', '#3b4a66', '#6d5a44'];

const random = Math.random;
const pick = list => list[(random() * list.length) | 0];
const angleBetween = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

const UP = new THREE.Vector3(0, 1, 0);
const spot = {};
const vector = new THREE.Vector3();
const vectorB = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
const size = new THREE.Vector3();

export class People {
  /** `benches` are { x, z, yaw, obstacle } from scenery/city.js. */
  constructor(scene, events, benches = []) {
    this.events = events;
    this.benches = benches;
    this.list = Array.from({ length: COUNT }, makePerson);
    this.grid = new Map();
    this.incident = null;
    this.movers = [];
    this.cars = [];
    const material = personMaterial();
    this.meshes = [false, true].map(simple => makeCrowdMesh(scene, material, simple));
  }

  // ---- arriving

  reset(player) {
    this.incident = null;
    for (const p of this.list) p.on = 0;
    for (const p of this.list) if (!p.on) this.spawn(p, player, true);
  }

  /** Puts someone on a pavement near the player but out of view, with something to do. */
  spawn(p, player, first) {
    p.on = 0;
    if (random() < 0.07 && this.spawnOnBench(p, player, first)) return;
    for (let tries = 0; tries < 12; tries++) {
      p.R = pick(cityStreets);
      p.side = random() < 0.5 ? 1 : -1;
      p.offset = p.R.hw + 1.5 + random() * 2.3;
      p.s = random() * p.R.len;
      pointAt(p.R, p.s, p.side * p.offset, spot);
      if (!this.goodSpot(spot.x, spot.z, player, first)) continue;
      begin(p, spot.x, spot.z);
      p.dir = random() < 0.5 ? 1 : -1;
      p.yaw = Math.atan2(spot.tx * p.dir, spot.tz * p.dir);
      const mood = random();
      if (mood < 0.1) this.standAbout(p);
      else if (mood < 0.17) this.startChat(p);
      else if (mood < 0.23)
        p.pace = 2.7 + random() * 0.7; // out for a run
      else if (mood < 0.45) this.bringFriend(p);
      return;
    }
  }

  goodSpot(x, z, player, first) {
    const d = Math.hypot(x - player.x, z - player.z);
    if (d > SPAWN_RADIUS || d < 5 || pavementNear(x, z) < 0.4) return false;
    return first || !this.inView(x, z, 112, 30);
  }

  /** Would someone notice a person appearing here? */
  inView(x, z, far, near) {
    const dx = x - this.eye.x;
    const dz = z - this.eye.z;
    const d = Math.hypot(dx, dz);
    return d < far && (d < near || dx * this.look.x + dz * this.look.z > -0.1 * d);
  }

  /** Someone to join a friend or a group: anyone not in use, or a lone walker nobody can see. */
  sparePerson(not) {
    const idle = this.list.find(q => !q.on && q !== not);
    if (idle || !this.eye) return idle;
    for (let tries = 0; tries < 12; tries++) {
      const q = pick(this.list);
      if (q !== not && q.doing === DO.WALK && !q.leader && !this.inView(q.x, q.z, 112, 30)) return q;
    }
    return null;
  }

  /** A friend walks alongside, matching pace and stopping when they stop. */
  bringFriend(p) {
    const friend = this.sparePerson(p);
    if (!friend) return;
    friend.R = p.R;
    friend.s = p.s;
    friend.side = p.side;
    friend.dir = p.dir;
    const outer = p.R.hw + 3.6;
    friend.offset = p.offset + 0.66 > outer ? p.offset - 0.66 : p.offset + 0.66;
    pointAt(friend.R, friend.s, friend.side * friend.offset, spot);
    begin(friend, spot.x, spot.z);
    friend.yaw = p.yaw;
    friend.leader = p;
    friend.pace = p.pace;
  }

  startChat(p) {
    const n = 1 + ((random() * 3) | 0);
    const circle = { x: p.x, z: p.z, speaker: p, turn: 0 };
    const group = [p];
    for (let i = 0; i < n; i++) {
      const q = this.sparePerson(p);
      if (!q) break;
      Object.assign(q, { R: p.R, s: p.s, side: p.side, dir: p.dir, offset: p.offset });
      group.push(q);
    }
    const spread = random() * 6.28;
    group.forEach((q, i) => {
      const a = spread + (i / group.length) * 6.28;
      begin(q, circle.x + Math.sin(a) * 0.74, circle.z + Math.cos(a) * 0.74);
      q.doing = DO.STAND;
      q.circle = circle;
      q.timer = 25 + random() * 40;
      q.face = a + Math.PI;
      q.yaw = q.face;
      if (random() < 0.25) q.arms = ARMS.folded;
    });
  }

  standAbout(p) {
    p.doing = DO.STAND;
    p.timer = 6 + random() * 26;
    const toWall = Math.atan2(spot.tz * p.side, -spot.tx * p.side);
    const onPhone = random();
    p.face = onPhone < 0.5 ? toWall + Math.PI + (random() - 0.5) : toWall; // or window shopping
    if (onPhone < 0.35) usePhone(p, ARMS.phone);
    else if (onPhone < 0.5) usePhone(p, ARMS.call);
    p.nod = onPhone < 0.35 ? 0.45 : 0;
  }

  spawnOnBench(p, player, first) {
    const bench = pick(this.benches);
    if (!bench || bench.obstacle.dead || !this.goodSpot(bench.x, bench.z, player, first)) return false;
    const seat = [-0.45, 0.45].find(s => !bench[s]?.on || bench[s].bench !== bench);
    if (seat === undefined) return false;
    begin(p, bench.x + Math.cos(bench.yaw) * seat, bench.z - Math.sin(bench.yaw) * seat);
    bench[seat] = p;
    p.bench = bench;
    p.doing = DO.SIT;
    p.yaw = p.face = bench.yaw;
    p.timer = 40 + random() * 60;
    p.arms = ARMS.lap;
    if (random() < 0.4) usePhone(p, ARMS.phone);
    p.nod = p.held === HELD.PHONE ? 0.45 : 0;
    const road = nearestStreet(p.x, p.z);
    Object.assign(p, road, { dir: 1, offset: road.R.hw + 2.4 });
    return true;
  }

  // ---- noticing things

  /** The player's horn: those in front hurry out of the road, the others look round. */
  hearHorn(v) {
    for (const p of this.list) {
      if (!p.on || p.doing > DO.SIT) continue;
      const [dx, dz] = [p.x - v.p.x, p.z - v.p.z];
      const d = Math.hypot(dx, dz);
      if (d > HORN_REACH) continue;
      p.noticed = 1.2 + random();
      p.noticedAt = v.p;
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const beside = dx * v.left.x + dz * v.left.z;
      if (ahead < 0 || Math.abs(beside) > 3.2) continue;
      if (p.inRoad) p.uneasy = 4;
      if (Math.abs(beside) > 1.8 || ahead > 14) continue;
      const side = beside >= 0 ? 1 : -1;
      p.scare = { wait: p.reaction * 0.7, x: v.left.x * side, z: v.left.z * side };
    }
  }

  /** Something loud happened. Close by people run, and some of the others come to look. */
  alarm(x, z, force, who = null) {
    this.incident = { x, z, age: 0, who };
    let helper = who;
    for (const p of this.list) {
      if (!p.on || p.doing > DO.SIT) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      const d = Math.hypot(dx, dz);
      if (d < 4 + force * 0.5) this.flee(p, dx / (d || 1), dz / (d || 1));
      else if (d < 38 && random() < 0.4) {
        p.doing = DO.WATCH;
        p.leader = p.circle = null;
        p.timer = 9 + random() * 14;
        p.keepAway = 5.5 + random() * 5;
        const reaction = random();
        if (helper && d < 22) {
          p.keepAway = 1.3; // the first one goes right up to see if they are all right
          p.nod = 0.5;
          p.timer = 16;
          helper = null;
        } else if (reaction < 0.4) usePhone(p, ARMS.film);
        else if (reaction < 0.6) usePhone(p, ARMS.call);
      }
    }
  }

  flee(p, dirX, dirZ, spreads = true) {
    if (p.doing !== DO.FLEE && p.on) {
      this.events.scream?.(p);
      if (spreads) this.spreadFear(p, dirX, dirZ);
    }
    p.uneasy = 7 + random() * 9;
    p.fearX = p.x - dirX * 9;
    p.fearZ = p.z - dirZ * 9;
    p.doing = DO.FLEE;
    p.leader = p.circle = p.bench = null;
    p.held = HELD.NONE;
    p.arms = random() < 0.35 ? ARMS.panic : ARMS.free;
    p.timer = 1.6 + random() * 2;
    p.runX = dirX;
    p.runZ = dirZ;
  }

  /** People close to somebody running take fright too, each a moment later. */
  spreadFear(from, dirX, dirZ) {
    for (const q of this.list) {
      if (q === from || !q.on || q.doing > DO.SIT || q.scare) continue;
      const d = Math.hypot(q.x - from.x, q.z - from.z);
      if (d > 7 || random() > 0.75 - d * 0.08) continue;
      const a = Math.atan2(dirX, dirZ) + (random() - 0.5) * 0.9;
      q.scare = { wait: 0.15 + random() * 0.5, x: Math.sin(a), z: Math.cos(a) };
    }
  }

  /** Throws themselves out of the way, lands, and scrambles up again. */
  dive(p, dirX, dirZ) {
    this.events.scream?.(p);
    this.spreadFear(p, dirX, dirZ);
    Object.assign(p, { doing: DO.FLY, timer: 0, hurt: 0, held: HELD.NONE, scare: null });
    p.leader = p.circle = p.bench = null;
    p.vx = dirX * 4.4;
    p.vz = dirZ * 4.4;
    p.vy = 2.3;
    p.spin = 2.6;
    p.axis.set(dirZ, 0, -dirX);
    p.turn.setFromAxisAngle(UP, p.yaw);
    p.y += STANDING_Y;
  }

  /** Watches for vehicles: knocked over by them, warned off by them, or just turning to look. */
  mindVehicles(p, vehicles, dt, ground) {
    let warned = false;
    p.interest = null;
    for (const v of vehicles) {
      const dx = p.x - v.p.x;
      const dz = p.z - v.p.z;
      if (dx * dx + dz * dz > 900) continue;
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const beside = dx * v.left.x + dz * v.left.z;
      const halfLength = v.c.L + 0.28;
      const halfWidth = v.c.hw + 0.26;
      if (Math.abs(ahead) < halfLength && Math.abs(beside) < halfWidth && Math.abs(v.p.y - ground) < 1.6) {
        if (this.struck(p, v, dx, dz, beside / halfWidth, ground)) return;
        const push = Math.min(halfWidth - Math.abs(beside), dt * 3) * (beside >= 0 ? 1 : -1);
        p.x += v.left.x * push;
        p.z += v.left.z * push;
        continue;
      }
      if (v.speed < 3.5) continue;
      if (v.speed > 11) p.interest = v.p;
      const vx = v.v.x / v.speed;
      const vz = v.v.z / v.speed;
      const coming = dx * vx + dz * vz;
      const across = dx * vz - dz * vx;
      if (coming < 0 || coming > 4 + v.speed * 1.5 || Math.abs(across) > 2.6) continue;
      warned = true;
      p.startled += dt;
      if (p.startled < p.reaction || (p.doing === DO.FLEE && p.timer > 0.9)) continue;
      p.startled = 0;
      let side = across >= 0 ? 1 : -1;
      // unless it is nearly on us, prefer the way that keeps to the pavement
      const safe = s => pavementNear(p.x + vz * s * 3, p.z - vx * s * 3) > 0;
      if (Math.abs(across) < 1.2 && !safe(side) && safe(-side)) side = -side;
      const atTheLastMoment = coming / v.speed < 0.8 && v.speed > 9 && Math.abs(across) < 2;
      if (atTheLastMoment && random() < 0.6) return this.dive(p, vz * side, -vx * side);
      this.flee(p, vz * side * 0.93 + vx * 0.36, -vx * side * 0.93 + vz * 0.36);
    }
    if (!warned) p.startled = Math.max(0, p.startled - dt);
  }

  /** Hit by a vehicle. Returns false at walking pace, where it only pushes. */
  struck(p, v, dx, dz, across, ground) {
    const vx = v.v.x + v.w.y * dz;
    const vz = v.v.z - v.w.y * dx;
    const speed = Math.hypot(vx, vz);
    if (speed <= 2.6) return false;
    const outward = (across >= 0 ? 1 : -1) * (0.6 + Math.abs(across) * speed * 0.16);
    this.throwOver(p, vx, vz, speed, ground);
    p.vx = vx * 0.82 + v.left.x * outward + random() - 0.5;
    p.vz = vz * 0.82 + v.left.z * outward + random() - 0.5;
    v.v.multiplyScalar(1 - Math.min(0.05, 75 / v.m));
    this.events.runOver?.(p, speed, v);
    this.alarm(p.x, p.z, 6, p);
    return true;
  }

  /** Off their feet, tumbling the way of `vx`, `vz`. */
  throwOver(p, vx, vz, speed, ground) {
    p.doing = DO.FLY;
    p.timer = 0;
    p.hurt = speed;
    p.held = HELD.NONE;
    p.scare = p.leader = p.circle = p.bench = null;
    p.vx = vx;
    p.vz = vz;
    p.vy = Math.min(6.5, 1.3 + speed * 0.2);
    p.spin = Math.min(11, 1.5 + speed * 0.42) * (0.7 + random() * 0.6);
    p.axis
      .set(vz / speed + (random() - 0.5) * 0.5, (random() - 0.5) * 0.9, -vx / speed + (random() - 0.5) * 0.5)
      .normalize();
    p.turn.setFromAxisAngle(UP, p.yaw);
    p.y = ground + STANDING_Y;
  }

  /** An explosion: those close by are thrown, the rest run from it. */
  blast(at, reach) {
    this.alarm(at.x, at.z, 34);
    for (const p of this.list) {
      if (!p.on || p.doing === DO.FLY) continue;
      const [dx, dz] = [p.x - at.x, p.z - at.z];
      const gap = Math.hypot(dx, dz) || 1;
      if (gap > reach * 0.8) continue;
      const speed = 4 + 11 * (1 - gap / reach);
      this.throwOver(p, (dx / gap) * speed, (dz / gap) * speed, speed, p.y);
    }
  }

  // ---- on their feet

  /** Where someone wants to go this instant, written to p.wantX/Z. */
  decide(p, dt, time) {
    p.wantX = p.wantZ = 0;
    p.inRoad = pavementNear(p.x, p.z) <= 0 ? 1 : 0;
    p.lookingAt = null;
    p.atKerb = false;
    p.noticed = Math.max(0, p.noticed - dt);
    p.uneasy = Math.max(0, p.uneasy - dt);
    if (p.scare && (p.scare.wait -= dt) < 0) {
      const { x, z } = p.scare;
      p.scare = null;
      this.flee(p, x, z, false);
    }
    if (p.doing === DO.WALK) this.walk(p, dt, time);
    else if (p.doing === DO.WATCH) this.watch(p, dt);
    else if (p.doing === DO.FLEE) {
      p.timer -= dt;
      const speed = p.timer > 0.5 ? 4.6 * p.height : 2;
      p.wantX = p.runX * speed;
      p.wantZ = p.runZ * speed;
      if (p.timer <= 0) this.moveOn(p);
    } else {
      p.timer -= dt;
      if (p.circle) chat(p, dt);
      if (p.timer <= 0) this.moveOn(p);
    }
  }

  /** Back to walking, from wherever they are now. */
  moveOn(p) {
    Object.assign(p, nearestStreet(p.x, p.z));
    p.offset = clamp(p.offset, p.R.hw + 1.5, p.R.hw + 3.8);
    p.doing = DO.WALK;
    p.circle = p.bench = null;
    p.held = HELD.NONE;
    p.arms = ARMS.free;
    p.nod = 0;
    p.face = null;
    if (p.uneasy > 0) {
      // carry on away from whatever it was
      pointAt(p.R, p.s, 0, spot);
      p.dir = (p.x - p.fearX) * spot.tx + (p.z - p.fearZ) * spot.tz >= 0 ? 1 : -1;
    }
  }

  /** At a corner some people turn into the other street, on this side of it or across it. */
  mindCorner(p, dt) {
    p.lookTimer -= dt;
    if (p.lookTimer > 0) return;
    p.lookTimer = 0.2 + random() * 0.1;
    const node = nearestNode(p.x, p.z, 24)?.node;
    if (!node?.city) {
      p.corner = null;
      return;
    }
    if (p.corner !== node) {
      p.corner = node;
      p.turning = random() < CORNER_TURNERS;
    }
    if (!p.turning || p.inRoad) return;
    const other = node.on.find(([R]) => R !== p.R)?.[0];
    if (!other) return;
    const there = besideRoad(other, p.x, p.z);
    if (there.offset > other.hw + 3.9 || there.offset < other.hw + 1) return;
    const away = spot.tx * (p.x - node.x) + spot.tz * (p.z - node.z) >= 0 ? 1 : -1;
    Object.assign(p, there, { turning: false, dir: random() < 0.65 ? away : -away });
    p.offset = clamp(p.offset, other.hw + 1.5, other.hw + 3.8);
  }

  walk(p, dt, time) {
    const { leader } = p;
    if (leader && (!leader.on || leader.doing !== DO.WALK)) p.leader = null;
    if (p.leader) {
      if (leader.R !== p.R || leader.side !== p.side) {
        const { R, side, offset } = leader;
        Object.assign(p, { R, side, offset: offset + (offset + 0.66 > R.hw + 3.8 ? -0.66 : 0.66) });
      }
      p.s = leader.s;
      p.dir = leader.dir;
      const catchUp = follow(p);
      const speed = leader.speed + clamp(catchUp - 0.9, -0.6, 1.2);
      headFor(p, Math.max(0, speed));
      return;
    }

    // nobody without an umbrella strolls through the rain
    this.mindCorner(p, dt);
    const wet = uniforms.uRain.value > 0.3 && !p.hasUmbrella;
    let speed = p.pace * (wet || p.uneasy > 0 ? 1.55 : 1);
    if (p.inRoad) {
      const [dirX, dirZ] = [Math.sin(p.yaw), Math.cos(p.yaw)];
      p.lookingAt = carComing(this.movers, p.x, p.z, dirX, dirZ, 7);
      speed = Math.max(p.lookingAt ? 3 : 1.6, speed); // no dawdling in front of a car
      p.patience = 0;
    } else {
      pointAt(p.R, p.s + p.dir * 1.6, p.side * p.offset, spot);
      if (pavementNear(spot.x, spot.z) <= 0) speed = this.waitToCross(p, dt, time) ? 0 : speed;
    }
    // stop for a moment now and then
    if (!p.inRoad && p.pace < 2 && !p.uneasy && random() < dt * 0.012) {
      pointAt(p.R, p.s, p.side * p.offset, spot);
      this.standAbout(p);
      return;
    }
    const lag = follow(p);
    if (lag < 1.6) {
      p.s += p.dir * speed * dt;
      if (p.R.closed) p.s = (p.s + p.R.len) % p.R.len;
      else if ((p.s < 3 && p.dir < 0) || (p.s > p.R.len - 3 && p.dir > 0)) p.dir *= -1;
    } else speed = p.pace * 1.25;
    if (speed > 0 || lag > 1) headFor(p, speed || p.pace);
  }

  /** At a kerb: true while the lights or the cars say wait. Turns round where there is no crossing. */
  waitToCross(p, dt, time) {
    const { tx, tz } = spot;
    const node = p.corner || nearestNode(p.x, p.z, 26)?.node;
    if (!node?.signals && !inRing(spot.x, spot.z)) {
      p.dir *= -1;
      return true;
    }
    p.patience += dt;
    p.atKerb = !node?.signals; // drivers may stop for them
    if (node?.signals) {
      const axis = Math.abs(tx) > Math.abs(tz) ? 1 : 0;
      const sinceGreen = (axis ? time + 14 : time) % 28;
      if (signalState(axis, time) !== 2 || sinceGreen > 4) return true;
    }
    const gap = p.patience > PATIENCE ? 1.2 : undefined;
    p.lookingAt = carComing(this.movers, p.x, p.z, tx * p.dir, tz * p.dir, CROSSING_REACH, gap);
    return !!p.lookingAt;
  }

  /** Edges closer to an incident, then stands and stares. */
  watch(p, dt) {
    p.timer -= dt;
    const { incident } = this;
    if (p.timer <= 0 || !incident) return this.moveOn(p);
    const at = incident.who?.on ? incident.who : incident;
    const dx = at.x - p.x;
    const dz = at.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    p.face = Math.atan2(dx, dz);
    const step = p.keepAway < 2 || pavementNear(p.x + (dx / d) * 0.8, p.z + (dz / d) * 0.8) > 0.2;
    if (d > p.keepAway && step) {
      p.wantX = (dx / d) * 1.9;
      p.wantZ = (dz / d) * 1.9;
    }
  }

  /** Sees early who is walking into them, and drifts to one side so that nobody has to stop. */
  anticipate(p, dt) {
    p.glanceAhead -= dt;
    if (p.glanceAhead <= 0) {
      p.glanceAhead = 0.16 + random() * 0.08;
      p.swerve = this.sideToTake(p);
    }
    const speed = Math.hypot(p.wantX, p.wantZ);
    if (!p.swerve || speed < 0.3) return;
    const { wantX, wantZ } = p;
    p.wantX += (wantZ / speed) * p.swerve;
    p.wantZ -= (wantX / speed) * p.swerve;
  }

  /** Metres a second to step left (above 0) or right for the people coming up. */
  sideToTake(p) {
    const speed = Math.hypot(p.vx, p.vz);
    if (speed < 0.4) return 0;
    const [ux, uz] = [p.vx / speed, p.vz / speed];
    let soonest = 2.6;
    let side = 0;
    const cell = cellOf(p.x + ux * 2.4, p.z + uz * 2.4);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const q of this.grid.get(cell + i * 1024 + j) || []) {
          if (q === p || q.leader === p || p.leader === q) continue;
          const [dx, dz] = [q.x - p.x, q.z - p.z];
          const ahead = dx * ux + dz * uz;
          const closing = speed - (q.vx * ux + q.vz * uz);
          if (ahead < 0.3 || closing < 0.2 || ahead / closing > soonest) continue;
          const seconds = ahead / closing;
          const miss = dx * uz - dz * ux + (q.vx * uz - q.vz * ux) * seconds; // + is to the left
          if (Math.abs(miss) > 0.8) continue;
          soonest = seconds;
          side = miss > 0.12 ? -1 : miss < -0.12 ? 1 : -1; // dead ahead: both keep right
        }
      }
    }
    return side * 0.55;
  }

  /** Someone getting nowhere tries another way. */
  noticeStuck(p, dt) {
    const trying = p.doing === DO.WALK && Math.hypot(p.wantX, p.wantZ) > 0.4 && !p.leader;
    const moving = (p.x - p.wasX) ** 2 + (p.z - p.wasZ) ** 2 > 0.25;
    if (!trying || moving) {
      p.stuckFor = 0;
      p.wasX = p.x;
      p.wasZ = p.z;
      return;
    }
    p.stuckFor += dt;
    if (p.stuckFor < STUCK_AFTER) return;
    p.stuckFor = 0;
    Object.assign(p, nearestStreet(p.x, p.z));
    p.offset = p.R.hw + 1.5 + random() * 2.3;
    if (!p.inRoad) p.dir *= -1;
  }

  /** Steps round street furniture and other people. */
  avoid(p) {
    const moving = Math.hypot(p.wantX, p.wantZ);
    const push = (x, z, room) => {
      const dx = p.x - x;
      const dz = p.z - z;
      const d = Math.hypot(dx, dz);
      if (d >= room || d < 1e-3) return;
      const strength = (1 - d / room) * 2.4;
      p.wantX += (dx / d) * strength;
      p.wantZ += (dz / d) * strength;
      if (moving > 0.3 && dx * p.wantX + dz * p.wantZ < 0) {
        // pass on the side we are already on
        const side = dx * p.wantZ - dz * p.wantX > 0 ? 1 : -1;
        const { wantX, wantZ } = p;
        p.wantX += (wantZ / moving) * side * strength * 0.8;
        p.wantZ -= (wantX / moving) * side * strength * 0.8;
      }
    };
    if (moving > 0.3) {
      for (const o of obstaclesAt(p.x, p.z) || []) if (o.t === 0 && !o.dead) push(o.x, o.z, o.r + 0.75);
    }
    if (p.circle) return;
    for (const cell of [0, 1, 1024, 1025]) {
      for (const q of this.grid.get(cellOf(p.x - 0.75, p.z - 0.75) + cell) || []) {
        if (q !== p && q.leader !== p && p.leader !== q) push(q.x, q.z, moving > 0.3 ? 0.85 : 0.5);
      }
    }
  }

  stepOnFeet(p, dt, time, vehicles) {
    const ground = pavementNear(p.x, p.z) > -0.1 ? PAVEMENT_Y : STREET_Y;
    this.decide(p, dt, time);
    if (p.doing === DO.WALK) this.anticipate(p, dt);
    if (p.doing === DO.WALK || p.doing === DO.WATCH) this.avoid(p);
    this.noticeStuck(p, dt);
    this.mindVehicles(p, vehicles, dt, ground);
    if (p.doing === DO.FLY) return;

    const ax = p.wantX - p.vx;
    const az = p.wantZ - p.vz;
    const change = Math.hypot(ax, az);
    const limit = (p.doing === DO.FLEE ? 13 : 5) * dt;
    const k = change > limit ? limit / change : 1;
    p.vx += ax * k;
    p.vz += az * k;
    if (p.doing !== DO.SIT) {
      p.x += p.vx * dt;
      p.z += p.vz * dt;
    }
    if (p.doing === DO.FLEE || p.doing === DO.WATCH) keepOutOfWalls(p, 1);
    if (p.inRoad || p.doing === DO.FLEE) stepRoundCars(p, this.cars);

    const speed = Math.hypot(p.vx, p.vz);
    const heading = speed > 0.25 ? Math.atan2(p.vx, p.vz) : p.face;
    if (heading !== null && heading !== undefined) {
      const fastest = (p.doing === DO.FLEE ? 11 : 4.2) * dt;
      p.yaw += clamp(angleBetween(p.yaw, heading) * (1 - Math.exp(-dt * 9)), -fastest, fastest);
    }
    p.speed = damp(p.speed, speed, 10, dt);
    // one full cycle is two steps, and steps lengthen with speed, so feet do not slide
    p.phase = (p.phase + (dt * p.speed * 6.283) / cycleLength(p.speed)) % 6.283;
    p.y = damp(p.y, ground, 14, dt);
    this.glance(p, dt);
  }

  /** Turns the head toward whatever is interesting. */
  glance(p, dt) {
    let target = p.idleGlance;
    const at =
      p.doing === DO.WATCH ? this.incident : p.circle?.speaker !== p ? p.circle?.speaker || p.interest : null;
    const looking = (p.noticed > 0 && p.noticedAt) || at || p.lookingAt;
    if (looking) target = angleBetween(p.yaw, Math.atan2(looking.x - p.x, looking.z - p.z));
    else if (p.uneasy > 0 && Math.sin(p.uneasy * 1.7) > 0.45) {
      target = angleBetween(p.yaw, Math.atan2(p.fearX - p.x, p.fearZ - p.z)); // over the shoulder
    }
    if (random() < dt * 0.25) p.idleGlance = random() < 0.5 ? 0 : (random() - 0.5) * 1.4;
    p.headTurn = damp(p.headTurn, clamp(target, -1.15, 1.15), 5, dt);
  }

  // ---- knocked down

  /** Tumbling through the air, sliding, coming to rest. */
  fly(p, dt, ground) {
    p.vy -= 11 * dt;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.y += p.vy * dt;
    p.timer += dt;
    keepOutOfWalls(p, 1.3);
    vector.copy(UP).applyQuaternion(p.turn);
    const floor = ground + Math.abs(vector.y) * 0.72 + LYING_Y;
    if (p.spin > 0.02) p.turn.premultiply(quaternion.setFromAxisAngle(p.axis, p.spin * dt)).normalize();
    if (p.y < floor) {
      p.y = lerp(p.y, floor, 0.6);
      if (p.vy < 0) p.vy = p.vy < -2 ? -p.vy * 0.24 : 0;
      const drag = Math.exp(-dt * 3.4);
      p.vx *= drag;
      p.vz *= drag;
      const speed = Math.hypot(p.vx, p.vz);
      p.spin = Math.min(p.spin * Math.exp(-dt * 6), speed * 1.6);
      p.turn.slerp(lyingFlat(p), 1 - Math.exp(-dt * (speed < 3 ? 9 : 4)));
      if (speed < 0.5 && p.timer > 0.7) {
        p.doing = DO.LIE;
        p.timer = p.hurt ? 2.5 + random() * 5 + p.hurt * 0.35 : 0.3 + random() * 0.8;
      }
    }
    p.limp = damp(p.limp, 1, 12, dt);
    p.speed = 0;
  }

  lie(p, dt, ground) {
    p.turn.slerp(lyingFlat(p), 1 - Math.exp(-dt * 8));
    p.y = damp(p.y, ground + LYING_Y, 10, dt);
    p.timer -= dt;
    if (p.timer > 0) return;
    if (p.hurt > 13) {
      if (!this.inView(p.x, p.z, 1e9, 60)) p.on = 0;
      return;
    }
    p.doing = DO.RISE;
    p.timer = 0;
    vector.copy(UP).applyQuaternion(p.turn);
    p.yaw = Math.atan2(-vector.x, -vector.z);
    p.turnFrom.copy(p.turn);
  }

  rise(p, dt, ground) {
    p.timer = Math.min(1, p.timer + dt / 1.5);
    const k = p.timer * p.timer * (3 - 2 * p.timer);
    p.turn.copy(p.turnFrom).slerp(quaternion.setFromAxisAngle(UP, p.yaw), k);
    p.y = ground + lerp(LYING_Y, STANDING_Y, k);
    p.limp = 1 - k;
    if (p.timer < 1) return;
    p.y = ground;
    p.vx = p.vz = p.limp = 0;
    this.flee(p, Math.sin(p.yaw), Math.cos(p.yaw));
  }

  // ---- every frame

  update(dt, time, { player, vehicles, cars = [], eye, look }) {
    this.cars = cars;
    this.eye = eye;
    this.look = look;
    const inCity = Math.abs(player.p.x) < 520 && Math.abs(player.p.z) < 480;
    const active = inCity && eye.distanceToSquared(player.p) < 1e5;
    if (active && dt > 0) {
      if (this.incident && (this.incident.age += dt) > 25) this.incident = null;
      this.fillGrid();
      listMovers(cars, vehicles, this.movers);
      const dangers = vehicles.concat(looseCars(cars));
      for (const p of this.list) this.step(p, dt, time, player, dangers);
    }
    this.draw(active);
  }

  step(p, dt, time, player, vehicles) {
    if (!p.on || Math.hypot(p.x - player.p.x, p.z - player.p.z) > SPAWN_RADIUS + 13) {
      this.spawn(p, player.p);
      if (!p.on) return;
    }
    const ground = pavementNear(p.x, p.z) > -0.1 ? PAVEMENT_Y : STREET_Y;
    if (p.doing <= ON_FEET) this.stepOnFeet(p, dt, time, vehicles);
    else if (p.doing === DO.FLY) this.fly(p, dt, ground);
    else if (p.doing === DO.LIE) this.lie(p, dt, ground);
    else this.rise(p, dt, ground);

    const umbrella =
      p.hasUmbrella && uniforms.uRain.value > 0.3 && p.doing < DO.WATCH && p.held !== HELD.PHONE;
    if (umbrella) p.held = HELD.UMBRELLA;
    else if (p.held === HELD.UMBRELLA) p.held = HELD.NONE;
    const pose = umbrella ? ARMS.umbrella : p.arms;
    for (let i = 0; i < 4; i++) p.pose[i] = damp(p.pose[i], pose[i] + p.gesture[i], 7, dt);
    p.sitting = damp(p.sitting, p.doing === DO.SIT ? 1 : 0, 5, dt);
    p.headNod = damp(p.headNod, p.doing === DO.WALK ? 0 : p.nod, 5, dt);
  }

  fillGrid() {
    this.grid.clear();
    for (const p of this.list) {
      if (!p.on) continue;
      const cell = cellOf(p.x, p.z);
      const there = this.grid.get(cell);
      if (there) there.push(p);
      else this.grid.set(cell, [p]);
    }
  }

  draw(active) {
    for (const mesh of this.meshes) mesh.count = 0;
    if (active) for (const p of this.list) if (p.on) this.drawPerson(p);
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = mesh.userData.buffer.needsUpdate = true;
    }
    this.meshes[0].castShadow = uniforms.uLamp.value < 0.5;
  }

  drawPerson(p) {
    const dx = p.x - this.eye.x;
    const dz = p.z - this.eye.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > VISIBLE_RADIUS ** 2) return;
    if (d2 > 144 && dx * this.look.x + dz * this.look.z < Math.sqrt(d2) * 0.35) return;
    const mesh = this.meshes[d2 > DETAIL_RADIUS ** 2 ? 1 : 0];
    size.setScalar(p.height);
    if (p.doing > ON_FEET) {
      vector.set(0, -STANDING_Y, 0).applyQuaternion(p.turn);
      matrix.compose(vector.add(vectorB.set(p.x, p.y, p.z)), p.turn, size);
    } else matrix.compose(vector.set(p.x, p.y, p.z), quaternion.setFromAxisAngle(UP, p.yaw), size);
    mesh.setMatrixAt(mesh.count, matrix);

    const data = mesh.userData.buffer.array;
    const k = mesh.count * INSTANCE.length * 4;
    data.set(p.colours, k);
    data[k + 3] = p.phase;
    data[k + 7] = p.doing > ON_FEET ? 0 : strideAngle(p.speed);
    data.set(p.pose, k + 12);
    data[k + 16] = p.headTurn;
    data[k + 17] = p.headNod;
    data[k + 18] = p.sitting;
    data[k + 19] = p.limp;
    data.set(p.wear, k + 20);
    data[k + 23] = p.held;
    mesh.count++;
  }

  // ---- rewind and replay

  snapshot() {
    const data = new Float32Array(COUNT * SNAPSHOT_SIZE);
    this.list.forEach((p, i) => {
      if (!p.on) return;
      const { x, y, z, w } = p.turn;
      data.set([1, p.x, p.y, p.z, p.yaw, p.phase, p.speed, p.doing, p.limp, x, y, z, w], i * SNAPSHOT_SIZE);
    });
    return data;
  }

  restore(from, to, t) {
    this.list.forEach((p, i) => {
      const k = i * SNAPSHOT_SIZE;
      p.on = from[k];
      if (!p.on) return;
      const blend = to?.[k] && Math.hypot(to[k + 1] - from[k + 1], to[k + 3] - from[k + 3]) < 2 ? t : 0;
      const mix = n => lerp(from[k + n], to ? to[k + n] : 0, blend);
      p.x = mix(1);
      p.y = mix(2);
      p.z = mix(3);
      p.yaw = from[k + 4] + (blend ? angleBetween(from[k + 4], to[k + 4]) * blend : 0);
      p.phase = from[k + 5] + (blend ? angleBetween(from[k + 5], to[k + 5]) * blend : 0);
      p.speed = mix(6);
      p.limp = from[k + 8];
      p.vx = p.vz = p.vy = p.spin = 0;
      const doing = from[k + 7];
      if (doing > ON_FEET) {
        p.doing = doing === DO.RISE ? DO.LIE : doing;
        p.turn.set(from[k + 9], from[k + 10], from[k + 11], from[k + 12]);
        if (blend && to[k + 7] > ON_FEET)
          p.turn.slerp(quaternion.set(to[k + 9], to[k + 10], to[k + 11], to[k + 12]), blend);
        p.timer = 2;
      } else if (p.doing > ON_FEET) this.moveOn(p);
    });
  }
}

const SNAPSHOT_SIZE = 13;

function makePerson() {
  const rgb = hex => new THREE.Color(hex).toArray();
  const longHair = random() < 0.48;
  const skirt = longHair && random() < 0.35;
  const outfit = skirt ? OUTFIT.SKIRT : random() < 0.2 ? OUTFIT.COAT : OUTFIT.TROUSERS;
  const hair = longHair
    ? pick([HAIR.LONG, HAIR.LONG, HAIR.BUN])
    : pick([HAIR.SHORT, HAIR.SHORT, HAIR.SHORT, HAIR.CAP]);
  const bag = pick([BAG.NONE, BAG.NONE, BAG.BACKPACK, BAG.SHOULDER]);
  return {
    on: 0,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    speed: 0,
    phase: random() * 6,
    inRoad: 0,
    axis: new THREE.Vector3(1, 0, 0),
    turn: new THREE.Quaternion(),
    turnFrom: new THREE.Quaternion(),
    pose: [0, 0, 0, 0],
    gesture: [0, 0, 0, 0],
    arms: ARMS.free,
    held: HELD.NONE,
    hasUmbrella: random() < 0.6,
    height: (longHair ? 0.93 : 0.98) + random() * 0.1,
    colours: [...rgb(pick(TOPS)), 0, ...rgb(pick(BOTTOMS)), 0, ...rgb(pick(SKIN)), random()],
    wear: [hair, outfit, bag],
  };
}

/** Clean slate for someone arriving at a spot. */
function begin(p, x, z) {
  Object.assign(p, {
    on: 1,
    x,
    z,
    y: PAVEMENT_Y,
    doing: DO.WALK,
    vx: 0,
    vy: 0,
    vz: 0,
    speed: 0,
    limp: 0,
    hurt: 0,
  });
  Object.assign(p, { leader: null, circle: null, bench: null, interest: null, face: null, held: HELD.NONE });
  p.pace = 1.05 + random() * 0.65;
  p.reaction = 0.1 + random() ** 2 * 0.75;
  Object.assign(p, { corner: null, turning: false, lookTimer: 0, patience: 0, lookingAt: null });
  Object.assign(p, { uneasy: 0, scare: null, fearX: x, fearZ: z });
  Object.assign(p, { noticed: 0, noticedAt: null, atKerb: false, swerve: 0, glanceAhead: random() * 0.2 });
  Object.assign(p, { stuckFor: 0, wasX: x, wasZ: z });
  p.startled = p.timer = p.spin = 0;
  p.nod = p.headNod = p.headTurn = p.idleGlance = p.sitting = 0;
  p.arms = ARMS.free;
  p.pose.fill(0);
  p.gesture.fill(0);
}

function usePhone(p, arms) {
  p.held = HELD.PHONE;
  p.arms = arms;
}

/** Points p.pathX/Z a little ahead on its path; returns how far it has strayed from the path. */
function follow(p) {
  pointAt(p.R, p.s, p.side * p.offset, spot);
  const lag = Math.hypot(spot.x - p.x, spot.z - p.z);
  pointAt(p.R, p.s + p.dir * 0.9, p.side * p.offset, spot);
  return lag;
}

/** Walks toward the point follow() found. */
function headFor(p, speed) {
  const dx = spot.x - p.x;
  const dz = spot.z - p.z;
  const d = Math.hypot(dx, dz) || 1;
  p.wantX = (dx / d) * speed;
  p.wantZ = (dz / d) * speed;
}

/** People in a group take turns to speak, and speakers use their hands. */
function chat(p, dt) {
  const { circle } = p;
  if (circle.speaker === p) {
    circle.turn -= dt;
    p.talk = (p.talk || 0) + dt;
    p.gesture[0] = 0.35 + 0.3 * Math.sin(p.talk * 3.1);
    p.gesture[1] = 1.1 + 0.4 * Math.sin(p.talk * 4.3 + 1);
    if (circle.turn < 0) circle.speaker = null;
  } else {
    p.gesture.fill(0);
    if (!circle.speaker && random() < 0.2) {
      circle.speaker = p;
      circle.turn = 2 + random() * 4;
    }
  }
}

function nearestStreet(x, z) {
  let best = null;
  for (const R of cityStreets) {
    const found = nearestOn(R, x, z);
    if (!best || found.distance < best.distance) best = { R, ...found };
  }
  return besideRoad(best.R, x, z);
}

/** A point as somebody walking beside road R sees it. Leaves the road's direction there in `spot`. */
function besideRoad(R, x, z) {
  const { s } = nearestOn(R, x, z);
  pointAt(R, s, 0, spot);
  const beside = (x - spot.x) * spot.tz - (z - spot.z) * spot.tx;
  return { R, s, side: beside > 0 ? 1 : -1, offset: Math.abs(beside) };
}

function keepOutOfWalls(p, bounce) {
  for (const o of obstaclesAt(p.x, p.z) || []) {
    const contact = o.t === 2 && boxContact(o, p, 0.3);
    if (!contact) continue;
    p.x += contact.nx * contact.depth;
    p.z += contact.nz * contact.depth;
    const into = p.vx * contact.nx + p.vz * contact.nz;
    if (into < 0) {
      p.vx -= bounce * into * contact.nx;
      p.vz -= bounce * into * contact.nz;
    }
  }
}

/** The nearest orientation to a body's own that lies flat on the ground. */
const flat = new THREE.Quaternion();
function lyingFlat(p) {
  vector.copy(UP).applyQuaternion(p.turn);
  vectorB.set(vector.x, 0, vector.z);
  if (vectorB.lengthSq() < 0.02) vectorB.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
  return flat.setFromUnitVectors(vector, vectorB.normalize()).multiply(p.turn);
}

const cellOf = (x, z) => Math.floor(x / 1.5) * 1024 + Math.floor(z / 1.5);

/** Metres covered by two steps at a given speed. */
const cycleLength = speed => 0.85 + 0.48 * Math.min(speed, 5);
/** Hip swing that covers those metres while a foot is on the ground. */
const strideAngle = speed => Math.min(0.64, cycleLength(speed) * 0.27) * clamp(speed / 0.7);

function makeCrowdMesh(scene, material, simple) {
  const geometry = personGeometry(simple);
  const buffer = new THREE.InstancedInterleavedBuffer(
    new Float32Array(COUNT * INSTANCE.length * 4),
    INSTANCE.length * 4,
  ).setUsage(THREE.DynamicDrawUsage);
  INSTANCE.forEach((name, i) => {
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4));
  });
  const mesh = new THREE.InstancedMesh(geometry, material, COUNT);
  mesh.userData.buffer = buffer;
  mesh.frustumCulled = false;
  mesh.castShadow = !simple;
  mesh.receiveShadow = true;
  mesh.layers.enable(1); // also seen in wet-road reflections
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);
  return mesh;
}

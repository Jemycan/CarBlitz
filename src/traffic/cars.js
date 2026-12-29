/**
 * Everyday cars: they keep their lane, queue, obey lights and give way, signal and turn at junctions,
 * slow for bends and people, go round whatever blocks the lane, and become loose bodies when
 * something hits them hard enough. What drivers notice is worked out in road-sense.js.
 */
import * as THREE from 'three';
import { bendSpeed, cutsAcross, isPast, personOnTurn, placeOf, wayPast } from './road-sense.js';
import { signalState } from './signals.js';
import { cityStreets, isCityStreet, laneOffset, nearestNode, nextNode, nodes, pointAt } from './streets.js';
import { TRAFFIC_CARS } from '../config/cars.js';
import { clamp, damp, lerp } from '../core/math.js';
import { uniforms } from '../render/uniforms.js';
import { makeTrafficKit } from '../vehicles/traffic-kit.js';
import { KERB_HEIGHT } from '../world/constants.js';
import { terrainHeight } from '../world/heightfield.js';
import { obstaclesAt } from '../world/obstacles.js';
import { pavementNear } from '../world/pavement.js';
import { environment } from '../world/puddles.js';
import { nearRoad, roadById, roads } from '../world/road-network.js';

const COUNT = { city: 78, parked: 34, country: 30 };
const DRAWN = 420; // metres
const FOG_CAUTION = 0.3; // share of their speed drivers give up in thick fog
const SEEN = { side: 0.3, near: 14 }; // cosine of the widest angle in view with some to spare; metres
const PAVEMENT_Y = 21.02 + KERB_HEIGHT;
const [SEDAN, TAXI, HATCH, SUV, VAN, BUS] = [0, 1, 2, 3, 4, 5];
const COMFORT = { accelerate: 2.4, brake: 3.4, hardest: 8.5, gap: 2.2 };
const TURN_SPEED = 6;
const DODGE = { warning: 2.2, closing: 9, reach: 1.5 }; // seconds, m/s, metres
const DRIVE_OFF = { after: 3, dent: 0.46, blend: 14 }; // seconds, worst dent, metres to get back in lane
const PASSING = {
  after: 1.3, // seconds stuck before looking for a way round
  gap: 3.4, // extra metres left behind something stopped, to swing out from
  speed: 5, // past something stopped, m/s
  slope: 0.6, // metres across for each metre along
  fastest: 2.2, // metres across a second
};
const SIGNAL_FROM = 42; // metres before a junction
const GIVE_WAY = { patience: 2, longest: 6 }; // seconds: for people waiting where there are no lights
const HORN = { reach: 28, lasts: 3, aside: 0.8 }; // metres, seconds, metres
const LEFT = 1;
const RIGHT = 2;
const BOTH = 3;
const random = Math.random;
const colour = hex => new THREE.Color(hex);
const PAINTS = [
  '#c9ccd0',
  '#111317',
  '#7b8288',
  '#e9e9e6',
  '#1d3a66',
  '#7a1620',
  '#38424a',
  '#b3a88f',
  '#24463a',
  '#8f1d14',
].map(colour);
const TAXI_YELLOW = colour('#f0a400');
const BUS_RED = colour('#b32020');

/** Fields kept in a rewind snapshot, besides position and the turn being made. */
const IGNITES = { once: 24, again: 11 }; // m/s of impact that sets a car on fire: sound, or already crushed
const BURNS_FOR = 25; // seconds a burnt-out wreck keeps its flames
const CHARRED = new THREE.Color(-1, -1, -1); // told apart in vehicles/materials.js

const SAVED = [
  'on',
  'yaw',
  'pitch',
  'model',
  'paint',
  'spec',
  'L',
  'R',
  's',
  'dir',
  'offset',
  'sp',
  'spin',
  'br',
  'st',
  'vx',
  'vz',
  'w',
  'looseFor',
  'cruise',
  'exit',
  'dent',
  'fuse',
  'burnt',
  'dentAngle',
  'roll',
  'rollRate',
  'vy',
  'dodge',
  'lean',
  'acc',
  'signal',
  'rejoin',
];

const spot = {};

export class TrafficCars {
  /** `events` receives hit, dent, smash, smoke and horn callbacks. */
  constructor(scene, events) {
    this.events = events;
    this.kit = makeTrafficKit(scene, COUNT.city + COUNT.parked + COUNT.country);
    this.list = [];
    this.hornQuiet = 0;
    this.view = { eye: new THREE.Vector3(0, 1e6, 0), look: new THREE.Vector3(0, 0, 1) };
    this.countryRoads = roads.filter(R => R.kind === 'road');
    for (const [kind, count] of Object.entries(COUNT)) {
      for (let i = 0; i < count; i++) this.list.push(this.makeCar(kind));
    }
  }

  // Short names p, yaw, pitch, sp, br, L, st and spec are shared with the lighting and sound code.
  makeCar(kind) {
    return {
      kind, // 'city', 'parked' or 'country'; one that leaves the city becomes the other
      home: kind,
      on: false,
      st: 'lane', // 'lane' driving | 'park' | 'loose' knocked about
      p: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      roll: 0,
      rollRate: 0,
      sp: 0, // speed along the lane
      vx: 0, // velocity when loose
      vy: 0,
      vz: 0,
      w: 0, // yaw rate when loose
      spin: 0, // wheel angle
      br: 0, // brake lights
      dent: 0,
      dentAngle: 0,
      looseFor: 0,
      impatience: 0,
      jam: 0,
      waitToSpawn: 0,
      dodge: 0, // metres right of its usual place in the lane; below 0 is left
      lean: 0, // angle it steers across the lane
      acc: 0, // m/s2
      signal: 0, // indicators: LEFT, RIGHT or BOTH
      pass: null, // what it is going round, and where: { what, lane }
      entering: null, // the junction it has committed to crossing
      stuck: 0,
      asked: 0, // seconds left of making room for the player's horn
      courtesy: 0, // seconds spent letting people cross
      rejoin: null, // where it was knocked to, while it drives back into its lane
      paint: PAINTS[0],
      fuse: 0, // seconds until it blows up, once it is on fire
      burnt: false,
    };
  }

  // ---- spawning

  dress(c) {
    const q = random();
    c.kind = c.home;
    if (c.kind === 'parked') c.model = [SEDAN, HATCH, SUV, SEDAN, VAN][(random() * 5) | 0];
    else if (q < 0.3) c.model = SEDAN;
    else if (q < 0.5) c.model = c.kind === 'city' ? TAXI : SEDAN;
    else if (q < 0.68) c.model = HATCH;
    else if (q < 0.86) c.model = SUV;
    else if (q < 0.95) c.model = VAN;
    else c.model = c.kind === 'city' ? BUS : VAN;
    c.spec = TRAFFIC_CARS[c.model];
    c.L = c.spec.L;
    c.paint =
      c.model === TAXI ? TAXI_YELLOW : c.model === BUS ? BUS_RED : PAINTS[(random() * PAINTS.length) | 0];
    c.temper = (0.85 + random() * 0.3) * (c.model === BUS ? 0.8 : 1);
    c.st = c.kind === 'parked' ? 'park' : 'lane';
    c.w = c.vx = c.vy = c.vz = c.roll = c.rollRate = 0;
    c.fuse = 0;
    c.burnt = false;
    c.dent = c.dentAngle = c.looseFor = c.impatience = c.jam = 0;
    c.turn = c.rejoin = c.pass = c.entering = null;
    c.dodge = c.lean = c.acc = c.signal = c.stuck = c.asked = c.courtesy = 0;
  }

  /** Finds a free place for a car near the player but out of sight; gives up until later if none. */
  spawn(c, player, first) {
    this.dress(c);
    for (let tries = 0; tries < 26; tries++) {
      const pool = c.kind === 'country' ? this.countryRoads : cityStreets;
      c.R = c.kind === 'parked' ? roadById.city : pool[(random() * pool.length) | 0];
      c.s = random() * c.R.len;
      c.dir = random() < 0.5 ? 1 : -1;
      c.offset = c.kind === 'parked' ? c.R.hw - 1.15 : laneOffset(c.R);
      this.follow(c);
      if (!this.suits(c, player, first, tries)) continue;
      c.on = true;
      this.setCruise(c);
      c.sp = c.kind === 'parked' ? 0 : c.cruise * 0.8;
      this.chooseExit(c);
      return;
    }
    c.on = false;
    c.p.set(0, -500, 0);
    c.waitToSpawn = 1 + random() * 2;
  }

  /** Could the player see it now? Nothing may appear, or be taken away, where this is true. */
  isInView({ p }) {
    const { eye, look } = this.view;
    const dx = p.x - eye.x;
    const dz = p.z - eye.z;
    const d = Math.hypot(dx, dz);
    if (d > DRAWN) return false;
    return d < SEEN.near || dx * look.x + dz * look.z > d * SEEN.side * Math.hypot(look.x, look.z);
  }

  /** Puts a car somewhere else, unless the player could see it go. Returns whether it went. */
  retire(c, player) {
    if (this.isInView(c)) return false;
    this.spawn(c, player);
    return true;
  }

  suits(c, player, first, tries) {
    const d = c.p.distanceTo(player);
    if (!first && this.isInView(c)) return false;
    if (c.kind === 'country') {
      if (isCityStreet(c.R, c.s) || Math.hypot(c.p.x, c.p.z) < 380) return false;
      if (d > 700 || d < (first ? 60 : 120)) return false;
    } else {
      if (d < (first ? 16 : 60)) return false;
      const playerInCity = Math.abs(player.x) < 300 && Math.abs(player.z) < 260;
      if (c.kind === 'city' && (!isCityStreet(c.R, c.s) || (tries < 18 && playerInCity && d > 260)))
        return false;
    }
    if (c.kind === 'parked') {
      if (nearestNode(c.p.x, c.p.z, 20)) return false;
    } else {
      const next = nextNode(c.R, c.s, c.dir);
      if (next && next.distance < 24) return false;
    }
    const stoppingRoom = c.kind === 'country' ? 30 : 10; // behind or ahead of cars in the same lane
    return !this.list.some(q => {
      if (q === c || !q.on) return false;
      const sameLane = q.R === c.R && q.dir === c.dir && q.st === 'lane' && c.kind !== 'parked';
      return q.p.distanceToSquared(c.p) < (q.L + c.L + (sameLane ? stoppingRoom : 3)) ** 2;
    });
  }

  setCruise(c) {
    const limit = c.kind === 'country' ? (c.R.hw > 8 ? 26 : 18) : 10.5;
    c.cruise = limit * c.temper * (1 - 0.2 * environment.wet);
  }

  /** Places a car from its road, distance and direction. */
  follow(c) {
    pointAt(c.R, c.s, -c.dir * (c.offset + c.dodge), spot);
    c.p.set(spot.x, spot.y + 0.04, spot.z);
    c.yaw = Math.atan2(spot.tx * c.dir, spot.tz * c.dir) - c.lean;
    c.pitch = Math.atan(spot.slope * c.dir);
    if (!c.rejoin) return;
    const { x, z, yaw, from } = c.rejoin;
    const t = clamp((Math.abs(c.s - from) % c.R.len) / DRIVE_OFF.blend);
    const left = 1 - t * t * (3 - 2 * t);
    c.p.x += x * left;
    c.p.z += z * left;
    c.yaw += yaw * left;
    if (t >= 1) c.rejoin = null;
  }

  /** After a knock that did little harm the driver collects themself and carries on. */
  driveOff(c) {
    const upright = Math.cos(c.roll) > 0.95 && Math.abs(c.rollRate) < 0.3;
    if (c.looseFor < DRIVE_OFF.after || c.dent > DRIVE_OFF.dent || !upright) return false;
    if (Math.hypot(c.vx, c.vz) > 0.4 || c.kind === 'parked') return false;
    const near = nearRoad(c.p.x, c.p.z, 14);
    if (
      !near ||
      (c.kind === 'city' ? !isCityStreet(near.road, near.i * near.road.step) : near.road.kind !== 'road')
    )
      return false;
    const R = near.road;
    const s = (near.i + near.t) * R.step;
    const dir = Math.sin(c.yaw) * R.tx[near.i] + Math.cos(c.yaw) * R.tz[near.i] > 0 ? 1 : -1;
    const next = nextNode(R, s, dir);
    if (next && next.distance < 22) return false;
    const offset = laneOffset(R);
    pointAt(R, s, -dir * offset, spot);
    const [x, z] = [c.p.x - spot.x, c.p.z - spot.z];
    const turn = c.yaw - Math.atan2(spot.tx * dir, spot.tz * dir);
    const yaw = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(yaw) > 1.1 || Math.hypot(x, z) > 9) return false;
    const blocked = this.list.some(
      q => q !== c && q.on && Math.hypot(q.p.x - spot.x, q.p.z - spot.z) < q.L + c.L + 1,
    );
    if (blocked) return false;
    Object.assign(c, { R, s, dir, offset, st: 'lane', sp: 0, roll: 0, rollRate: 0, w: 0, dodge: 0 });
    Object.assign(c, {
      turn: null,
      pass: null,
      entering: null,
      lean: 0,
      acc: 0,
      rejoin: { x, z, yaw, from: s },
    });
    this.setCruise(c);
    this.chooseExit(c);
    return true;
  }

  // ---- junctions

  /** Picks a way out of the next junction: straight on more often than not. */
  chooseExit(c) {
    const next = nextNode(c.R, c.s, c.dir);
    c.exit = null;
    if (!next || c.kind === 'parked') return;
    const options = [];
    for (const [R, s] of next.node.on) {
      if (c.kind === 'country' && R.kind !== 'road') continue;
      for (const dir of [1, -1]) {
        if (R === c.R && dir !== c.dir) continue;
        const beyond = s + dir * (next.node.city ? 26 : 60);
        if (!R.closed && (beyond < 0 || beyond > R.len)) continue;
        const leaving = c.kind === 'city' && !isCityStreet(R, beyond);
        if (leaving && R.kind !== 'road') continue;
        const weight = leaving ? 0.4 : R === c.R ? 2.2 : 1;
        options.push({ R, s, dir, turning: R !== c.R, weight });
      }
    }
    let pick = random() * options.reduce((sum, q) => sum + q.weight, 0);
    c.exit = options.find(q => (pick -= q.weight) <= 0) || options[0] || null;
  }

  /** Decides whether a car may enter the junction ahead. */
  mayEnter(c, node, stopDistance, time, vehicles) {
    if (c.entering === node) return true;
    if (node.signals) {
      const axis = Math.abs(Math.sin(c.yaw)) > Math.abs(Math.cos(c.yaw)) ? 1 : 0;
      const light = signalState(axis, time);
      if (light === 0 || (light === 1 && stopDistance >= 5)) return false;
    }
    const turns = q => (q.turn ? q.turn.curved : q.exit?.turning);
    if (node.busy.some(q => q !== c && (turns(c) || turns(q) || q.R !== c.R))) return false;
    if (!node.city && this.mustGiveWay(c, node, vehicles)) return false;
    return stopDistance >= 6 || this.exitIsClear(c);
  }

  /** Outside the city: side roads wait for anything arriving on the main road. */
  mustGiveWay(c, node, vehicles) {
    const main = node.on[0][0];
    if (c.R === main && !c.exit.turning) return false;
    const arriving = (x, z, vx, vz) => {
      const dx = node.x - x;
      const dz = node.z - z;
      const d = Math.hypot(dx, dz);
      const closing = (dx * vx + dz * vz) / (d || 1);
      return d < 110 && closing > 3 && d / closing < 4.5;
    };
    for (const q of this.list) {
      if (q === c || !q.on || q.R !== main || q.st !== 'lane' || (c.R === main && q.dir === c.dir)) continue;
      if (arriving(q.p.x, q.p.z, Math.sin(q.yaw) * q.sp, Math.cos(q.yaw) * q.sp)) return true;
    }
    return vehicles.some(v => arriving(v.p.x, v.p.z, v.v.x, v.v.z));
  }

  exitIsClear(c) {
    const { R, s, dir } = c.exit;
    return !this.list.some(q => {
      if (q === c || !q.on || q.st !== 'lane' || q.sp >= 4) return false;
      if (q.turn) return q.turn.R === R && q.turn.dir === dir;
      if (q.R !== R || q.dir !== dir) return false;
      let past = (q.s - s) * dir;
      if (R.closed) past = ((past % R.len) + R.len) % R.len;
      return past > 0 && past < c.L * 2 + q.L + 9;
    });
  }

  /** Starts a smooth curve from the car's lane into the lane it leaves by. */
  startTurn(c, node, clearance) {
    const { R, s, dir, turning } = c.exit;
    const landing = s + dir * clearance;
    const offset = laneOffset(R);
    const end = pointAt(R, landing, -dir * offset, {});
    const reach = Math.hypot(end.x - c.p.x, end.z - c.p.z);
    const pull = reach * (turning ? 0.39 : 0.33);
    c.turn = {
      node,
      curved: turning,
      progress: 0,
      length: reach * (turning ? 1.1 : 1),
      from: [c.p.x, c.p.y, c.p.z],
      out: [c.p.x + Math.sin(c.yaw) * pull, c.p.z + Math.cos(c.yaw) * pull],
      in: [end.x - end.tx * dir * pull, end.z - end.tz * dir * pull],
      to: [end.x, end.y + 0.04, end.z],
      R,
      s: landing,
      dir,
      offset,
    };
    c.entering = null;
    if (!node.busy.includes(c)) node.busy.push(c);
  }

  moveAlongTurn(c, dt) {
    const T = c.turn;
    T.progress = Math.min(1, T.progress + (c.sp * dt) / T.length);
    const u = T.progress;
    const at = pointOnTurn(T, u);
    c.p.set(at.x, lerp(T.from[1], T.to[1], u), at.z);
    if (at.dx || at.dz) c.yaw = Math.atan2(at.dx, at.dz);
    if (u < 1) return;
    c.R = T.R;
    c.s = T.s;
    c.dir = T.dir;
    c.offset = T.offset;
    c.turn = null;
    c.dodge = c.lean = c.signal = 0;
    this.setCruise(c);
    this.chooseExit(c);
    this.follow(c);
  }

  // ---- driving

  /** Gap to, and speed of, whatever is in the way ahead. */
  lookAhead(c, { vehicles, inRoad, waiting }) {
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    const width = c.turn ? 2.2 : 1.7;
    const front = { gap: 60, speed: c.cruise, what: null };
    const stopWithin = gap => {
      if (gap >= front.gap) return;
      front.gap = gap;
      front.speed = 0;
      front.what = null;
    };
    const consider = (x, z, halfLength, speed, what) => {
      const dx = x - c.p.x;
      const dz = z - c.p.z;
      notice(dx * fx + dz * fz, dx * fz - dz * fx, halfLength, speed, what);
    };
    const notice = (ahead, beside, halfLength, speed, what) => {
      if (ahead < 0 || ahead > 60 || Math.abs(beside) > width) return;
      const gap = ahead - halfLength - c.L;
      if (gap >= front.gap) return;
      front.gap = gap;
      front.speed = speed;
      front.what = what;
    };
    for (const q of this.list) {
      if (q === c || !q.on || Math.abs(q.p.x - c.p.x) > 60 || Math.abs(q.p.z - c.p.z) > 60) continue;
      const alignment = Math.sin(q.yaw) * fx + Math.cos(q.yaw) * fz;
      if (q.st === 'loose') {
        if (q !== c.pass?.what) consider(q.p.x, q.p.z, q.L, 0, q);
        continue;
      }
      let relevant;
      if (c.turn) {
        const T = q.turn || q;
        relevant = T.R === c.turn.R && T.dir === c.turn.dir && (!q.turn || alignment > 0.3);
      } else {
        relevant = (alignment > -0.4 || q.R === c.R) && (!q.turn || q.turn.R === c.R || c.toNode < 22);
        if (c.pass || q.pass) relevant = true; // out of lane, so oncoming traffic matters too
      }
      if (!relevant) continue;
      if (!c.turn && !q.turn && q.R === c.R) {
        // on the same road, measured along it, to see round bends
        const { ahead, right } = placeOf(c, q, fx, fz);
        notice(ahead, right - c.offset - c.dodge, q.L, q.sp * Math.max(0, alignment), q);
      } else consider(q.p.x, q.p.z, q.L, q.sp * Math.max(0, alignment), q);
    }
    for (const v of vehicles) {
      if (v === c.pass?.what) continue;
      consider(v.p.x, v.p.z, v.c.L, Math.max(0, v.v.x * fx + v.v.z * fz), v);
      stopWithin(cutsAcross(c, v, fx, fz) - c.L);
    }
    for (const p of inRoad) {
      const ahead = (p.x - c.p.x) * fx + (p.z - c.p.z) * fz;
      if (ahead < 0 || ahead > 45) continue;
      const seconds = Math.min(2, ahead / Math.max(c.sp, 3));
      consider(p.x, p.z, 0.6, 0, p);
      consider(p.x + p.vx * seconds, p.z + p.vz * seconds, 0.6, 0, p); // where they will be by then
    }
    if (c.turn?.curved) stopWithin(personOnTurn(c, inRoad, pointOnTurn));
    if (!c.turn && c.courtesy < GIVE_WAY.longest) {
      for (const p of waiting) {
        const [dx, dz] = [p.x - c.p.x, p.z - c.p.z];
        const gap = dx * fx + dz * fz - c.L - 1.8;
        const theyCross = Math.abs(Math.sin(p.yaw) * fx + Math.cos(p.yaw) * fz) < 0.5;
        if (!theyCross || gap < 0 || gap > 22 || Math.abs(dx * fz - dz * fx) > c.R.hw * 1.5 + 2) continue;
        if (gap > (c.sp * c.sp) / 5) stopWithin(gap);
      }
    }
    return front;
  }

  /** Is somebody coming straight at it? Sounds the horn if so. */
  seesOncoming(c, vehicles) {
    if (c.turn) return false;
    const [fx, fz] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    return vehicles.some(v => {
      const [dx, dz] = [v.p.x - c.p.x, v.p.z - c.p.z];
      const ahead = dx * fx + dz * fz;
      if (ahead < 2 || ahead > 70) return false;
      const closing = c.sp - (v.v.x * fx + v.v.z * fz);
      const seconds = ahead / Math.max(closing, 0.1);
      if (closing < DODGE.closing + c.sp || seconds > DODGE.warning) return false;
      // where it will be when they meet, positive to this driver's left
      const side = dx * fz - dz * fx + (v.v.x * fz - v.v.z * fx) * seconds;
      if (side < -1.6 || side > 3) return false;
      if (this.hornQuiet <= 0) {
        this.hornQuiet = 1.4;
        this.events.horn?.(c);
      }
      return true;
    });
  }

  /** Goes round something stopped in the lane, or past something slow where there is a second lane. */
  considerPassing(c, front, world, dt) {
    if (c.pass) {
      if (c.turn || c.pass.what.on === false || isPast(c, c.pass.what)) c.pass = null;
      return;
    }
    const { what } = front;
    const speed = what?.v ? what.speed : what?.sp;
    const stopped = what && (what.st === 'loose' || (what.v && speed < 0.6));
    const slow = c.R.hw > 8 && what?.st === 'lane' && speed < c.cruise * 0.85 && front.gap < 12 + c.sp * 1.5;
    if (c.turn || c.rejoin || !(stopped ? front.gap < 12 && c.sp < 4 : slow)) {
      c.stuck = 0;
      return;
    }
    c.stuck += dt;
    if (c.stuck < PASSING.after || front.gap < 2) return;
    c.stuck = PASSING.after - 0.4; // look again in a moment
    const lane = wayPast(c, what, [...this.list, ...world.vehicles, ...world.inRoad], c.toNode);
    if (lane !== null) c.pass = { what, lane, stopped };
  }

  /** Moves across the road: aside for somebody, round something, or back to its own place. */
  moveAcross(c, oncoming, dt) {
    let target = c.asked > 0 && c.R.hw < 6 ? HORN.aside : 0;
    if (c.pass) target = c.pass.lane - c.offset;
    if (oncoming) target = Math.max(target, DODGE.reach);
    const fastest = oncoming ? 3.4 : Math.min(PASSING.fastest, c.sp * PASSING.slope);
    const easing = clamp(Math.abs(target - c.dodge) * 2.2, 0.15, 1);
    const step = clamp(target - c.dodge, -fastest * easing * dt, fastest * easing * dt);
    c.dodge += step;
    c.lean = damp(c.lean, c.sp > 0.5 ? Math.atan(step / (c.sp * dt)) : 0, 6, dt);
  }

  /** The player sounded the horn: whoever is right ahead makes room. */
  hearHorn(v) {
    for (const c of this.list) {
      if (!c.on || c.st !== 'lane') continue;
      const [dx, dz] = [c.p.x - v.p.x, c.p.z - v.p.z];
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      if (ahead < 0 || ahead > HORN.reach || Math.abs(dx * v.left.x + dz * v.left.z) > 3) continue;
      if (Math.sin(c.yaw) * v.fwd.x + Math.cos(c.yaw) * v.fwd.z > 0.7) c.asked = HORN.lasts;
    }
  }

  /** Which indicator to show. */
  signalFor(c) {
    if (c.pass) return c.pass.lane < c.offset ? LEFT : RIGHT;
    const { exit } = c;
    if (c.turn ? !c.turn.curved : !exit?.turning || c.toNode > SIGNAL_FROM) return 0;
    if (c.turn) return c.signal;
    pointAt(exit.R, exit.s, 0, spot);
    const left = (Math.cos(c.yaw) * spot.tx - Math.sin(c.yaw) * spot.tz) * exit.dir;
    return left > 0 ? LEFT : RIGHT;
  }

  losePatience(c, dt) {
    c.impatience += dt;
    if (c.impatience < 2.6 || this.hornQuiet > 0) return;
    c.impatience = -4 - random() * 6;
    this.hornQuiet = 1.2;
    this.events.horn?.(c);
  }

  drive(c, dt, time, world) {
    const { player, vehicles } = world;
    const next = c.turn ? null : nextNode(c.R, c.s, c.dir);
    c.toNode = next ? next.distance : Infinity;
    const front = this.lookAhead(c, world);
    this.considerPassing(c, front, world, dt);
    if (front.what === player && front.gap < 5 && front.speed < 2 && !c.pass) this.losePatience(c, dt);
    const stopped = front.what && front.speed < 0.6 && (front.what.v || front.what.st === 'loose');
    if (stopped) front.gap -= PASSING.gap;

    let want = c.turn?.curved ? TURN_SPEED : c.cruise;
    want *= 1 - FOG_CAUTION * uniforms.uMist.value;
    if (!c.turn) want = Math.min(want, bendSpeed(c.R, c.s, c.dir));
    const oncoming = this.seesOncoming(c, vehicles);
    if (oncoming) want = Math.min(want, 2.5);
    if (c.rejoin || c.pass?.stopped) want = Math.min(want, PASSING.speed);
    if (c.asked > 0) {
      c.asked -= dt;
      want *= 1.15;
    }
    if (next && c.toNode < 90) {
      if (!c.exit) this.chooseExit(c);
      if (c.exit) want = this.approach(c, next.node, want, front, time, vehicles);
      else if (c.toNode < 12) {
        if (this.retire(c, player.p)) return;
        want = 0;
      }
    }
    if (!c.turn) this.crossCityLimits(c);
    if (!c.turn && this.atRoadEnd(c)) {
      if (this.retire(c, player.p)) return;
      want = 0;
    }
    c.signal = this.signalFor(c);

    this.accelerate(c, want, front, dt);
    c.jam = c.sp < 0.3 ? c.jam + dt : 0;
    c.courtesy = c.sp < 0.5 && c.toNode < 40 ? c.courtesy + dt : Math.max(0, c.courtesy - dt * 0.5);
    if (c.jam > 34 && this.retire(c, player.p)) return;

    if (c.turn) return this.moveAlongTurn(c, dt);
    this.moveAcross(c, oncoming, dt);
    c.s += c.sp * c.dir * dt;
    if (c.R.closed) c.s = (c.s + c.R.len) % c.R.len;
    this.follow(c);
  }

  /** Intelligent Driver Model: closes the gap smoothly, never touching. The foot moves smoothly too. */
  accelerate(c, want, front, dt) {
    const closing = c.sp - front.speed;
    const { accelerate, brake, hardest, gap } = COMFORT;
    const headway = 1.1 + 0.6 * environment.wet;
    const safe = gap + Math.max(0, c.sp * headway + (c.sp * closing) / (2 * Math.sqrt(accelerate * brake)));
    const crowding = front.gap < 58 ? (safe / Math.max(front.gap, 0.4)) ** 2 : 0;
    const a = clamp(accelerate * (1 - (c.sp / Math.max(want, 0.5)) ** 4 - crowding), -hardest, accelerate);
    c.acc = damp(c.acc, a, a < c.acc ? 14 : 5, dt);
    c.sp = Math.max(0, c.sp + c.acc * dt);
    if (c.sp === 0) c.acc = Math.max(0, c.acc);
    c.br = c.acc < -0.7 || c.sp < 0.25 ? 1 : 0;
    c.spin += (c.sp / c.spec.rw) * dt;
    if (c.sp > 1) c.impatience = Math.max(0, c.impatience - dt);
  }

  /** Slows for a junction, then stops at the line or sets off across it. Returns the speed wanted. */
  approach(c, node, want, front, time, vehicles) {
    const crossing = node.on.reduce((hw, [R]) => (R === c.R ? hw : Math.max(hw, R.hw)), 0);
    const apron = node.city ? 0 : 5; // country junctions have wide rounded corners
    const stopDistance = c.toNode - crossing - apron - 5.4 - c.L;
    const go = this.mayEnter(c, node, stopDistance, time, vehicles);
    // past the point of stopping comfortably the junction is taken, and others wait for it
    const tooLateToStop = stopDistance < 1 + (c.sp * c.sp) / 7;
    if (go && tooLateToStop && front.gap > stopDistance && c.entering !== node) {
      c.entering = node;
      node.busy.push(c);
    } else if (c.entering && c.sp < 0.3 && stopDistance > -1 && front.gap < 3) c.entering = null;
    if (c.exit.turning && c.toNode < 60) {
      const fastEnough = Math.sqrt(TURN_SPEED ** 2 + 2 * 2 * Math.max(0, c.toNode - crossing - apron - 2));
      want = Math.min(want, fastEnough);
    }
    if (!go && stopDistance > -2.5) {
      if (stopDistance < front.gap) {
        front.gap = Math.max(stopDistance, 0);
        front.speed = 0;
        front.what = null;
      }
    } else if (go && c.toNode - crossing - apron < 1.5) this.startTurn(c, node, c.R.hw + apron + 1.2);
    return want;
  }

  /** Drivers go on out of the city and into it, at the speed of the road they are on. */
  crossCityLimits(c) {
    if (c.R.kind !== 'road') return;
    const kind = isCityStreet(c.R, c.s) ? 'city' : 'country';
    if (kind === c.kind) return;
    c.kind = kind;
    this.setCruise(c);
  }

  /** The end of a road that leads nowhere is not far ahead. */
  atRoadEnd(c) {
    if (c.R.closed) return false;
    return (c.dir > 0 ? c.R.len - c.s : c.s) < 14;
  }

  // ---- knocked about

  /** Slides, drops, rolls and settles a car that has been hit. */
  tumble(c, dt, player) {
    c.looseFor += dt;
    if (this.driveOff(c)) return;
    this.scrub(c, dt);
    c.p.x += c.vx * dt;
    c.p.z += c.vz * dt;
    c.yaw += c.w * dt;
    c.vy -= 10.5 * dt;
    c.p.y += c.vy * dt;

    const upsideDown = Math.max(0, -Math.cos(c.roll)) * (c.L > 4 ? 2.6 : 1.25);
    const floor = floorUnder(c.p.x, c.p.z) + Math.abs(Math.sin(c.roll)) * 0.75 + upsideDown;
    if (c.p.y <= floor) {
      c.p.y = c.p.y < floor - 0.3 ? floor : lerp(c.p.y, floor, 1 - Math.exp(-dt * 16));
      if (c.vy < -2.5) {
        c.vy *= -0.22;
        c.rollRate *= 0.8;
      } else c.vy = 0;
      if (Math.abs(c.rollRate) < 2.2) {
        const rest = Math.round(c.roll / Math.PI) * Math.PI; // wheels or roof
        c.rollRate = (c.rollRate + (rest - c.roll) * 26 * dt) * Math.exp(-dt * 5);
      } else c.rollRate *= Math.exp(-dt * 1.4);
    }
    c.roll += c.rollRate * dt;

    const away = c.p.distanceTo(player.p);
    if (c.dent > 0.3 && random() < dt * 9 && away < 90) this.events.smoke?.(c);
    this.burn(c, dt, away);
    this.hitScenery(c);
    c.sp = 0;
    c.br = 1;
    if (c.looseFor > 9 && away > 90) this.retire(c, player.p);
  }

  burn(c, dt, away) {
    if (c.fuse <= 0 && !c.burnt) return;
    if (away < 140 && c.looseFor < BURNS_FOR) this.events.burn?.(c, dt);
    if (c.burnt || (c.fuse -= dt) > 0) return;
    c.burnt = true;
    c.paint = CHARRED;
    c.dent = 0.55;
    c.looseFor = 0;
    c.vy = 5.4;
    c.rollRate += (random() - 0.5) * 7;
    c.w += (random() - 0.5) * 3;
    this.events.explode?.(c);
  }

  /** An explosion nearby: throws cars outwards, and sets fire to the closest. */
  blast(at, reach, source) {
    for (const c of this.list) {
      if (c === source || !c.on) continue;
      const [dx, dz] = [c.p.x - at.x, c.p.z - at.z];
      const gap = Math.hypot(dx, dz) || 1;
      if (gap > reach) continue;
      const [nx, nz] = [dx / gap, dz / gap];
      const force = (1 - gap / reach) * 16 * Math.min(1, 1500 / c.spec.mass);
      if (c.st !== 'loose') this.breakLoose(c, Math.sin(c.yaw) * c.sp, Math.cos(c.yaw) * c.sp);
      c.vx += nx * force;
      c.vz += nz * force;
      c.vy = Math.max(c.vy, force * 0.3);
      c.w += (random() - 0.5) * force * 0.3;
      this.bump(c, nx, nz, force + 3);
      if (gap < reach * 0.55 && !c.fuse) c.fuse = 0.7 + random() * 2;
    }
  }

  /** From here on it is a sliding wreck, not a driver following a lane. */
  breakLoose(c, vx, vz) {
    c.st = 'loose';
    c.looseFor = 0;
    c.vx = vx;
    c.vz = vz;
    c.turn = c.rejoin = c.pass = c.entering = null;
    c.dodge = c.lean = c.acc = 0;
  }

  /** Friction: tyres roll on but grip sideways, a roof scrapes along, and a wet road lets everything slide. */
  scrub(c, dt) {
    const grip = 1 - 0.35 * environment.wet;
    const [fx, fz] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    const onWheels = Math.cos(c.roll) > 0.6;
    const airborne = c.vy > 0.5;
    const slow = (v, rate) => Math.sign(v) * Math.max(0, Math.abs(v) - rate * grip * dt);
    const forward = slow(c.vx * fx + c.vz * fz, airborne ? 0 : onWheels ? 3.6 : 5);
    const sideways = slow(c.vx * fz - c.vz * fx, airborne ? 0 : onWheels ? 7.5 : 5);
    c.vx = fx * forward + fz * sideways;
    c.vz = fz * forward - fx * sideways;
    c.w *= Math.exp(-dt * (airborne ? 0.2 : 1.7 * grip));
    if (onWheels) c.spin += (forward / c.spec.rw) * dt;
  }

  hitScenery(c) {
    const reach = Math.max(0, c.L - c.spec.hw);
    for (const end of [reach, -reach]) {
      const x = c.p.x + Math.sin(c.yaw) * end;
      const z = c.p.z + Math.cos(c.yaw) * end;
      for (const o of obstaclesAt(x, z) || []) this.hitObstacle(c, o, { x, z }, end);
    }
  }

  hitObstacle(c, o, point, end) {
    const contact =
      !o.dead && (o.t === 2 ? boxContact(o, point, c.spec.hw) : o.t === 0 && poleContact(o, point));
    if (!contact) return;
    const { nx, nz, depth } = contact;
    const into = c.vx * nx + c.vz * nz;
    if (o.t === 0 && o.city && into < -4) {
      o.dead = 1;
      this.events.smash?.(o, c);
      return;
    }
    c.p.x += nx * depth;
    c.p.z += nz * depth;
    if (into >= 0) return;
    c.vx -= 1.1 * into * nx;
    c.vz -= 1.1 * into * nz;
    const turn = (Math.cos(c.yaw) * nx - Math.sin(c.yaw) * nz) * end;
    c.w += clamp((-into * turn) / (c.L * c.L), -2.5, 2.5);
    if (o.t === 2 && into < -3) {
      this.bump(c, -nx, -nz, -into);
      this.events.hit?.({ force: -into * 0.5, x: c.p.x, y: c.p.y + 0.6, z: c.p.z, distant: true });
    }
  }

  /** Dents the bodywork where it was hit. */
  bump(c, nx, nz, force) {
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    const depth = Math.min(0.5, (force - 1.5) * 0.03);
    if (depth > c.dent) c.dentAngle = Math.atan2(nx * fz - nz * fx, nx * fx + nz * fz);
    c.dent = Math.min(0.55, Math.max(c.dent, depth) + depth * 0.25);
  }

  /** Contact between one traffic car and one fully simulated car, each covered by a row of discs. */
  collide(c, v, isPlayer) {
    const dx = v.p.x - c.p.x;
    const dz = v.p.z - c.p.z;
    const reach = c.L + v.c.L;
    if (dx * dx + dz * dz > reach * reach || Math.abs(v.p.y - c.p.y) > 2.4) return;
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    const radius = c.spec.hw + v.c.hw - 0.1;
    for (const a of c.L > 4 ? [-0.8, -0.4, 0, 0.4, 0.8] : [-0.58, 0, 0.58]) {
      for (const b of [-0.58, 0, 0.58]) {
        const ax = c.p.x + fx * a * c.L;
        const az = c.p.z + fz * a * c.L;
        const bx = v.p.x + v.fwd.x * b * v.c.L;
        const bz = v.p.z + v.fwd.z * b * v.c.L;
        const d = Math.hypot(bx - ax, bz - az);
        if (d >= radius || d < 1e-3) continue;
        const nx = (bx - ax) / d;
        const nz = (bz - az) / d;
        const share = c.spec.mass / (v.m + c.spec.mass);
        const overlap = radius - d;
        v.p.x += nx * overlap * share;
        v.p.z += nz * overlap * share;
        c.p.x -= nx * overlap * (1 - share);
        c.p.z -= nz * overlap * (1 - share);
        this.bounce(c, v, isPlayer, { nx, nz, ax, az, bx, bz });
      }
    }
  }

  bounce(c, v, isPlayer, { nx, nz, ax, az, bx, bz }) {
    const loose = c.st === 'loose';
    const cvx = loose ? c.vx : Math.sin(c.yaw) * c.sp;
    const cvz = loose ? c.vz : Math.cos(c.yaw) * c.sp;
    const force = -((v.v.x - cvx) * nx + (v.v.z - cvz) * nz);
    if (force <= 0) return;
    v.absorb(force);
    const { mass } = c.spec;
    const impulse = (1.1 * force) / (1 / v.m + 1 / mass);
    v.v.x += (nx * impulse) / v.m;
    v.v.z += (nz * impulse) / v.m;
    v.w.y += clamp((((bz - v.p.z) * nx - (bx - v.p.x) * nz) * impulse) / (v.m * 2.1), -2.6, 2.6);
    if (force > 1.2 || c.st !== 'lane') {
      if (!loose) this.breakLoose(c, cvx, cvz);
      c.vx -= (nx * impulse) / mass;
      c.vz -= (nz * impulse) / mass;
      c.w -= clamp((((az - c.p.z) * nx - (ax - c.p.x) * nz) * impulse) / (mass * 2.2), -4, 4);
    }
    if (force > 2.4) this.bump(c, nx, nz, force);
    const catches = force > IGNITES.once || (force > IGNITES.again && c.dent >= 0.55);
    if (catches && !c.fuse && !c.burnt) c.fuse = 2.5 + random() * 3;
    if (force > 9) {
      c.vy = Math.max(c.vy, Math.min(2.6, (force - 6) * 0.13));
      const sideways = nx * Math.cos(c.yaw) - nz * Math.sin(c.yaw);
      c.rollRate += clamp(-sideways * force * 0.13, -4.2, 4.2);
    }
    const at = { force, x: ax + nx * c.spec.hw, y: c.p.y + 0.6, z: az + nz * c.spec.hw, nx, nz };
    if (isPlayer && force > 1) this.events.hit?.({ ...at, car: c });
    else if (!isPlayer && force > 2.6) this.events.dent?.(v, at);
  }

  // ---- every frame

  reset(player) {
    for (const node of nodes) node.busy.length = 0;
    for (const c of this.list) c.on = false;
    for (const c of this.list) this.spawn(c, player, true);
  }

  update(dt, time, world) {
    const { player, vehicles } = world;
    this.view = world;
    world.inRoad = world.people.filter(p => p.on && p.inRoad);
    world.waiting = world.people.filter(p => p.on && p.atKerb && p.patience > GIVE_WAY.patience);
    this.hornQuiet -= dt;
    const cityNear = Math.abs(player.p.x) < 720 && Math.abs(player.p.z) < 680;
    for (const node of nodes) node.busy.length = 0;
    for (const c of this.list) {
      const node = c.on && c.st === 'lane' && (c.turn?.node || c.entering);
      if (node) node.busy.push(c);
    }
    for (const c of this.list) {
      if (!c.on) {
        c.waitToSpawn -= dt;
        if (c.waitToSpawn <= 0) this.spawn(c, player.p);
        continue;
      }
      const away = c.p.distanceTo(player.p);
      if (c.kind !== 'country' && !cityNear) continue; // the city stands still until you return
      if (c.kind === 'country' && away > 760) this.retire(c, player.p);
      else if (c.st === 'loose') this.tumble(c, dt, player);
      else if (c.st === 'lane') this.drive(c, dt, time, world);
    }
    for (const c of this.list) {
      if (c.on) for (const v of vehicles) this.collide(c, v, v === player);
    }
  }

  clear() {
    for (const c of this.list) c.on = false;
  }

  /** Hands the cars in view to the instanced renderer. */
  draw(time, eye, look) {
    const lights =
      uniforms.uLamp.value > 0.05 || uniforms.uRain.value > 0.3 || uniforms.uMist.value > 0.4 ? 1 : 0;
    const level = 0.35 * Math.hypot(look.x, look.z); // the angle on the ground, however far down it looks
    this.kit.begin();
    for (const c of this.list) {
      if (!c.on) continue;
      const dx = c.p.x - eye.x;
      const dz = c.p.z - eye.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > DRAWN * DRAWN) continue;
      if (d2 > 900 && dx * look.x + dz * look.z < Math.sqrt(d2) * level) continue;
      c.simple = d2 > (c.simple ? 1000 : 1225);
      const dive = c.st === 'lane' ? c.acc * -0.0065 : 0; // the nose dips under braking
      euler.set(dive - c.pitch, c.yaw, c.roll);
      matrix.compose(c.p, quaternion.setFromEuler(euler), ONE);
      const parked = c.st === 'park';
      const signal = (time + c.temper * 5) % 0.8 > 0.4 ? 0 : c.st === 'loose' ? BOTH : c.signal;
      this.kit.put(
        c.model,
        matrix,
        c.paint,
        parked || c.burnt ? 0 : lights,
        parked || c.st === 'loose' ? 0 : c.br,
        parked || c.burnt ? 0 : signal,
        c.spin,
        c.dent,
        c.dentAngle,
        c.simple ? 1 : 0,
      );
    }
    this.kit.end();
  }

  // ---- rewind and replay

  snapshot() {
    return this.list.map(c =>
      c.on ? [c.p.clone(), c.turn && { ...c.turn }, SAVED.map(key => c[key])] : null,
    );
  }

  /** Restores a snapshot, or a blend `t` of the way to the next one. */
  restore(from, to, t) {
    this.list.forEach((c, i) => {
      const a = from[i];
      c.on = !!a;
      if (!a) return;
      SAVED.forEach((key, k) => (c[key] = a[2][k]));
      c.p.copy(a[0]);
      c.turn = a[1] && { ...a[1] };
      c.pass = c.entering = null;
      const b = to?.[i];
      if (!b || b[0].distanceToSquared(a[0]) > 36) return;
      c.p.lerp(b[0], t);
      const yaw = b[2][SAVED.indexOf('yaw')];
      c.yaw += Math.atan2(Math.sin(yaw - c.yaw), Math.cos(yaw - c.yaw)) * t;
      c.spin = lerp(c.spin, b[2][SAVED.indexOf('spin')], t);
    });
  }
}

const onTurn = {};

/** Position and direction a share `u` of the way round a turn, which is a Bezier curve. */
function pointOnTurn(T, u) {
  const i = 1 - u;
  const bezier = (a, b, d, e) => i * i * i * a + 3 * i * i * u * b + 3 * i * u * u * d + u * u * u * e;
  const slope = (a, b, d, e) => i * i * (b - a) + 2 * i * u * (d - b) + u * u * (e - d);
  onTurn.x = bezier(T.from[0], T.out[0], T.in[0], T.to[0]);
  onTurn.z = bezier(T.from[2], T.out[1], T.in[1], T.to[2]);
  onTurn.dx = slope(T.from[0], T.out[0], T.in[0], T.to[0]);
  onTurn.dz = slope(T.from[2], T.out[1], T.in[1], T.to[2]);
  return onTurn;
}

const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const ONE = new THREE.Vector3(1, 1, 1);

function floorUnder(x, z) {
  const road = nearRoad(x, z, 14);
  if (road && Math.abs(road.d) < road.road.hw + 1) return road.y + 0.04;
  return pavementNear(x, z) > 0 ? PAVEMENT_Y : terrainHeight(x, z);
}

/** Push-out direction for a point near a rotated box, or null. */
export function boxContact(o, p, radius) {
  const lx = (p.x - o.x) * o.c - (p.z - o.z) * o.s;
  const lz = (p.x - o.x) * o.s + (p.z - o.z) * o.c;
  const px = o.a + radius - Math.abs(lx);
  const pz = o.b + radius - Math.abs(lz);
  if (px < 0 || pz < 0) return null;
  const ux = px < pz ? Math.sign(lx) : 0;
  const uz = px < pz ? 0 : Math.sign(lz);
  return { nx: ux * o.c + uz * o.s, nz: -ux * o.s + uz * o.c, depth: Math.min(px, pz) };
}

function poleContact(o, p) {
  if (!o.city && o.r <= 0.25) return null;
  const dx = p.x - o.x;
  const dz = p.z - o.z;
  const d = Math.hypot(dx, dz);
  return d < o.r + 1 && d > 0.01 ? { nx: dx / d, nz: dz / d, depth: o.r + 1 - d } : null;
}

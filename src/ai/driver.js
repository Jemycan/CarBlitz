/**
 * Computer driver. Follows the racing line at the pace its own car can manage, looks for a way
 * past slower cars, uses nitro on the straights, and backs out when it gets stuck.
 * The same class cruises around in free roam.
 */
import { clamp, damp, lerp } from '../core/math.js';
import { GRAVITY, pressing, racingLine, speedProfile } from './racing-line.js';
import { SURFACE, SURFACE_INFO } from '../world/constants.js';
import { environment } from '../world/puddles.js';
import { distanceToOtherRoads } from '../world/road-network.js';

const REACTION = 0.14; // seconds between turning the wheel and the car answering
const PLAN_INTERVAL = 0.12; // seconds between lane decisions
const CAR_WIDTH = 2.35; // side-by-side clearance, metres
const LANES = 9;
const COOL_DOWN = { speed: 15, braking: 5.5, stopping: 0.62, bay: 9, lastBay: 14 }; // m/s, m/s², share of grip, metres, metres

export class Driver {
  /** `skill` 1 drives at the car's limit; `nerve` 0..1 is how willing it is to pass and brake late. */
  constructor(vehicle, road, skill, nerve = 0.5) {
    this.v = vehicle;
    this.R = road;
    this.line = racingLine(road);
    this.speeds = speedProfile(road, vehicle.c);
    this.skill = skill;
    this.nerve = nerve;
    this.i = 0; // nearest centreline sample
    this.dir = 1; // direction along the road
    this.lateral = 0; // metres left of the centreline
    this.along = 0; // metres past sample i
    this.dist = 0;
    this.lane = 0; // chosen distance from the path (racing line, or road centre when cruising)
    this.shift = null; // the same, eased
    this.hold = false; // waiting on the grid
    this.stuck = 0;
    this.lost = false;
    this.lostFor = 0;
    this.reversing = 0;
    this.planIn = Math.random() * PLAN_INTERVAL;
    this.slip = 0; // seconds left of a small mistake
    this.nextSlip = 15 + Math.random() * 40;
    this.follow = Infinity; // speed limit set by the car in front
    this.coolDown = null; // set once the race is over for this car
  }

  /**
   * Past the finish line: ease off and keep to one side of the road, leaving the rest to cars still racing.
   * On a sprint, pull up in parking bay `bay` of that side, counted back from the end of the road.
   */
  finish(side, bay) {
    const { R, v } = this;
    const room = Math.min(R.hw * 0.5, R.hw - 1.5);
    this.coolDown = {
      lateral: side * room,
      speed: v.speed,
      stopAt: R.closed ? Infinity : (R.n - 1) * R.step - COOL_DOWN.lastBay - bay * COOL_DOWN.bay,
    };
    this.shift = null;
    this.slip = 0;
  }

  /** Finds the nearest sample of the road, searching near the last one unless `everywhere`. */
  locate(everywhere) {
    const { R } = this;
    const { p } = this.v;
    const reach = everywhere ? R.n >> 1 : 10;
    let best = Infinity;
    let index = this.i;
    for (let k = -reach; k <= reach; k++) {
      const j = R.w(this.i + k);
      const d = (R.x[j] - p.x) ** 2 + (R.z[j] - p.z) ** 2;
      if (d < best) {
        best = d;
        index = j;
      }
    }
    this.i = index;
    this.dist = Math.sqrt(best);
    const dx = p.x - R.x[index];
    const dz = p.z - R.z[index];
    this.along = dx * R.tx[index] + dz * R.tz[index];
    this.lateral = dx * R.tz[index] - dz * R.tx[index];
  }

  /**
   * @param traffic every other driver on the same road (race) or vehicles nearby (free roam)
   * @param pace    multiplier on target speed
   * @param cruise  fixed speed for free roam, 0 when racing
   */
  update(dt, traffic, pace = 1, cruise = 0) {
    this.locate();
    if (this.reversing > 0) {
      this.backOut(dt);
      return;
    }
    this.planIn -= dt;
    if (this.planIn <= 0) {
      this.planIn = PLAN_INTERVAL;
      if (cruise) this.planCruise(traffic);
      else this.planLane(traffic);
    }
    this.shift ??= this.lateral - this.pathAt(this.i + this.along / this.R.step, cruise);
    this.shift = damp(this.shift, this.lane, this.coolDown ? 0.9 : 2.2, dt);
    this.steer(cruise);
    this.pedals(this.targetSpeed(dt, pace, cruise), cruise);
    this.checkStuck(dt, cruise);
  }

  /** Lateral position of the path at a fractional sample: the racing line, or the centre. */
  pathAt(sample, cruise) {
    if (this.coolDown) return this.coolDown.lateral;
    if (cruise) return 0;
    const i = Math.floor(sample);
    const { offset } = this.line;
    return lerp(offset[this.R.w(i)], offset[this.R.w(i + 1)], sample - i);
  }

  /** Scores a fan of positions across the road and picks the best: near the line, clear of others. */
  planLane(drivers) {
    const { R, v } = this;
    const limit = R.hw - 1.25;
    const lineHere = this.pathAt(this.i + (8 + v.speed * 0.4) / R.step);
    const current = lineHere + this.lane;
    const bend = this.line.bend[R.w(this.i + 4)];
    const rivals = [];
    this.follow = Infinity;
    for (const o of drivers) {
      if (o === this || o.R !== R) continue;
      let samples = o.i - this.i;
      if (R.closed) samples -= Math.round(samples / R.n) * R.n;
      const gap = samples * R.step + o.along - this.along;
      const closing = v.speed - o.v.speed;
      if (gap > -7 && gap < 14 + v.speed * 0.5 + Math.max(0, closing) * 2) rivals.push({ o, gap, closing });
    }

    let best = Infinity;
    for (let k = 0; k <= LANES; k++) {
      const lane = k === LANES ? clamp(lineHere, -limit, limit) : lerp(-limit, limit, k / (LANES - 1));
      let cost = Math.abs(lane - lineHere) * (0.42 + bend * 30) + Math.abs(lane - current) * 0.16;
      for (const { o, gap, closing } of rivals) {
        const side = Math.abs(lane - o.lateral);
        if (gap > 5.2) {
          // someone ahead: worth going round if we are quicker, sooner the bolder we are
          const near = clamp(1 - gap / (16 + v.speed * 0.5));
          const urge = closing > -1.5 ? 1 + this.nerve + Math.max(0, closing) * 0.12 : 0.25;
          if (side < CAR_WIDTH) cost += (CAR_WIDTH - side) * 5.5 * near * urge;
        } else {
          // someone alongside: leave them room, never cut across
          const crossing = (lane - o.lateral) * (this.lateral - o.lateral) < 0;
          if (crossing) cost += 40;
          if (side < CAR_WIDTH) cost += (CAR_WIDTH - side) * 14;
        }
      }
      if (cost < best) {
        best = cost;
        this.lane = lane - lineHere;
      }
    }
    for (const { o, gap } of rivals) {
      if (this.coolDown) {
        // nobody is racing any more: keep a safe distance
        const inFront = Math.abs(this.lateral - o.lateral) < 2.4 && gap > 3.5;
        if (inFront && gap < 9 + v.speed) {
          this.follow = Math.min(this.follow, Math.max(0, o.v.speed + (gap - 8) * 0.6));
        }
        continue;
      }
      const blocked = Math.abs(this.lateral - o.lateral) < 2 && gap > 3.5;
      if (blocked && gap < 7 + v.speed * 0.28) {
        this.follow = Math.min(this.follow, o.v.speed + (gap - 5.4) * (1.1 + this.nerve));
      }
    }
  }

  /** Free roam: keep to the right-hand lane and queue behind whatever is in front. */
  planCruise(vehicles) {
    const { v } = this;
    this.lane = -this.dir * this.R.hw * (this.R.hw > 8 ? 0.27 : 0.48);
    this.follow = Infinity;
    for (const o of vehicles) {
      if (o === v) continue;
      const dx = o.p.x - v.p.x;
      const dz = o.p.z - v.p.z;
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const side = Math.abs(dx * v.left.x + dz * v.left.z);
      if (ahead > 0 && ahead < 10 + v.speed * 1.2 && side < 2.1) {
        const along = o.v.x * v.fwd.x + o.v.z * v.fwd.z;
        this.follow = Math.min(this.follow, Math.max(0, along + (ahead - 9) * 0.8));
      }
    }
  }

  /**
   * Works out the sideways push needed to follow the path, then asks the tyre model backwards:
   * which wheel angle gives that push? Slides are countered for free, because the angle is
   * measured from where the front axle is really going, not from where the nose points.
   */
  steer(cruise) {
    const { v, R, dir } = this;
    const { i } = this;
    const facing = (v.fwd.x * R.tx[i] + v.fwd.z * R.tz[i]) * dir;
    this.lost = facing < 0.7 || this.dist > R.hw + 5;
    if (this.lost) {
      this.steerBack();
      return;
    }
    const limit = R.hw - 1.2;
    const along = (v.v.x * R.tx[i] + v.v.z * R.tz[i]) * REACTION;
    const drift = v.v.x * R.tz[i] - v.v.z * R.tx[i]; // sideways speed, + = left
    const ahead = i + (this.along + along) / R.step;
    const want = q => clamp(this.pathAt(q, cruise) + this.shift, -limit, limit);
    const wantDrift = ((want(ahead + 1) - want(ahead - 1)) / (2 * R.step)) * (along / REACTION);
    const error = clamp(want(ahead) - (this.lateral + drift * REACTION), -3, 3);
    const curve = this.curveAt(ahead, cruise);
    const push = v.speed * v.speed * curve + 2.2 * error + 2.9 * (wantDrift - drift);

    const surface = v.W[0].s;
    const hard = surface === SURFACE.ASPHALT;
    const hold = SURFACE_INFO[surface].mu * v.c.grip * (hard ? 1.2 : 1.14 * (v.c.loose || 1));
    const share = clamp((push * dir) / (hold * pressing(v.speed, v.c.grip)), -0.97, 0.97);
    const slip = (hard ? 0.125 : 0.21) * share * (0.66 + 0.3 * share * share);
    const side = v.v.x * v.left.x + v.v.z * v.left.z + v.w.y * v.c.wb[0];
    v.cmd = Math.atan2(side, Math.max(v.speed, 5)) + slip;
  }

  /** Facing the wrong way or far off the road: head straight for a point back on it. */
  steerBack() {
    const { v, R } = this;
    const j = R.w(this.i + Math.ceil((8 + this.dist * 0.7) / R.step) * this.dir);
    const dx = R.x[j] - v.p.x;
    const dz = R.z[j] - v.p.z;
    v.cmd = Math.atan2(dx * v.left.x + dz * v.left.z, dx * v.fwd.x + dz * v.fwd.z);
  }

  curveAt(sample, cruise) {
    const { curve } = this.line;
    const i = Math.floor(sample);
    if (!cruise && !this.coolDown) return lerp(curve[this.R.w(i)], curve[this.R.w(i + 1)], sample - i);
    const { tx, tz, step } = this.R;
    const a = this.R.w(i - 2);
    const b = this.R.w(i + 2);
    return (tx[b] * tz[a] - tz[b] * tx[a]) / (4 * step);
  }

  targetSpeed(dt, pace, cruise) {
    const { R, v } = this;
    // look a moment ahead, so braking starts on time
    const look = (2 + (v.speed * 0.1) / R.step) | 0;
    let speed = Infinity;
    for (let k = 0; k <= look; k++) speed = Math.min(speed, this.speeds[R.w(this.i + k * this.dir)]);
    if (cruise) return Math.min(cruise, speed * 0.6, this.follow);

    if (this.coolDown) return Math.min(this.coolDownSpeed(dt), speed * 0.8, this.follow);

    this.nextSlip -= dt;
    if (this.nextSlip < 0) {
      this.nextSlip = 20 + Math.random() * 50 * this.skill;
      this.slip = 1.1;
    }
    this.slip = Math.max(0, this.slip - dt);
    const mistake = this.slip > 0 ? 1.05 : 1;
    const offLine = 1 - 0.012 * Math.abs(this.lateral - this.line.offset[this.i]);
    speed = Math.min(speed * this.skill * pace * mistake * offLine, this.follow);
    // running wide: ease off before the verge, not after it
    const overrun = Math.max(0, Math.abs(this.lateral) - (R.hw - 1.6));
    speed *= 1 - Math.min(0.25, overrun * 0.09);
    // corner speed goes with the square root of grip
    speed *= 1 - environment.wet * (1 - 0.89 * Math.sqrt(v.H.wet));
    if (this.lost) speed = Math.min(speed, 11);
    return speed;
  }

  /** Slowing gently to a stroll, or to a stop in the parking bay. */
  coolDownSpeed(dt) {
    const { coolDown, R, v } = this;
    coolDown.speed = Math.max(COOL_DOWN.speed, coolDown.speed - COOL_DOWN.braking * dt);
    const left = coolDown.stopAt - this.i * R.step - this.along;
    const grip = this.line.grip[this.i] * v.c.grip * GRAVITY * COOL_DOWN.stopping;
    const blocked = !R.closed && this.follow < 1; // someone has parked in the way: here will do
    this.hold ||= (left < 1 || blocked) && v.speed < 2;
    return Math.min(coolDown.speed, Math.sqrt(2 * grip * Math.max(0, left)));
  }

  pedals(target, cruise) {
    const { v } = this;
    const input = v.in;
    const error = target - v.speed;
    input.t = error > 0 ? Math.min(clamp(0.35 + error * 0.35), this.gripForPower()) : 0;
    input.b = error < -1.2 ? clamp(-error * 0.17) : 0;
    input.h = 0;
    const straight = this.line.bend[this.R.w(this.i + 8 * this.dir)] < 0.002;
    const wantsNitro =
      !cruise && !this.coolDown && error > 7 && straight && v.speed > 18 && this.dist < this.R.hw;
    input.n = wantsNitro && v.nitro > (input.n ? 0.03 : 0.4) ? 1 : 0;
    if (this.hold) {
      input.t = input.b = input.n = 0;
      input.h = 1;
    }
    // end of an open road: turn round when cruising, pull up after a sprint
    if (!this.R.closed && !this.coolDown) {
      const left = this.dir > 0 ? this.R.n - 1 - this.i : this.i;
      if (left < 12 && cruise) this.dir *= -1;
      else if (left < 10) {
        input.t = input.n = 0;
        input.b = v.speed > 1 ? 1 : 0;
        input.h = v.speed > 1 ? 0 : 1;
        this.hold = v.speed <= 1;
      }
    }
  }

  /** Throttle the tyres can take on top of the cornering they are already doing. */
  gripForPower() {
    const { v } = this;
    const loose = this.R.kind === 'dirt' ? v.c.loose || 1 : 1;
    const hold = this.line.grip[this.i] * v.c.grip * loose * GRAVITY;
    const cornering = clamp((v.speed * v.speed * this.line.bend[this.i]) / hold + Math.abs(v.beta) * 1.5);
    const spare = hold * 0.62 * Math.sqrt(1 - cornering * cornering);
    const engine = (v.P * v.boost) / (v.m * v.gt[v.gear - 1]);
    return clamp(spare / engine, 0.3, 1);
  }

  checkStuck(dt, cruise) {
    const { v } = this;
    const waiting = this.hold || ((cruise || this.coolDown) && this.follow < 2);
    this.stuck = waiting || v.speed > 3 ? Math.max(0, this.stuck - dt * 2) : this.stuck + dt;
    this.lostFor = this.lost && !waiting ? this.lostFor + dt : 0;
    if (this.stuck === 0) this.triedReverse = false;
    if (this.coolDown && !this.R.closed && this.stuck > 1.6) {
      this.hold = true; // boxed in after a sprint: stay put
      return;
    }
    const upsideDown = v.up.y < 0.2 && v.speed < 3;
    if (v.p.y < -0.6 || upsideDown || this.dist > 70 || this.stuck > 5 || this.lostFor > 7) this.reset();
    else if (this.stuck > 1.6 && !this.triedReverse) {
      this.triedReverse = true;
      this.reversing = 1.5;
    }
  }

  /** Reverse away from whatever we hit, turning the nose back toward the road. */
  backOut(dt) {
    const { v } = this;
    this.reversing -= dt;
    this.stuck += dt;
    const j = this.R.w(this.i + 4 * this.dir);
    const toRoad = (this.R.x[j] - v.p.x) * v.left.x + (this.R.z[j] - v.p.z) * v.left.z;
    v.cmd = -Math.sign(toRoad) * 0.4;
    v.in.t = v.in.h = v.in.n = 0;
    v.in.b = 0.8;
  }

  /** Puts the car back on the road, rolling. */
  reset() {
    const { R, i, dir } = this;
    this.stuck = this.lostFor = 0;
    this.reversing = 0;
    this.triedReverse = false;
    this.shift = null;
    this.lane = 0;
    const side = this.coolDown?.lateral || 0;
    this.v.place(
      R.x[i] + R.tz[i] * side,
      R.z[i] - R.tx[i] * side,
      Math.atan2(R.tx[i] * dir, R.tz[i] * dir),
      8,
    );
  }

  /** True when the road at sample `i` is clear of junctions, for placing cars. */
  isClear(i) {
    return distanceToOtherRoads(this.R, this.R.x[i], this.R.z[i]) > 12;
  }
}

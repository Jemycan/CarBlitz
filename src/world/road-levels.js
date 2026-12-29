/**
 * Gives each road a smooth, drivable height, and carves the terrain to meet it.
 */
import { clamp, lerp, smoothstep } from '../core/math.js';
import { CELL, CITY, GRID, HALF } from './constants.js';
import { height, roadDistance, terrainHeight, underRoad } from './heightfield.js';
import { distanceToJunction, junctions, levelMargin, levelSamples } from './junctions.js';
import { nearRoad } from './road-network.js';

const SEA_WALL = 4.5; // roads never dip below this
const CITY_LEVEL = 21;
const HIGH_GROUND = 100; // above this the highway cuts into the hill rather than climbing over it

/** Steepest climb and how far bumps are smoothed out (samples), per kind of road. */
function gradeFor(R) {
  if (R.id === 'highway') return { grade: 0.085, smooth: 44 };
  if (R.id === 'runway') return { grade: 0.012, smooth: 60 };
  if (R.kind === 'dirt') return { grade: 0.13, smooth: 18 };
  return { grade: 0.1, smooth: 28 };
}

/** Fills R.y. Junctions are level; the first road to reach one decides its height. */
export function levelRoad(R) {
  const { n, w } = R;
  const { grade, smooth } = gradeFor(R);
  const window = n < 100 ? 8 : smooth;
  let climb = grade * R.step;
  const wanted = Array.from(R.x, (x, i) => {
    const y = Math.max(terrainHeight(x, R.z[i]), SEA_WALL);
    return R.id === 'highway' && y > HIGH_GROUND ? lerp(HIGH_GROUND, y, 0.6) : y;
  });

  const level = levelSamples(R);
  const pin = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const q = nearRoad(R.x[i], R.z[i], 14);
    if (q && Math.abs(q.d) < q.road.hw + 1.5) pin[i] = q.y;
    else if (Math.hypot(R.x[i], R.z[i]) < CITY.r - 20) pin[i] = CITY_LEVEL;
  }
  for (const { index, J } of level) if (J.y !== null) pin[index] = J.y;

  const pinned = [...pin.keys()].filter(i => pin[i] !== null);
  climb = Math.max(climb, steepestLink(pinned, pin) * 1.12);
  limitClimb(wanted, climb, R);
  holdToPins(wanted, pinned, pin, climb, R);
  let y = relax(blur(wanted, window, w), pin, w, 500);

  // junctions this road reaches first: choose their levels, flatten the road there, ease back in
  if (level.some(q => q.J.y === null)) {
    chooseLevels(R, y, grade);
    for (const { index, J } of level) pin[index] ??= J.y;
    const fixed = [...pin.keys()].filter(i => pin[i] !== null);
    climb = Math.max(climb, steepestLink(fixed, pin) * 1.05);
    holdToPins(y, fixed, pin, climb, R);
    y = relax(y, pin, w, 160);
  }
  capGrade(y, pin, climb, R);
  R.y.set(blur(y, levelMargin(R) + 1, w)); // round off where slopes meet level junctions
}

/** Gives each undecided junction on `R` a level its neighbours can be reached from. */
function chooseLevels(R, y, grade) {
  const stops = [...R.junctions].sort((p, q) => p.s - q.s);
  const reachable = (from, to) => {
    const flat = 2 * (17 + R.hw + levelMargin(R) * R.step);
    return grade * 1.2 * Math.max(0, Math.abs(to.s - from.s) - flat);
  };
  stops.forEach((stop, i) => {
    if (stop.J.y !== null) return;
    stop.J.y = y[R.w(Math.round(stop.s / R.step))];
    for (const other of [stops[i + 1], stops[i - 1]]) {
      if (!other || other.J.y === null) continue;
      const slack = reachable(other, stop);
      stop.J.y = clamp(stop.J.y, other.J.y - slack, other.J.y + slack);
    }
  });
}

/** Steepest step needed to get from each pinned sample to the next. */
function steepestLink(pinned, pin) {
  let steepest = 0;
  for (let a = 1; a < pinned.length; a++) {
    const d = pinned[a] - pinned[a - 1];
    if (d > 3) steepest = Math.max(steepest, Math.abs(pin[pinned[a]] - pin[pinned[a - 1]]) / d);
  }
  return steepest;
}

/** Keeps every sample within reach of every pinned one. */
function holdToPins(y, pinned, pin, climb, R) {
  for (const i of pinned) {
    for (let j = 0; j < R.n; j++) {
      let e = Math.abs(i - j);
      if (R.closed) e = Math.min(e, R.n - e);
      y[j] = clamp(y[j], pin[i] - climb * e, pin[i] + climb * e);
    }
  }
}

/** Cuts peaks and fills dips so no sample is steeper than `climb`. */
function limitClimb(y, climb, R) {
  const { n, w } = R;
  const lo = y.slice();
  const hi = y.slice();
  const steps = R.closed ? n * 2 : n;
  const visit = (i, j) => {
    lo[i] = Math.min(lo[i], lo[j] + climb);
    hi[i] = Math.max(hi[i], hi[j] - climb);
  };
  for (let q = 1; q < steps; q++) visit(q % n, w((q % n) - 1));
  for (let q = steps - 2; q >= 0; q--) visit(q % n, w((q % n) + 1));
  for (let i = 0; i < n; i++) y[i] = Math.max(SEA_WALL, lo[i] * 0.55 + hi[i] * 0.45);
}

/** Nudges free samples until no step is steeper than `climb`, leaving pinned heights alone. */
function capGrade(y, pin, climb, R) {
  const last = R.closed ? R.n : R.n - 1;
  for (let round = 0; round < 400; round++) {
    let worst = 0;
    for (let i = 0; i < last; i++) {
      const j = R.w(i + 1);
      const step = y[j] - y[i];
      const excess = Math.abs(step) - climb;
      if (excess <= 0) continue;
      const free = (pin[i] === null) + (pin[j] === null);
      if (!free) continue;
      worst = Math.max(worst, excess);
      const move = (Math.sign(step) * excess) / free;
      if (pin[i] === null) y[i] += move;
      if (pin[j] === null) y[j] -= move;
    }
    if (worst < 0.01) return;
  }
}

function blur(y, reach, w) {
  return y.map((_, i) => {
    let sum = 0;
    let total = 0;
    for (let k = -reach; k <= reach; k++) {
      const weight = Math.exp((-k * k) / (reach * reach * 0.45));
      sum += weight * y[w(i + k)];
      total += weight;
    }
    return sum / total;
  });
}

/** Settles the profile into a smooth curve that passes through every pinned height. */
function relax(goal, pin, w, rounds) {
  let y = goal.slice();
  for (let it = 0; it < rounds; it++) {
    y = y.map((_, i) => pin[i] ?? (y[w(i - 1)] + y[w(i + 1)]) * 0.4975 + goal[i] * 0.005);
  }
  return y;
}

/** Blends the terrain into the verge of every road added to it. */
export class RoadCarver {
  constructor(base) {
    const cells = GRID * GRID;
    this.base = base;
    this.weightSum = new Float32Array(cells);
    this.heightSum = new Float32Array(cells);
    this.strongest = new Float32Array(cells);
    this.near = new Float32Array(cells).fill(1e9); // squared distance to the road being added
    this.level = new Float32Array(cells);
  }

  add(R) {
    const { near, level, base } = this;
    const touched = [];
    const reach = Math.ceil(92 / CELL);
    const last = R.closed ? R.n : R.n - 1;
    const STRIDE = 2;
    for (let i = 0; i < last; i += STRIDE) {
      const q = R.w(Math.min(i + STRIDE, last));
      const ax = R.x[i];
      const az = R.z[i];
      const dx = R.x[q] - ax;
      const dz = R.z[q] - az;
      const l2 = dx * dx + dz * dz;
      const rise = R.y[q] - R.y[i];
      const ci = Math.round((ax + HALF) / CELL);
      const cj = Math.round((az + HALF) / CELL);
      const a0 = Math.max(0, ci - reach);
      const a1 = Math.min(GRID - 1, ci + reach);
      for (let b = Math.max(0, cj - reach); b <= Math.min(GRID - 1, cj + reach); b++) {
        const pz = b * CELL - HALF - az;
        for (let a = a0, k = b * GRID + a0; a <= a1; a++, k++) {
          const px = a * CELL - HALF - ax;
          let t = (px * dx + pz * dz) / l2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = px - dx * t;
          const ez = pz - dz * t;
          const d2 = ex * ex + ez * ez;
          if (d2 < near[k]) {
            if (near[k] === 1e9) touched.push(k);
            near[k] = d2;
            level[k] = R.y[i] + rise * t;
          }
        }
      }
    }
    for (const k of touched) {
      const e = Math.sqrt(near[k]) - R.hw;
      near[k] = 1e9;
      const verge = clamp(Math.abs(base[k] - level[k]) * 1.5, 9, 84);
      const f = 1 - smoothstep(3, 3 + verge, e);
      roadDistance[k] = Math.min(roadDistance[k], e);
      if (e < (R.kind === 'dirt' ? -2.8 : -0.9)) underRoad[k] = 1; // clear of the ragged edges
      if (f <= 0) continue;
      const weight = (f * f) / (Math.max(e, 0) + 0.4);
      this.weightSum[k] += weight;
      this.heightSum[k] += weight * (level[k] - (e < 1.2 ? 0.28 : e < 3 ? 0.12 : 0));
      this.strongest[k] = Math.max(this.strongest[k], f);
      height[k] = lerp(base[k], this.heightSum[k] / this.weightSum[k], this.strongest[k]);
    }
  }

  /** Clears grass and bumps from the rounded corners of junctions. */
  finish() {
    for (const J of junctions) {
      const reach = Math.ceil((J.radius + 6) / CELL);
      const ci = Math.round((J.x + HALF) / CELL);
      const cj = Math.round((J.z + HALF) / CELL);
      for (let b = cj - reach; b <= cj + reach; b++) {
        for (let a = ci - reach; a <= ci + reach; a++) {
          const k = b * GRID + a;
          const x = a * CELL - HALF;
          const z = b * CELL - HALF;
          const d = distanceToJunction(J, x, z);
          if (d > 6 || Math.hypot(x - J.x, z - J.z) > J.radius + 5) continue;
          roadDistance[k] = Math.min(roadDistance[k], d);
          if (roadDistance[k] < 5) height[k] = Math.min(height[k], J.y - 0.12);
        }
      }
    }
  }
}

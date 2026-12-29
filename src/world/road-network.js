/**
 * Road centrelines with a spatial hash for fast "what road am I on" lookups.
 */
import { clamp, lerp } from '../core/math.js';
import { HALF, SIZE } from './constants.js';

export const roads = [];

export const roadById = {};

const HASH_CELL = 32;

const HASH_COLS = Math.ceil(SIZE / HASH_CELL) + 1;

export const segmentHash = new Map();

export const hashKey = (x, z) => (((z + HALF) / HASH_CELL) | 0) * HASH_COLS + (((x + HALF) / HASH_CELL) | 0);

export function spline(pts, closed) {
  // centripetal-ish Catmull-Rom, resampled every ~4 m
  const n = pts.length;
  const at = i =>
    closed
      ? pts[(i + n) % n]
      : i < 0
        ? [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]]
        : i >= n
          ? [2 * pts[n - 1][0] - pts[n - 2][0], 2 * pts[n - 1][1] - pts[n - 2][1]]
          : pts[i];

  const d = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = at(i - 1);
    const b = at(i);
    const c = at(i + 1);
    const e = at(i + 2);

    const l = (p, q) => Math.max(1, Math.sqrt(Math.hypot(p[0] - q[0], p[1] - q[1])));
    const t01 = l(a, b);
    const t12 = l(b, c);
    const t23 = l(c, e);

    for (let k = 0; k < 60; k++) {
      const t = k / 60;
      const o = [];

      for (let j = 0; j < 2; j++) {
        const m1 = c[j] - b[j] + t12 * ((b[j] - a[j]) / t01 - (c[j] - a[j]) / (t01 + t12));
        const m2 = c[j] - b[j] + t12 * ((e[j] - c[j]) / t23 - (e[j] - b[j]) / (t12 + t23));

        o[j] =
          b[j] +
          m1 * t +
          (3 * (c[j] - b[j]) - 2 * m1 - m2) * t * t +
          (2 * (b[j] - c[j]) + m1 + m2) * t * t * t;
      }

      d.push(o);
    }
  }

  d.push(closed ? d[0] : pts[n - 1]);
  const L = [0];
  for (let i = 1; i < d.length; i++) {
    L[i] = L[i - 1] + Math.hypot(d[i][0] - d[i - 1][0], d[i][1] - d[i - 1][1]);
  }

  const len = L.at(-1);
  const cnt = Math.round(len / 4);
  const r = [];

  let j = 0;
  for (let i = 0; i < cnt + (closed ? 0 : 1); i++) {
    const s = (i * len) / cnt;
    while (j < d.length - 2 && L[j + 1] < s) j++;
    const t = (s - L[j]) / (L[j + 1] - L[j] || 1);
    r.push([lerp(d[j][0], d[j + 1][0], t), lerp(d[j][1], d[j + 1][1], t)]);
  }

  return { r, len };
}

/** Point and direction of the closest place on road `R` to (x, z). */
export function projectOnRoad(R, x, z) {
  let best = 1e18;
  let index = 0;
  for (let i = 0; i < R.n; i++) {
    const d = (R.x[i] - x) ** 2 + (R.z[i] - z) ** 2;
    if (d < best) {
      best = d;
      index = i;
    }
  }
  const t = clamp((x - R.x[index]) * R.tx[index] + (z - R.z[index]) * R.tz[index], -R.step, R.step);
  return {
    index,
    s: index * R.step + t,
    x: R.x[index] + R.tx[index] * t,
    z: R.z[index] + R.tz[index] * t,
    tx: R.tx[index],
    tz: R.tz[index],
  };
}

/** Centreline position `s` metres along a road, shifted `side` metres to the left. */
export function pointOnRoad(R, s, side = 0) {
  const f = clamp(
    R.closed ? (((s / R.step) % R.n) + R.n) % R.n : s / R.step,
    0,
    R.closed ? R.n : R.n - 1.001,
  );
  const i = Math.floor(f) % R.n;
  const j = R.w(i + 1);
  const t = f - Math.floor(f);
  const tx = lerp(R.tx[i], R.tx[j], t);
  const tz = lerp(R.tz[i], R.tz[j], t);
  return {
    x: lerp(R.x[i], R.x[j], t) + tz * side,
    y: lerp(R.y[i], R.y[j], t),
    z: lerp(R.z[i], R.z[j], t) - tx * side,
    tx,
    tz,
  };
}

/** Moves a joining road's end onto the other road and makes it arrive square. */
function snapEnd(points, atStart, target) {
  const APPROACH = 34;
  const end = atStart ? points[0] : points.at(-1);
  const next = atStart ? points[1] : points.at(-2);
  const q = projectOnRoad(target, end[0], end[1]);
  const side = Math.sign((next[0] - q.x) * q.tz - (next[1] - q.z) * q.tx) || 1;
  const lead = [q.x + q.tz * side * APPROACH, q.z - q.tx * side * APPROACH];
  if (atStart) points.splice(0, 1, [q.x, q.z], lead);
  else points.splice(points.length - 1, 1, lead, [q.x, q.z]);
}

/** Turns a config/roads.js entry into a sampled centreline (heights come later) and registers it. */
export function buildRoad(def) {
  const points = def.p.map(p => [...p]);
  if (def.joins) {
    snapEnd(points, true, roadById[def.joins[0]]);
    snapEnd(points, false, roadById[def.joins[1]]);
  }
  const { r, len } = spline(points, def.closed);
  const n = r.length;
  const floats = () => new Float32Array(n);
  const R = {
    ...def,
    n,
    len,
    step: len / (def.closed ? n : n - 1),
    x: floats(),
    y: floats(),
    z: floats(),
    tx: floats(),
    tz: floats(),
    k: floats(), // curvature, + = left bend
    idx: roads.length,
    junctions: [],
  };
  R.w = i => (def.closed ? (i + n * 4) % n : clamp(i, 0, n - 1));
  r.forEach(([x, z], i) => {
    R.x[i] = x;
    R.z[i] = z;
  });
  for (let i = 0; i < n; i++) {
    const a = R.w(i - 1);
    const b = R.w(i + 1);
    const dx = R.x[b] - R.x[a];
    const dz = R.z[b] - R.z[a];
    const l = Math.hypot(dx, dz) || 1;
    R.tx[i] = dx / l;
    R.tz[i] = dz / l;
  }
  for (let i = 0; i < n; i++) {
    const a = R.w(i - 2);
    const b = R.w(i + 2);
    R.k[i] = Math.asin(clamp(R.tz[a] * R.tx[b] - R.tx[a] * R.tz[b], -1, 1)) / (4 * R.step);
  }
  roads.push(R);
  roadById[R.id] = R;
  return R;
}

/** Makes a finished road visible to nearRoad(). */
export function indexRoad(R) {
  for (let i = 0; i < (R.closed ? R.n : R.n - 1); i++) {
    const keys = new Set();
    for (const ox of [-18, 0, 18]) for (const oz of [-18, 0, 18]) keys.add(hashKey(R.x[i] + ox, R.z[i] + oz));
    for (const key of keys) {
      if (!segmentHash.has(key)) segmentHash.set(key, []);
      segmentHash.get(key).push(R.idx, i);
    }
  }
}

/** Metres from (x, z) to the edge of the closest road other than `R` (99 when none is near). */
export function distanceToOtherRoads(R, x, z) {
  const list = segmentHash.get(hashKey(x, z));
  let best = 99;
  for (let k = 0; list && k < list.length; k += 2) {
    const o = roads[list[k]];
    if (o === R) continue;
    const i = list[k + 1];
    const j = (i + 1) % o.n;
    const dx = o.x[j] - o.x[i];
    const dz = o.z[j] - o.z[i];
    const t = clamp(((x - o.x[i]) * dx + (z - o.z[i]) * dz) / (dx * dx + dz * dz));
    best = Math.min(best, Math.hypot(x - o.x[i] - dx * t, z - o.z[i] - dz * t) - o.hw);
  }
  return best;
}

export function nearRoad(x, z, maxD = 1e9, only = null) {
  // nearest road centreline: {road, i, t, d (signed, + = left), y}
  const list = segmentHash.get(hashKey(x, z));
  let best = null;
  let bd = 1e9;
  if (list) {
    for (let k = 0; k < list.length; k += 2) {
      const R = roads[list[k]];
      if (only && R !== only) continue;
      const i = list[k + 1];
      const j = (i + 1) % R.n;
      const ax = R.x[i];
      const az = R.z[i];
      const dx = R.x[j] - ax;
      const dz = R.z[j] - az;

      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
      const px = x - ax - dx * t;
      const pz = z - az - dz * t;
      const d = Math.hypot(px, pz);
      const e = d - R.hw;

      if (e < bd && d < maxD) {
        bd = e;
        best = best || {};
        best.road = R;
        best.i = i;
        best.t = t;
        best.d = d * Math.sign(px * dz - pz * dx || 1);
        best.y = lerp(R.y[i], R.y[j], t);
      }
    }
  }

  return best;
}

/**
 * Country junctions: finds where roads meet, and shapes the paved area with rounded corners.
 * (Junctions inside the city are kerbed and lit, and belong to scenery/city.js.)
 */
import { clamp } from '../core/math.js';
import { hashKey, pointOnRoad, projectOnRoad, roadById, roads } from './road-network.js';

export const junctions = [];
const junctionHash = new Map();

const CORNER_RADIUS = { road: 10, dirt: 6 };
const MAX_CORNER = 17;
/** Extra level samples either side of a junction, which road-levels.js then rounds off. */
export const levelMargin = R => (R.hw >= 5.5 ? 8 : 4);
const EDGE = 1.5; // width of the band that carries the edge line and the gravel fade

const inCity = (x, z) => Math.abs(x) < 300 && Math.abs(z) < 262;

/** Fills `junctions` from the road centrelines. Call before heights are worked out. */
export function findJunctions() {
  const laid = new Map(); // grid cell -> [road, sample, road, sample, ...]
  for (const B of roads) {
    B.joins?.forEach((id, end) => {
      const i = end ? B.n - 1 : 0;
      addJunction(B.x[i], B.z[i], roadById[id], B, i * B.step);
    });
    const segments = B.closed ? B.n : B.n - 1;
    for (let i = 0; i < segments; i++) findCrossings(B, i, laid);
    for (let i = 0; i < segments; i++) {
      const key = cellKey(B.x[i], B.z[i]);
      if (!laid.has(key)) laid.set(key, []);
      laid.get(key).push(B, i);
    }
  }
}

const CROSSING_CELL = 8;
const cellKey = (x, z) => Math.floor(x / CROSSING_CELL) * 4096 + Math.floor(z / CROSSING_CELL);

/** Tests segment `i` of road B against every segment laid so far. */
function findCrossings(B, i, laid) {
  const i2 = B.w(i + 1);
  const bx = B.x[i2] - B.x[i];
  const bz = B.z[i2] - B.z[i];
  for (const ox of [-CROSSING_CELL, 0, CROSSING_CELL]) {
    for (const oz of [-CROSSING_CELL, 0, CROSSING_CELL]) {
      const list = laid.get(cellKey(B.x[i] + ox, B.z[i] + oz)) || [];
      for (let k = 0; k < list.length; k += 2) {
        const A = list[k];
        const j = list[k + 1];
        const j2 = A.w(j + 1);
        const ax = A.x[j2] - A.x[j];
        const az = A.z[j2] - A.z[j];
        const det = bx * az - bz * ax;
        if (Math.abs(det) < 1e-6) continue;
        const px = A.x[j] - B.x[i];
        const pz = A.z[j] - B.z[i];
        const u = (px * az - pz * ax) / det;
        const v = (px * bz - pz * bx) / det;
        if (u >= 0 && u < 1 && v >= 0 && v < 1) {
          addJunction(B.x[i] + bx * u, B.z[i] + bz * u, A, B, (i + u) * B.step);
        }
      }
    }
  }
}

function addJunction(x, z, A, B, sB) {
  if (inCity(x, z)) return;
  const shared = junctions.find(q => Math.hypot(q.x - x, q.z - z) < 20);
  if (shared) {
    if (shared.roads.every(q => q[0] !== B)) {
      shared.roads.push([B, sB]);
      B.junctions.push({ J: shared, s: sB });
    }
    return;
  }
  const J = { x, z, y: null, roads: [] };
  for (const [R, s] of [
    [A, projectOnRoad(A, x, z).s],
    [B, sB],
  ]) {
    J.roads.push([R, s]);
    R.junctions.push({ J, s });
  }
  junctions.push(J);
}

/** Samples of road `R` that must sit level with a junction: [{ index, J }]. */
export function levelSamples(R) {
  const out = [];
  for (const { J, s } of R.junctions) {
    const widest = Math.max(...J.roads.filter(q => q[0] !== R).map(q => q[0].hw));
    const reach = Math.ceil((widest + MAX_CORNER) / R.step) + levelMargin(R);
    const c = Math.round(s / R.step);
    for (let k = -reach; k <= reach; k++) {
      if (R.closed || (c + k >= 0 && c + k < R.n)) out.push({ index: R.w(c + k), J });
    }
  }
  return out;
}

/** Works out the outline of every junction once the roads have their heights. */
export function shapeJunctions() {
  for (const J of junctions) {
    J.kind = J.roads.every(q => q[0].kind === 'dirt') ? 'dirt' : 'road';
    J.arms = [];
    J.roads.forEach(([R, s], order) => {
      for (const dir of [1, -1]) {
        const room = R.closed ? 99 : dir > 0 ? R.len - s : s;
        if (room < 20) continue;
        const p = pointOnRoad(R, s + dir * 12);
        const angle = Math.atan2(p.z - J.z, p.x - J.x);
        J.arms.push({ R, s, dir, angle, minor: order > 0, cut: [0, 0] });
      }
    });
    J.arms.sort((a, b) => a.angle - b.angle);
    J.corners = J.arms.map((arm, i) => shapeCorner(J, arm, J.arms[(i + 1) % J.arms.length]));
    J.outline = J.corners.flat();
    J.radius = Math.max(...J.outline.map(p => Math.hypot(p.x - J.x, p.z - J.z))) + EDGE;
    const cells = new Set();
    for (const ox of [-J.radius, 0, J.radius]) {
      for (const oz of [-J.radius, 0, J.radius]) cells.add(hashKey(J.x + ox, J.z + oz));
    }
    for (const key of cells) {
      if (!junctionHash.has(key)) junctionHash.set(key, []);
      junctionHash.get(key).push(J);
    }
  }
}

/** Edge point of an arm. `turn` is +1 for the side facing the next arm round, -1 for the other. */
function armEdge(arm, distance, turn) {
  const p = pointOnRoad(arm.R, arm.s + arm.dir * distance, -arm.dir * turn * arm.R.hw);
  return { x: p.x, z: p.z, dx: p.tx * arm.dir, dz: p.tz * arm.dir };
}

function shapeCorner(J, a, b) {
  const gap = (b.angle - a.angle + Math.PI * 2) % (Math.PI * 2);
  const radius = CORNER_RADIUS[J.kind];
  let da;
  let db;
  if (gap > 2.8) {
    da = b.R.hw + 6;
    db = a.R.hw + 6;
  } else {
    // where the two kerb lines would meet, then back off by the corner's tangent length
    const sin = Math.sin(gap);
    const cos = Math.cos(gap);
    const tangent = Math.min(radius / Math.tan(gap / 2), 12);
    da = clamp((b.R.hw + a.R.hw * cos) / sin + tangent, 4, a.R.hw + b.R.hw + MAX_CORNER);
    db = clamp((a.R.hw + b.R.hw * cos) / sin + tangent, 4, a.R.hw + b.R.hw + MAX_CORNER);
  }
  a.cut[1] = da;
  b.cut[0] = db;
  const p = armEdge(a, da, 1);
  const q = armEdge(b, db, -1);
  const det = p.dx * q.dz - p.dz * q.dx;
  let cx = (p.x + q.x) / 2;
  let cz = (p.z + q.z) / 2;
  if (gap <= 2.8 && Math.abs(det) > 0.05) {
    const t = ((q.x - p.x) * q.dz - (q.z - p.z) * q.dx) / det;
    cx = p.x + p.dx * t;
    cz = p.z + p.dz * t;
  }
  const points = [];
  const STEPS = gap > 2.8 ? 4 : 9;
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    const u = 1 - t;
    const x = u * u * p.x + 2 * u * t * cx + t * t * q.x;
    const z = u * u * p.z + 2 * u * t * cz + t * t * q.z;
    const dx = 2 * u * (cx - p.x) + 2 * t * (q.x - cx);
    const dz = 2 * u * (cz - p.z) + 2 * t * (q.z - cz);
    const l = Math.hypot(dx, dz) || 1;
    // outward normal: away from the middle of the junction
    let nx = dz / l;
    let nz = -dx / l;
    if (nx * (x - J.x) + nz * (z - J.z) < 0) {
      nx = -nx;
      nz = -nz;
    }
    points.push({ x, z, nx, nz });
  }
  return points;
}

/** The junction whose paved area covers (x, z), if any. */
export function junctionAt(x, z) {
  const list = junctionHash.get(hashKey(x, z));
  if (!list) return null;
  for (const J of list) {
    if ((x - J.x) ** 2 + (z - J.z) ** 2 < J.radius ** 2 && isInside(J.outline, x, z)) return J;
  }
  return null;
}

/** Metres from (x, z) to the paved area, 0 inside it. */
export function distanceToJunction(J, x, z) {
  if (isInside(J.outline, x, z)) return 0;
  let best = 1e9;
  J.outline.forEach((a, i) => {
    const b = J.outline[(i + 1) % J.outline.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1));
    best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
  });
  return best;
}

function isInside(outline, x, z) {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i];
    const b = outline[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

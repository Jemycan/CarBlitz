/**
 * Finds a good place for every stunt jump in config/stunt-jumps.js: beside a straight, even stretch
 * with nothing to hit on the way in or where the car comes down. The land there is graded level with
 * the road, like a wide shoulder.
 */
import { RAMP_SIZES, STUNT_JUMPS } from '../config/stunt-jumps.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { CELL, CITY, GRID, HALF } from './constants.js';
import { forecourtHeight } from './fuel-stations.js';
import { height, roadDistance, terrainHeight } from './heightfield.js';
import { addObstacle } from './obstacles.js';
import { distanceToOtherRoads, hashKey, roadById } from './road-network.js';

/** Placed jumps: { id, name, x, z, y, sx, sz (the way it points), w, l, h, target }. */
export const ramps = [];

const rampHash = new Map();

const SEARCH = 0.12; // how far along the road, as a share of it, a ramp may move to find a good spot
const EDGE_GAP = 0.6; // metres between the road's edge and the ramp
const RUN_UP = 50; // metres kept clear before the ramp
const OVERSHOOT = 1.8; // the way out is kept clear for this many times the target distance
const CURL = 1.3; // above 1 the ramp starts gently and steepens
const SHOULDER = 0.1; // metres the graded land lies below the road
const APART = 260; // least metres between two jumps

/** Height of the deck above its foot, `share` of the way up, for a ramp `h` tall. */
export const deckHeight = (h, share) => h * share ** CURL;

/** Call once the roads have been cut into the terrain, before its lighting is worked out. */
export function placeRamps() {
  const counts = {};
  for (const { road, at, size, name } of STUNT_JUMPS) {
    const site = findSite(roadById[road], at, RAMP_SIZES[size]);
    if (!site) continue;
    counts[road] = (counts[road] || 0) + 1;
    const ramp = { id: `${road}-${counts[road]}`, name, ...RAMP_SIZES[size], ...site };
    ramps.push(ramp);
    grade(ramp);
    makeSolid(ramp);
    for (const ox of [-20, 0, 20]) {
      for (const oz of [-20, 0, 20]) {
        const key = hashKey(ramp.x + ox, ramp.z + oz);
        if (!rampHash.has(key)) rampHash.set(key, new Set());
        rampHash.get(key).add(ramp);
      }
    }
  }
}

function findSite(R, at, size) {
  let best = null;
  const from = Math.round(R.n * (at - SEARCH));
  const to = Math.round(R.n * (at + SEARCH));
  for (let i = from; i <= to; i++) {
    if (!R.closed && (i < 30 || i > R.n - 60)) continue;
    for (const side of [-1, 1]) {
      const site = siteAt(R, R.w(i), side, size);
      if (site && (!best || site.cost < best.cost)) best = site;
    }
  }
  return best;
}

function siteAt(R, i, side, { w, l, target }) {
  const offset = side * (R.hw + EDGE_GAP + w / 2);
  const [sx, sz] = [R.tx[i], R.tz[i]];
  const x = R.x[i] + sz * offset;
  const z = R.z[i] - sx * offset;
  if (Math.hypot(x, z) < CITY.r + 40) return null;
  if (ramps.some(q => Math.hypot(q.x - x, q.z - z) < APART)) return null;

  let bend = 0;
  const ahead = Math.ceil((l + target * 0.8) / R.step);
  for (let q = -10; q < ahead; q++) bend = Math.max(bend, Math.abs(R.k[R.w(i + q)]));
  if (bend > 0.006) return null;

  let cost = bend * 900;
  for (let f = -RUN_UP; f <= l / 2 + target * OVERSHOOT; f += 7) {
    const [px, pz] = [x + sx * f, z + sz * f];
    if (forecourtHeight(px, pz, 6) !== null) return null;
    if (distanceToOtherRoads(R, px, pz) < (Math.abs(f) < l ? 14 : 3)) return null;
    const land = terrainHeight(px, pz);
    const toMove = Math.abs(land - levelAt(R, i, f));
    if (land < 2.5 || toMove > (f > target ? 14 : 7)) return null;
    cost += toMove;
  }
  return { x, z, sx, sz, y: levelAt(R, i, -l / 2), road: R, index: i, cost };
}

/** Height of the graded land `along` metres past sample `i` of the road. */
function levelAt(R, i, along) {
  const f = along / R.step;
  const n = Math.floor(f);
  return lerp(R.y[R.w(i + n)], R.y[R.w(i + n + 1)], f - n) - SHOULDER;
}

/** Levels the way in and the landing with the road, and eases both back into the land around. */
function grade(ramp) {
  const { x, z, l, w, target, road, index } = ramp;
  const from = -RUN_UP;
  const to = l / 2 + target * OVERSHOOT;
  const reach = Math.ceil((to + 40) / CELL);
  const ci = Math.round((x + HALF) / CELL);
  const cj = Math.round((z + HALF) / CELL);
  for (let j = Math.max(cj - reach, 0); j <= Math.min(cj + reach, GRID - 1); j++) {
    for (let i = Math.max(ci - reach, 0); i <= Math.min(ci + reach, GRID - 1); i++) {
      const k = j * GRID + i;
      if (roadDistance[k] < 1.5) continue;
      const { along, across } = toRamp(ramp, i * CELL - HALF, j * CELL - HALF);
      const outside = Math.hypot(
        Math.max(from - along, 0, along - to),
        Math.max(Math.abs(across) - w / 2, 0),
      );
      if (outside > 32) continue;
      const level = levelAt(road, index, clamp(along, from, to));
      const verge = clamp(Math.abs(height[k] - level) * 2, 6, 28);
      height[k] = lerp(height[k], level, 1 - smoothstep(3, 3 + verge, outside));
      roadDistance[k] = Math.min(roadDistance[k], Math.max(outside, 1.5));
    }
  }
}

/** The back and sides stop a car that is not on the deck itself. */
function makeSolid(ramp) {
  const { x, z, sx, sz, w, l, h, y } = ramp;
  const point = (along, across) => [
    x + sx * along * l + sz * across * w,
    z + sz * along * l - sx * across * w,
  ];
  const wall = ([ax, az], [bx, bz], top) =>
    addObstacle({ t: 1, x: (ax + bx) / 2, z: (az + bz) / 2, ax, az, bx, bz, y: y + top, ramp });
  wall(point(0.5, -0.5), point(0.5, 0.5), h - 0.9);
  for (const across of [-0.5, 0.5]) {
    for (let k = 1; k < 4; k++) {
      const top = deckHeight(h, k / 4);
      if (top > 0.5) wall(point(k / 4 - 0.5, across), point((k + 1) / 4 - 0.5, across), top);
    }
  }
}

/** Where a point is in a ramp's own frame: metres `along` it from the middle, and `across`. */
export function toRamp(ramp, x, z) {
  const dx = x - ramp.x;
  const dz = z - ramp.z;
  return { along: dx * ramp.sx + dz * ramp.sz, across: dx * ramp.sz - dz * ramp.sx };
}

/** The ramp whose deck covers a point, if any. */
export function rampAt(x, z) {
  for (const ramp of rampHash.get(hashKey(x, z)) || []) {
    const { along, across } = toRamp(ramp, x, z);
    if (Math.abs(along) < ramp.l / 2 && Math.abs(across) < ramp.w / 2) return ramp;
  }
  return null;
}

/** Height of a ramp's deck under a point, or null when there is no ramp there. */
export function rampHeight(x, z) {
  const ramp = rampAt(x, z);
  return ramp && ramp.y + deckHeight(ramp.h, toRamp(ramp, x, z).along / ramp.l + 0.5);
}

/** True where a tree, post or rail would stand in the way of a jump. */
export function inJumpLane(x, z, margin = 2) {
  return ramps.some(ramp => {
    const { along, across } = toRamp(ramp, x, z);
    return (
      Math.abs(across) < ramp.w / 2 + margin &&
      along > -ramp.l / 2 - RUN_UP &&
      along < ramp.l / 2 + ramp.target * OVERSHOOT
    );
  });
}

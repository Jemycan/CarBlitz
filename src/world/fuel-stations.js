/**
 * Picks a level spot beside the road for each fuel station and flattens a forecourt there.
 */
import { FUEL_STATIONS } from '../config/fuel.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { CELL, GRID, HALF } from './constants.js';
import { height, roadDistance, terrainHeight } from './heightfield.js';
import { distanceToOtherRoads, roadById } from './road-network.js';

export const fuelStations = [];

export const FORECOURT = { halfLength: 21, halfDepth: 11 };
const GAP = 1.5; // from the road's edge line to the forecourt
const SEARCH = 0.09; // how far along the road, as a share of it, a station may move to find level ground
const SLAB_DROP = 0.12; // terrain sits this far below the concrete

/** Call once the roads have been cut into the terrain. */
export function placeFuelStations() {
  for (const { road, at, name } of FUEL_STATIONS) {
    const site = findSite(roadById[road], at);
    if (!site) continue;
    fuelStations.push({ ...site, name });
    level(site);
  }
}

/** Position in a station's own frame: `along` the road and `out` away from it. */
export function toForecourt(s, x, z) {
  const dx = x - s.x;
  const dz = z - s.z;
  return { along: dx * s.tx + dz * s.tz, out: dx * s.ox + dz * s.oz };
}

/** Height of the concrete under a point, or null when the point is not on a forecourt. */
export function forecourtHeight(x, z, margin = 0) {
  for (const s of fuelStations) {
    if (Math.abs(x - s.x) > 28 || Math.abs(z - s.z) > 28) continue;
    const { along, out } = toForecourt(s, x, z);
    if (Math.abs(along) > FORECOURT.halfLength + margin || Math.abs(out) > FORECOURT.halfDepth + margin) {
      continue;
    }
    return s.y + s.grade * along;
  }
  return null;
}

function findSite(R, at) {
  let best = null;
  const from = Math.round(R.n * (at - SEARCH));
  const to = Math.round(R.n * (at + SEARCH));
  for (let i = from; i <= to; i++) {
    for (const side of [-1, 1]) {
      const site = siteAt(R, R.w(i), side);
      if (site && (!best || site.cost < best.cost)) best = site;
    }
  }
  return best;
}

function siteAt(R, i, side) {
  const reach = Math.ceil(FORECOURT.halfLength / R.step);
  const a = R.w(i - reach);
  const b = R.w(i + reach);
  const grade = (R.y[b] - R.y[a]) / (2 * reach * R.step);
  let bend = 0;
  for (let q = -reach; q <= reach; q++) bend = Math.max(bend, Math.abs(R.k[R.w(i + q)]));
  if (Math.abs(grade) > 0.045 || bend > 0.004) return null;

  const offset = side * (R.hw + GAP + FORECOURT.halfDepth);
  const [tx, tz] = [R.tx[i], R.tz[i]];
  const [ox, oz] = [tz * side, -tx * side];
  const x = R.x[i] + tz * offset;
  const z = R.z[i] - tx * offset;
  if (Math.abs(x) < 345 && Math.abs(z) < 305) return null; // leave the city alone
  let cost = Math.abs(grade) * 60 + bend * 400;
  for (const u of [-34, -17, 0, 17, 34]) {
    for (const w of [-8, 6, 20]) {
      const px = x + tx * u + ox * w;
      const pz = z + tz * u + oz * w;
      if (distanceToOtherRoads(R, px, pz) < 12) return null;
      const h = terrainHeight(px, pz);
      if (h < 2.5) return null;
      cost += Math.abs(h - R.y[i] - grade * u) / 8;
    }
  }
  return { x, z, y: R.y[i], tx, tz, ox, oz, grade, road: R, cost };
}

/** Flattens the terrain under the forecourt and eases it back into the hillside. */
function level(s) {
  const reach = Math.ceil(70 / CELL);
  const ci = Math.round((s.x + HALF) / CELL);
  const cj = Math.round((s.z + HALF) / CELL);
  for (let j = cj - reach; j <= cj + reach; j++) {
    for (let i = ci - reach; i <= ci + reach; i++) {
      const k = j * GRID + i;
      const { along, out } = toForecourt(s, i * CELL - HALF, j * CELL - HALF);
      const outside = Math.hypot(
        Math.max(0, Math.abs(along) - FORECOURT.halfLength),
        Math.max(0, Math.abs(out) - FORECOURT.halfDepth),
      );
      const onVerge = roadDistance[k] < 3 && outside > 0;
      if (onVerge) continue;
      const target = s.y + s.grade * along - SLAB_DROP;
      const verge = clamp(Math.abs(height[k] - target) * 2, 8, 50);
      const blend = 1 - smoothstep(4, 4 + verge, outside);
      height[k] = lerp(height[k], target, blend);
      if (outside < 7) roadDistance[k] = Math.min(roadDistance[k], outside);
    }
  }
}

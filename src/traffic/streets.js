/**
 * The road network as traffic sees it: positions along a road, lanes, and a graph of junctions.
 */
import { clamp, lerp } from '../core/math.js';
import { CITY_STREETS, findCityCrossings, nearestSample } from '../world/city-crossings.js';
import { junctions } from '../world/junctions.js';
import { roadById } from '../world/road-network.js';

/** Filled by buildStreetGraph, once the roads exist. */
export const cityStreets = [];

/** Writes the point `s` metres along road R, `side` metres left of centre, into `out`. */
export function pointAt(R, s, side, out) {
  const q = R.closed ? (((s / R.step) % R.n) + R.n) % R.n : clamp(s / R.step, 0, R.n - 1.001);
  const i = q | 0;
  const j = R.closed ? (i + 1) % R.n : i + 1;
  const t = q - i;
  out.tx = lerp(R.tx[i], R.tx[j], t);
  out.tz = lerp(R.tz[i], R.tz[j], t);
  out.x = lerp(R.x[i], R.x[j], t) + out.tz * side;
  out.z = lerp(R.z[i], R.z[j], t) - out.tx * side;
  out.y = lerp(R.y[i], R.y[j], t);
  out.slope = (R.y[j] - R.y[i]) / R.step;
  return out;
}

/** Distance along R of the sample nearest to a point, and how far away that sample is. */
export function nearestOn(R, x, z) {
  const { index, distance } = nearestSample(R, x, z);
  return { s: index * R.step, distance };
}

/** Right-hand lane, as a distance from the centre. Four-lane roads leave the inner lane free. */
export const laneOffset = R => R.hw * (R.hw > 8 ? 0.75 : 0.48);

const spot = {};
export const isCityStreet = (R, s) => {
  pointAt(R, s, 0, spot);
  return Math.abs(spot.x) < 272 && Math.abs(spot.z) < 232;
};

/**
 * Every junction: where it is, the roads through it as [road, s], whether it has lights, and
 * which cars are crossing it now. The first road has priority outside the city.
 */
export const nodes = [];
const nodesOnRoad = new Map();

export function buildStreetGraph() {
  cityStreets.splice(0, Infinity, ...CITY_STREETS.map(id => roadById[id]));
  nodes.length = 0;
  nodesOnRoad.clear();
  for (const { x, z, on, signals } of findCityCrossings()) {
    nodes.push({ x, z, on: on.map(([R, i]) => [R, i * R.step]), signals, city: true, busy: [] });
  }
  for (const J of junctions)
    nodes.push({ x: J.x, z: J.z, on: J.roads, signals: false, city: false, busy: [] });
  for (const node of nodes) {
    for (const [R, s] of node.on) {
      if (!nodesOnRoad.has(R)) nodesOnRoad.set(R, []);
      nodesOnRoad.get(R).push({ node, s });
    }
  }
}

/** The next junction for something at `s` heading `dir`: { node, distance }, or null. */
export function nextNode(R, s, dir) {
  let found = null;
  let best = Infinity;
  for (const q of nodesOnRoad.get(R) || []) {
    let d = (q.s - s) * dir;
    if (R.closed) d = ((d % R.len) + R.len) % R.len;
    if (d > -1 && d < best) {
      best = d;
      found = q.node;
    }
  }
  return found && { node: found, distance: best };
}

export function nearestNode(x, z, reach = Infinity) {
  let best = reach;
  let found = null;
  for (const node of nodes) {
    const d = Math.hypot(node.x - x, node.z - z);
    if (d < best) {
      best = d;
      found = node;
    }
  }
  return found && { node: found, distance: best };
}

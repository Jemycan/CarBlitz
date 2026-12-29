/**
 * Shortest way along the roads between two places.
 *
 * Every centreline sample (one each four metres or so) is a node, joined to its neighbours on the same
 * road and to any other road that passes through the same spot. That covers every junction on the
 * island, in the city and outside it, without having to know what kind it is.
 */
import { hashKey, roads, segmentHash } from './road-network.js';

const SAME_SPOT = 5; // metres between two centrelines that count as a crossing
const SAME_LEVEL = 2; // metres of height, so a road over another does not count
const TURN_COST = 15; // metres of detour that are worth one turning fewer
const EFFORT = { road: 1, street: 1, track: 1.4, dirt: 1.45 }; // tarmac is preferred to a trail

let first = null; // index of each road's first node
let owner; // road of each node
let links; // node -> [node, metres, node, metres...] onto other roads

const sampleOf = node => node - first[owner[node]];
const placeOf = node => {
  const R = roads[owner[node]];
  const i = sampleOf(node);
  return { x: R.x[i], z: R.z[i] };
};

function build() {
  first = [];
  let count = 0;
  for (const R of roads) {
    first.push(count);
    count += R.n;
  }
  owner = new Uint8Array(count);
  links = new Map();
  roads.forEach((R, r) => owner.fill(r, first[r], first[r] + R.n));
  roads.forEach((R, r) => {
    for (let i = 0; i < R.n; i++) {
      const near = segmentHash.get(hashKey(R.x[i], R.z[i])) || [];
      for (let k = 0; k < near.length; k += 2) {
        if (near[k] === r) continue;
        const O = roads[near[k]];
        const j = near[k + 1];
        const gap = Math.hypot(O.x[j] - R.x[i], O.z[j] - R.z[i]);
        if (gap > SAME_SPOT || Math.abs(O.y[j] - R.y[i]) > SAME_LEVEL) continue;
        join(first[r] + i, first[near[k]] + j, gap);
        join(first[near[k]] + j, first[r] + i, gap);
      }
    }
  });
}

function join(from, to, gap) {
  if (!links.has(from)) links.set(from, []);
  links.get(from).push(to, gap + TURN_COST);
}

/** The place on any road nearest to a point: { x, z, road, index, node, distance }. */
export function nearestRoadPoint(x, z) {
  if (!first) build();
  let best = Infinity;
  let found = null;
  roads.forEach((road, r) => {
    for (let i = 0; i < road.n; i++) {
      const d = (road.x[i] - x) ** 2 + (road.z[i] - z) ** 2;
      if (d >= best) continue;
      best = d;
      found = { x: road.x[i], z: road.z[i], road, index: i, node: first[r] + i };
    }
  });
  found.distance = Math.sqrt(best);
  return found;
}

/** A queue that always hands back the node with the least cost. */
class Frontier {
  constructor() {
    this.nodes = [];
    this.costs = [];
  }
  get empty() {
    return this.nodes.length === 0;
  }
  push(node, cost) {
    const { nodes, costs } = this;
    let i = nodes.length;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (costs[up] <= cost) break;
      nodes[i] = nodes[up];
      costs[i] = costs[up];
      i = up;
    }
    nodes[i] = node;
    costs[i] = cost;
  }
  pop() {
    const { nodes, costs } = this;
    const top = nodes[0];
    const node = nodes.pop();
    const cost = costs.pop();
    const n = nodes.length;
    if (!n) return top;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child >= n) break;
      if (child + 1 < n && costs[child + 1] < costs[child]) child++;
      if (costs[child] >= cost) break;
      nodes[i] = nodes[child];
      costs[i] = costs[child];
      i = child;
    }
    nodes[i] = node;
    costs[i] = cost;
    return top;
  }
}

/** Points along the way from one place to another, or null when no road joins them. */
export function findRoute(from, to) {
  const start = nearestRoadPoint(from.x, from.z).node;
  const goal = nearestRoadPoint(to.x, to.z).node;
  const target = placeOf(goal);
  const cost = new Float32Array(owner.length).fill(Infinity);
  const cameFrom = new Int32Array(owner.length).fill(-1);
  const done = new Uint8Array(owner.length);
  const frontier = new Frontier();
  const guess = node => {
    const p = placeOf(node);
    return Math.hypot(p.x - target.x, p.z - target.z);
  };
  const reach = (node, previous, total) => {
    if (total >= cost[node]) return;
    cost[node] = total;
    cameFrom[node] = previous;
    frontier.push(node, total + guess(node));
  };

  reach(start, -1, 0);
  while (!frontier.empty) {
    const node = frontier.pop();
    if (node === goal) return trace(goal, cameFrom);
    if (done[node]) continue;
    done[node] = 1;
    const R = roads[owner[node]];
    const i = sampleOf(node);
    for (const step of [-1, 1]) {
      const j = R.w(i + step);
      if (j !== i) reach(node - i + j, node, cost[node] + R.step * EFFORT[R.kind]);
    }
    const others = links.get(node);
    for (let k = 0; others && k < others.length; k += 2) reach(others[k], node, cost[node] + others[k + 1]);
  }
  return null;
}

function trace(goal, cameFrom) {
  const points = [];
  for (let node = goal; node >= 0; node = cameFrom[node]) points.push(placeOf(node));
  return points.reverse();
}

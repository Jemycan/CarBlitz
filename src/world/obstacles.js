/**
 * Static collision shapes in a spatial hash: circles, barrier segments and boxes.
 */
import { HALF, SIZE } from './constants.js';

// static obstacles for collision: circles (trees, rocks, poles), segments (barriers), boxes (buildings)
const BUCKET = 16;

const BUCKET_COLS = SIZE / BUCKET + 2;

const buckets = new Map();

const bucketKey = (x, z) => (((z + HALF) / BUCKET) | 0) * BUCKET_COLS + (((x + HALF) / BUCKET) | 0);

/** Every box, for drawing the city on the map. */
export const buildings = [];

/** Metres from its centre to its furthest point. */
function reachOf(o) {
  if (o.t === 2) return Math.hypot(o.a, o.b);
  return o.t === 1 ? Math.hypot(o.bx - o.ax, o.bz - o.az) / 2 + 1 : o.r;
}

export function addObstacle(o) {
  if (o.t === 2) buildings.push(o);
  const r = reachOf(o);
  const ks = new Set();
  const e = r + 3;

  for (let x = o.x - e; x < o.x + e + BUCKET; x += BUCKET) {
    for (let z = o.z - e; z < o.z + e + BUCKET; z += BUCKET) {
      ks.add(bucketKey(Math.min(x, o.x + e), Math.min(z, o.z + e)));
    }
  }

  for (const k of ks) {
    let l = buckets.get(k);
    if (!l) buckets.set(k, (l = []));
    l.push(o);
  }

  return o;
}

export const obstaclesAt = (x, z) => buckets.get(bucketKey(x, z));

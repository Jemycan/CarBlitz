/**
 * Where the city streets really cross. Streets bend, so nothing may assume a tidy grid: traffic
 * lights, drivers and people all take their crossings from here.
 */
import { roadById } from './road-network.js';

export const CITY_STREETS = ['ns', 'ew', 'city', 'st1', 'st2', 'st3', 'st4'];
const RING = 'city';
const SAME_CROSSING = 14;

/** Index of the sample of road R nearest to a point, and how far away it is. */
export function nearestSample(R, x, z) {
  let best = Infinity;
  let index = 0;
  for (let i = 0; i < R.n; i++) {
    const d = (R.x[i] - x) ** 2 + (R.z[i] - z) ** 2;
    if (d < best) {
      best = d;
      index = i;
    }
  }
  return { index, distance: Math.sqrt(best) };
}

/** Every crossing as { x, z, on: [[road, sample], [road, sample]], signals }. Needs the roads built. */
export function findCityCrossings() {
  const found = [];
  const streets = CITY_STREETS.map(id => roadById[id]);
  streets.forEach((A, a) => {
    for (const B of streets.slice(a + 1)) {
      for (let i = 0; i < A.n; i++) {
        if (Math.abs(A.x[i]) > 280 || Math.abs(A.z[i]) > 240) continue;
        if (nearestSample(B, A.x[i], A.z[i]).distance > 3) continue;
        if (found.some(q => Math.hypot(q.x - A.x[i], q.z - A.z[i]) < SAME_CROSSING)) continue;
        let j = i;
        for (let k = -3; k <= 3; k++) {
          const n = A.w(i + k);
          if (nearestSample(B, A.x[n], A.z[n]).distance < nearestSample(B, A.x[j], A.z[j]).distance) j = n;
        }
        const [x, z] = [A.x[j], A.z[j]];
        found.push({
          x,
          z,
          on: [
            [A, j],
            [B, nearestSample(B, x, z).index],
          ],
          signals: A.id !== RING && B.id !== RING, // the ring road only has side streets joining it
        });
      }
    }
  });
  return found;
}

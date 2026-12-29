/**
 * Raised pavements in the city: a signed distance from the kerb.
 */
import { nearRoad, roadById } from './road-network.js';

// pavement field: > 0 where there is raised pavement (m from the kerb), inside the ring or a strip beside it
const FIELD = 160;

const insideRing = new Uint8Array(FIELD * FIELD);

let ringReady = false;

export const inRing = (x, z) => {
  const i = Math.round(x / 4) + 80;
  const j = Math.round(z / 4) + 80;

  return i >= 0 && j >= 0 && i < FIELD && j < FIELD && insideRing[j * FIELD + i] === 1;
};

export function bakeRing() {
  const R = roadById.city;
  for (let j = 0; j < FIELD; j++) {
    for (let i = 0; i < FIELD; i++) {
      const x = (i - 80) * 4;
      const z = (j - 80) * 4;

      let c = false;
      for (let a = 0, b = R.n - 1; a < R.n; b = a++) {
        if (
          R.z[a] > z !== R.z[b] > z &&
          x < ((R.x[b] - R.x[a]) * (z - R.z[a])) / (R.z[b] - R.z[a]) + R.x[a]
        ) {
          c = !c;
        }
      }

      insideRing[j * FIELD + i] = c ? 1 : 0;
    }
  }

  ringReady = true;
}

export function pavementDepth(x, z, e) {
  if (!ringReady || Math.abs(x) > 300 || Math.abs(z) > 262) return -9;
  if (e === undefined) {
    const r = nearRoad(x, z, 26);
    e = r ? Math.abs(r.d) - r.road.hw : 19;
  }

  return inRing(x, z) ? e - 0.3 : Math.min(e - 0.3, 4.9 - e);
}

// Half-metre cells of pavementDepth in 5 cm steps, filled in as people walk over them.
const CELL = 0.5;
const COLUMNS = 600 / CELL;
const ROWS = 524 / CELL;
const EMPTY = -128;
const depthCells = new Int8Array(COLUMNS * ROWS).fill(EMPTY);

/** pavementDepth, near enough for feet and a hundred times cheaper. */
export function pavementNear(x, z) {
  const i = Math.floor((x + 300) / CELL);
  const j = Math.floor((z + 262) / CELL);
  if (i < 0 || j < 0 || i >= COLUMNS || j >= ROWS) return -9;
  const k = j * COLUMNS + i;
  if (depthCells[k] === EMPTY) {
    const depth = pavementDepth((i + 0.5) * CELL - 300, (j + 0.5) * CELL - 262);
    depthCells[k] = Math.max(-127, Math.min(127, Math.round(depth * 20)));
  }
  return depthCells[k] / 20;
}

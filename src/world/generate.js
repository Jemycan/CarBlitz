/**
 * Builds the island: raises terrain, erodes it, lays roads and bakes the lookup maps.
 */
import { ROAD_MAP } from '../config/roads.js';
import { clamp, noise, ridged } from '../core/math.js';
import { biomeWeights, rawHeight } from './biomes.js';
import { CELL, CITY, GRID, HALF } from './constants.js';
import { erode, settle } from './erosion.js';
import { placeFuelStations } from './fuel-stations.js';
import { biomeMap, height, normalMap, roadDistance, underRoad } from './heightfield.js';
import { findJunctions, shapeJunctions } from './junctions.js';
import { bakeRing } from './pavement.js';
import { placeRamps } from './ramps.js';
import { RoadCarver, levelRoad } from './road-levels.js';
import { buildRoad, indexRoad, roads } from './road-network.js';

export async function generateIsland(progress) {
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) height[j * GRID + i] = rawHeight(i * CELL - HALF, j * CELL - HALF);
    if (j % 90 === 0) await progress((j / GRID) * 0.42, 'Raising mountains');
  }

  await progress(0.42, 'Running rivers');
  for (let k = 0; k < 4; k++) {
    erode(height, 70000, 77 + k);
    await progress(0.43 + k * 0.015, 'Running rivers');
  }

  {
    const lim = new Float32Array(GRID * GRID);
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const X = i * CELL - HALF;
        const Z = j * CELL - HALF;
        const d = X > 500 ? biomeWeights(X, Z)[0] : 0;

        lim[j * GRID + i] = CELL * (0.95 + d * 1.3 + noise(X * 0.012, Z * 0.012) * 0.3);
      }
    }

    settle(height, 5, lim);
  }

  const base = height.slice();
  for (const def of ROAD_MAP) buildRoad(def);
  findJunctions();
  const carver = new RoadCarver(base);
  for (const [i, R] of roads.entries()) {
    levelRoad(R);
    indexRoad(R);
    carver.add(R);
    await progress(0.5 + (i / roads.length) * 0.3, 'Laying ' + R.name);
  }
  shapeJunctions();
  carver.finish();
  placeFuelStations();
  placeRamps();

  // break up slopes and road cuttings with ledges and gullies
  const cut = new Float32Array(GRID * GRID);
  for (let j = 2; j < GRID - 2; j++) {
    for (let i = 2; i < GRID - 2; i++) {
      const k = j * GRID + i;
      const x = i * CELL - HALF;
      const z = j * CELL - HALF;
      const e = roadDistance[k];

      if (height[k] < 2 || e < 5 || Math.hypot(x, z) < CITY.r + 40) continue;
      const sl = Math.hypot(base[k + 1] - base[k - 1], base[k + GRID] - base[k - GRID]) / (2 * CELL);
      const rs = Math.hypot(height[k + 1] - height[k - 1], height[k + GRID] - height[k - GRID]) / (2 * CELL);
      const m = Math.max(sl, rs);

      if (m < 0.22) continue;
      const amp = clamp((m - 0.22) * 1.8) * clamp((e - 5) / 22) * 5.5;
      cut[k] = (ridged(x * 0.021, z * 0.021, 4) - 0.42) * amp;
      cut[k] += noise(x * 0.07, z * 0.07) * 0.5 * amp * 0.35;
    }
  }

  for (let k = 0; k < GRID * GRID; k++) height[k] += cut[k];
  // biome map, and normals + ambient occlusion baked per cell
  const bl = new Float32Array(GRID * GRID);
  const tmp = new Float32Array(GRID * GRID);
  const B = 7; // box blur for AO

  for (let j = 0; j < GRID; j++) {
    let s = 0;
    for (let i = -B; i < GRID; i++) {
      s += height[j * GRID + Math.min(GRID - 1, i + B)];
      if (i - B - 1 >= 0) s -= height[j * GRID + i - B - 1];
      else if (i > 0) s -= 0;
      if (i >= 0) tmp[j * GRID + i] = s / (Math.min(GRID - 1, i + B) - Math.max(0, i - B) + 1);
    }
  }

  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      let s = 0;
      let c = 0;
      for (let q = -B; q <= B; q += 2) {
        const jj = clamp(j + q, 0, GRID - 1);
        s += tmp[jj * GRID + i];
        c++;
      }

      bl[j * GRID + i] = s / c;
    }
  }

  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const k = j * GRID + i;
      const x = i * CELL - HALF;
      const z = j * CELL - HALF;
      const [d, s, t] = biomeWeights(x, z);

      biomeMap[k * 4] = d * 255;
      biomeMap[k * 4 + 1] = s * 255;
      biomeMap[k * 4 + 2] = t * 255;
      biomeMap[k * 4 + 3] = underRoad[k] ? 0 : Math.max(1, clamp(roadDistance[k] / 30) * 255);
      const hx = height[k + (i < GRID - 1 ? 1 : 0)] - height[k - (i ? 1 : 0)];
      const hz = height[k + (j < GRID - 1 ? GRID : 0)] - height[k - (j ? GRID : 0)];
      const l = Math.hypot(hx, 2 * CELL, hz);

      normalMap[k * 4] = ((-hx / l) * 0.5 + 0.5) * 255;
      normalMap[k * 4 + 1] = ((-hz / l) * 0.5 + 0.5) * 255;
      normalMap[k * 4 + 2] = clamp(1 - (bl[k] - height[k]) * 0.028, 0.3, 1) * 255;
      normalMap[k * 4 + 3] = 255;
    }

    if (j % 200 === 0) await progress(0.8 + (j / GRID) * 0.2, 'Painting biomes');
  }

  bakeRing();
}

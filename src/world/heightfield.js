/**
 * The baked island: terrain height, biome weights, normals and distance to the nearest road.
 */
import { clamp } from '../core/math.js';
import { CELL, GRID, HALF } from './constants.js';

export const height = new Float32Array(GRID * GRID);

export const biomeMap = new Uint8Array(GRID * GRID * 4);

export const normalMap = new Uint8Array(GRID * GRID * 4);

/** 1 where a road surface hides the ground completely, so the ground need not be drawn there. */
export const underRoad = new Uint8Array(GRID * GRID);

export const roadDistance = new Float32Array(GRID * GRID).fill(99);

export function terrainHeight(x, z) {
  // matches the mesh triangles exactly
  const gx = clamp((x + HALF) / CELL, 0, GRID - 1.001);
  const gz = clamp((z + HALF) / CELL, 0, GRID - 1.001);
  const i = gx | 0;
  const j = gz | 0;
  const u = gx - i;
  const v = gz - j;
  const k = j * GRID + i;

  const a = height[k];
  const b = height[k + 1];
  const c = height[k + GRID];
  const d = height[k + GRID + 1];

  return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

export const biomeChannel = (x, z, c) =>
  biomeMap[
    (clamp(Math.round((z + HALF) / CELL), 0, GRID - 1) * GRID +
      clamp(Math.round((x + HALF) / CELL), 0, GRID - 1)) *
      4 +
      c
  ] / 255;

export const biomeAt = (x, z) => [biomeChannel(x, z, 0), biomeChannel(x, z, 1), biomeChannel(x, z, 2)];

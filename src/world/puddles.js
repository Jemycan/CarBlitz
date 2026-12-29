/**
 * Standing water on the roads. The road shader and the tyres read the same noise, so the puddles
 * a car splashes through and slides on are the ones on screen.
 */
import { clamp, lerp, smoothstep } from '../core/math.js';
import { nearRoad } from './road-network.js';

/** Weather as the physics sees it. `wet` runs from 0 to 1 and lags behind the rain. */
export const environment = { wet: 0 };

let noise = null; // RGBA bytes
let size = 0;

export function setPuddleNoise(pixels, width) {
  noise = pixels;
  size = width;
}

/** One channel of the repeating noise texture, smoothed between pixels like the GPU does it. */
function sample(u, v, channel) {
  const x = (u - Math.floor(u)) * size - 0.5;
  const y = (v - Math.floor(v)) * size - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const at = (i, j) => noise[(((j + size) % size) * size + ((i + size) % size)) * 4 + channel] / 255;
  const top = lerp(at(x0, y0), at(x0 + 1, y0), x - x0);
  const low = lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), x - x0);
  return lerp(top, low, y - y0);
}

/** How deep in standing water a point on a road is, 0..1. Mirrors `pud` in render/road-mesh.js. */
export function puddleAt(x, z) {
  if (!noise || environment.wet < 0.1) return 0;
  const near = nearRoad(x, z, 14);
  if (!near || Math.abs(near.d) > near.road.hw) return 0;
  const broad = sample(x / 140, z / 140, 0);
  const middle = sample(x / 37, z / 37, 0);
  const fine = sample(x / 9, z / 9, 1);
  const lane = (Math.abs(Math.abs(near.d) - near.road.hw * 0.5) - 0.8) * 1.6; // worn wheel paths
  const level = broad * 0.5 + middle * 0.42 + fine * 0.12 + Math.exp(-lane * lane) * 0.09;
  return clamp(environment.wet) * smoothstep(0.575, 0.655, level);
}

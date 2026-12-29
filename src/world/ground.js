/**
 * The one ground query physics uses: height, surface and normal under a point.
 */
import { clamp, lerp, noise } from '../core/math.js';
import { CITY, KERB_HEIGHT, SURFACE, SURFACE_INFO } from './constants.js';
import { forecourtHeight } from './fuel-stations.js';
import { biomeChannel, terrainHeight } from './heightfield.js';
import { junctionAt } from './junctions.js';
import { pavementDepth } from './pavement.js';
import { rampHeight } from './ramps.js';
import { nearRoad } from './road-network.js';

export function ground(x, z, o) {
  // fills o.h, o.s (surface id), o.road, o.e (metres outside the road edge)
  const r = nearRoad(x, z, 14);
  o.road = null;
  o.e = 99;
  let h;
  let s;
  let kb = 0;
  let J;
  if (r) {
    const e = Math.abs(r.d) - r.road.hw;
    o.e = e;
    if (e < 1.4) {
      h = r.y;
      s = r.road.kind === 'dirt' ? SURFACE.DIRT : biomeChannel(x, z, 1) > 0.6 ? SURFACE.ICE : SURFACE.ASPHALT;
      o.road = r.road;
      if (r.road.kind === 'track' && e > 0) h += 0.03 * Math.abs(Math.sin(r.i * 6 + r.t * 6));
    } else if (e < 8 && (J = junctionAt(x, z))) {
      h = J.y;
      s = J.kind === 'dirt' ? SURFACE.DIRT : biomeChannel(x, z, 1) > 0.6 ? SURFACE.ICE : SURFACE.ASPHALT;
      o.road = r.road;
      o.e = 0;
    } else if (e < 3) {
      h = lerp(r.y, terrainHeight(x, z), (e - 1.4) / 1.6);
    } else h = terrainHeight(x, z);
  } else h = terrainHeight(x, z);
  if (o.e > 1.4) {
    const slab = forecourtHeight(x, z);
    if (slab !== null) {
      h = slab;
      s = SURFACE.ASPHALT;
    }
  }
  if (Math.abs(x) < 300 && Math.abs(z) < 262) {
    const f = pavementDepth(x, z, o.e === 99 ? 19 : o.e);
    if (f > -0.3) {
      const b = Math.max(h, 21.02);
      kb = Math.max(h, 21.02 + KERB_HEIGHT * clamp((f + 0.3) / 0.55)) - b;
      h = b + kb;
    }
  }

  if (s === undefined) {
    const d = biomeChannel(x, z, 0);
    const sn = biomeChannel(x, z, 1);
    const t = biomeChannel(x, z, 2);

    s =
      sn > 0.5
        ? SURFACE.SNOW
        : d > 0.5
          ? SURFACE.SAND
          : h < 4 || (t > 0.8 && h < 6)
            ? SURFACE.SAND
            : Math.hypot(x, z) < CITY.r - 40
              ? SURFACE.ASPHALT
              : SURFACE.GRASS;
  }

  const deck = rampHeight(x, z);
  if (deck !== null && deck > h) {
    h = deck;
    s = SURFACE.ASPHALT;
  }

  const b = SURFACE_INFO[s].bump;
  if (b) h += b * noise(x * 0.9, z * 0.9) + b * 0.5 * noise(x * 2.3, z * 2.3);
  o.h = h;
  o.b = h - kb;
  o.s = s;
  return o;
}

const probeX = {};

const probeZ = {};

const probeSpare = {};

export function groundWithNormal(x, z, o, n) {
  ground(x, z, o);
  ground(x + 0.6, z, probeX);
  ground(x, z + 0.6, probeZ);
  n.set(o.b - probeX.b, 0.6, o.b - probeZ.b).normalize();
  return o;
}

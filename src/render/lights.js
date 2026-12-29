/**
 * Every fixed light on the island, baked into a grid so a pixel only ever looks at its closest few.
 */
import * as THREE from 'three';
import { HALF, SIZE } from '../world/constants.js';

export const LIGHT_GRID = 512;

const LIGHT_ROW = 256;

const lightList = [null];

export let setLightOn = () => {};

// type 0 bulb, 1 street lamp (cone down), 2 panel (shines along d)
export function addLight(x, y, z, r, c, type = 0, d = [0, -1, 0]) {
  lightList.push({ x, y, z, r, c, type, d });
  return lightList.length - 1;
}

/** Is there already a street lamp shining within `reach` metres of (x, z)? */
export const lampNear = (x, z, reach) =>
  lightList.some(q => q?.type === 1 && Math.hypot(q.x - x, q.z - z) < reach);

export function bakeLights(U) {
  const n = lightList.length;
  const h = Math.ceil(n / LIGHT_ROW);
  const D = new Float32Array(LIGHT_ROW * h * 4); // where each light is, and how far it reaches
  // its colour and type, then where it points. Half floats, which a graphics chip reads much faster
  const C = new Uint16Array(LIGHT_ROW * h * 2 * 4);
  const half = values => values.map(THREE.DataUtils.toHalfFloat);
  const G = new Uint16Array(LIGHT_GRID * 2 * LIGHT_GRID * 4);
  const cs = SIZE / LIGHT_GRID;
  const cells = new Map();

  for (let i = 1; i < n; i++) {
    const q = lightList[i];
    const x = i % LIGHT_ROW;
    const y = (i / LIGHT_ROW) | 0;

    D.set([q.x, q.y, q.z, q.r], (y * LIGHT_ROW + x) * 4);
    C.set(half([...q.c, q.type]), (y * 2 * LIGHT_ROW + x) * 4);
    C.set(half([...q.d, 0]), ((y * 2 + 1) * LIGHT_ROW + x) * 4);
    const lum = q.c[0] * 0.3 + q.c[1] * 0.6 + q.c[2] * 0.1;
    const R = q.r + cs * 0.7;

    for (let b = Math.floor((q.z - R + HALF) / cs); b <= (q.z + R + HALF) / cs; b++) {
      for (let a = Math.floor((q.x - R + HALF) / cs); a <= (q.x + R + HALF) / cs; a++) {
        if (a < 0 || b < 0 || a >= LIGHT_GRID || b >= LIGHT_GRID) continue;
        const X = (a + 0.5) * cs - HALF;
        const Z = (b + 0.5) * cs - HALF;
        const d2 = (X - q.x) ** 2 + (Z - q.z) ** 2;

        if (d2 > R * R) continue;
        const w = (lum * (1 - Math.sqrt(d2) / R)) / (d2 * 0.4 + 14);
        const k = b * LIGHT_GRID + a;

        let l = cells.get(k);
        if (!l) cells.set(k, (l = []));
        l.push([w, i]);
      }
    }
  }

  for (const [k, l] of cells) {
    l.sort((a, b) => b[0] - a[0]);
    const o = (((k / LIGHT_GRID) | 0) * LIGHT_GRID * 2 + (k % LIGHT_GRID) * 2) * 4;
    for (let i = 0; i < Math.min(8, l.length); i++) G[o + i] = l[i][1];
  }

  const tx = (d, w, hh, f, t, i) => {
    const q = new THREE.DataTexture(d, w, hh, f, t);
    q.internalFormat = i;
    q.minFilter = q.magFilter = THREE.NearestFilter;
    q.generateMipmaps = false;
    q.needsUpdate = true;
    return q;
  };

  U.tLI.value = tx(
    G,
    LIGHT_GRID * 2,
    LIGHT_GRID,
    THREE.RGBAIntegerFormat,
    THREE.UnsignedShortType,
    'RGBA16UI',
  );
  U.tLD.value = tx(D, LIGHT_ROW, h, THREE.RGBAFormat, THREE.FloatType, 'RGBA32F');
  U.tLC.value = tx(C, LIGHT_ROW, h * 2, THREE.RGBAFormat, THREE.HalfFloatType, 'RGBA16F');
  setLightOn = (i, on) => {
    const k = ((i / LIGHT_ROW) | 0) * 2 * LIGHT_ROW + (i % LIGHT_ROW);
    C.set(half(on ? lightList[i].c : [0, 0, 0]), k * 4);
    U.tLC.value.needsUpdate = true;
  };

  return n - 1;
}

/**
 * Water erosion and slope settling, which give the hills natural gullies.
 */
import { seededRandom } from '../core/math.js';
import { CELL, CITY, GRID, HALF } from './constants.js';

// water erosion: thousands of drops run downhill, cutting gullies and dropping silt where they slow down
export function erode(H, drops, seed) {
  const R = seededRandom(seed);
  const br = [
    [0, 0, 0.3],
    [1, 0, 0.125],
    [-1, 0, 0.125],
    [0, 1, 0.125],
    [0, -1, 0.125],
    [1, 1, 0.05],
    [-1, 1, 0.05],
    [1, -1, 0.05],
    [-1, -1, 0.05],
  ];

  for (let n = 0; n < drops; n++) {
    let x = 3 + R() * (GRID - 7);
    let y = 3 + R() * (GRID - 7);
    let dx = 0;
    let dy = 0;
    let v = 1;
    let w = 1;
    let sed = 0;
    {
      const X = x * CELL - HALF;
      const Y = y * CELL - HALF;

      if (Math.hypot(X, Y) < CITY.r + 170) continue;
    }

    if (H[(y | 0) * GRID + (x | 0)] < 4) continue;
    for (let k = 0; k < 46; k++) {
      const i = x | 0;
      const j = y | 0;
      const u = x - i;
      const t = y - j;
      const q = j * GRID + i;
      const a = H[q];
      const b = H[q + 1];
      const c = H[q + GRID];
      const d = H[q + GRID + 1];
      const gx = (b - a) * (1 - t) + (d - c) * t;
      const gy = (c - a) * (1 - u) + (d - b) * u;
      const h = a * (1 - u) * (1 - t) + b * u * (1 - t) + c * (1 - u) * t + d * u * t;

      dx = dx * 0.12 - gx * 0.88;
      dy = dy * 0.12 - gy * 0.88;
      const l = Math.hypot(dx, dy);
      if (l < 1e-4) break;
      dx /= l;
      dy /= l;
      const x2 = x + dx;
      const y2 = y + dy;

      if (x2 < 3 || y2 < 3 || x2 > GRID - 4 || y2 > GRID - 4) break;
      const i2 = x2 | 0;
      const j2 = y2 | 0;
      const u2 = x2 - i2;
      const t2 = y2 - j2;
      const q2 = j2 * GRID + i2;
      const h2 =
        H[q2] * (1 - u2) * (1 - t2) +
        H[q2 + 1] * u2 * (1 - t2) +
        H[q2 + GRID] * (1 - u2) * t2 +
        H[q2 + GRID + 1] * u2 * t2;

      const dh = h2 - h;
      const cap = Math.max(-dh, 0.04) * v * w * 2.6;

      if (sed > cap || dh > 0) {
        const m = dh > 0 ? Math.min(dh, sed) : (sed - cap) * 0.22;
        sed -= m;
        H[q] += m * (1 - u) * (1 - t);
        H[q + 1] += m * u * (1 - t);
        H[q + GRID] += m * (1 - u) * t;
        H[q + GRID + 1] += m * u * t;
      } else {
        const m = Math.min((cap - sed) * 0.26, -dh * 0.8);
        sed += m;
        for (const [ox, oy, f] of br) H[q + oy * GRID + ox] -= m * f;
      }

      v = Math.sqrt(Math.max(0.05, Math.min(30, v * v - dh * 1.4)));
      w *= 0.975;
      x = x2;
      y = y2;
      if (h2 < 1) break;
    }
  }
}

// loose material slides until slopes settle
export function settle(H, n, lim) {
  for (let k = 0; k < n; k++) {
    for (let j = 1; j < GRID - 1; j++) {
      for (let i = 1; i < GRID - 1; i++) {
        const q = j * GRID + i;
        const h = H[q];

        let b = 0;
        let bq = 0;
        for (const o of [1, -1, GRID, -GRID]) {
          const d = h - H[q + o];
          if (d > b) {
            b = d;
            bq = q + o;
          }
        }

        const L = lim[q];
        if (b > L) {
          const m = (b - L) * 0.3;
          H[q] -= m;
          H[bq] += m;
        }
      }
    }
  }
}

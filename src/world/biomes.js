/**
 * Which biome is where, and the raw terrain each one produces.
 */
import { fbm, lerp, noise, ridged, smoothstep } from '../core/math.js';
import { CITY } from './constants.js';

export function biomeWeights(x, z) {
  const w = fbm(x * 0.0011 + 5, z * 0.0011, 3) * 420;
  const w2 = fbm(x * 0.0011 - 40, z * 0.0011 + 9, 3) * 420;

  const snow = smoothstep(-620, -1080, z + w);
  const desert = smoothstep(520, 980, x + w2) * (1 - snow);
  const tropic = smoothstep(1050, 1450, z + w2) * (1 - snow) * (1 - desert);

  return [desert, snow, tropic];
}

const seabed = (x, z) => -34 + fbm(x * 0.004, z * 0.004, 3) * 14;

export function rawHeight(x, z) {
  const coast = Math.pow(Math.abs(x) ** 3 + Math.abs(z) ** 3, 1 / 3) + fbm(x * 0.0016, z * 0.0016, 4) * 420;
  const m = smoothstep(2380, 1960, coast);
  if (m === 0) return seabed(x, z);

  const [d, s, t] = biomeWeights(x, z);
  const g = 1 - d - s - t;
  let h = 0;
  if (g > 0) {
    h +=
      g *
      (20 +
        fbm(x * 0.0016, z * 0.0016, 6) * 74 +
        Math.pow(ridged(x * 0.0021 + 9, z * 0.0021 + 4, 5), 2) * 40 +
        fbm(x * 0.009, z * 0.009, 4) * 8);
  }

  if (s > 0) {
    const wx = fbm(x * 0.0022, z * 0.0022, 3) * 130;
    const wz = fbm(x * 0.0022 + 31, z * 0.0022, 3) * 130;
    const r = ridged((x + wx) * 0.00098 + 3, (z + wz) * 0.00098, 6);
    const mass = fbm(x * 0.0009 + 11, z * 0.0009 - 4, 4);

    h +=
      s * (62 + Math.pow(r, 1.55) * 340 + Math.max(0, mass + 0.15) * 190 + fbm(x * 0.006, z * 0.006, 5) * 34);
  }

  if (d > 0) {
    const q = fbm(x * 0.0019 + 50, z * 0.0019, 4) + 0.1;
    const c = fbm(x * 0.012, z * 0.012, 4) * 0.07;

    const mesa =
      smoothstep(0.12, 0.2, q + c) * 62 +
      smoothstep(0.27, 0.33, q + c) * 48 +
      smoothstep(0.4, 0.45, q + c) * 40;

    const dn = 1 - Math.abs(noise(x * 0.009 + z * 0.003 + fbm(x * 0.004, z * 0.004, 2) * 0.8, z * 0.005));
    h +=
      d *
      (24 + mesa * (1 + fbm(x * 0.03, z * 0.03, 3) * 0.16) + fbm(x * 0.004, z * 0.004, 5) * 24 + dn * dn * 6);
  }

  if (t > 0) h += t * (13 + fbm(x * 0.003, z * 0.003, 4) * 30);
  const c = smoothstep(CITY.r + 330, CITY.r, Math.hypot(x, z));
  h = lerp(h, 21, c);
  return lerp(seabed(x, z), Math.max(h, 2.5 + h * 0.1), m);
}

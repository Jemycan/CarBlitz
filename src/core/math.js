/**
 * Small maths helpers: interpolation, seeded random numbers, gradient noise and keyed curves.
 */

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);

export const lerp = (a, b, t) => a + (b - a) * t;

export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));

export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERMUTATION = new Uint8Array(512);

const GRADIENTS = new Float32Array(512);

{
  const r = seededRandom(1337);
  const p = [...Array(256).keys()];

  for (let i = 255; i > 0; i--) {
    const j = (r() * (i + 1)) | 0;
    [p[i], p[j]] = [p[j], p[i]];
  }

  for (let i = 0; i < 512; i++) PERMUTATION[i] = p[i & 255];
  for (let i = 0; i < 256; i++) {
    const a = (i / 256) * Math.PI * 2;
    GRADIENTS[i * 2] = Math.cos(a);
    GRADIENTS[i * 2 + 1] = Math.sin(a);
  }
}

export function noise(x, y) {
  // gradient noise, about -1..1
  const X = Math.floor(x);
  const Y = Math.floor(y);
  const fx = x - X;
  const fy = y - Y;
  const xi = X & 255;
  const yi = Y & 255;

  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

  const a = PERMUTATION[xi + PERMUTATION[yi]] * 2;
  const b = PERMUTATION[((xi + 1) & 255) + PERMUTATION[yi]] * 2;
  const c = PERMUTATION[xi + PERMUTATION[(yi + 1) & 255]] * 2;
  const d = PERMUTATION[((xi + 1) & 255) + PERMUTATION[(yi + 1) & 255]] * 2;

  const n0 = GRADIENTS[a] * fx + GRADIENTS[a + 1] * fy;
  const n1 = GRADIENTS[b] * (fx - 1) + GRADIENTS[b + 1] * fy;
  const n2 = GRADIENTS[c] * fx + GRADIENTS[c + 1] * (fy - 1);
  const n3 = GRADIENTS[d] * (fx - 1) + GRADIENTS[d + 1] * (fy - 1);

  return (n0 + (n1 - n0) * u + (n2 - n0) * v + (n0 - n1 - n2 + n3) * u * v) * 1.5;
}

export function fbm(x, y, o = 5) {
  let s = 0;
  let a = 0.5;
  for (let i = 0; i < o; i++) {
    s += a * noise(x, y);
    a *= 0.5;
    const t = x * 1.6 - y * 1.2 + 17.3;
    y = x * 1.2 + y * 1.6 - 9.1;
    x = t;
  }

  return s;
}

export function ridged(x, y, o = 6) {
  let s = 0;
  let a = 0.5;
  let w = 1;
  for (let i = 0; i < o; i++) {
    let n = 1 - Math.abs(noise(x, y));
    n *= n * w;
    w = clamp(n * 1.6);
    s += a * n;
    a *= 0.5;
    const t = x * 1.6 - y * 1.2 + 31.7;
    y = x * 1.2 + y * 1.6 + 11.9;
    x = t;
  }

  return s;
}

// piecewise smooth curve through [x, y] keys (monotone-ish cubic)
export function curve(keys) {
  return x => {
    const n = keys.length;
    if (x <= keys[0][0]) return keys[0][1];
    if (x >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (x > keys[i + 1][0]) i++;
    const [x0, y0] = keys[i];
    const [x1, y1] = keys[i + 1];
    const h = x1 - x0;
    const t = (x - x0) / h;

    const sl = j =>
      j <= 0 || j >= n - 1 ? 0 : (keys[j + 1][1] - keys[j - 1][1]) / (keys[j + 1][0] - keys[j - 1][0]);

    const m0 = i === 0 ? (y1 - y0) / h : sl(i);
    const m1 = i + 1 === n - 1 ? (y1 - y0) / h : sl(i + 1);
    const t2 = t * t;
    const t3 = t2 * t;

    return (
      (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * h * m1
    );
  };
}

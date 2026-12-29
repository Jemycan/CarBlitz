/**
 * Lofts car bodies, wheels and trim from the curves in config/cars.js.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { curve, lerp } from '../core/math.js';
import { boxPart, cylinderPart } from '../render/geometry.js';

function splineThrough(pts, n) {
  const o = [];
  const m = pts.length;

  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * (m - 1);
    const k = Math.min(m - 2, t | 0);
    const f = t - k;
    const a = pts[Math.max(0, k - 1)];
    const b = pts[k];
    const c = pts[k + 1];
    const d = pts[Math.min(m - 1, k + 2)];

    o.push(
      [0, 1].map(
        j =>
          0.5 *
          (2 * b[j] +
            (c[j] - a[j]) * f +
            (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * f * f +
            (3 * b[j] - a[j] - 3 * c[j] + d[j]) * f * f * f),
      ),
    );
  }

  return o;
}

function loft(sections, part, shrinkEnds, lod) {
  // sections: [{z, half:[[x,y]...]}]; half ring runs from one centre point round the +x side to the other
  const H = sections[0].half.length;
  const W = 2 * H - 2;
  const p = [];
  const g = [];
  const ix = [];

  const secs = [...sections];
  if (shrinkEnds) {
    const cap = (s, dir) =>
      (lod ? [0.96, 0.6, 0] : [0.985, 0.955, 0.86, 0.7, 0.5, 0.28, 0]).map((k, i) => {
        const ys = s.half.map(q => q[1]);
        const cy = (Math.min(...ys) + Math.max(...ys)) / 2;

        return {
          z: s.z + dir * (lod ? [0.02, 0.035, 0.04] : [0.012, 0.024, 0.034, 0.04, 0.044, 0.047, 0.048])[i],
          half: s.half.map(q => [q[0] * k, cy + (q[1] - cy) * k]),
        };
      });

    secs.unshift(...cap(sections[0], -1).reverse());
    secs.push(...cap(sections.at(-1), 1));
  }

  for (const s of secs) {
    for (let i = 0; i < W; i++) {
      const m = i < H;
      const q = s.half[m ? i : W - i];

      p.push(m ? q[0] : -q[0], q[1], s.z);
      g.push(part, (m ? i : W - i) / (H - 1));
    }
  }

  for (let a = 0; a < secs.length - 1; a++) {
    for (let i = 0; i < W; i++) {
      const j = (i + 1) % W;
      const k = a * W;

      ix.push(k + i, k + j, k + W + i, k + j, k + W + j, k + W + i);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('aG', new THREE.Float32BufferAttribute(g, 2));
  geo.setIndex(ix);
  geo.computeVertexNormals();
  return geo;
}

export const geoCache = {};

const smoothEdge = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// polyline with small fillets: long clean surfaces that meet in tight highlights, like stamped panels
function crease(pts, rad, nf, ns) {
  const o = [pts[0]];
  const P = pts.length;

  let prev = pts[0];
  const mid = (a, b) => {
    for (let k = 1; k <= ns; k++) {
      const t = k / (ns + 1);
      o.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
    }
  };

  for (let i = 1; i < P - 1; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1e-4;
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1e-4;
    const r = rad[i];
    const ra = Math.min(r, la * 0.45);
    const rc = Math.min(r, lc * 0.45);
    const s = [b[0] + ((a[0] - b[0]) * ra) / la, b[1] + ((a[1] - b[1]) * ra) / la];
    const e = [b[0] + ((c[0] - b[0]) * rc) / lc, b[1] + ((c[1] - b[1]) * rc) / lc];

    mid(prev, s);
    for (let k = 0; k < nf; k++) {
      const t = k / (nf - 1);
      const u = 1 - t;

      o.push([
        u * u * s[0] + 2 * u * t * b[0] + t * t * e[0],
        u * u * s[1] + 2 * u * t * b[1] + t * t * e[1],
      ]);
    }

    prev = e;
  }

  mid(prev, pts[P - 1]);
  o.push(pts[P - 1]);
  return o;
}

export function bodyGeometry(c, lod = 0) {
  const D = curve(c.deck);
  const B = curve(c.belt);
  const Hh = curve(c.half);
  const Bo = curve(c.bot);
  const S = [];
  const n = lod > 1 ? 17 : lod ? 34 : 96;
  const nf = lod ? 2 : 4;
  const ns = lod > 1 ? 0 : lod ? 1 : 2;
  const L = c.L;
  const zs = [];

  for (let i = 0; i < n; i++) zs.push(lerp(-L, L, i / (n - 1)));
  const bump = z => {
    let b = 0;
    for (const w of c.wb) b = Math.max(b, Math.exp(-Math.pow(Math.abs(z - w) / (c.rw * 1.35), 2.6)));
    return b;
  };

  for (const z of zs) {
    const b = bump(z);
    const w = Hh(z) + c.fl * b;
    const yb = Bo(z);
    const ar = c.rw * 2 + (c.truck ? 0.1 : 0.055) + 0.075;
    const y1 = B(z) + c.fh * b;
    const ys = y1 + Math.max(0, ar - y1) * smoothEdge(0, 0.8, b);
    const yd = D(z);
    const h = ys - yb;
    const sc = (c.scoop || 0) * Math.exp(-Math.pow((z + 0.15) / 0.7, 2));
    const end = smoothEdge(L - 0.5, L, Math.abs(z));
    const tk = c.tuck * (1 - b * 0.8);

    const pts = [
      [0, yb],
      [w * 0.86 - tk, yb],
      [w * 0.955 - tk, yb + 0.035],
      [w * 0.972 - sc * 0.55 - tk * 0.4, yb + h * 0.3],
      [w, yb + h * (0.66 + 0.06 * b)],
      [w * 0.945, ys - 0.012],
      [w * (0.66 - 0.1 * b), lerp(ys, yd, 0.72 * (1 - b)) + 0.004],
      [0, yd],
    ];

    S.push({
      z,
      half: crease(pts, [0, 0.03, 0.03, 0.1, 0.035 + 0.05 * b, 0.045 + 0.06 * end, 0.16, 0], nf, ns),
    });
  }

  const tall0 = !!(c.bus || c.cargo || c.truck);
  const G = c.gh;
  const R = curve(G.roof);
  const Gw = curve(G.w);
  const Tt = [];
  const m = lod > 1 ? 13 : lod ? 20 : 52;
  const lim = z => Math.min(B(z), D(z)) - 0.07;

  let gi = 0;
  for (let i = 0; i < m; i++) {
    const z = lerp(G.z[0], G.z[1], i / (m - 1));
    const w = Gw(z);
    const y0 = lim(z);
    const h = Math.max(R(z) - y0, 0.02);
    const tall = c.bus || c.cargo;
    const wt = tall ? w * 0.955 : w * (0.74 + 0.06 * (c.truck ? 1 : 0));

    const pts = [
      [w * 1.03, y0],
      [w * 0.985, y0 + h * 0.3],
      [wt + (w - wt) * 0.22, y0 + h * 0.86],
      [wt * 0.82, y0 + h * 0.985],
      [0, y0 + h],
    ];

    const q = crease(pts, [0, 0.2, tall ? 0.09 : 0.05, 0.2, 0], nf + 1, ns);
    const e = pts[2];
    let bi = 0;
    let bd = 9;
    q.forEach((p, k) => {
      const d = Math.hypot(p[0] - e[0], p[1] - e[1]);
      if (d < bd) {
        bd = d;
        bi = k;
      }
    });
    gi = bi;
    Tt.push({ z, half: [[0, y0], ...q] });
  }

  const gh = loft(Tt, 1, tall0, lod);
  const A = gh.attributes.aG;
  const H = Tt[0].half.length - 1;

  for (let i = 0; i < A.count; i++) {
    const k = Math.round(A.getY(i) * H) - 1;
    A.setY(i, k <= 0 ? 0 : k <= gi ? (k / gi) * 0.5 : 0.5 + ((k - gi) / (H - 1 - gi)) * 0.5);
  }

  const hull = loft(S, 0, true, lod);
  const P = hull.attributes.position; // sweep the nose and tail in plan, and rake the fascias

  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i);
    const y = P.getY(i);

    const z = P.getZ(i);
    const f = z > 0 ? 0 : 1;
    const az = Math.abs(z);
    const r = smoothEdge(L - (f ? 0.55 : 0.95), L, az);
    const u = Math.min(1, Math.abs(x) / c.hw);
    const yb = Bo(z);
    const yt = D(z);

    const d =
      c.sweep[f] * Math.pow(u, 2.4) * r +
      Math.max(0, c.rake[f]) * Math.max(0, (y - yb) / (yt - yb)) * r * (f ? 0.3 : 1) +
      (f ? 0.12 * r * Math.max(0, 1 - (y - yb) / 0.22) : 0) +
      Math.max(0, -c.rake[f]) * Math.max(0, 1 - (y - yb) / (yt - yb)) * r;

    P.setZ(i, z - Math.sign(z) * d);
  }

  hull.computeVertexNormals();
  return mergeGeometries([hull, gh]);
}

export const withFinish = (g, m, r) => {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 2);

  for (let i = 0; i < n; i++) {
    a[i * 2] = m;
    a[i * 2 + 1] = r;
  }

  g.setAttribute('aM', new THREE.BufferAttribute(a, 2));
  g.deleteAttribute('uv');
  return g;
};

const BLACK = '#0b0c0d';

const CARBON = '#141517';

export function trimGeometry(c) {
  const p = [];
  const id = [];
  const tag = i => {
    while (id.length < p.length) id.push(0);
    return () => {
      while (id.length < p.length) id.push(i);
    };
  };

  const b = (m, r, ...a) => p.push(withFinish(boxPart(...a), m, r));
  const y = (m, r, ...a) => p.push(withFinish(cylinderPart(...a), m, r));

  const fin = () => {
    tag(0);
    p.forEach((g, i) => {
      const n = g.attributes.position.count;
      g.setAttribute('aI', new THREE.BufferAttribute(new Float32Array(n).fill(id[i]), 1));
    });
    return mergeGeometries(p);
  };

  const D = curve(c.deck);
  const Bo = curve(c.bot);
  const Hh = curve(c.half);
  const L = c.L;
  const hw = c.hw;

  for (const [i, zw] of c.wb.entries()) {
    for (const s of [-1, 1]) {
      const Ra = c.rw + (c.truck ? 0.1 : 0.055);
      let g = new THREE.CylinderGeometry(Ra + 0.012, Ra + 0.012, 0.3, 28, 1, true, 0, Math.PI * 2);
      if (g.index) g = g.toNonIndexed();
      const n = g.attributes.normal;
      for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), 0, -n.getZ(k));
      g.rotateZ(Math.PI / 2).translate(s * (hw - 0.22), c.rw, zw);
      const pp = g.attributes.position;
      const keep = [];

      for (let k = 0; k < pp.count; k += 3) {
        if ((pp.getY(k) + pp.getY(k + 1) + pp.getY(k + 2)) / 3 > 0.16) keep.push(k, k + 1, k + 2);
      }

      const q = new THREE.BufferGeometry();
      for (const nm of ['position', 'normal']) {
        const a = g.attributes[nm];
        q.setAttribute(
          nm,
          new THREE.Float32BufferAttribute(
            keep.flatMap(k => [a.getX(k), a.getY(k), a.getZ(k)]),
            3,
          ),
        );
      }

      q.setAttribute(
        'color',
        new THREE.Float32BufferAttribute(
          keep.flatMap(() => [0.008, 0.008, 0.009]),
          3,
        ),
      );
      q.setAttribute(
        'aM',
        new THREE.Float32BufferAttribute(
          keep.flatMap(() => [0, 1]),
          2,
        ),
      );
      p.push(q);
    }
  }

  b(0, 0.95, hw * 1.1, 0.12, L * 1.62, 0, Bo(0) + 0.1, 0, '#070707');
  b(
    0,
    0.95,
    hw * 1.05,
    0.3,
    c.wb[0] - c.wb[1] - c.rw * 2.6,
    0,
    Bo(0) + 0.22,
    (c.wb[0] + c.wb[1]) / 2,
    '#070707',
  );
  const ny = Bo(L * 0.93);
  const t2 = tag(2);

  if (!c.truck && !c.traffic) {
    b(0.1, 0.3, hw * 1.6, 0.018, 0.34, 0, ny - 0.01, L - 0.2 - c.sweep[0] * 0.35, CARBON);
    for (const s of [-1, 1]) {
      b(0.1, 0.3, 0.02, 0.1, 0.28, s * hw * 0.8, ny + 0.04, L - 0.28 - c.sweep[0] * 0.5, CARBON);
    }

    for (const s of [-1, 1]) {
      b(
        0.1,
        0.3,
        0.05,
        0.05,
        c.wb[0] - c.wb[1] - c.rw * 2.35,
        s * (hw * 0.935),
        Bo(0) + 0.02,
        (c.wb[0] + c.wb[1]) / 2,
        CARBON,
      );
    }

    t2();
    const t5 = tag(5);
    for (let i = -3; i <= 3; i++) {
      b(0.1, 0.4, 0.014, 0.16, 0.42, i * hw * 0.19, Bo(-L * 0.9) - 0.02, -L + 0.24, CARBON, 0.16);
    }

    t5();
  }

  const my = curve(c.belt)(0.6) + (c.truck ? 0.2 : 0.15);
  const mx = Hh(0.6) * 0.97;

  for (const s of [-1, 1]) {
    const tm = tag(s < 0 ? 3 : 4);
    const g = new THREE.SphereGeometry(1, 18, 12);
    const q0 = g.attributes.position;

    for (let k = 0; k < q0.count; k++) {
      const f = v => Math.sign(v) * Math.pow(Math.abs(v), 0.5);
      const X = f(q0.getX(k));
      const Y = f(q0.getY(k));
      const Z = q0.getZ(k);

      q0.setXYZ(k, X * (1 - 0.16 * Y), Y, Z < 0 ? Math.max(Z, -0.35) : Z * (1 - 0.3 * Y));
    }

    g.computeVertexNormals();
    (g
      .scale(0.098, 0.052, 0.085)
      .rotateY(s * -0.2)
      .translate(s * (mx + 0.07), my, 0.6),
      (n = g.toNonIndexed()),
      (k = n.attributes.position.count));
    n.setAttribute('color', new THREE.Float32BufferAttribute(new Array(k * 3).fill(0.006), 3));
    p.push(withFinish(n, 0.3, 0.16));
    b(0.1, 0.4, 0.2, 0.025, 0.06, s * (mx - 0.03), my - 0.075, 0.6, BLACK, 0, 0, s * 0.5);
    tm();
  }

  if (!c.ev) {
    for (const s of c.id === 'seraph' ? [-0.07, 0.07] : [-hw * 0.52, hw * 0.52]) {
      const ey = c.id === 'seraph' ? 0.5 : Bo(-L * 0.93) + 0.06;
      y(1, 0.22, 0.058, 0.058, 0.2, 18, s, ey, -L + 0.02, '#8d8a86', Math.PI / 2);
      y(0, 1, 0.046, 0.046, 0.204, 14, s, ey, -L + 0.015, '#020202', Math.PI / 2);
    }
  }

  if (c.wing) {
    const t1 = tag(1);
    const wy = D(-L * 0.9) + c.wing + (c.flap ? 0.3 : 0);
    const wz = -L + (c.flap ? 0.2 : 0.14);

    const sh = new THREE.Shape();
    sh.moveTo(-0.17, 0.015);
    sh.quadraticCurveTo(0, 0.055, 0.17, 0);
    sh.quadraticCurveTo(0, 0.012, -0.17, 0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: hw * 1.84, bevelEnabled: false, curveSegments: 6 })
      .translate(0, 0, -hw * 0.92)
      .rotateY(Math.PI / 2)
      .rotateX(c.wing > 0.15 ? 0.12 : 0)
      .translate(0, wy, wz);

    const n = g.attributes.position.count;
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(0.008), 3));
    p.push(withFinish(g, 0.2, 0.22));
    for (const s of [-1, 1]) {
      b(0.2, 0.25, 0.018, 0.17, 0.36, s * hw * 0.92, wy - 0.02, wz, CARBON);
      if (c.wing > 0.15) {
        b(
          0.3,
          0.3,
          0.02,
          wy - D(-L * 0.88) + 0.1,
          0.13,
          s * hw * 0.5,
          (wy + D(-L * 0.88)) / 2 - 0.04,
          wz + 0.05,
          CARBON,
          -0.15,
        );
      }
    }

    t1();
  }

  if (c.flap) {
    for (const [i, zw] of c.wb.entries()) {
      for (const s of [-1, 1]) b(0, 0.6, 0.26, 0.3, 0.012, s * (hw - 0.15), 0.3, zw - c.rw - 0.1, '#c8102e');
    }
  }

  if (c.flap) {
    for (const s of [-1.5, -0.5, 0.5, 1.5]) {
      y(0.6, 0.2, 0.1, 0.08, 0.1, 18, s * 0.23, 0.92, L - 0.06, '#a9a79a', Math.PI / 2);
    }
  }

  if (c.hoodscoop) b(0.1, 0.35, 0.5, 0.1, 0.72, 0, 1.0, 1.25, BLACK);
  if (c.truck) {
    y(0.6, 0.35, 0.05, 0.05, 1.7, 10, 0, 0.72, L + 0.08, '#1a1b1c', 0, Math.PI / 2);
    for (const s of [-0.55, 0.55]) {
      y(0.6, 0.35, 0.045, 0.045, 0.52, 10, s, 0.92, L + 0.1, '#1a1b1c');
    }

    b(0.4, 0.4, 1.9, 0.22, 0.16, 0, 0.66, L + 0.0, '#17181a');
    b(0.4, 0.4, 1.85, 0.2, 0.14, 0, 0.8, -L + 0.0, '#17181a');
    for (const s of [-1, 1]) {
      b(0.3, 0.5, 0.16, 0.05, 1.9, s * (hw + 0.03), 0.5, 0, '#17181a');
      if (c.truck === 1) y(0.5, 0.4, 0.035, 0.035, 0.62, 8, s * 0.76, 1.62, -1.38, '#17181a', -0.35);
    }

    if (c.truck === 2) {
      for (const s of [-0.68, 0.68]) b(0.4, 0.4, 0.04, 0.05, 2.1, s, 2.03, -0.75, '#17181a');
      for (let i = 0; i < 8; i++) b(0.4, 0.4, 1.36, 0.025, 0.05, 0, 2.05, -1.75 + i * 0.285, '#17181a');
      b(0, 0.85, 0.7, 0.22, 0.5, -0.25, 2.17, -1.2, '#4b5236');
      b(0.1, 0.7, 0.3, 0.3, 0.42, 0.4, 2.2, -1.2, '#8c2a1c');
      y(0, 0.9, 0.4, 0.4, 0.24, 22, 0.1, 1.05, -L - 0.16, '#101010', Math.PI / 2);
      for (let i = 0; i < 4; i++) {
        y(0.3, 0.15, 0.08, 0.08, 0.08, 16, (i - 1.5) * 0.3, 2.05, 0.36, '#a9a79a', Math.PI / 2);
      }

      return fin();
    }

    y(0.5, 0.4, 0.04, 0.04, 1.52, 8, 0, 1.9, -1.28, '#17181a', 0, Math.PI / 2);
    for (let i = 0; i < 5; i++) {
      y(0.3, 0.15, 0.085, 0.085, 0.08, 16, (i - 2) * 0.27, 1.99, -1.24, '#a9a79a', Math.PI / 2);
    }

    b(0, 0.9, 1.5, 0.05, 1, 0, 1.33, -1.78, '#0c0c0d');
    y(0, 0.9, 0.42, 0.42, 0.28, 22, 0, 1.52, -1.8, '#101010', 0, 0);
  }

  return fin();
}

export function wheelGeometry(c) {
  const p = [];
  const r = c.rw;
  const w = c.ww / 2;
  const off = !!c.truck;
  const lathe = (pts, col, m, ro, seg = c.traffic ? 16 : 40) => {
    const g = new THREE.LatheGeometry(
      pts.map(q => new THREE.Vector2(q[0], q[1])),
      seg,
    )
      .toNonIndexed()
      .rotateZ(-Math.PI / 2);

    const n = g.attributes.position.count;
    const k = new THREE.Color(col);

    g.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(
        [...Array(n)].flatMap(() => [k.r, k.g, k.b]),
        3,
      ),
    );
    p.push(withFinish(g, m, ro));
  };

  const ri = r * (off ? 0.62 : 0.75);

  const tr = [];
  const gv = off || c.traffic ? 0 : 4;
  tr.push([ri, -w * 0.9], [ri + 0.02, -w * 1.02], [r * 0.9, -w * 1.03], [r * 0.97, -w * 0.93], [r, -w * 0.8]);
  for (let i = 0; i < gv; i++) {
    const x = lerp(-w * 0.55, w * 0.55, i / (gv - 1));
    tr.push([r, x - 0.011], [r - 0.009, x - 0.006], [r - 0.009, x + 0.006], [r, x + 0.011]);
  }

  tr.push([r, w * 0.8], [r * 0.97, w * 0.93], [r * 0.9, w * 1.03], [ri + 0.02, w * 1.02], [ri, w * 0.9]);
  lathe(tr, '#0d0d0e', 0, 0.86);
  if (off) {
    for (let i = 0; i < 26; i++) {
      for (const s of [-1, 0, 1]) {
        const a = ((i + (s ? 0 : 0.5)) / 26) * Math.PI * 2;
        const g = withFinish(
          boxPart(w * 0.55, 0.03, 0.062, s * w * 0.68, r + 0.004, 0, '#0c0c0d', 0, s * 0.3),
          0,
          0.92,
        );

        g.rotateX(a);
        p.push(g);
      }
    }
  }

  const met =
    c.rimC || ['#6f7378', '#6f7378', '#d9b25a', '#c9ccd0', '#aeb2b8', '#3a3c3f', '#1a1b1e'][c.rim || 0];

  const rm = c.rimC ? 0.55 : 0.85;
  const rr = 0.28;

  lathe(
    [
      [ri + 0.004, -w * 0.92],
      [ri - 0.01, -w * 0.85],
      [ri - 0.03, -w * 0.5],
      [ri - 0.035, w * 0.5],
      [ri - 0.006, w * 0.84],
      [ri + 0.012, w * 0.96],
      [ri - 0.004, w * 0.9],
      [ri - 0.035, w * 0.74],
    ],
    met,
    rm,
    rr,
  );
  lathe(
    [
      [0, w * 0.66],
      [0.045, w * 0.66],
      [0.06, w * 0.6],
      [0.075, w * 0.5],
      [0.08, w * 0.1],
    ],
    met,
    rm,
    rr,
    20,
  );
  const ns = [5, 5, 7, 5, 10, 6, 9][c.rim || 0];
  const tw = c.rim === 1 || c.rim === 2;

  for (let i = 0; i < ns; i++) {
    for (const k of tw ? [-1, 1] : [0]) {
      const L = ri - 0.05;
      const wd = tw ? 0.026 : c.rim === 6 || c.rim === 4 ? 0.03 : 0.068;
      const g = boxPart(0.034, L, wd, 0, L / 2 + 0.04, 0, met).rotateX(k * 0.13);
      const q = g.attributes.position;

      for (let j = 0; j < q.count; j++) {
        const t = q.getY(j) / L;
        q.setX(j, q.getX(j) + w * (0.5 + 0.26 * t * t));
        q.setZ(j, q.getZ(j) * (1 + (tw ? 0.1 : 0.55) * (1 - t)));
      }

      g.rotateX((i / ns) * Math.PI * 2);
      g.computeVertexNormals();
      p.push(withFinish(g, rm, rr));
    }
  }

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    p.push(
      withFinish(
        cylinderPart(
          0.009,
          0.009,
          0.03,
          6,
          w * 0.6,
          Math.cos(a) * 0.04,
          Math.sin(a) * 0.04,
          '#222',
          0,
          Math.PI / 2,
        ),
        0.8,
        0.4,
      ),
    );
  }

  p.push(
    withFinish(
      cylinderPart(ri * 0.8, ri * 0.8, 0.03, 36, w * 0.05, 0, 0, '#77787a', 0, Math.PI / 2),
      0.9,
      0.34,
    ),
  );
  p.push(
    withFinish(
      cylinderPart(ri * 0.42, ri * 0.42, 0.05, 20, w * 0.08, 0, 0, '#1b1b1c', 0, Math.PI / 2),
      0.5,
      0.6,
    ),
  );
  return mergeGeometries(p);
}

// Traffic: one instanced body and one instanced trim mesh per model, wheels turned in the vertex shader
// far-away stand-in for wheels and trim: four short drums and a dark floor
export function farTrimParts(c) {
  const p = [
    withFinish(boxPart(c.hw * 1.7, 0.22, c.L * 1.7, 0, curve(c.bot)(0) + 0.14, 0, '#070707'), 0, 0.95),
  ];

  if (c.wing) {
    p.push(
      withFinish(
        boxPart(
          c.hw * 1.8,
          0.04,
          0.32,
          0,
          curve(c.deck)(-c.L * 0.9) + c.wing + (c.flap ? 0.3 : 0),
          -c.L + 0.16,
          '#0a0a0b',
        ),
        0.2,
        0.3,
      ),
    );
  }

  return p;
}

export const farWheelGeometry = c =>
  mergeGeometries([
    withFinish(cylinderPart(c.rw, c.rw, c.ww, 12, 0, 0, 0, '#0c0c0d', 0, Math.PI / 2), 0, 0.85),
    withFinish(
      cylinderPart(c.rw * 0.66, c.rw * 0.66, c.ww * 1.04, 10, 0, 0, 0, c.rimC || '#85888c', 0, Math.PI / 2),
      0.8,
      0.35,
    ),
  ]);

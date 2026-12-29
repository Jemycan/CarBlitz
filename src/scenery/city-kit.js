/**
 * Building parts for the city kit: walls, windows, balconies, signs and street furniture.
 */
import * as THREE from 'three';
import { SURFACE_ID } from './city-surfaces.js';
import { LANDMARK_PARTS } from './landmark-parts.js';
import { KERB_HEIGHT } from '../world/constants.js';

export const STREET_Y = 21;

export const PAVEMENT_Y = STREET_Y + 0.02 + KERB_HEIGHT;

export const CHUNK = 72;

export const FLOOR_HEIGHT = 3.4;

export const SHOP_HEIGHT = 4.6;

// wall styles: 0 brick, 1 concrete, 2 render, 3 stone, 4 curtain wall. hole = window half size as a share of the bay
export const WINDOW_HOLE = [
  [0.29, 0.3],
  [0.36, 0.29],
  [0.25, 0.32],
  [0.31, 0.33],
  [0.475, 0.45],
];

class PartBuilder {
  // tiny mesh builder: position, normal, surface id + extra, hole corner
  constructor() {
    this.p = [];
    this.n = [];
    this.m = [];
    this.h = [];
  }
  tri(a, b, c, n, m, x = 0, ha, hb, hc) {
    for (const [q, h] of [
      [a, ha],
      [b, hb],
      [c, hc],
    ]) {
      this.p.push(...q);
      this.n.push(...n);
      this.m.push(m, x);
      this.h.push(...(h || [0, 0]));
    }
  }
  quad(a, b, c, d, m, x = 0, H = []) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];

    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    n = n.map(q => q / l);
    this.tri(a, b, c, n, m, x, H[0], H[1], H[2]);
    this.tri(a, c, d, n, m, x, H[0], H[2], H[3]);
    return this;
  }
  box(x, y, z, w, h, d, m, x1 = 0, rz = 0, rx = 0) {
    const W = w / 2;
    const H = h / 2;
    const D = d / 2;
    const cs = Math.cos(rz);
    const sn = Math.sin(rz);
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const P = (a, b, c) => {
      let X = a * W;
      let Y = b * H;
      let Z = c * D;
      [X, Y] = [X * cs - Y * sn, X * sn + Y * cs];
      [Y, Z] = [Y * cx - Z * sx, Y * sx + Z * cx];
      return [x + X, y + Y, z + Z];
    };

    const q = (a, b, c, e) => this.quad(P(...a), P(...b), P(...c), P(...e), m, x1);
    q([-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]);
    q([1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]);
    q([1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]);
    q([-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]);
    q([-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]);
    q([-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]);
    return this;
  }
  cyl(x, y, z, r0, r1, h, n, m, cap = 1, x1 = 0) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832;
      const b = ((i + 1) / n) * 6.2832;
      const A = [Math.cos(a), Math.sin(a)];
      const B = [Math.cos(b), Math.sin(b)];

      this.quad(
        [x + B[0] * r0, y, z + B[1] * r0],
        [x + A[0] * r0, y, z + A[1] * r0],
        [x + A[0] * r1, y + h, z + A[1] * r1],
        [x + B[0] * r1, y + h, z + B[1] * r1],
        m,
        x1,
      );
      if (cap && r1 > 0.001) {
        this.tri(
          [x, y + h, z],
          [x + B[0] * r1, y + h, z + B[1] * r1],
          [x + A[0] * r1, y + h, z + A[1] * r1],
          [0, 1, 0],
          m,
          x1,
        );
      }
    }

    return this;
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aP', new THREE.Float32BufferAttribute(this.m, 2));
    g.setAttribute('aH', new THREE.Float32BufferAttribute(this.h, 2));
    return g;
  }
}

export function buildParts() {
  const o = {};
  const K = f => {
    const k = new PartBuilder();
    f(k);
    return k.geo();
  };

  const holed = (k, m, g, dz) => {
    const O = [
      [-0.5, 0, 0],
      [0.5, 0, 0],
      [0.5, 1, 0],
      [-0.5, 1, 0],
    ];

    const I = [
      [-0.3, 0.22, 0],
      [0.3, 0.22, 0],
      [0.3, 0.82, 0],
      [-0.3, 0.82, 0],
    ];

    const C = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];

    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      k.quad(O[i], O[j], I[j], I[i], m, 0, [null, null, C[j], C[i]]);
      const a = I[i];
      const b = I[j];
      const a2 = [a[0], a[1], -dz];
      const b2 = [b[0], b[1], -dz];

      k.quad(a, b, b2, a2, SURFACE_ID.REVEAL, 0, [C[i], C[j], C[j], C[i]]);
    }

    k.quad(...I.map(q => [q[0], q[1], -dz]), g, 0, C);
  };

  o.wall = K(k => holed(k, SURFACE_ID.WALL, SURFACE_ID.GLASS, 0.2));
  o.shop = K(k => holed(k, SURFACE_ID.PAINT, SURFACE_ID.SHOP, 0.28));
  o.ledge = K(k =>
    k.box(0, 0.1, 0.1, 1, 0.2, 0.2, SURFACE_ID.TRIM).box(0, 0.235, 0.16, 1, 0.07, 0.32, SURFACE_ID.TRIM),
  );
  o.pillar = K(k => k.box(0, 0.5, 0.1, 1, 1, 0.2, SURFACE_ID.WALL));
  o.balcony = K(k => {
    k.box(0, 0.06, 0.55, 2.5, 0.12, 1.1, SURFACE_ID.TRIM);
    for (const y of [0.35, 1.08]) {
      k.box(0, y, 1.06, 2.5, 0.05, 0.05, SURFACE_ID.IRON)
        .box(-1.22, y, 0.55, 0.05, 0.05, 1.05, SURFACE_ID.IRON)
        .box(1.22, y, 0.55, 0.05, 0.05, 1.05, SURFACE_ID.IRON);
    }

    for (let i = 0; i <= 12; i++) k.box(-1.22 + i * 0.2033, 0.6, 1.06, 0.022, 0.98, 0.022, SURFACE_ID.IRON);
    for (let i = 1; i < 5; i++) {
      for (const s of [-1, 1]) k.box(s * 1.22, 0.6, i * 0.21, 0.022, 0.98, 0.022, SURFACE_ID.IRON);
    }

    k.box(0.75, 0.42, 0.3, 0.5, 0.55, 0.35, SURFACE_ID.CLOTH);
  });
  o.escape = K(k => {
    k.box(0, 0.03, 0.55, 3, 0.05, 1, SURFACE_ID.IRON);
    for (const y of [0.5, 0.95]) {
      k.box(0, y, 1.04, 3, 0.04, 0.04, SURFACE_ID.IRON)
        .box(-1.48, y, 0.55, 0.04, 0.04, 1, SURFACE_ID.IRON)
        .box(1.48, y, 0.55, 0.04, 0.04, 1, SURFACE_ID.IRON);
    }

    for (let i = 0; i <= 6; i++) k.box(-1.48 + i * 0.4933, 0.5, 1.04, 0.03, 0.95, 0.03, SURFACE_ID.IRON);
    const n = 9;
    for (let i = 0; i < n; i++) {
      k.box(-0.95 + i * 0.22, 0.25 + (i * FLOOR_HEIGHT) / (n + 0.5), 0.72, 0.24, 0.03, 0.5, SURFACE_ID.IRON);
    }

    const a = Math.atan2(FLOOR_HEIGHT * 0.94, 2.1);
    for (const z of [0.46, 0.98]) k.box(0, FLOOR_HEIGHT * 0.5, z, 3.75, 0.09, 0.03, SURFACE_ID.IRON, 0, a);
    k.box(0, FLOOR_HEIGHT * 0.5 + 0.75, 0.98, 3.6, 0.035, 0.03, SURFACE_ID.IRON, 0, a);
  });
  o.awning = K(k => {
    k.quad([-0.5, 0.1, 1.35], [0.5, 0.1, 1.35], [0.5, 0.75, 0], [-0.5, 0.75, 0], SURFACE_ID.CLOTH)
      .quad([0.5, 0.1, 1.35], [-0.5, 0.1, 1.35], [-0.5, 0.75, 0], [0.5, 0.75, 0], SURFACE_ID.CLOTH, 1)
      .quad([-0.5, -0.16, 1.36], [0.5, -0.16, 1.36], [0.5, 0.1, 1.35], [-0.5, 0.1, 1.35], SURFACE_ID.CLOTH)
      .quad(
        [0.5, -0.16, 1.35],
        [-0.5, -0.16, 1.35],
        [-0.5, 0.1, 1.35],
        [0.5, 0.1, 1.35],
        SURFACE_ID.CLOTH,
        1,
      );
    k.tri([0.5, 0.1, 1.35], [0.5, 0.1, 0], [0.5, 0.75, 0], [1, 0, 0], SURFACE_ID.CLOTH);
    k.tri([-0.5, 0.1, 0], [-0.5, 0.1, 1.35], [-0.5, 0.75, 0], [-1, 0, 0], SURFACE_ID.CLOTH);
  });
  o.sign = K(k => {
    k.box(0, 0.5, 0.08, 1, 1, 0.16, SURFACE_ID.IRON);
    k.quad([-0.5, 0.04, 0.165], [0.5, 0.04, 0.165], [0.5, 0.96, 0.165], [-0.5, 0.96, 0.165], SURFACE_ID.SIGN);
  });
  o.blade = K(k => {
    k.box(0, 0.5, 0.75, 0.2, 1, 1, SURFACE_ID.IRON);
    for (const s of [1, -1]) {
      k.quad(
        [s * 0.106, 0.02, 0.75 + s * 0.47],
        [s * 0.106, 0.02, 0.75 - s * 0.47],
        [s * 0.106, 0.98, 0.75 - s * 0.47],
        [s * 0.106, 0.98, 0.75 + s * 0.47],
        SURFACE_ID.SIGN,
        1,
      );
    }

    k.box(0, 0.12, 0.13, 0.06, 0.02, 0.3, SURFACE_ID.IRON).box(
      0,
      0.88,
      0.13,
      0.06,
      0.02,
      0.3,
      SURFACE_ID.IRON,
    );
  });
  o.ac = K(k => {
    k.box(0, 0.3, 0.3, 0.9, 0.58, 0.5, SURFACE_ID.PAINT);
    k.box(-0.1, 0.3, 0.555, 0.52, 0.48, 0.02, SURFACE_ID.IRON);
    for (let i = 0; i < 5; i++) k.box(0.32, 0.12 + i * 0.09, 0.555, 0.18, 0.03, 0.02, SURFACE_ID.IRON);
    k.box(-0.35, 0, 0.22, 0.05, 0.06, 0.45, SURFACE_ID.IRON).box(
      0.35,
      0,
      0.22,
      0.05,
      0.06,
      0.45,
      SURFACE_ID.IRON,
    );
  });
  o.tank = K(k => {
    for (const a of [-1, 1]) {
      for (const b of [-1, 1]) k.box(a * 0.95, 1, b * 0.95, 0.14, 2, 0.14, SURFACE_ID.IRON);
    }

    k.box(0, 1.1, 0.95, 2.4, 0.07, 0.05, SURFACE_ID.IRON, 0, 0.7)
      .box(0, 1.1, -0.95, 2.4, 0.07, 0.05, SURFACE_ID.IRON, 0, -0.7)
      .box(0, 2, 0, 2.4, 0.14, 2.4, SURFACE_ID.IRON);
    k.cyl(0, 2.07, 0, 1.35, 1.3, 2.5, 18, SURFACE_ID.WOOD, 0);
    k.cyl(0, 4.57, 0, 1.45, 0.02, 0.9, 18, SURFACE_ID.IRON, 0);
    for (const y of [2.5, 3.2, 3.9]) k.cyl(0, y, 0, 1.37, 1.37, 0.05, 18, SURFACE_ID.IRON, 0);
  });
  o.roof = K(k => {
    k.quad([-0.5, 1, 0.5], [0.5, 1, 0.5], [0.5, 1, -0.5], [-0.5, 1, -0.5], SURFACE_ID.ROOF);
  });
  o.block = K(k => k.box(0, 0.5, 0, 1, 1, 1, SURFACE_ID.PAINT));
  o.face = K(k => k.quad([-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [-0.5, 1, 0], SURFACE_ID.FACADE));
  o.lamp = K(k => {
    k.cyl(0, 0, 0, 0.17, 0.13, 0.7, 8, SURFACE_ID.IRON).cyl(
      0,
      0.7,
      0,
      0.085,
      0.055,
      7.1,
      8,
      SURFACE_ID.IRON,
      0,
    );
    k.box(0, 7.85, 1.15, 0.07, 0.07, 2.5, SURFACE_ID.IRON, 0, 0, -0.06).box(
      0,
      7.86,
      2.55,
      0.32,
      0.12,
      0.78,
      SURFACE_ID.IRON,
    );
    k.quad([-0.13, 7.79, 2.2], [0.13, 7.79, 2.2], [0.13, 7.79, 2.9], [-0.13, 7.79, 2.9], SURFACE_ID.LAMP);
  });
  o.tlight = K(k => {
    const hd = (x, y, z) => {
      k.box(x, y, z, 0.34, 1.02, 0.22, SURFACE_ID.IRON).box(x, y, z - 0.1, 0.52, 1.2, 0.03, SURFACE_ID.IRON);
      for (let i = 0; i < 3; i++) {
        const cy = y + 0.31 - i * 0.31;
        for (let q = 0; q < 10; q++) {
          const a = (q / 10) * 6.2832;
          const b = ((q + 1) / 10) * 6.2832;

          k.tri(
            [x, cy, z + 0.125],
            [x + Math.cos(a) * 0.115, cy + Math.sin(a) * 0.115, z + 0.125],
            [x + Math.cos(b) * 0.115, cy + Math.sin(b) * 0.115, z + 0.125],
            [0, 0, 1],
            SURFACE_ID.LENS,
            i,
          );
        }

        k.box(x, cy + 0.13, z + 0.2, 0.26, 0.02, 0.2, SURFACE_ID.IRON);
      }
    };

    k.cyl(0, 0, 0, 0.14, 0.1, 5.9, 8, SURFACE_ID.IRON);
    k.box(-2.4, 5.7, 0, 4.9, 0.1, 0.1, SURFACE_ID.IRON);
    hd(-4.3, 5.35, 0.1);
    hd(-1.9, 5.35, 0.1);
    hd(0.25, 3, 0.1);
    k.box(0.0, 1.15, 0.13, 0.16, 0.26, 0.08, SURFACE_ID.PAINT);
  });
  o.bin = K(k => {
    k.cyl(0, 0.05, 0, 0.24, 0.29, 0.85, 12, SURFACE_ID.PAINT, 0)
      .cyl(0, 0.9, 0, 0.31, 0.31, 0.06, 12, SURFACE_ID.IRON)
      .cyl(0, 0.96, 0, 0.24, 0.08, 0.16, 12, SURFACE_ID.IRON);
  });
  o.cable = K(k => {
    const n = 14;
    const f = t => -1.5 * (1 - (2 * t) ** 2);

    for (let i = 0; i < n; i++) {
      const a = i / n - 0.5;
      const b = (i + 1) / n - 0.5;

      for (const [p, q] of [
        [0.02, 0],
        [0, 0.02],
        [-0.02, 0],
        [0, -0.02],
      ]) {
        const r = [q === 0 ? 0 : 0, 0];
        const y0 = f(a);
        const y1 = f(b);
        const e = [p, q];
        const g = [q, -p];

        k.quad(
          [a, y0 + e[0], e[1]],
          [b, y1 + e[0], e[1]],
          [b, y1 + g[0], g[1]],
          [a, y0 + g[0], g[1]],
          SURFACE_ID.IRON,
        );
        k.quad(
          [a, y0 + g[0], g[1]],
          [b, y1 + g[0], g[1]],
          [b, y1 + e[0], e[1]],
          [a, y0 + e[0], e[1]],
          SURFACE_ID.IRON,
        );
      }
    }
  });
  o.bulbs = K(k => {
    const n = 16;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5;
      k.box(t, -1.5 * (1 - (2 * t) ** 2) - 0.12, 0, 0.008, 0.15, 0.12, SURFACE_ID.LAMP, 1 + (i % 4));
    }
  });
  o.bench = K(k => {
    for (let i = 0; i < 4; i++) k.box(0, 0.46, -0.2 + i * 0.13, 1.8, 0.04, 0.1, SURFACE_ID.WOOD);
    for (let i = 0; i < 3; i++) k.box(0, 0.62 + i * 0.15, -0.29 - i * 0.03, 1.8, 0.1, 0.035, SURFACE_ID.WOOD);
    for (const s of [-0.75, 0.75]) {
      k.box(s, 0.22, 0.03, 0.06, 0.44, 0.42, SURFACE_ID.IRON).box(
        s,
        0.72,
        -0.3,
        0.05,
        0.6,
        0.05,
        SURFACE_ID.IRON,
      );
    }
  });
  o.hydrant = K(k => {
    k.cyl(0, 0, 0, 0.15, 0.15, 0.08, 10, SURFACE_ID.PAINT)
      .cyl(0, 0.08, 0, 0.1, 0.1, 0.5, 10, SURFACE_ID.PAINT)
      .cyl(0, 0.58, 0, 0.13, 0.05, 0.14, 10, SURFACE_ID.PAINT)
      .box(0, 0.42, 0, 0.4, 0.11, 0.11, SURFACE_ID.PAINT)
      .box(0, 0.36, 0.13, 0.15, 0.15, 0.08, SURFACE_ID.PAINT);
  });
  o.planter = K(k => {
    k.box(0, 0.28, 0, 1.5, 0.56, 1.5, SURFACE_ID.TRIM).box(0, 0.57, 0, 1.34, 0.04, 1.34, SURFACE_ID.WOOD);
  });
  o.stop = K(k => {
    k.box(0, 2.5, -0.1, 4, 0.1, 1.7, SURFACE_ID.IRON);
    for (const x of [-1.95, 0, 1.95]) k.box(x, 1.25, -0.85, 0.07, 2.5, 0.07, SURFACE_ID.IRON);
    k.box(0, 0.5, -0.6, 2.6, 0.05, 0.36, SURFACE_ID.WOOD);
    k.quad(
      [-1.98, 0.3, 0.6],
      [-1.98, 0.3, -0.8],
      [-1.98, 2.2, -0.8],
      [-1.98, 2.2, 0.6],
      SURFACE_ID.LAMP,
      7,
    ).quad([-1.96, 0.3, -0.8], [-1.96, 0.3, 0.6], [-1.96, 2.2, 0.6], [-1.96, 2.2, -0.8], SURFACE_ID.LAMP, 7);
  });
  for (const [name, build] of Object.entries(LANDMARK_PARTS)) o[name] = K(build);
  return o;
}

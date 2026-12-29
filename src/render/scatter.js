/**
 * Vegetation and rocks: procedural meshes up close, baked impostors to the horizon.
 */
import * as THREE from 'three';
import { flattened } from './geometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, fbm, noise, seededRandom } from '../core/math.js';
import { litMaterial } from './materials.js';
import { CELL, CITY, GRID, HALF, SIZE } from '../world/constants.js';
import { biomeMap, roadDistance, terrainHeight } from '../world/heightfield.js';
import { ViewCone, splitByView } from './visibility.js';
import { addObstacle } from '../world/obstacles.js';
import { inJumpLane } from '../world/ramps.js';
import { distanceToOtherRoads, nearRoad, roadById, roads } from '../world/road-network.js';

const TAU = Math.PI * 2;

const ATLAS_CELL = 512;

function makeLeafAtlas(aniso) {
  const W = 2048;
  const H = 1024;
  const out = new Uint8Array(W * H * 4);
  const r = seededRandom(4);

  const cell = (i, bg, draw, cut) => {
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = c.height = ATLAS_CELL;
      const g = c.getContext('2d', { willReadFrequently: true });

      g.translate(ATLAS_CELL / 2, ATLAS_CELL / 2);
      return [c, g];
    };

    const [, g] = mk();
    draw(g);
    const a = g.getImageData(0, 0, ATLAS_CELL, ATLAS_CELL).data;
    const b = new THREE.Color(bg).convertLinearToSRGB();

    const B = [b.r * 255, b.g * 255, b.b * 255];
    const ox = (i % 4) * ATLAS_CELL;
    const oy = ((i / 4) | 0) * ATLAS_CELL;

    for (let y = 0; y < ATLAS_CELL; y++) {
      for (let x = 0; x < ATLAS_CELL; x++) {
        const s = (y * ATLAS_CELL + x) * 4;
        const d = ((oy + ATLAS_CELL - 1 - y) * W + ox + x) * 4;
        const al = a[s + 3] / 255;

        for (let k = 0; k < 3; k++) out[d + k] = a[s + k] * al + B[k] * (1 - al);
        out[d + 3] = cut ? a[s + 3] : 255;
      }
    }
  };

  const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
  const noiseFill = (g, f) => {
    const im = g.getImageData(0, 0, ATLAS_CELL, ATLAS_CELL);
    for (let y = 0; y < ATLAS_CELL; y++) {
      for (let x = 0; x < ATLAS_CELL; x++) {
        const c = f(x / ATLAS_CELL, y / ATLAS_CELL);
        const k = (y * ATLAS_CELL + x) * 4;

        im.data[k] = c[0];
        im.data[k + 1] = c[1];
        im.data[k + 2] = c[2];
        im.data[k + 3] = 255;
      }
    }

    g.putImageData(im, 0, 0);
  };

  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * clamp(t));
  cell(0, '#443', g =>
    noiseFill(g, (u, v) => {
      const q = Math.pow(1 - Math.abs(noise(u * 22 + noise(v * 9, u * 5) * 0.8, v * 5)), 2);
      return mix([104, 82, 62], [36, 27, 21], q * 0.9 + fbm(u * 40, v * 40, 3) * 0.5);
    }),
  );
  cell(
    1,
    '#1f3519',
    g => {
      g.lineCap = 'round';
      const nd = (x, y, a, l, w) => {
        g.strokeStyle = '#3a2c1c';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        g.stroke();
        for (let i = 0; i < l * 0.85; i++) {
          const t = i / (l * 0.85);
          const px = x + Math.cos(a) * l * t;
          const py = y + Math.sin(a) * l * t;

          for (const s of [-1, 1]) {
            const an = a + s * (0.75 - t * 0.3) + (r() - 0.5) * 0.5;
            const L = w * (1.05 - t * 0.6) * (0.6 + r() * 0.6);

            g.strokeStyle = hsl(92 + r() * 38, 24 + r() * 20, 12 + r() * 15 + t * 10);
            g.lineWidth = 2.4;
            g.beginPath();
            g.moveTo(px, py);
            g.lineTo(px + Math.cos(an) * L, py + Math.sin(an) * L);
            g.stroke();
          }
        }
      };

      nd(0, 250, -Math.PI / 2, 480, 26);
      for (let i = 0; i < 12; i++) {
        const t = i / 12;
        const y = 190 - t * 380;
        const L = (120 + 110 * Math.sin(Math.min(1, t * 2.2 + 0.35) * 1.57)) * (1 - t * 0.72);

        for (const s of [-1, 1]) {
          const a = -Math.PI / 2 + s * (0.98 - t * 0.2 + (r() - 0.5) * 0.25);
          const l = L * (0.75 + r() * 0.4);

          nd(0, y + r() * 14, a, l, 25);
          if (l > 90) nd(Math.cos(a) * l * 0.45, y + Math.sin(a) * l * 0.45, a - s * 0.5, l * 0.42, 20);
        }
      }
    },
    1,
  );
  const leaves = (g, n, R, hue, sat, li, sz) => {
    for (let i = 0; i < n; i++) {
      const a = r() * TAU;
      const d = Math.sqrt(r()) * R;
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d * 0.95;
      const t = i / n;

      g.save();
      g.translate(x, y);
      g.rotate(r() * TAU);
      const s = sz * (0.7 + r() * 0.7);
      g.fillStyle = hsl(hue + r() * 26 - 13, sat + r() * 14, li * (0.5 + t * 0.75) + r() * 7);
      g.beginPath();
      g.moveTo(-s, 0);
      g.quadraticCurveTo(0, -s * 0.72, s, 0);
      g.quadraticCurveTo(0, s * 0.72, -s, 0);
      g.fill();
      g.strokeStyle = 'rgba(210,230,150,.22)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-s, 0);
      g.lineTo(s, 0);
      g.stroke();
      g.restore();
    }
  };

  cell(
    2,
    '#33491c',
    g => {
      g.strokeStyle = '#4a3a26';
      g.lineWidth = 5;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(Math.cos(a) * 180, Math.sin(a) * 180);
        g.stroke();
      }

      leaves(g, 250, 236, 86, 38, 30, 21);
    },
    1,
  );
  cell(
    3,
    '#3a5a1e',
    g => {
      g.strokeStyle = '#7d8a45';
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(0, 252);
      g.lineTo(0, -245);
      g.stroke();
      for (let i = 0; i < 46; i++) {
        const t = i / 46;
        const y = 200 - t * 440;
        const L = 225 * Math.sin(Math.min(1, t * 1.25 + 0.2) * 2.2) * (0.9 + r() * 0.2) + 12;

        for (const s of [-1, 1]) {
          g.fillStyle = hsl(74 + r() * 26, 40 + r() * 14, 20 + r() * 17);
          g.beginPath();
          g.moveTo(0, y - 4);
          g.quadraticCurveTo(s * L * 0.55, y - L * 0.5, s * L, y - L * 0.5 + r() * 26);
          g.quadraticCurveTo(s * L * 0.5, y - L * 0.36, 0, y + 4);
          g.fill();
        }
      }
    },
    1,
  );
  cell(4, '#4a6638', g =>
    noiseFill(g, (u, v) => {
      const s = Math.abs(Math.sin(u * Math.PI * 14));
      const sp = Math.hypot(((u * 14) % 1) - 0.5, ((v * 26) % 1) - 0.5) < 0.13 ? 1 : 0;
      return mix(mix([46, 70, 38], [106, 134, 78], s + fbm(u * 9, v * 9, 3) * 0.4), [226, 216, 176], sp);
    }),
  );
  cell(5, '#77736c', g =>
    noiseFill(g, (u, v) => {
      const f = fbm(u * 7, v * 7, 6);
      const c = Math.pow(1 - Math.abs(noise(u * 9 + f, v * 9)), 9);

      return mix(mix([108, 104, 97], [168, 162, 152], f * 0.9 + 0.5), [44, 42, 40], c * 0.75);
    }),
  );
  cell(
    6,
    '#6b5a34',
    g => {
      leaves(g, 260, 215, 44, 34, 38, 16);
      g.strokeStyle = '#6a573a';
      for (let i = 0; i < 130; i++) {
        g.lineWidth = 1 + r() * 3;
        const a = -Math.PI / 2 + (r() - 0.5) * 2.6;
        const L = 120 + r() * 125;

        g.beginPath();
        g.moveTo(0, 230);
        g.quadraticCurveTo(
          Math.cos(a) * L * 0.3,
          230 + Math.sin(a) * L,
          Math.cos(a) * L * 0.95,
          170 + Math.sin(a) * L * 1.6,
        );
        g.stroke();
      }
    },
    1,
  );
  cell(7, '#c9c5ba', g =>
    noiseFill(g, (u, v) => {
      const q = noise(u * 5, v * 42) + noise(u * 14, v * 90) * 0.4;
      return mix([214, 209, 198], [40, 37, 34], (q - 0.42) * 5);
    }),
  );
  const t = new THREE.DataTexture(out, W, H);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

const atlasUv = (g, c) => {
  const u = g.attributes.uv;
  for (let i = 0; i < u.count; i++) {
    u.setXY(
      i,
      ((c % 4) + 0.012 + clamp(u.getX(i)) * 0.976) / 4,
      (((c / 4) | 0) + 0.012 + clamp(u.getY(i)) * 0.976) / 2,
    );
  }

  return g;
};

const swayAttribute = (g, f) => {
  const p = g.attributes.position;
  const a = new Float32Array(p.count * 3);

  for (let i = 0; i < p.count; i++) {
    a.set(f(p.getX(i), p.getY(i), p.getZ(i), g.attributes.normal.getY(i)), i * 3);
  }

  g.setAttribute('aX', new THREE.BufferAttribute(a, 3));
  return g;
};

function limb(a, b, r0, r1, n, cell) {
  const d = b.clone().sub(a);
  const L = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, L, n, 2, true);

  g.translate(0, L / 2, 0)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
    .translate(a.x, a.y, a.z);
  return atlasUv(flattened(g), cell);
}

const vec = (x, y, z) => new THREE.Vector3(x, y, z);

function leafCard(w, h, pos, quat, c, center, sw = 1) {
  const g = flattened(new THREE.PlaneGeometry(w, h, 1, 1));
  g.applyQuaternion(quat).translate(pos.x, pos.y, pos.z);
  atlasUv(g, c);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const t = vec();

  for (let i = 0; i < p.count; i++) {
    t.fromBufferAttribute(p, i).sub(center);
    t.y += 0.3;
    t.normalize();
    n.setXYZ(i, t.x, t.y, t.z);
  }

  return g;
}

function builders() {
  const r = seededRandom(77);
  const out = {};

  const rq = () =>
    new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 2.2, r() * TAU, (r() - 0.5) * 2.2));

  // conifer: boughs spiral up the trunk at uneven heights, each a flat spray with a second one hanging across it
  const pine = (H, snow, num) => {
    const g = [
      swayAttribute(limb(vec(0, -0.6, 0), vec(0, H, 0), H * 0.021, 0.03, 7, 0), (x, y) => [
        (y / H) * 0.3,
        0.45,
        0,
      ]),
    ];

    for (let i = 0; i < num; i++) {
      const t = Math.pow((i + r()) / num, 1.12);
      const y = H * (0.1 + t * 0.875);
      const R = H * 0.235 * Math.pow(1 - t, 0.72) + 0.3;
      const a = i * 2.4 + r() * 0.9;
      const L = R * (0.66 + r() * 0.5);
      const dr = 0.5 - t * 1.15 + (r() - 0.5) * 0.35;
      const roll = (r() - 0.5) * 0.9;

      for (let c2 = 0; c2 < 2; c2++) {
        const c = flattened(new THREE.PlaneGeometry(L * (c2 ? 0.5 : 0.74), L, 1, c2 ? 1 : 2));
        const p = c.attributes.position;

        for (let k = 0; k < p.count; k++) {
          const v = p.getY(k) / L + 0.5;
          p.setZ(k, -v * v * L * 0.2 - Math.abs(p.getX(k)) * (c2 ? 0 : 0.35));
        }

        c.rotateY(roll + c2 * 1.35)
          .translate(0, L / 2, 0)
          .rotateX(Math.PI / 2 + dr)
          .rotateY(a)
          .translate(0, y, 0);
        atlasUv(c, 1);
        const n = c.attributes.normal;
        const q = vec();

        for (let k = 0; k < p.count; k++) {
          q.set(p.getX(k), Math.max(0.2, p.getY(k) - y + R * 0.5), p.getZ(k)).normalize();
          n.setXYZ(k, q.x, q.y, q.z);
        }

        g.push(
          swayAttribute(c, (x, yy, z) => {
            const d = Math.hypot(x, z) / R;
            return [0.25 + t * 0.5 + d * 0.25, 0.22 + 0.8 * clamp(d), snow * (c2 ? 0.25 : 0.3 + d * 0.6)];
          }),
        );
      }
    }

    return mergeGeometries(g);
  };

  const broad = (H, W, bark, lc, n, blobs) => {
    const g = [
      swayAttribute(limb(vec(0, -0.6, 0), vec(0.1, H * 0.5, 0), H * 0.034, H * 0.02, 8, bark), () => [
        0.05, 0.75, 0,
      ]),
    ];

    const B = [];
    for (let i = 0; i < blobs; i++) {
      const a = (i / blobs) * TAU + r();
      const d = i ? W * 0.3 * (0.6 + r() * 0.7) : 0;
      const c = vec(Math.cos(a) * d, H * (0.56 + r() * 0.24 + (i ? 0 : 0.12)), Math.sin(a) * d);

      B.push([c, W * (0.23 + r() * 0.1)]);
      g.push(
        swayAttribute(limb(vec(0.08, H * (0.3 + r() * 0.15), 0), c, H * 0.015, 0.03, 5, bark), () => [
          0.15, 0.5, 0,
        ]),
      );
    }

    const C = vec(0, H * 0.58, 0);
    for (let i = 0; i < n; i++) {
      const [c, R] = B[i % blobs];
      const d = vec(r() - 0.5, r() - 0.42, r() - 0.5)
        .normalize()
        .multiplyScalar(R * (0.55 + r() * 0.5));

      const p = c.clone().add(d);
      const s = W * (0.17 + r() * 0.08);

      g.push(
        swayAttribute(leafCard(s, s, p, rq(), lc, C), (x, y, z) => {
          const e = clamp(vec(x, y, z).sub(c).length() / R);
          return [0.35 + e * 0.4, 0.3 + 0.65 * e * clamp((y - H * 0.3) / (H * 0.5) + 0.35), 0];
        }),
      );
    }

    return mergeGeometries(g);
  };

  out.pine = { g: pine(17, 0, 120), H: 17.5, W: 9.5, r: 0.45 };
  out.pineSnow = { g: pine(15, 1, 110), H: 15.5, W: 8.6, r: 0.45 };
  out.oak = { g: broad(11, 10.5, 0, 2, 190, 8), H: 12, W: 12, r: 0.5 };
  out.birch = { g: broad(12, 6.5, 7, 2, 130, 6), H: 13, W: 8, r: 0.3 };
  {
    const g = [];
    const H = 10;

    let a = vec(0, -0.5, 0);
    for (let i = 1; i <= 5; i++) {
      const b = vec(Math.pow(i / 5, 2) * 1.8, (H * i) / 5, 0);
      g.push(
        swayAttribute(limb(a, b, 0.26 - i * 0.022, 0.24 - i * 0.022, 8, 0), (x, y) => [
          (Math.max(0, y) / H) * 0.3,
          0.9,
          0,
        ]),
      );
      a = b;
    }

    for (let i = 0; i < 17; i++) {
      const an = (i / 17) * TAU + r() * 0.3;
      const L = 3.7 + r() * 0.9;
      const up = i % 3 === 0 ? 0.75 : i % 3 === 1 ? 0.3 : -0.12;
      const c = flattened(new THREE.PlaneGeometry(1.75, L, 2, 5));
      const p = c.attributes.position;

      for (let k = 0; k < p.count; k++) {
        const v = p.getY(k) / L + 0.5;
        p.setZ(k, -v * v * L * 0.55 - Math.abs(p.getX(k)) * 0.5);
      }

      c.translate(0, L / 2, 0)
        .rotateX(Math.PI / 2 - up)
        .rotateY(an)
        .translate(a.x, a.y, a.z);
      c.computeVertexNormals();
      const n = c.attributes.normal;
      for (let k = 0; k < n.count; k++) if (n.getY(k) < 0) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
      atlasUv(c, 3);
      g.push(
        swayAttribute(c, (x, y, z) => [
          0.4 + Math.hypot(x - a.x, z) * 0.16,
          0.62 + 0.1 * Math.hypot(x - a.x, z),
          0,
        ]),
      );
    }

    out.palm = { g: mergeGeometries(g), H: 12.5, W: 10.5, r: 0.3 };
  }

  {
    const g = [];
    const cap = (a, b, R) => {
      const L = a.distanceTo(b);
      const c = flattened(new THREE.CapsuleGeometry(R, L, 5, 12));

      c.translate(0, L / 2, 0)
        .applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(vec(0, 1, 0), b.clone().sub(a).normalize()),
        )
        .translate(a.x, a.y, a.z);
      g.push(swayAttribute(atlasUv(c, 4), (x, y) => [0, clamp(0.55 + y * 0.3), 0]));
    };

    cap(vec(0, -0.5, 0), vec(0, 4.6, 0), 0.34);
    cap(vec(0, 1.9, 0), vec(1, 2.1, 0), 0.22);
    cap(vec(1, 2.1, 0), vec(1.05, 3.9, 0), 0.23);
    cap(vec(0, 2.5, 0), vec(-0.85, 2.7, 0.1), 0.2);
    cap(vec(-0.85, 2.7, 0.1), vec(-0.9, 3.9, 0.1), 0.21);
    out.cactus = { g: mergeGeometries(g), H: 5.2, W: 3, r: 0.4 };
  }

  const rock = (seed, sy, snow) => {
    let g = new THREE.IcosahedronGeometry(1, 3);
    g.deleteAttribute('normal');
    const uv0 = g.attributes.uv;
    g.deleteAttribute('uv');
    g = mergeVertices(g, 1e-3);
    const p = g.attributes.position;
    const v = vec();

    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      let d =
        1 +
        noise(v.x * 1.3 + seed, v.y * 1.3 + v.z * 1.1) * 0.38 +
        noise(v.x * 3.1 + seed, v.z * 3.1 - v.y * 2) * 0.16;
      for (let k = 0; k < 5; k++) {
        const a = k * 2.4 + seed;
        const q = vec(Math.cos(a), 0.35 + 0.4 * Math.sin(k + seed), Math.sin(a)).normalize();
        const o = v.dot(q) * d - 0.72;

        if (o > 0) d -= o * 0.85;
      }

      v.multiplyScalar(d);
      p.setXYZ(i, v.x, Math.max(-0.4, v.y * sy), v.z);
    }

    g.computeVertexNormals();
    g = flattened(g);
    const q = g.attributes.position;
    const uv = new Float32Array(q.count * 2);

    for (let i = 0; i < q.count; i += 3) {
      for (let k = 0; k < 3; k++) {
        const x = q.getX(i + k);
        const y = q.getY(i + k);
        const z = q.getZ(i + k);

        uv[(i + k) * 2] = 0.5 + (x + z * 0.35) * 0.33;
        uv[(i + k) * 2 + 1] = 0.5 + (y + z * 0.45) * 0.33;
      }
    }

    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return swayAttribute(atlasUv(g, 5), (x, y, z, ny) => [
      0,
      clamp(0.6 + y * 0.5, 0.35, 1),
      snow * clamp(ny * 1.6 - 0.2),
    ]);
  };

  out.rock = { g: rock(3, 0.72, 0), H: 1.3, W: 2.7, r: 0.9, scr: 1 };
  out.rockSnow = { g: rock(8, 0.8, 1.3), H: 1.4, W: 2.7, r: 0.9, scr: 1 };
  const bush = (c, n, W) => {
    const g = [];
    for (let i = 0; i < n; i++) {
      const a = r() * TAU;
      const d = Math.sqrt(r()) * W * 0.32;
      const s = W * 0.55;

      g.push(
        swayAttribute(
          leafCard(
            s,
            s,
            vec(Math.cos(a) * d, W * 0.22 + r() * W * 0.16, Math.sin(a) * d),
            new THREE.Quaternion().setFromEuler(
              new THREE.Euler((r() - 0.5) * 0.9, r() * TAU, (r() - 0.5) * 0.5),
            ),
            c,
            vec(0, 0, 0),
          ),
          (x, y) => [0.3 + y * 0.2, 0.4 + 0.6 * clamp(y / (W * 0.5)), 0],
        ),
      );
    }

    return mergeGeometries(g);
  };

  out.bush = { g: bush(2, 16, 2.4), H: 1.7, W: 2.9 };
  out.dry = { g: bush(6, 9, 1.7), H: 1.2, W: 2 };
  {
    const g = [
      swayAttribute(limb(vec(0, -0.5, 0), vec(0.2, 4.5, 0), 0.26, 0.13, 7, 0), () => [0.02, 0.9, 0]),
    ];

    for (let i = 0; i < 9; i++) {
      const a = r() * TAU;
      const y = 1.6 + r() * 2.8;
      const L = 1.3 + r() * 1.7;
      const b = vec(0.1 + Math.cos(a) * L, y + L * 0.7, Math.sin(a) * L);

      g.push(swayAttribute(limb(vec(0.1, y, 0), b, 0.1, 0.03, 5, 0), () => [0.05, 0.85, 0]));
    }

    out.dead = { g: mergeGeometries(g), H: 6.5, W: 5.5, r: 0.3 };
  }

  return out;
}

export function makeScatter(r3, scene) {
  const T = builders();
  const names = Object.keys(T);
  const tex = makeLeafAtlas(r3.capabilities.getMaxAnisotropy() > 4 ? 4 : 1);
  const NEAR = 135;

  const uNC = { value: new THREE.Vector2(1e9, 0) };

  const uNR = { value: NEAR };

  const lit = `
      reflectedLight.indirectDiffuse*=vX.y;
      reflectedLight.indirectSpecular*=vX.y*.6;
      reflectedLight.directDiffuse*=mix(.45,1.,vX.y);
      {
        vec3 vd=normalize(vWPos-cameraPosition);
        reflectedLight.directDiffuse+=diffuseColor.rgb*uSunCol*pow(max(dot(vd,uSun),0.),5.)*.3*vX.x*sunVis(vWPos);
      }
    `;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.82,
    alphaToCoverage: true,
  });

  const N0 = ['float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'];
  litMaterial(mat, 'tree', {
    vp: 'attribute vec3 aX; varying vec3 vX; varying vec3 vNw;',
    v: `
      vX=aX;
      vNw=normalize(mat3(instanceMatrix)*normal);
      {
        vec3 ip=instanceMatrix[3].xyz;
        float w=texture(tNoise,ip.xz/80.-uTime*vec2(.045,.03)).r-.35;
        float fl=sin(uTime*5.+dot(position,vec3(2.3,1.7,3.1))+ip.x);
        transformed.xz+=vec2(.9,.5)*w*aX.x*position.y*.055+fl*.035*aX.x;
      }
    `,
    fp: 'varying vec3 vX; varying vec3 vNw;',
    f: [
      [
        '#include <map_fragment>',
        `
          #include <map_fragment>
          diffuseColor.a=texture2D(map,vMapUv,-1.).a;
          diffuseColor.a=clamp((diffuseColor.a-.42)/max(fwidth(diffuseColor.a),.001)+.5,0.,1.);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.9,.96),clamp(vX.z*smoothstep(.1,.75,vNw.y+(texture2D(map,vMapUv*vec2(3.,3.)).g-.25)*.8),0.,.93));
        `,
      ],
      ['#include <alphatest_fragment>', 'if(diffuseColor.a<.03) discard;'],
      ['#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);'],
      ['#include <aomap_fragment>', lit],
    ],
  });
  // bake impostors
  const cw = 384;
  const ch = 512;
  const cols = 8;
  const rows = 2;
  const rt = new THREE.WebGLRenderTarget(cw * cols, ch * rows, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });

  rt.texture.anisotropy = 2;
  const bm = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { m: { value: tex } },
    vertexShader: `
        attribute vec3 aX;
        varying vec3 vX,vN;
        varying vec2 vUv;
        void main(){
          vX=aX;
          vN=normal;
          vUv=uv;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
    fragmentShader: `
        uniform sampler2D m;
        varying vec3 vX,vN;
        varying vec2 vUv;
        void main(){
          vec4 c=texture2D(m,vUv,-1.6);
          if(c.a<.5) discard;
          c.rgb=mix(c.rgb,vec3(.86,.9,.96),clamp(vX.z*smoothstep(.1,.75,vN.y),0.,.93))*mix(.45,1.,vX.y);
          gl_FragColor=vec4(sqrt(c.rgb),1.);
        }
      `,
  });

  const cc = r3.getClearColor(new THREE.Color()).clone();
  const ca = r3.getClearAlpha();
  const cam = new THREE.OrthographicCamera();

  rt.texture.generateMipmaps = false;
  names.forEach((n, i) => {
    const t = T[n];
    const sc = new THREE.Scene();

    sc.add(new THREE.Mesh(t.g, bm));
    cam.left = -t.W / 2;
    cam.right = t.W / 2;
    cam.bottom = 0;
    cam.top = t.H;
    cam.near = 0.1;
    cam.far = 60;
    cam.position.set(0, 0, 30);
    cam.updateProjectionMatrix();
    rt.viewport.set((i % cols) * cw, ((i / cols) | 0) * ch, cw, ch);
    rt.scissor.copy(rt.viewport);
    rt.scissorTest = true;
    rt.texture.generateMipmaps = i === names.length - 1;
    r3.setClearColor(/Snow/.test(n) ? 0x9aa5aa : n === 'rock' ? 0x9b978f : 0x55632f, 0);
    r3.setRenderTarget(rt);
    r3.clear();
    r3.render(sc, cam);
  });
  r3.setRenderTarget(null);
  r3.setClearColor(cc, ca);
  // placement
  const rnd = seededRandom(2024);
  const trees = names.map(() => []);
  const CELLS = 128;
  const GN = SIZE / CELLS;
  const grid = Array.from({ length: GN * GN }, () => []);

  const pitch = 8.2;
  const track = roadById.circuit;

  const cols3 = [];
  const add = (n, x, z, s, tint, y = terrainHeight(x, z)) => {
    if (inJumpLane(x, z)) return;
    const i = names.indexOf(n);
    const t = T[n];
    const o = {
      i,
      x,
      y: y - (t.scr ? s * 0.25 : 0.1),
      z,
      s,
      a: rnd() * TAU,
      c: tint,
      sy: s * (0.88 + rnd() * 0.26),
    };

    trees[i].push(o);
    grid[(((z + HALF) / CELLS) | 0) * GN + (((x + HALF) / CELLS) | 0)].push(o);
    if (t.r && !(t.scr && s < 0.7)) {
      addObstacle({
        t: 0,
        x,
        z,
        r: t.r * s * (t.scr ? 0.85 : 1),
        crown: t.scr ? 0 : t.W * s * 0.42, // leaves, which block a view but not a car
        y: y + t.H * s,
      });
    }
  };

  for (let gz = -HALF + 40; gz < HALF - 40; gz += pitch) {
    for (let gx = -HALF + 40; gx < HALF - 40; gx += pitch) {
      const x = gx + rnd() * pitch;
      const z = gz + rnd() * pitch;
      const p = rnd();
      const q = rnd();
      const k = Math.round((z + HALF) / CELL) * GRID + Math.round((x + HALF) / CELL);

      const h = terrainHeight(x, z);
      if (h < 2.2) continue;
      const e = roadDistance[k];
      if (e < 4.5) continue;
      if (Math.hypot(x, z) < CITY.r - 30 || (Math.abs(x) < 312 && Math.abs(z) < 274)) continue;
      const hx = terrainHeight(x + 3, z) - h;
      const hz = terrainHeight(x, z + 3) - h;
      const sl = Math.hypot(hx, hz) / 3;
      const d = biomeMap[k * 4] / 255;
      const s = biomeMap[k * 4 + 1] / 255;
      const t = biomeMap[k * 4 + 2] / 255;

      const f = fbm(x * 0.0042 + 9, z * 0.0042 - 3, 4);
      const v = () => 0.75 + rnd() * 0.6;
      const g = 0.82 + rnd() * 0.36;

      const inTrack =
        x > -1330 &&
        x < -150 &&
        z > 280 &&
        z < 1300 &&
        (() => {
          const m = nearRoad(x, z, 34, track);
          return m;
        })();

      if (sl > 0.95) {
        if (p < 0.03) {
          add(s > 0.5 ? 'rockSnow' : 'rock', x, z, 1 + q * 3, d > 0.5 ? [1.45, 0.72, 0.46] : [1, 1, 1]);
        }

        continue;
      }

      if (s > 0.5) {
        const den = (f > -0.05 ? 0.34 : 0.06) * (h > 230 ? 0.15 : 1);
        if (p < den && sl < 0.8) add('pineSnow', x, z, v(), [g, g, g]);
        else if (p > 0.985) add('rockSnow', x, z, 0.5 + q * q * 3, [0.9, 0.95, 1.05]);
      } else if (d > 0.5) {
        if (sl < 0.35) {
          if (p < 0.018) add('cactus', x, z, v(), [g, g, g]);
          else if (p < 0.085) add('dry', x, z, 0.6 + q, [1.2, 1.05, 0.8]);
          else if (p < 0.09) add('dead', x, z, v(), [1.2, 1.1, 1]);
        }

        if (p > 0.984) add('rock', x, z, 0.5 + q * q * 3.4, [1.45, 0.74, 0.48]);
      } else if (t > 0.5) {
        if (h > 3 && sl < 0.5) {
          if (p < (f > -0.1 ? 0.13 : 0.04)) add('palm', x, z, v(), [g, g, g]);
          else if (p < 0.2) add('bush', x, z, 0.7 + q, [0.7, 1.15, 0.6]);
          else if (p > 0.994) add('rock', x, z, 0.5 + q * 2, [1, 1, 1]);
        }
      } else {
        if (h < 4.5) {
          if (p < 0.01) add('rock', x, z, 0.5 + q * 1.5, [1, 1, 1]);
          continue;
        }

        if (inTrack && e < 24) continue;
        const con = noise(x * 0.0021 + 70, z * 0.0021) + (-z - 100) * 0.0006 > 0.1;
        const den = f > 0.06 ? 0.4 : f > -0.04 ? 0.09 : 0.012;
        if (p < den && sl < 0.75) {
          if (con) add('pine', x, z, v(), [g, g * 1.02, g * 0.95]);
          else {
            const au = noise(x * 0.004 - 20, z * 0.004) > 0.22;
            const C = au
              ? q < 0.4
                ? [2.5, 0.95, 0.32]
                : q < 0.7
                  ? [2.3, 1.3, 0.3]
                  : [1.6, 0.6, 0.35]
              : [g, g, g * 0.8];

            add(q < 0.28 ? 'birch' : 'oak', x, z, v(), C);
          }
        } else if (p < den + 0.035 && sl < 0.6) add('bush', x, z, 0.5 + q * 0.8, [g, g, g]);
        else if (p > 0.9965) add('rock', x, z, 0.4 + q * q * 2.4, [1, 1, 1]);
      }
    }
  }

  // what the wheels throw aside: stones and dry scrub in drifts along every dirt track
  for (const R of roads) {
    if (R.kind !== 'dirt') continue;
    for (let s = 0; s < R.n * R.step; s += 1.6) {
      const drift = noise(s * 0.045, R.hw * 9 + R.x[0]);
      const side = rnd() < 0.5 ? -1 : 1;
      const [p, q, out] = [rnd(), rnd(), rnd()];
      if (p > 0.38 + drift * 0.7) continue;
      const i = R.w(Math.round(s / R.step));
      const l = side * (R.hw + 0.5 + out * out * 6);
      const x = R.x[i] + R.tz[i] * l;
      const z = R.z[i] - R.tx[i] * l;
      if (distanceToOtherRoads(R, x, z) < 2) continue;
      const k = Math.round((z + HALF) / CELL) * GRID + Math.round((x + HALF) / CELL);
      const [desert, snow] = [biomeMap[k * 4] / 255, biomeMap[k * 4 + 1] / 255];
      const g = 0.8 + rnd() * 0.4;
      if (snow > 0.5) add('rockSnow', x, z, 0.12 + q * q * 0.4, [0.9, 0.95, 1.05]);
      else if (q < 0.24 && out > 0.3)
        add(desert > 0.5 ? 'dry' : 'bush', x, z, 0.35 + rnd() * 0.5, [g, g, g * 0.8]);
      else add('rock', x, z, 0.1 + q * q * 0.42, desert > 0.5 ? [1.45 * g, 0.78 * g, 0.52 * g] : [g, g, g]);
    }
  }

  // far field: one draw call
  const all = trees.flat();
  const nI = all.length;
  const ig = new THREE.InstancedBufferGeometry();

  ig.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3),
  );
  ig.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  ig.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  ig.setIndex([0, 1, 2, 0, 2, 3]);
  const A = new Float32Array(nI * 4);
  const B = new Float32Array(nI * 4);
  const D = new Float32Array(nI * 3);

  all.forEach((o, i) => {
    A.set([o.x, o.y, o.z, o.i + (rnd() < 0.5 ? 0.25 : 0.0)], i * 4);
    B.set([o.c[0], o.c[1], o.c[2], T[names[o.i]].H < 3 ? 420 : 9000], i * 4);
    D.set([T[names[o.i]].W * o.s, T[names[o.i]].H * o.sy, 0], i * 3);
  });
  const fm = new THREE.MeshStandardMaterial({ roughness: 0.9, alphaToCoverage: true });

  fm.userData.u = { uNC, uNR, tImp: { value: rt.texture } };
  litMaterial(fm, 'imp', {
    vp: `
      attribute vec4 iA,iB;
      attribute vec3 iD;
      uniform vec2 uNC;
      uniform float uNR;
      varying vec2 vI;
      varying vec3 vC;
      varying vec2 vQ;
    `,
    n: `
      vec3 tc=vec3(cameraPosition.x-iA.x,0.,cameraPosition.z-iA.z);
      float dC=length(tc);
      tc/=max(dC,.01);
      vec3 rt=vec3(tc.z,0.,-tc.x);
      vec3 objectNormal=tc;
    `,
    v: `
      float ty=floor(iA.w), fl=fract(iA.w)>.1?-1.:1.;
      bool hid=distance(iA.xz,uNC)<uNR||dC>iB.w;
      transformed=hid?vec3(0.,-999.,0.):iA.xyz+rt*position.x*iD.x+vec3(0.,position.y*iD.y,0.);
      vQ=vec2(position.x*2.,position.y);
      vec2 c=vec2(.5+position.x*fl*.97,clamp(position.y,.004,.99));
      vI=(vec2(mod(ty,8.),floor(ty/8.))+c)/vec2(8.,2.);
      vC=iB.rgb;
    `,
    fp: 'uniform sampler2D tImp; varying vec2 vI; varying vec3 vC; varying vec2 vQ;',
    f: [
      [
        '#include <map_fragment>',
        `
          vec4 im=texture(tImp,vI);
          float al=clamp((im.a-.36)/max(fwidth(im.a),.02)+.5,0.,1.);
          if(al<.05) discard;
          diffuseColor=vec4(im.rgb*im.rgb*vC,al);
        `,
      ],
      [
        '#include <normal_fragment_maps>',
        `
          {
            vec3 tc=normalize(vec3(cameraPosition.x-vWPos.x,0.,cameraPosition.z-vWPos.z));
            vec3 rt=vec3(tc.z,0.,-tc.x);
            vec3 n=normalize(rt*vQ.x*.9+vec3(0.,.25+vQ.y*.65,0.)+tc*.55);
            normal=normalize((viewMatrix*vec4(n,0.)).xyz);
          }
        `,
      ],
      [
        '#include <aomap_fragment>',
        `
          float iao=mix(.5,1.,vQ.y);
          reflectedLight.indirectDiffuse*=iao;
          reflectedLight.indirectSpecular*=.4*iao;
        `,
      ],
    ],
  });
  addImpostorChunks(scene, ig, fm, all, { A, B, D });
  const setCounts = [];
  const near = names.map((n, i) => {
    const m = new THREE.InstancedMesh(T[n].g, mat, 700);
    m.count = 0;
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    setCounts.push(splitByView(m));
    scene.add(m);
    return m;
  });

  const M = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = vec(0, 1, 0);
  const P = vec();
  const Sc = vec();
  const last = vec(1e9, 0, 0);
  const view = new ViewCone();
  let lastHeading = 0;
  let lastHalf = 0;

  return {
    count: nI,
    rt,
    names,
    setNear(v) {
      uNR.value = v;
      last.x = 1e9;
    },
    update(camera) {
      const c = camera.position;
      view.update(camera);
      const turned =
        Math.abs(Math.sin((view.heading - lastHeading) / 2)) > 0.09 || view.half > lastHalf + 0.1;
      if (Math.hypot(c.x - last.x, c.z - last.z) < 9 && !turned) return;
      last.copy(c);
      lastHeading = view.heading;
      lastHalf = view.half;
      view.half += 0.24; // room to turn and drive before the next update
      const R = uNR.value;
      uNC.value.set(c.x, c.z);
      const cnt = names.map(() => 0);
      const seen = names.map(() => 0);
      const i0 = Math.max(0, ((c.x - R + HALF) / CELLS) | 0);
      const i1 = Math.min(GN - 1, ((c.x + R + HALF) / CELLS) | 0);
      const j0 = Math.max(0, ((c.z - R + HALF) / CELLS) | 0);
      const j1 = Math.min(GN - 1, ((c.z + R + HALF) / CELLS) | 0);

      // trees in view first, then the ones that only cast shadows
      for (const pass of [true, false]) {
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            for (const o of grid[j * GN + i]) {
              const dx = o.x - c.x;
              const dz = o.z - c.z;
              if (dx * dx + dz * dz >= R * R || view.sees(o.x, o.z, 16) !== pass) continue;
              const m = near[o.i];
              const k = cnt[o.i];
              if (k >= 700) continue;
              cnt[o.i]++;
              M.compose(P.set(o.x, o.y, o.z), q.setFromAxisAngle(up, o.a), Sc.set(o.s, o.sy, o.s));
              M.toArray(m.instanceMatrix.array, k * 16);
              m.instanceColor.array.set(o.c, k * 3);
            }
          }
        }
        if (pass) cnt.forEach((n, i) => (seen[i] = n));
      }

      near.forEach((m, i) => {
        setCounts[i](seen[i], cnt[i]);
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.addUpdateRange(0, cnt[i] * 16);
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor.needsUpdate = true;
      });
    },
  };
}

const IMPOSTOR_CELL = 640;

/** Distant trees as flat pictures, in cells small enough for most of them to be off screen. */
function addImpostorChunks(scene, quad, material, trees, { A, B, D }) {
  const cells = new Map();
  trees.forEach((t, i) => {
    const key = `${Math.floor(t.x / IMPOSTOR_CELL)},${Math.floor(t.z / IMPOSTOR_CELL)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(i);
  });
  for (const list of cells.values()) {
    const g = new THREE.InstancedBufferGeometry();
    for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, quad.attributes[name]);
    g.setIndex(quad.index);
    for (const [name, source, size] of [
      ['iA', A, 4],
      ['iB', B, 4],
      ['iD', D, 3],
    ]) {
      const part = new Float32Array(list.length * size);
      list.forEach((from, to) => part.set(source.subarray(from * size, from * size + size), to * size));
      g.setAttribute(name, new THREE.InstancedBufferAttribute(part, size));
    }
    g.instanceCount = list.length;
    const box = new THREE.Box3();
    for (const i of list) box.expandByPoint(new THREE.Vector3(trees[i].x, trees[i].y, trees[i].z));
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    g.boundingSphere.radius += 22;
    scene.add(new THREE.Mesh(g, material));
  }
}

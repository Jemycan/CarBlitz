/**
 * Lays out the city blocks and draws only the parts near the camera.
 */
import * as THREE from 'three';
import { seededRandom } from '../core/math.js';
import { addLight, setLightOn } from '../render/lights.js';
import { litMaterial } from '../render/materials.js';
import {
  CHUNK,
  FLOOR_HEIGHT,
  PAVEMENT_Y,
  SHOP_HEIGHT,
  STREET_Y,
  WINDOW_HOLE,
  buildParts,
} from './city-kit.js';
import { SURFACE_ID } from './city-surfaces.js';
import { CITY_BODY, CITY_BUMP, CITY_FRAGMENT, CITY_PANES, makeSignAtlas } from './city-shaders.js';
import {
  drawCathedral,
  drawRoof,
  drawSkybridges,
  drawTower,
  pickRoof,
  placeCathedral,
  planTower,
} from './city-landmarks.js';
import { ViewCone, splitByView } from '../render/visibility.js';
import { CITY_STREETS, findCityCrossings } from '../world/city-crossings.js';
import { addObstacle } from '../world/obstacles.js';
import { pavementDepth } from '../world/pavement.js';
import { nearRoad, pointOnRoad, roadById } from '../world/road-network.js';

const CHUNK_REACH = 58; // radius of a chunk with its overhangs
const SHADOW_REACH = 190; // chunks behind the camera this close can still shade what is in front
const SIGNAL_SETBACK = 5.2; // metres from the crossing road's edge to its traffic lights, past the zebra
/** Parts too small, or too high up, to be missed from the reflections in the road. */
const NOT_MIRRORED = [
  ...['escape', 'balcony', 'ac', 'tank', 'bench', 'bin', 'hydrant', 'cable', 'roof', 'planter'],
  ...['attic', 'dormer', 'roofTree'],
];
const FLYING = 24; // most pieces of one kind that can be tumbling at once

export function makeCity(scene) {
  const r = seededRandom(2077);
  const P = buildParts();
  const chunks = new Map();
  const list = [];
  const B = [];
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();

  const chunk = (x, z) => {
    const i = Math.floor(x / CHUNK);
    const j = Math.floor(z / CHUNK);
    const k = i + ',' + j;

    let c = chunks.get(k);
    if (!c) {
      c = { x: (i + 0.5) * CHUNK, z: (j + 0.5) * CHUNK, near: {}, far: {}, on: -1 };
      chunks.set(k, c);
      list.push(c);
    }

    return c;
  };

  // X = along the face, Z = out of the face
  const put = (c, lod, part, x, y, z, nx, nz, sx, sy, sz, c4, p4, q4) => {
    const L = (c[lod][part] ||= []);
    L.push(nz * sx, 0, -nx * sx, 0, 0, sy, 0, 0, nx * sz, 0, nz * sz, 0, x, y, z, 1, ...c4, ...p4, ...q4);
    return [c, lod, part, L.length / 28 - 1];
  };

  const edge = (x, z) => {
    const q = nearRoad(x, z, 26);
    return q ? Math.abs(q.d) - q.road.hw : 19;
  };

  const corners = b => {
    const o = [];
    for (const i of [-1, -0.33, 0.33, 1]) {
      for (const j of [-1, 0, 1]) {
        o.push([
          b.x + ((b.tx * b.w) / 2) * i + ((b.nx * b.d) / 2) * j,
          b.z + ((b.tz * b.w) / 2) * i + ((b.nz * b.d) / 2) * j,
        ]);
      }
    }

    return o;
  };

  const sat = (a, b, gap) => {
    for (const [ux, uz] of [
      [a.tx, a.tz],
      [a.nx, a.nz],
      [b.tx, b.tz],
      [b.nx, b.nz],
    ]) {
      const e = q => (Math.abs(q.tx * ux + q.tz * uz) * q.w + Math.abs(q.nx * ux + q.nz * uz) * q.d) / 2;
      if (Math.abs((a.x - b.x) * ux + (a.z - b.z) * uz) > e(a) + e(b) + gap) return false;
    }

    return true;
  };

  const inB = (x, z, y, skip) =>
    B.some(
      b =>
        b !== skip &&
        b.h > y &&
        Math.abs((x - b.x) * b.tx + (z - b.z) * b.tz) < b.w / 2 &&
        Math.abs((x - b.x) * b.nx + (z - b.z) * b.nz) < b.d / 2,
    );

  const ok = (b, m = 4.3) =>
    corners(b).every(([x, z]) => edge(x, z) > m && Math.hypot(x, z) < 352) &&
    !B.some(q => Math.hypot(q.x - b.x, q.z - b.z) < 48 && sat(b, q, -0.06));

  const streets = ['city', 'ns', 'ew', 'st1', 'st2', 'st3', 'st4'].map(id => roadById[id]);
  const kit = { put, chunk, random: seededRandom(77) };
  const cathedral = placeCathedral(streets, lot => ok(lot));
  if (cathedral) B.push(cathedral);

  // first row: walk both sides of every street and fill the frontage
  for (const R of streets) {
    for (const sd of [1, -1]) {
      let i = 0;
      const n = R.closed ? R.n : R.n - 1;
      while (i < n) {
        const a = R.w(Math.round(i));
        if (Math.hypot(R.x[a], R.z[a]) > 318) {
          i++;
          continue;
        }

        const bw = 3 + r() * 1.3;
        const nb = 3 + ((r() * 3) | 0);
        const w = bw * nb;

        let hit = null;
        for (const d of [16, 11.5]) {
          const c = R.w(Math.round(i + w / 2 / R.step));
          const o = sd * (R.hw + 4.7 + d / 2);
          const b = {
            x: R.x[c] + R.tz[c] * o,
            z: R.z[c] - R.tx[c] * o,
            tx: R.tx[c] * -sd,
            tz: R.tz[c] * -sd,
            nx: -R.tz[c] * sd,
            nz: R.tx[c] * sd,
            w: w - 0.02,
            d,
            nb,
          };

          b.tx = b.nz;
          b.tz = -b.nx;
          if (ok(b)) {
            hit = b;
            break;
          }
        }

        if (!hit) {
          i += 0.5;
          continue;
        }

        hit.row = 1;
        const q = r();
        hit.st = q < 0.42 ? 0 : q < 0.6 ? 1 : q < 0.78 ? 2 : q < 0.93 ? 3 : 4;
        const c = Math.hypot(hit.x, hit.z);
        hit.nf = 3 + ((r() * 4) | 0) + (c < 190 && r() < 0.45 ? 3 : 0);
        hit.roof = pickRoof(hit, kit.random);
        hit.h = SHOP_HEIGHT + hit.nf * FLOOR_HEIGHT;
        B.push(hit);
        i += (w + (r() < 0.1 ? 3.2 : 0)) / R.step;
      }
    }
  }

  // towers behind the first row
  const T = [];
  for (let x = -230; x <= 230; x += 13) {
    for (let z = -196; z <= 196; z += 13) T.push([x + r() * 6 - 3, z + r() * 6 - 3, r()]);
  }

  T.sort((a, b) => a[2] - b[2]);
  for (const [x, z] of T) {
    const bw = 2 + r() * 1.4;
    const nb = 7 + ((r() * 4) | 0);
    const w = bw * nb;
    const d = 16 + r() * 9;

    for (const k of [1, 0.72]) {
      const b = { x, z, tx: 1, tz: 0, nx: 0, nz: -1, w: w * k, d: d * k, nb: Math.round(nb * k), row: 0 };

      b.tx = b.nz;
      b.tz = -b.nx;
      if (!ok(b, 14)) continue;
      const c = Math.hypot(x, z);
      b.nf = 13 + ((r() * 12) | 0) + (c < 150 ? (r() * 18) | 0 : 0);
      b.st = r() < 0.55 ? 4 : r() < 0.5 ? 1 : 3;
      b.h = SHOP_HEIGHT + b.nf * FLOOR_HEIGHT;
      planTower(b, kit.random);
      B.push(b);
      break;
    }
  }

  const WC = [
    ['#7a3a28', '#8c4a30', '#6a2f24', '#a0694a', '#5a4038', '#8a7060'],
    ['#8d8a83', '#74767a', '#a39d92', '#66625c'],
    ['#b9a27e', '#a8b2a6', '#c0b8a8', '#a87a62', '#7f93a0', '#c2a05c'],
    ['#a89a82', '#8c8478', '#b8b0a0', '#6d675f'],
    ['#39506a', '#4c5a5a', '#2f3b4a', '#5b5148'],
  ];

  const NEON = ['#ff2d6a', '#18d8ff', '#ffb01f', '#36ff8a', '#a85bff', '#ff5a1f', '#ff3ad8', '#ffe9b0'];

  const lin = h => {
    col.set(h);
    return [col.r, col.g, col.b];
  };

  for (const b of B) {
    const C = chunk(b.x, b.z);
    const sd = r();
    const wc = lin(WC[b.st][(r() * WC[b.st].length) | 0]);
    const y = STREET_Y + 0.1;
    const bw = b.w / b.nb;
    const ho = WINDOW_HOLE[b.st];
    const base = [...wc, sd];

    // a box's local x axis is (c, -s) in the world
    for (const { w, d, to } of b.blocks || [{ w: b.w, d: b.d, to: b.h }]) {
      addObstacle({ t: 2, x: b.x, z: b.z, a: w / 2, b: d / 2, c: b.tx, s: -b.tz, y: y + to });
    }
    b.sd = sd;
    if (b.landmark) {
      drawCathedral(kit, C, b, y);
      continue;
    }
    const F = [
      [b.nx, b.nz, b.w, b.d / 2],
      [-b.nx, -b.nz, b.w, b.d / 2],
      [b.tx, b.tz, b.d, b.w / 2],
      [-b.tx, -b.tz, b.d, b.w / 2],
    ];

    const isOpen = (x, z, nx, nz) => !inB(x + nx * 1.5, z + nz * 1.5, SHOP_HEIGHT + FLOOR_HEIGHT, b);
    const plain = [b.st, b.w, b.d, 0];
    if (b.row) {
      const top = [b.st, b.w, b.d, b.roof === 'garden' ? 1 : 0];
      for (const L of ['near', 'far']) {
        put(C, L, 'roof', b.x, y, b.z, b.nx, b.nz, b.w, b.h - 0.05, b.d, base, top, [0, 0, 0, 0]);
      }
      drawRoof(kit, C, b, y + b.h, base);
    } else {
      drawTower(
        kit,
        C,
        b,
        y,
        base,
        (x, z, nx, nz) => edge(x + nx * 4, z + nz * 4) < 7 && isOpen(x, z, nx, nz),
      );
    }

    (b.row ? F : []).forEach(([nx, nz, w, o], fi) => {
      const fx = b.x + nx * o;
      const fz = b.z + nz * o;
      const tx = nz;
      const tz = -nx;

      const front = fi === 0;
      const nb = fi < 2 ? b.nb : Math.max(1, Math.round(w / bw));
      const bb = w / nb;

      const e = edge(fx + nx * 4, fz + nz * 4);
      const open = isOpen(fx, fz, nx, nz);
      const street = front || (e < 7 && open);

      const shell = lod =>
        put(
          C,
          lod,
          'face',
          fx,
          y,
          fz,
          nx,
          nz,
          w,
          b.h,
          1,
          base,
          [b.st, w, b.h, street ? SHOP_HEIGHT : 0.6],
          [nb, b.nf, fi, 0],
        );

      shell('far');
      const bh = y + b.h;
      const ledge = (yy, s = 1, k = 1) =>
        put(C, 'near', 'ledge', fx, yy, fz, nx, nz, w + 0.1, s, k, base, [b.st, w, 0.3, 0], [0, 0, 0, 0]);

      if (!open) {
        put(C, 'near', 'wall', fx, y, fz, nx, nz, w, b.h, 1, base, [b.st, w, b.h, 0], [0, 0, 0, 0]);
        return;
      }

      const esc = front && b.st === 0 && r() < 0.6 ? (r() * nb) | 0 : -1;
      const balc = street && b.st !== 4 && r() < 0.4 ? (r() * nb) | 0 : -1;

      for (let f = 0; f < b.nf; f++) {
        for (let k = 0; k < nb; k++) {
          const u = (k + 0.5 - nb / 2) * bb;
          const yy = y + SHOP_HEIGHT + f * FLOOR_HEIGHT;
          const px = fx + tx * u;
          const pz = fz + tz * u;

          put(
            C,
            'near',
            'wall',
            px,
            yy,
            pz,
            nx,
            nz,
            bb,
            FLOOR_HEIGHT,
            1,
            base,
            [b.st, bb, FLOOR_HEIGHT, 0],
            [ho[0], ho[1], k, f + fi * 64],
          );
          if (street && k === esc && f < b.nf - 1) {
            put(
              C,
              'near',
              'escape',
              px,
              yy + 0.25,
              pz,
              nx,
              nz,
              f % 2 ? -1 : 1,
              1,
              1,
              base,
              plain,
              [0, 0, 0, 0],
            );
          } else if (k === balc) {
            put(
              C,
              'near',
              'balcony',
              px,
              yy + 0.12,
              pz,
              nx,
              nz,
              Math.min(1, bb / 2.6),
              1,
              1,
              [...lin(WC[2][(r() * 6) | 0]), r()],
              [b.st, 1, 1, 0],
              [0, 0, 0, 0],
            );
          } else if (b.st < 3 && r() < (street ? 0.1 : 0.16)) {
            put(
              C,
              'near',
              'ac',
              px,
              yy + 0.1,
              pz,
              nx,
              nz,
              1,
              1,
              1,
              [...lin('#b7b5ac'), r()],
              plain,
              [0, 0, 0, 0],
            );
          }
        }
      }

      if (b.st !== 4) {
        for (let f = 1; f < b.nf; f++) {
          if (b.st === 3 || (b.st === 0 && f % 2 === 0)) {
            ledge(y + SHOP_HEIGHT + f * FLOOR_HEIGHT - 0.15, 0.6, 0.55);
          }
        }
      }

      ledge(y + SHOP_HEIGHT - 0.28, 1.1, 1);
      ledge(bh - 0.05, 2, 1.8);
      if (b.st !== 2 && b.st !== 4) {
        for (const k of [0, nb]) {
          const u = (((k - nb / 2) * w) / nb) * 0.985;
          put(
            C,
            'near',
            'pillar',
            fx + tx * u,
            y,
            fz + tz * u,
            nx,
            nz,
            0.55,
            b.h,
            1,
            base,
            [b.st, 0.55, b.h, 0],
            [0, 0, 0, 0],
          );
        }
      }

      if (!street) {
        for (let k = 0; k < nb; k++) {
          const u = (k + 0.5 - nb / 2) * bb;
          put(
            C,
            'near',
            'wall',
            fx + tx * u,
            y,
            fz + tz * u,
            nx,
            nz,
            bb,
            SHOP_HEIGHT,
            1,
            base,
            [b.st, bb, SHOP_HEIGHT, 0],
            [0, 0, 0, 0],
          );
        }

        return;
      }

      // shops along the pavement
      for (let k = 0; k < nb;) {
        const n = Math.min(nb - k, 1 + (r() < 0.55 ? 1 : 0));
        const sw = n * bb;
        const u = (k + n / 2 - nb / 2) * bb;
        const px = fx + tx * u;
        const pz = fz + tz * u;
        const s = r();
        const neon = lin(NEON[(r() * NEON.length) | 0]);
        const pc = lin(['#1d2b26', '#2b1a18', '#15202e', '#33302a', '#3a2412', '#101112'][(r() * 6) | 0]);

        k += n;
        put(
          C,
          'near',
          'shop',
          px,
          y,
          pz,
          nx,
          nz,
          sw,
          SHOP_HEIGHT - 0.3,
          1,
          [...pc, s],
          [b.st, sw, SHOP_HEIGHT - 0.3, 0],
          [0.47, 0.345, 0, 0],
        );
        const lw = Math.min(sw - 0.5, 4.6);
        const boxy = r() < 0.45 ? 1 : 0;

        put(
          C,
          'near',
          'sign',
          px,
          y + 3.48,
          pz,
          nx,
          nz,
          lw,
          lw / 8 + 0.12,
          1,
          [...neon, r()],
          [0, lw, lw / 8 + 0.12, 0],
          [(r() * 16) | 0, boxy, 0, 0],
        );
        addLight(
          px + nx * 0.9,
          y + 3.6,
          pz + nz * 0.9,
          11,
          neon.map(c => (c * 0.85 + 0.06) * (boxy ? 10 : 7)),
          2,
          [nx * 0.75, -0.6, nz * 0.75],
        );
        if (s > 0.12 % 1 || 1) {
          if ((s * 31) % 1 > 0.12) {
            addLight(px + nx * 0.2, y + 2.3, pz + nz * 0.2, 9, [7.5, 5.3, 3.1], 2, [nx, -0.25, nz]);
          }
        }

        if (r() < 0.42) {
          put(
            C,
            'near',
            'awning',
            px,
            y + 2.75,
            pz,
            nx,
            nz,
            sw * 0.92,
            1,
            1,
            [...lin(['#a31621', '#1c5d3a', '#1b3a6b', '#c47a12', '#4a4a48'][(r() * 5) | 0]), r()],
            [0, sw * 0.92, 1, 0],
            [0, 0, 0, 0],
          );
        }
      }

      if (r() < 0.5) {
        const u = (r() < 0.5 ? -1 : 1) * (w / 2 - 0.5);
        const neon = lin(NEON[(r() * 7) | 0]);
        const hh = Math.min(b.nf * FLOOR_HEIGHT - 1, 4.5 + r() * 3);
        const yy = y + SHOP_HEIGHT + 0.6;

        put(
          C,
          'near',
          'blade',
          fx + tx * u,
          yy,
          fz + tz * u,
          nx,
          nz,
          1,
          hh,
          1,
          [...neon, r()],
          [0, 1, hh, 0],
          [(r() * 16) | 0, r() < 0.35 ? 1 : 0, 0, 0],
        );
        addLight(
          fx + tx * u + nx * 1.5,
          yy + hh * 0.35,
          fz + tz * u + nz * 1.5,
          15,
          neon.map(c => (c + 0.05) * 15),
          0,
        );
      }
    });
    // roof kit
    const ry = y + b.h;
    const deck = b.blocks ? b.blocks.at(-1) : b;
    if (b.roof === 'gable' || b.roof === 'mansard') continue;
    const spot = (part, s, c4, w = 1, h = 1) => {
      const u = (r() - 0.5) * (deck.w - 5);
      const v = (r() - 0.5) * (deck.d - 5);

      put(
        C,
        'near',
        part,
        b.x + b.tx * u + b.nx * v,
        ry - 0.05,
        b.z + b.tz * u + b.nz * v,
        b.nx,
        b.nz,
        s * w,
        s * h,
        s,
        c4,
        [0, 1, 1, 0],
        [0, 0, 0, 0],
      );
    };

    if (b.roof === 'flat' && b.st === 0 && r() < 0.55) spot('tank', 1, base);
    for (let k = 0; k < 2 + r() * 3; k++) spot('ac', 1.3 + r() * 1.2, [...lin('#a9aaa6'), r()]);
    spot('block', 3, [...wc, r()], 1, 0.9);
    if (!b.row) {
      for (const L of ['near', 'far']) {
        put(
          C,
          L,
          'block',
          b.x,
          ry - 0.1,
          b.z,
          b.nx,
          b.nz,
          deck.w * 0.55,
          4.5,
          deck.d * 0.55,
          [...wc, r()],
          [0, 1, 1, 0],
          [0, 0, 0, 0],
        );
      }

      addLight(b.x, ry + 6, b.z, 12, [8, 0.3, 0.2], 0);
    }
  }

  drawSkybridges(kit, streets, inB);

  // ---- street furniture
  const solid = (x, z, rr = 0.16, k, refs, light) => {
    const [kg, need] = {
      lamp: [150, 5],
      tlight: [170, 5],
      bin: [30, 2],
      bench: [70, 3],
      hydrant: [60, 3],
      planter: [130, 4],
      stop: [160, 5],
    }[k];

    return addObstacle({ t: 0, x, z, r: rr, y: PAVEMENT_Y + 3, smash: k, kg, need, refs, light, city: 1 });
  };

  const N0 = [0, 0, 0, 0];
  const P0 = [0, 1, 1, 0];
  const grey = [...lin('#30363a'), 0.3];
  const lampC = [64, 43, 24];
  const stops = [];
  const benches = [];

  // traffic lights: one on the far right-hand corner for each way into a crossing
  const signalPosts = [];
  for (const crossing of findCityCrossings()) {
    if (!crossing.signals) continue;
    crossing.on.forEach(([R, at], which) => {
      const across = crossing.on[1 - which][0];
      for (const dir of [1, -1]) {
        const start = across.hw + SIGNAL_SETBACK;
        const spot = [0, 1, 2, 3, 4]
          .map(extra => pointOnRoad(R, at * R.step + dir * (start + extra), -dir * (R.hw + 1.1)))
          .find(q => pavementDepth(q.x, q.z) >= 0.7);
        if (!spot) continue;
        const axis = Math.abs(spot.tx) > Math.abs(spot.tz) ? 1 : 0;
        const ref = put(
          chunk(spot.x, spot.z),
          'near',
          'tlight',
          spot.x,
          PAVEMENT_Y,
          spot.z,
          -spot.tx * dir,
          -spot.tz * dir,
          1,
          1,
          1,
          grey,
          P0,
          [axis, 0, 0, 0],
        );
        solid(spot.x, spot.z, 0.16, 'tlight', [ref]);
        signalPosts.push(spot);
      }
    });
  }

  for (const id of CITY_STREETS) {
    const R = roadById[id];
    for (let i = 3; i < R.n; i += 7) {
      if (Math.hypot(R.x[i], R.z[i]) > 335) continue;
      const s = ((i / 7) | 0) % 2 ? 1 : -1;
      for (const [sd, di, kind] of [
        [s, 0, 'lamp'],
        [-s, 2, 'thing'],
      ]) {
        const q = R.w(i + di);
        const o = sd * (R.hw + (kind === 'lamp' ? 0.85 : 1.1));
        const x = R.x[q] + R.tz[q] * o;
        const z = R.z[q] - R.tx[q] * o;
        const nx = -R.tz[q] * sd;
        const nz = R.tx[q] * sd;

        if (pavementDepth(x, z) < 0.3) continue;
        if (signalPosts.some(q => Math.hypot(q.x - x, q.z - z) < 2.5)) continue;
        const C = chunk(x, z);
        if (kind === 'lamp') {
          const rf = ['near', 'far'].map(L =>
            put(C, L, 'lamp', x, PAVEMENT_Y, z, nx, nz, 1, 1, 1, grey, P0, N0),
          );

          solid(
            x,
            z,
            0.16,
            'lamp',
            rf,
            addLight(x + nx * 2.55, PAVEMENT_Y + 7.7, z + nz * 2.55, 25, lampC, 1),
          );
        } else {
          const k = r();
          const part =
            k < 0.3
              ? 'bin'
              : k < 0.5
                ? 'bench'
                : k < 0.62
                  ? 'hydrant'
                  : k < 0.74
                    ? 'planter'
                    : k < 0.8 && id !== 'city'
                      ? 'stop'
                      : null;

          if (!part) continue;
          const c = part === 'hydrant' ? '#b3221a' : part === 'bin' ? '#24382c' : '#777';
          const ff = part === 'bench' || part === 'stop' ? -1 : 1;
          const oo = part === 'stop' ? 0.6 : 0;

          const rf = put(
            C,
            'near',
            part,
            x - nx * oo,
            PAVEMENT_Y,
            z - nz * oo,
            part === 'stop' ? nx : nx * ff,
            part === 'stop' ? nz : nz * ff,
            1,
            1,
            1,
            [...lin(c), r()],
            P0,
            N0,
          );

          const ob = solid(x, z, part === 'planter' || part === 'stop' ? 0.8 : 0.3, part, [rf]);
          if (part === 'bench') benches.push({ x, z, yaw: Math.atan2(nx * ff, nz * ff), obstacle: ob });
          if (part === 'stop') {
            stops.push([x, z]);
            ob.light = addLight(x, PAVEMENT_Y + 1.8, z, 8, [5, 5.8, 6.5]);
          }
        }
      }
    }

    // cables across the road, some with bulbs
    for (let i = 9; i < R.n; i += 9) {
      if (Math.hypot(R.x[i], R.z[i]) > 300) continue;
      const q = nearRoad(R.x[i], R.z[i], 40);
      const px = R.tz[i];
      const pz = -R.tx[i];
      const w = 2 * (R.hw + 4.6);
      const e = [-1, 1].every(s => inB(R.x[i] + px * s * (R.hw + 5.4), R.z[i] + pz * s * (R.hw + 5.4), 9));

      if (!e) continue;
      const C = chunk(R.x[i], R.z[i]);
      const y = STREET_Y + 9.4 + r() * 2.2;
      const bulb = r() < 0.55;

      put(C, 'near', 'cable', R.x[i], y, R.z[i], R.tx[i], R.tz[i], w, 1, 1, grey, P0, N0);
      if (bulb) {
        put(C, 'near', 'bulbs', R.x[i], y, R.z[i], R.tx[i], R.tz[i], w, 1, 1, grey, P0, N0);
        addLight(R.x[i], y - 1.6, R.z[i], 13, [7, 5, 3.4]);
      }
    }
  }

  // ---- raised pavement, cut out of the road field with marching squares
  {
    const s = 2;
    const X0 = -300;
    const Z0 = -260;
    const nx = 300;
    const nz = 260;
    const f = new Float32Array((nx + 1) * (nz + 1));

    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) f[j * (nx + 1) + i] = pavementDepth(X0 + i * s, Z0 + j * s);
    }

    const p = [];
    const n = [];
    const e = [];

    const v = (x, z, y, nn, d) => {
      p.push(x, y, z);
      n.push(...nn);
      e.push(d);
    };

    for (let j = 0; j < nz; j++) {
      let run = -1;
      const flush = i => {
        if (run < 0) return;
        const x0 = X0 + run * s;
        const x1 = X0 + i * s;
        const z0 = Z0 + j * s;
        const z1 = z0 + s;
        const U = [0, 1, 0];

        for (const q of [
          [x0, z0],
          [x0, z1],
          [x1, z1],
          [x0, z0],
          [x1, z1],
          [x1, z0],
        ]) {
          v(q[0], q[1], PAVEMENT_Y, U, 9);
        }

        run = -1;
      };

      for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i;
        const a = f[k];
        const b = f[k + 1];
        const c = f[k + nx + 2];
        const d = f[k + nx + 1];

        const mn = i < nx ? Math.min(a, b, c, d) : -9;
        if (mn > 2.4) {
          if (run < 0) run = i;
          continue;
        }

        flush(i);
        if (i === nx || Math.max(a, b, c, d) <= 0) continue;
        const x = X0 + i * s;
        const z = Z0 + j * s;
        const C = [
          [x, z, a],
          [x + s, z, b],
          [x + s, z + s, c],
          [x, z + s, d],
        ];

        const poly = [];
        const cut = [];

        for (let q = 0; q < 4; q++) {
          const A = C[q];
          const D = C[(q + 1) % 4];

          if (A[2] > 0) poly.push(A);
          if (A[2] > 0 !== D[2] > 0) {
            const t = A[2] / (A[2] - D[2]);
            const w = [A[0] + (D[0] - A[0]) * t, A[1] + (D[1] - A[1]) * t, 0];

            poly.push(w);
            cut.push(w);
          }
        }

        for (let q = 1; q < poly.length - 1; q++) {
          for (const w of [poly[0], poly[q + 1], poly[q]]) v(w[0], w[1], PAVEMENT_Y, [0, 1, 0], w[2]);
        }

        if (cut.length === 2) {
          let [A, D] = cut;
          const gx = b + c - a - d;
          const gz = c + d - a - b;

          const l = Math.hypot(gx, gz) || 1;
          const nn = [-gx / l, 0, -gz / l];
          if ((D[0] - A[0]) * nn[2] - (D[1] - A[1]) * nn[0] > 0) [A, D] = [D, A];
          const yb = STREET_Y - 0.3;
          for (const [w, y] of [
            [A, yb],
            [D, yb],
            [D, PAVEMENT_Y],
            [A, yb],
            [D, PAVEMENT_Y],
            [A, PAVEMENT_Y],
          ]) {
            v(w[0], w[1], y, nn, 0);
          }
        }
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute('aE', new THREE.Float32BufferAttribute(e, 1));
    const mt = litMaterial(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), 'pave', {
      vp: 'attribute float aE; varying float vE; varying vec3 vNo;',
      v: 'vE=aE; vNo=normal;',
      fp: `
          varying float vE;
          varying vec3 vNo;
          float hq(vec2 p){
            return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5);
          }
        `,
      f: [
        [
          '#include <map_fragment>',
          /* glsl */ `
              vec2 P=vWPos.xz;
              float n1=texture(tNoise,P/23.).r,n2=texture(tNoise,P/3.7).g;
              vec2 q=P/vec2(.9,.6);
              q.x+=.5*mod(floor(q.y),2.);
              vec2 id=floor(q),fr=fract(q)-.5;
              vec2 fw=fwidth(q);
              float fd=smoothstep(.6,.2,max(fw.x,fw.y));
              vec2 ee=smoothstep(vec2(.49,.485),vec2(.465,.45),abs(fr));
              float sl=ee.x*ee.y;
              float h=hq(id);
              vec3 A=vec3(.27,.262,.25)*(.72+.4*h*fd+.35*n2)*(1.-.3*smoothstep(.5,.75,n1));
              A*=mix(1.,mix(.45,1.,sl),fd);
              float R=.88-.15*h;
              vec2 T=(-sign(fr)*(1.-ee)*.6+(vec2(h,fract(h*7.))-.5)*.05)*fd+(vec2(n2,n1)-.5)*.12;
              float kb=step(vE,.32);
              if(kb>.5||vNo.y<.5){
                A=vec3(.36,.35,.33)*(.7+.5*n2)*(1.-.6*step(abs(fract((P.x+P.y)/1.4)-.5),.006));
                T=vec2(0.);
              }
              float gum=smoothstep(.05,.035,length(fract(P*.7+n1)-.5)*step(.75,hq(floor(P*.7+n1)))+step(hq(floor(P*.7+n1)),.75));
              A*=1.-.45*gum;
              float wt=uWet,pd=wt*smoothstep(.56,.66,n1*.7+n2*.32)*step(.32,vE)*step(.5,vNo.y);
              A*=mix(1.,.55,wt);
              R=mix(mix(R,.38,wt),.05,pd);
              T*=1.-pd;
              vec2 rgs=wt>.05&&vNo.y>.5&&distance(vWPos,cameraPosition)<35.?rings(P)*wt:vec2(0.);
              T+=rgs*mix(.15,.5,pd);
              diffuseColor.rgb=A;
            `,
        ],
        ['#include <roughnessmap_fragment>', 'float roughnessFactor=R;'],
        [
          '#include <normal_fragment_maps>',
          `
              {
                vec3 Nw=normalize(vNo+(vNo.y>.5?vec3(T.x,0.,T.y):vec3(0.)));
                normal=normalize((viewMatrix*vec4(Nw,0.)).xyz);
              }
            `,
        ],
        [
          '#include <aomap_fragment>',
          `
              reflectedLight.indirectDiffuse*=streetBounce(vWPos);
              if(uRef>.5&&wt>.01&&vNo.y>.5){
                float F;
                vec3 rf=mirror(vWPos-vec3(0.,.16,0.),T,rgs,pd,normalize(vWPos-cameraPosition),F);
                reflectedLight.indirectSpecular=rf*F*wt*mix(.55,1.,pd);
              }
            `,
        ],
      ],
    });

    const me = new THREE.Mesh(g, mt);
    me.receiveShadow = true;
    me.name = 'pave';
    scene.add(me);
  }

  // ---- one instanced mesh per part; only blocks near the camera are copied in
  const mat = new THREE.MeshStandardMaterial();
  mat.userData.u = { tSign: { value: makeSignAtlas() } };
  litMaterial(mat, 'citykit', {
    vp: `
      attribute vec2 aP,aH;
      attribute vec4 iC,iP,iQ;
      varying vec3 vL,vVd,vWn;
      varying vec2 vPm,vU;
      varying vec4 vC,vPq,vQ;
    `,
    v: `
      if(dot(aH,aH)>0.) transformed.xy=vec2(0.,.52)+aH*iQ.xy;
      if(dot(aH,aH)>0.&&iQ.x<=0.) transformed.z=0.;
      vPm=aP;
      vC=iC;
      vPq=iP;
      vQ=iQ;
      vL=transformed*vec3(iP.y,iP.z,1.);
      {
        mat3 im=mat3(instanceMatrix);
        vec3 ax=normalize(im[0]),az=normalize(im[2]);
        vec3 w=(instanceMatrix*vec4(transformed,1.)).xyz;
        vec3 v=w-cameraPosition;
        vVd=vec3(dot(v,ax),v.y,dot(v,az));
        vWn=normalize(ax*normal.x/length(im[0])+im[1]*normal.y/dot(im[1],im[1])+az*normal.z/length(im[2]));
        vec3 tn=abs(vWn.y)>.7?vec3(1.,0.,0.):normalize(vec3(vWn.z,0.,-vWn.x));
        vU=vec2(dot(w,tn),abs(vWn.y)>.7?w.z:w.y);
        if(int(aP.x+.5)==${SURFACE_ID.ROOF}) vL=vec3(position.x*iP.y,0.,position.z*iP.z);
      }
    `,
    fp: CITY_FRAGMENT,
    f: [
      ['#include <map_fragment>', CITY_BODY],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(Rg,.04,1.);'],
      ['#include <metalnessmap_fragment>', 'float metalnessFactor=Me;'],
      ['#include <normal_fragment_maps>', CITY_BUMP],
      ['#include <emissivemap_fragment>', 'totalEmissiveRadiance+=em;'],
      [
        '#include <aomap_fragment>',
        `
          {
            float g=mix(.45,1.,smoothstep(21.,30.,vWPos.y))*AO;
            reflectedLight.indirectDiffuse*=g*streetBounce(vWPos);
            reflectedLight.indirectSpecular*=g;
          }
          ${CITY_PANES}
        `,
      ],
    ],
  });
  // depth-only twin of the same vertex shader: draws first so hidden walls never run the expensive surface shader
  const pre = new THREE.MeshStandardMaterial({ colorWrite: false });

  pre.onBeforeCompile = sh => {
    mat.onBeforeCompile(sh);
    sh.fragmentShader = 'void main(){ gl_FragColor=vec4(0.); }';
  };

  pre.customProgramCacheKey = () => 'citypre';
  const F = 28;
  const mesh = {};

  for (const k in P) {
    let cap = 0;
    for (const c of list) cap += Math.max(c.near[k]?.length || 0, c.far[k]?.length || 0) / F;
    if (!cap) continue;
    cap += FLYING;
    for (const c of list) for (const L of ['near', 'far']) if (c[L][k]) c[L][k] = new Float32Array(c[L][k]);
    const g = P[k];
    const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * F), F).setUsage(
      THREE.DynamicDrawUsage,
    );

    const im = new THREE.InstancedMesh(g, mat, cap);
    im.instanceMatrix = new THREE.InterleavedBufferAttribute(buf, 16, 0);
    for (const [n, o] of [
      ['iC', 16],
      ['iP', 20],
      ['iQ', 24],
    ]) {
      g.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, o));
    }

    im.count = 0;
    im.frustumCulled = false;
    im.castShadow = !['cable', 'bulbs', 'sign', 'hydrant', 'ac', 'shop', 'attic', 'dormer'].includes(k);
    im.receiveShadow = true;
    if (!NOT_MIRRORED.includes(k)) {
      im.layers.enable(1);
    }

    im.renderOrder = 0.2;
    scene.add(im);
    let pm = null;
    if (!['cable', 'bulbs', 'hydrant', 'bin'].includes(k)) {
      pm = new THREE.InstancedMesh(g, pre, cap);
      pm.instanceMatrix = im.instanceMatrix;
      pm.frustumCulled = false;
      pm.layers.mask = im.layers.mask;
      pm.renderOrder = -1;
      scene.add(pm);
    }

    mesh[k] = { im, buf, setCount: splitByView(im), pm };
  }

  let last = '';
  const view = new ViewCone();
  const dir = new THREE.Vector3();
  const fly = [];
  const fq = new THREE.Quaternion();
  const fm = new THREE.Matrix4();
  const fv = new THREE.Vector3();
  const f1 = new THREE.Vector3(1, 1, 1);
  const TALL = { lamp: 1, tlight: 1, stop: 1 };

  const drawFly = () => {
    const n = {};
    for (const f of fly) {
      const g = mesh[f.k];
      const i = (n[f.k] = (n[f.k] || 0) + 1) - 1;

      if (i >= FLYING) continue;
      const o = i * F;
      g.buf.array.set(f.d, o);
      fm.compose(f.p, f.q, f1);
      if (f.com) {
        fv.set(0, -f.com, 0).applyQuaternion(f.q);
        fm.elements[12] += fv.x;
        fm.elements[13] += fv.y;
        fm.elements[14] += fv.z;
      }

      g.buf.array.set(fm.elements, o);
      g.buf.addUpdateRange(o, F);
      g.buf.needsUpdate = true;
    }
  };

  const st = {
    fly,
    benches,
    smash(o, v) {
      const [c, lod, k, i] = o.refs[0];
      const a = c[lod][k];
      const d = a.slice(i * F, i * F + F);

      for (const [c, lod, k, i] of o.refs) c[lod][k].fill(0, i * F, i * F + 12);
      last = '';
      if (o.light) setLightOn(o.light, 0);
      const sp = Math.hypot(v.x, v.z) || 1;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(d[8], d[10]));
      const tall = TALL[k];
      const com = tall ? 0 : k === 'bench' || k === 'planter' ? 0.35 : 0.4;

      fly.push({
        o,
        k,
        d,
        tall,
        com,
        q,
        q0: q.clone(),
        p: new THREE.Vector3(d[12], d[13] + com, d[14]),
        v: tall
          ? new THREE.Vector3(v.x * 0.35, 1.2, v.z * 0.35)
          : new THREE.Vector3(
              v.x * (0.7 + Math.random() * 0.4),
              1.6 + sp * 0.16 * Math.random(),
              v.z * (0.7 + Math.random() * 0.4),
            ),
        ax: tall
          ? new THREE.Vector3(v.z / sp, 0, -v.x / sp)
          : new THREE.Vector3(
              v.z / sp + Math.random() - 0.5,
              Math.random() - 0.5,
              -v.x / sp + Math.random() - 0.5,
            ).normalize(),
        w: tall ? 0.5 + sp * 0.06 : 2 + sp * 0.35,
        an: 0,
        t: 0,
      });
    },
    step(dt, P) {
      for (let i = fly.length - 1; i >= 0; i--) {
        const f = fly[i];
        f.t += dt;
        if (f.t > 25 && Math.hypot(f.p.x - P.x, f.p.z - P.z) > 190) {
          for (const [c, lod, k, j] of f.o.refs) c[lod][k].set(f.d, j * F);
          f.o.dead = 0;
          if (f.o.light) setLightOn(f.o.light, 1);
          fly.splice(i, 1);
          last = '';
          continue;
        }

        if (f.t > 9) continue;
        const g = pavementDepth(f.p.x, f.p.z) > 0 ? PAVEMENT_Y : STREET_Y + 0.04;
        const lo = g + (f.tall ? 0 : 0.22);

        f.v.y -= 11 * dt;
        f.p.addScaledVector(f.v, dt);
        if (f.p.y < lo) {
          f.p.y = lo;
          f.v.y = f.v.y < -1.5 ? -f.v.y * 0.3 : 0;
          const k = Math.exp(-dt * 3.2);
          f.v.x *= k;
          f.v.z *= k;
          if (!f.tall) f.w *= Math.exp(-dt * 4);
        }

        if (f.tall) {
          if (f.an < 1.53) {
            f.w += Math.sin(f.an + 0.12) * 2.6 * dt;
            f.an += f.w * dt;
            if (f.an >= 1.53) {
              f.an = 1.53;
              if (f.w > 0.8) f.land = 1;
            }
          }

          f.q.setFromAxisAngle(f.ax, f.an).multiply(f.q0);
        } else if (f.w > 0.05) f.q.premultiply(fq.setFromAxisAngle(f.ax, f.w * dt));
      }
    },
    buildings: B.length,
    chunks: list.length,
    parts: 0,
    B,
    stops,
    mesh,
    list,
    mat,
    R: 104,
    update(cam) {
      view.update(cam);
      cam.getWorldDirection(dir);
      const px = cam.position.x;
      const pz = cam.position.z;

      let key = '';
      for (const c of list) {
        const dx = c.x - px;
        const dz = c.z - pz;
        const d = Math.hypot(dx, dz);
        const a = dx * dir.x + dz * dir.z;
        const lim = st.R + (c.on === 1 ? 14 : 0);

        c.seen = view.sees(c.x, c.z, CHUNK_REACH);
        c.on = d < lim && (a > -20 || d < 78) ? 1 : c.seen || d < SHADOW_REACH ? 0 : -1;
        key += (c.on + 1) * 2 + +c.seen;
      }

      if (key === last) {
        if (fly.length) drawFly();
        return;
      }

      last = key;
      st.parts = 0;
      for (const k in mesh) {
        const { buf, pm, setCount } = mesh[k];
        // knocked-over furniture first, then chunks in view, then chunks that only cast shadows
        let o = fly.length ? FLYING * F : 0;
        buf.array.fill(0, 0, o);
        let seen = 0;
        for (const pass of [true, false]) {
          for (const c of list) {
            if (c.seen !== pass) continue;
            const a = c.on === 1 ? c.near[k] : c.on === 0 ? c.far[k] : null;
            if (a) {
              buf.array.set(a, o);
              o += a.length;
            }
          }
          if (pass) seen = o / F;
        }

        setCount(seen, o / F);
        if (pm) {
          pm.count = seen;
          pm.visible = seen > 0;
        }

        st.parts += seen;
        if (o) {
          buf.clearUpdateRanges();
          buf.addUpdateRange(0, o);
          buf.needsUpdate = true;
        }
      }

      drawFly();
    },
  };

  return st;
}

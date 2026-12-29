/**
 * What gives the city its skyline: towers that step back as they rise, pitched roofs, roof gardens,
 * walkways over the streets and one cathedral to find your way by.
 *
 * `kit.put(chunk, lod, part, x, y, z, nx, nz, sx, sy, sz, colour, place, extra)` adds one piece;
 * see city.js for the layout of the last three.
 */
import { FLOOR_HEIGHT, SHOP_HEIGHT, STREET_Y, WINDOW_HOLE } from './city-kit.js';
import { addLight } from '../render/lights.js';
import { findCityCrossings } from '../world/city-crossings.js';

const NONE = [0, 0, 0, 0];
const PLAIN = [0, 1, 1, 0];
const LODS = ['near', 'far'];
const GARDEN = 1; // fourth number of a roof's place: planted
const SLATE_GREY = [0.075, 0.085, 0.1, 0.4];

// ---- towers

/** Where a tower steps back: share of its floors reached, and share of its width kept above. */
const STEPS = [
  [
    [0.5, 1],
    [0.8, 0.76],
    [1, 0.5],
  ],
  [
    [0.35, 1],
    [1, 0.72],
  ],
  [
    [0.42, 1],
    [0.66, 0.84],
    [0.86, 0.64],
    [1, 0.42],
  ],
];
const TALL_ENOUGH = 15; // floors

/** Splits a tower into blocks, widest first: { w, d, nb, from, to } with heights above its foot. */
export function planTower(b, random) {
  const steps = b.nf >= TALL_ENOUGH && random() < 0.72 ? STEPS[(random() * STEPS.length) | 0] : [[1, 1]];
  let floor = 0;
  b.blocks = steps.map(([share, width]) => {
    const from = floor ? SHOP_HEIGHT + floor * FLOOR_HEIGHT : 0;
    const top = Math.round(b.nf * share);
    const block = {
      w: b.w * width,
      d: b.d * width,
      nb: Math.max(2, Math.round(b.nb * width)),
      nf: top - floor,
      from,
      to: SHOP_HEIGHT + top * FLOOR_HEIGHT,
    };
    floor = top;
    return block;
  });
}

/** `meetsStreet(x, z, nx, nz)` says whether a face at the foot has shops in it. */
export function drawTower(kit, chunk, b, y, colour, meetsStreet) {
  const bay = b.w / b.nb;
  b.blocks.forEach((block, level) => {
    const { w, d, from, to } = block;
    const last = level === b.blocks.length - 1;
    const faces = [
      [b.nx, b.nz, w, d / 2, block.nb],
      [-b.nx, -b.nz, w, d / 2, block.nb],
      [b.tx, b.tz, d, w / 2, Math.max(1, Math.round(d / bay))],
      [-b.tx, -b.tz, d, w / 2, Math.max(1, Math.round(d / bay))],
    ];
    faces.forEach(([nx, nz, width, out, bays], side) => {
      const x = b.x + nx * out;
      const z = b.z + nz * out;
      const foot = level ? 0 : meetsStreet(x, z, nx, nz) ? SHOP_HEIGHT : 0.6;
      const place = [b.st, width, to - from, foot];
      for (const lod of LODS) {
        // the second number also keeps the lit windows of one block from repeating in the next
        const windows = [bays, block.nf, side + level * 4, 0];
        kit.put(chunk, lod, 'face', x, y + from, z, nx, nz, width, to - from, 1, colour, place, windows);
      }
      const rim = [b.st, width, 0.3, 0];
      kit.put(chunk, 'near', 'ledge', x, y + to - 0.05, z, nx, nz, width + 0.1, 2, 1.4, colour, rim, NONE);
    });
    const roof = [b.st, w, d, last ? 0 : GARDEN];
    for (const lod of LODS) {
      kit.put(chunk, lod, 'roof', b.x, y + from, b.z, b.nx, b.nz, w, to - from - 0.05, d, colour, roof, NONE);
    }
    if (!last) plantTerrace(kit, chunk, b, block, b.blocks[level + 1], y + to);
  });
}

/** Trees along the edge that is left where a tower steps back. */
function plantTerrace(kit, chunk, b, below, above, y) {
  for (const [ax, az, bx, bz, length, out] of [
    [b.nx, b.nz, b.tx, b.tz, below.w, (below.d + above.d) / 4],
    [-b.nx, -b.nz, b.tx, b.tz, below.w, (below.d + above.d) / 4],
    [b.tx, b.tz, b.nx, b.nz, above.d, (below.w + above.w) / 4],
    [-b.tx, -b.tz, b.nx, b.nz, above.d, (below.w + above.w) / 4],
  ]) {
    const count = Math.max(1, Math.floor(length / 5));
    for (let i = 0; i < count; i++) {
      const along = ((i + 0.5) / count - 0.5) * (length - 2) + kit.random() - 0.5;
      plantTree(kit, chunk, b.x + ax * out + bx * along, y, b.z + az * out + bz * along);
    }
  }
}

function plantTree(kit, chunk, x, y, z) {
  const size = 0.8 + kit.random() * 0.6;
  const turn = kit.random() * 6.28;
  const colour = [0.07, 0.12, 0.03, kit.random()];
  const facing = [Math.sin(turn), Math.cos(turn)];
  kit.put(chunk, 'near', 'roofTree', x, y - 0.1, z, ...facing, size, size, size, colour, PLAIN, NONE);
}

// ---- roofs along the streets

/** Which roof a street building gets: 'gable', 'mansard', 'garden' or 'flat'. */
export function pickRoof(b, random) {
  const roll = random();
  if (b.st === 4 || b.st === 1) return roll < 0.35 ? 'garden' : 'flat';
  if (b.w < 14.5 && roll < 0.42) return 'gable';
  if (b.st !== 0 && roll < 0.75) return 'mansard';
  return roll > 0.86 ? 'garden' : 'flat';
}

/** `y` is the top of the walls. */
export function drawRoof(kit, chunk, b, y, colour) {
  if (b.roof === 'gable') drawGable(kit, chunk, b, y, colour);
  if (b.roof === 'mansard') drawMansard(kit, chunk, b, y, colour);
  if (b.roof === 'garden') {
    for (let i = 0; i < 5; i++) {
      const along = (i / 4 - 0.5) * (b.w - 3) + kit.random() - 0.5;
      const out = b.d / 2 - 1.5 - kit.random() * 2;
      plantTree(kit, chunk, b.x + b.tx * along + b.nx * out, y, b.z + b.tz * along + b.nz * out);
    }
  }
}

function drawGable(kit, chunk, b, y, colour) {
  const height = Math.min(b.w * 0.52, 6.4);
  for (const lod of LODS) {
    const place = [b.st, b.w, height, 0];
    kit.put(chunk, lod, 'gable', b.x, y, b.z, b.nx, b.nz, b.w, height, b.d, colour, place, NONE);
  }
  const [w, h] = [1.5, 1.9];
  const out = b.d / 2;
  const at = [b.x + b.nx * out, y + height * 0.18, b.z + b.nz * out];
  kit.put(chunk, 'near', 'attic', ...at, b.nx, b.nz, w, h, 1, colour, [b.st, w, h, 0], [0.4, 0.42, 9, 60]);
}

function drawMansard(kit, chunk, b, y, colour) {
  const height = 3.7;
  for (const lod of LODS) {
    const place = [b.st, b.w * 0.78, b.d * 0.78, 0];
    kit.put(chunk, lod, 'mansard', b.x, y, b.z, b.nx, b.nz, b.w, height, b.d, SLATE_GREY, place, NONE);
  }
  const bay = b.w / b.nb;
  const [w, h] = [Math.min(1.5, bay * 0.45), 1.9];
  const out = b.d / 2 - 0.12;
  for (let i = 0; i < b.nb; i++) {
    const along = (i + 0.5 - b.nb / 2) * bay * 0.86;
    const at = [b.x + b.tx * along + b.nx * out, y + 0.45, b.z + b.tz * along + b.nz * out];
    kit.put(chunk, 'near', 'dormer', ...at, b.nx, b.nz, w, h, 1, colour, [b.st, w, h, 0], [0.38, 0.4, i, 61]);
  }
}

// ---- walkways over the streets

const BRIDGE = { floor: SHOP_HEIGHT + 3 * FLOOR_HEIGHT, height: 3.5, width: 3.4, most: 6, apart: 105 };

/** `built(x, z, height)` says whether a building that tall stands there. */
export function drawSkybridges(kit, streets, built) {
  const crossings = findCityCrossings();
  const bridges = [];
  for (const R of streets) {
    const reach = R.hw + 5.6;
    for (let i = 4; i < R.n - 4 && bridges.length < BRIDGE.most; i += 2) {
      const nearCrossing = crossings.some(c =>
        c.on.some(([road, at]) => road === R && Math.abs(at - i) * R.step < 26),
      );
      if (nearCrossing || bridges.some(q => Math.hypot(q[0] - R.x[i], q[1] - R.z[i]) < BRIDGE.apart))
        continue;
      const roof = BRIDGE.floor + BRIDGE.height + 0.6;
      const landsOn = side =>
        [-2, 2].every(along =>
          built(
            R.x[i] + R.tz[i] * side * reach + R.tx[i] * along,
            R.z[i] - R.tx[i] * side * reach + R.tz[i] * along,
            roof,
          ),
        );
      if (!landsOn(1) || !landsOn(-1)) continue;
      bridges.push([R.x[i], R.z[i]]);
      drawBridge(kit, R.x[i], R.z[i], R.tx[i], R.tz[i], reach * 2);
    }
  }
  return bridges;
}

function drawBridge(kit, x, z, tx, tz, length) {
  const chunk = kit.chunk(x, z);
  const y = STREET_Y + 0.1 + BRIDGE.floor;
  const frame = [0.05, 0.055, 0.065, 0.3];
  const { width, height } = BRIDGE;
  for (const lod of LODS) {
    for (const s of [1, -1]) {
      const place = [4, length, height, 0];
      const at = [x + (tx * s * width) / 2, y, z + (tz * s * width) / 2];
      const windows = [Math.round(length / 2.4), 1, s + 1, 0];
      kit.put(chunk, lod, 'face', ...at, tx * s, tz * s, length, height, 1, frame, place, windows);
    }
    for (const up of [-0.4, height]) {
      kit.put(chunk, lod, 'block', x, y + up, z, tx, tz, length, 0.42, width + 0.3, frame, PLAIN, NONE);
    }
  }
  addLight(x, y - 1.2, z, 15, [9, 7.6, 5.4], 0);
}

// ---- the cathedral

export const CATHEDRAL_LOT = { w: 25, d: 41, forecourt: 5 };

/** Finds room beside a street, as near the middle of town as it can. `free(lot)` checks one. */
export function placeCathedral(streets, free) {
  let best = null;
  let nearest = Infinity;
  const { w, d, forecourt } = CATHEDRAL_LOT;
  for (const R of streets) {
    for (let i = 4; i < R.n - 4; i += 3) {
      const away = Math.hypot(R.x[i], R.z[i]);
      if (away >= nearest || away < 45) continue;
      for (const side of [1, -1]) {
        const o = side * (R.hw + 4.7 + forecourt + d / 2);
        const [nx, nz] = [-R.tz[i] * side, R.tx[i] * side];
        const lot = { x: R.x[i] + R.tz[i] * o, z: R.z[i] - R.tx[i] * o, nx, nz, tx: nz, tz: -nx, w, d };
        if (!free(lot)) continue;
        best = lot;
        nearest = away;
      }
    }
  }
  return best && { ...best, landmark: true, row: 0, st: 3, nb: 1, nf: 4, h: 20 };
}

export function drawCathedral(kit, chunk, b, y) {
  const stone = [0.42, 0.38, 0.31, 0.37];
  for (const lod of LODS) {
    const place = [3, 1, 1, 0];
    kit.put(chunk, lod, 'cathedral', b.x, y, b.z, b.nx, b.nz, 1, 1, 1, stone, place, WINDOW_NONE);
  }
  for (const side of [-1, 1]) {
    const out = b.d / 2 + 3;
    const flood = [b.x + b.nx * out + b.tx * side * 6, y + 2, b.z + b.nz * out + b.tz * side * 6];
    addLight(...flood, 30, [52, 38, 24], 0);
  }
}

const WINDOW_NONE = [...WINDOW_HOLE[3], 0, 0];

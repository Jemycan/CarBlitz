/**
 * Parts for the buildings that break up the skyline: pitched roofs, dormers, roof gardens and the
 * cathedral. Built with the same PartBuilder as the rest of the city kit.
 */
import { SURFACE_ID } from './city-surfaces.js';

const { WALL, TRIM, GLASS, IRON, WOOD, ROOF, SLATE, LEAF, STAINED } = SURFACE_ID;
const WINDOW = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

/** One bay of glass whose size comes from the instance, like the windows in the walls. */
const pane = (k, z) => k.quad([-0.4, 0.1, z], [0.4, 0.1, z], [0.4, 0.9, z], [-0.4, 0.9, z], GLASS, 0, WINDOW);

/** A ridge running back from the street, with a triangle of wall at each end. */
function gable(k) {
  k.tri([-0.5, 0, 0.5], [0.5, 0, 0.5], [0, 1, 0.5], [0, 0, 1], WALL);
  k.tri([0.5, 0, -0.5], [-0.5, 0, -0.5], [0, 1, -0.5], [0, 0, -1], WALL);
  k.quad([0.52, -0.03, 0.515], [0.52, -0.03, -0.515], [0, 1.02, -0.515], [0, 1.02, 0.515], SLATE);
  k.quad([-0.52, -0.03, -0.515], [-0.52, -0.03, 0.515], [0, 1.02, 0.515], [0, 1.02, -0.515], SLATE);
}

/** Four steep slate sides and a flat top. */
function mansard(k) {
  const [o, i] = [0.5, 0.39];
  const ring = r => [
    [-r, r],
    [r, r],
    [r, -r],
    [-r, -r],
  ];
  const [low, high] = [ring(o), ring(i)];
  for (let n = 0; n < 4; n++) {
    const m = (n + 1) % 4;
    const at = ([x, z], y) => [x, y, z];
    k.quad(at(low[n], 0), at(low[m], 0), at(high[m], 1), at(high[n], 1), SLATE);
  }
  k.quad([-i, 1, i], [i, 1, i], [i, 1, -i], [-i, 1, -i], ROOF);
}

function roofTree(k) {
  k.cyl(0, 0, 0, 0.13, 0.08, 1.5, 6, WOOD, 0);
  for (const [x, y, z, r, h] of [
    [0, 1.1, 0, 1.15, 1.5],
    [0.55, 1.6, 0.3, 0.8, 1.1],
    [-0.45, 1.9, -0.35, 0.85, 1.2],
  ]) {
    k.cyl(x, y, z, r * 0.45, r, h * 0.4, 7, LEAF, 0);
    k.cyl(x, y + h * 0.4, z, r, r * 0.72, h * 0.35, 7, LEAF, 0);
    k.cyl(x, y + h * 0.75, z, r * 0.72, 0.05, h * 0.3, 7, LEAF, 0);
  }
}

/** Adds a pointed arch, standing on `y`, facing along `n`. */
function lancet(k, [x, y, z], [nx, nz], width, height, surface, out) {
  const half = width / 2;
  const spring = height - width * 0.95; // where the sides start to lean together
  const side = [
    [half, 0],
    [half, spring],
    ...[
      [0.86, 0.42],
      [0.56, 0.72],
      [0.22, 0.92],
    ].map(([across, up]) => [half * across, spring + (height - spring) * up]),
  ];
  const outline = [...side, [0, height], ...side.map(([a, b]) => [-a, b]).reverse()];
  const at = ([a, b]) => [x + nz * a + nx * out, y + b, z - nx * a + nz * out];
  const middle = at([0, height * 0.45]);
  outline.forEach((p, i) => {
    k.tri(middle, at(p), at(outline[(i + 1) % outline.length]), [nx, 0, nz], surface);
  });
}

/** A tall window: coloured glass inside a stone surround. */
function stainedWindow(k, at, facing, width, height) {
  lancet(k, [at[0], at[1] - 0.25, at[2]], facing, width + 0.5, height + 0.55, TRIM, 0.05);
  lancet(k, at, facing, width, height, STAINED, 0.1);
}

const NAVE = { half: 6, back: -19, front: 13, eaves: 13, ridge: 20 };
const AISLE = { out: 10, low: 6, high: 8.5 };
const TOWER = { x: 7.4, z: 15.5, half: 3.3, height: 27, spire: 15 };
const BAYS = [-15.5, -10, -4.5, 1, 6.5];

/** The cathedral, in metres, facing +z. Its lot is CATHEDRAL_LOT in city-landmarks.js. */
function cathedral(k) {
  const depth = NAVE.front - NAVE.back;
  const middle = (NAVE.front + NAVE.back) / 2;
  k.box(0, NAVE.eaves / 2, middle, NAVE.half * 2, NAVE.eaves, depth, WALL);
  for (const s of [1, -1]) {
    const [x0, z0, z1] = [
      s * (NAVE.half + 0.3),
      s > 0 ? NAVE.front : NAVE.back,
      s > 0 ? NAVE.back : NAVE.front,
    ];
    k.quad([x0, NAVE.eaves, z0], [x0, NAVE.eaves, z1], [0, NAVE.ridge, z1], [0, NAVE.ridge, z0], SLATE);
    k.box(s * 8, AISLE.low / 2, middle, 4, AISLE.low, depth, WALL);
    const [x1, x2] = [s * (AISLE.out + 0.2), s * NAVE.half];
    k.quad([x1, AISLE.low, z0], [x1, AISLE.low, z1], [x2, AISLE.high, z1], [x2, AISLE.high, z0], SLATE);
  }
  for (const [z, n] of [
    [NAVE.front, 1],
    [NAVE.back, -1],
  ]) {
    const e = NAVE.half * n;
    k.tri([-e, NAVE.eaves, z], [e, NAVE.eaves, z], [0, NAVE.ridge, z], [0, 0, n], WALL);
  }
  for (const z of BAYS) {
    for (const s of [1, -1]) {
      stainedWindow(k, [s * NAVE.half, 8.9, z], [s, 0], 1.7, 3.8);
      stainedWindow(k, [s * AISLE.out, 1.4, z], [s, 0], 1.7, 4);
      // a flying buttress: a pier outside the aisle and a strut leaning on the nave
      const pier = z + 2.75;
      k.box(s * 11, 4.6, pier, 1.3, 9.2, 0.9, WALL);
      k.cyl(s * 11, 9.2, pier, 0.75, 0.02, 2.8, 4, TRIM, 0);
      k.box(s * 8.4, 9.9, pier, 5.4, 0.55, 0.5, TRIM, 0, -s * 0.52);
    }
  }
  // west front: portal, rose window and two towers with spires
  const face = NAVE.front + 1.2;
  k.box(0, 9, NAVE.front + 0.6, 9, 18, 1.2, WALL);
  lancet(k, [0, 0, face], [0, 1], 5, 7.4, TRIM, 0.05);
  lancet(k, [0, 0, face], [0, 1], 3.6, 6.2, WOOD, 0.12);
  for (let i = 0; i < 20; i++) {
    const p = (r, j, z) => [Math.cos((j / 20) * 6.2832) * r, 12 + Math.sin((j / 20) * 6.2832) * r, face + z];
    k.tri([0, 12, face + 0.05], p(3.1, i, 0.05), p(3.1, i + 1, 0.05), [0, 0, 1], TRIM);
    k.tri([0, 12, face + 0.1], p(2.7, i, 0.1), p(2.7, i + 1, 0.1), [0, 0, 1], STAINED);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    k.box(0, 12, face + 0.14, 5.5, 0.13, 0.12, TRIM, 0, a);
  }
  for (const s of [1, -1]) {
    const x = s * TOWER.x;
    const { z, half, height, spire } = TOWER;
    k.box(x, height / 2, z, half * 2, height, half * 2, WALL);
    for (const y of [8, 16, height]) k.box(x, y, z, half * 2 + 0.5, 0.45, half * 2 + 0.5, TRIM);
    stainedWindow(k, [x, 9.2, z + half], [0, 1], 1.8, 5.4);
    for (const [nx, nz] of [
      [0, 1],
      [0, -1],
      [s, 0],
      [-s, 0],
    ]) {
      for (const side of [-1.15, 1.15]) {
        const at = [x + nx * half + nz * side, 17.4, z + nz * half - nx * side];
        lancet(k, at, [nx, nz], 1.5, 6.6, IRON, 0.06);
      }
    }
    k.cyl(x, height, z, half * 0.98, 0.05, spire, 8, SLATE, 0);
    for (const a of [-1, 1]) {
      for (const b of [-1, 1])
        k.cyl(x + a * half * 0.9, height, z + b * half * 0.9, 0.6, 0.02, 4.4, 4, TRIM, 0);
    }
  }
  k.cyl(0, NAVE.ridge - 1, -8, 1.3, 0.03, 13, 6, SLATE, 0);
}

export const LANDMARK_PARTS = {
  gable,
  mansard,
  roofTree,
  cathedral,
  /** A small framed window for the triangle of a gable. */
  attic: k => pane(k.box(0, 0.5, 0.05, 1, 1, 0.1, TRIM), 0.11),
  dormer: k => pane(k.box(0, 0.5, -0.9, 1, 1, 1.8, TRIM).box(0, 1.04, -0.85, 1.2, 0.09, 2.05, IRON), 0.02),
};

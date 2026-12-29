/**
 * The painted island: the land on its own for the full-screen map, and with roads for the minimap.
 */
import { clamp, lerp } from '../core/math.js';
import { GRID, HALF, SIZE } from '../world/constants.js';
import { biomeMap, height, normalMap } from '../world/heightfield.js';
import { roads } from '../world/road-network.js';

const PIXELS = 1280; // width of the picture, which is square
const RANK = { dirt: 0, street: 1, road: 2, track: 3 };

/** Open water at the edge of the picture. */
export const SEA = 'rgb(18, 74, 110)';

export const MAP_COLOURS = {
  casing: '#1b2029cc',
  highway: '#ffc83d',
  road: '#ffffff',
  street: '#ffffff',
  track: '#ff7fb2',
  dirt: '#ffcf96',
};

export const roadColour = R => MAP_COLOURS[R.id] || MAP_COLOURS[R.kind];

/** Roads in drawing order, the main ones last so they lie on top. */
export const roadsByImportance = () => [...roads].sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.hw - b.hw);

/** Adds a road's centreline to a path or a canvas, through `project`, and returns it. */
export function tracePath(path, R, project) {
  for (let i = 0; i < R.n; i++) path[i ? 'lineTo' : 'moveTo'](...project(R.x[i], R.z[i]));
  if (R.closed) path.closePath();
  return path;
}

function newCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PIXELS;
  return canvas;
}

export function paintLand() {
  const s = PIXELS;
  const canvas = newCanvas();
  const g = canvas.getContext('2d');
  const im = g.createImageData(s, s);
  const d = im.data;

  for (let j = 0; j < s; j++) {
    for (let i = 0; i < s; i++) {
      const k = j * GRID + i;
      const h = height[k];
      const q = (j * s + i) * 4;
      const D = biomeMap[k * 4] / 255;
      const S = biomeMap[k * 4 + 1] / 255;
      const T = biomeMap[k * 4 + 2] / 255;
      const li = 1 + (normalMap[k * 4] - 127) / 190 + (normalMap[k * 4 + 1] - 127) / 260;

      let c = [104, 138, 72];
      c = c.map((v, m) => lerp(v, [206, 138, 86][m], D));
      c = c.map((v, m) => lerp(v, [84, 150, 84][m], T));
      c = c.map((v, m) => lerp(v, [232, 238, 246][m], S));
      if (h < 4) c = [226, 206, 160];
      if (h < 0) {
        const t = clamp(-h / 26);
        c = [lerp(62, 18, t), lerp(158, 74, t), lerp(178, 110, t)];
      }

      for (let m = 0; m < 3; m++) d[q + m] = c[m] * (h < 0 ? 1 : li);
      d[q + 3] = 255;
    }
  }

  g.putImageData(im, 0, 0);
  return canvas;
}

/** The land with its roads on top. */
export function paintMinimap(land) {
  const canvas = newCanvas();
  const g = canvas.getContext('2d');
  g.drawImage(land, 0, 0);
  const scale = PIXELS / SIZE;
  const project = (x, z) => [(x + HALF) * scale, (z + HALF) * scale];
  const width = R => (R.id === 'highway' ? 6 : R.kind === 'dirt' ? 3.2 : 4.2);
  const order = roadsByImportance();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const stroke = R => {
    g.beginPath();
    tracePath(g, R, project);
    g.stroke();
  };
  for (const R of order) {
    g.lineWidth = width(R) + 3;
    g.strokeStyle = MAP_COLOURS.casing;
    stroke(R);
  }
  for (const R of order) {
    g.lineWidth = width(R);
    g.strokeStyle = roadColour(R);
    g.setLineDash(R.kind === 'dirt' ? [7, 6] : []);
    stroke(R);
  }
  return canvas;
}

/**
 * Road names on the big map. Every name has one place on its road, found once, and never moves from
 * it. Zooming only fades it in, from the zoom at which it fits its road and covers nothing else.
 */
import { MAP_COLOURS, roadsByImportance } from './map.js';
import { labelFont } from './theme.js';
import { smoothstep } from '../core/math.js';

const SIZE = 15; // pixels, at every zoom
const LIFT = 14; // pixels above the middle of the road
const ZOOMS = [0.12, 0.16, 0.2, 0.26, 0.34, 0.44, 0.58, 0.76, 1, 1.3, 1.7]; // pixels per metre
const MOST_BEND = 9; // pixels the road may curve away under its name
const ROOM = { name: 26, marker: 27 }; // pixels between middles
const FADE = 1.22; // times the zoom it starts at until a name is solid

let names = null;

/** Points along a name, as offsets in pixels from the place it belongs to. */
function outline(width, angle) {
  const [along, across] = [
    [Math.cos(angle), Math.sin(angle)],
    [Math.sin(angle), -Math.cos(angle)],
  ];
  const n = Math.ceil(width / 30);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (i / n - 0.5) * width;
    return [along[0] * t + across[0] * LIFT, along[1] * t + across[1] * LIFT];
  });
}

const upright = angle => (Math.abs(angle) > Math.PI / 2 ? angle + Math.PI : angle);

function isClear(name, zoom, taken, markers) {
  const reaches = (x, z, dots, room) =>
    name.dots.some(([ax, ay]) =>
      dots.some(
        ([bx, by]) => Math.hypot((name.x - x) * zoom + ax - bx, (name.z - z) * zoom + ay - by) < room,
      ),
    );
  return (
    !markers.some(m => reaches(m.x, m.z, [[0, 0]], ROOM.marker)) &&
    !taken.some(q => reaches(q.x, q.z, q.dots, ROOM.name))
  );
}

/** The best place for a road's name: the one that can be read from furthest out. */
function findPlace(R, width, taken, markers) {
  for (const zoom of ZOOMS) {
    const half = Math.ceil(width / zoom / R.step / 2);
    let best = null;
    for (let i = half; i < R.n - half; i += 5) {
      const [a, b] = [i - half, i + half];
      const bend = Math.hypot((R.x[a] + R.x[b]) / 2 - R.x[i], (R.z[a] + R.z[b]) / 2 - R.z[i]) * zoom;
      if (bend > (best ? best.bend : MOST_BEND)) continue;
      const angle = upright(Math.atan2(R.z[b] - R.z[a], R.x[b] - R.x[a]));
      const name = { text: R.name, x: R.x[i], z: R.z[i], from: zoom, bend, angle };
      name.dots = outline(width, angle);
      // clear here and at every closer zoom, so that it never has to go away again
      if (ZOOMS.every(q => q < zoom || isClear(name, q, taken, markers))) best = name;
    }
    if (best) return best;
  }
  return null;
}

function placeNames(g, markers) {
  const placed = [];
  for (const R of roadsByImportance().reverse()) {
    const place = findPlace(R, g.measureText(R.name).width, placed, markers);
    if (place) placed.push(place);
  }
  return placed;
}

/** `markers` are the symbols the names must keep clear of. */
export function drawRoadNames(g, zoom, toScreen, markers) {
  g.font = labelFont(SIZE);
  g.textAlign = 'center';
  g.lineWidth = 4;
  g.strokeStyle = MAP_COLOURS.casing;
  g.fillStyle = '#fff';
  names ||= placeNames(g, markers);
  for (const { text, x, z, angle, from } of names) {
    g.globalAlpha = from === ZOOMS[0] ? 1 : smoothstep(from, from * FADE, zoom);
    if (!g.globalAlpha) continue;
    g.save();
    g.translate(...toScreen(x, z));
    g.rotate(angle);
    g.strokeText(text, 0, -LIFT);
    g.fillText(text, 0, -LIFT);
    g.restore();
  }
  g.globalAlpha = 1;
}

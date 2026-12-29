/**
 * The full-screen map: drag to move, scroll or pinch to zoom, click to set a route.
 */
import { EVENTS } from '../config/events.js';
import { byId, element, show } from '../core/dom.js';
import { clamp } from '../core/math.js';
import { save } from '../core/save.js';
import { clearDestination, metresLeft, setDestination } from '../game/navigation.js';
import { startOf } from '../game/race.js';
import { game } from '../game/state.js';
import { jumpsDone } from '../game/stunt-jumps.js';
import { MAP_COLOURS, SEA, roadColour, roadsByImportance, tracePath } from './map.js';
import { drawRoadNames } from './map-names.js';
import { markerDetails, roadDetails } from './map-details.js';
import { pumpIcon, rampIcon } from './icons.js';
import { THEME, numberFont } from './theme.js';
import { distanceText } from './units.js';
import { SIZE } from '../world/constants.js';
import { fuelStations } from '../world/fuel-stations.js';
import { buildings } from '../world/obstacles.js';
import { ramps } from '../world/ramps.js';
import { nearRoad, projectOnRoad, roadById, roads } from '../world/road-network.js';

const ZOOM = { most: 2.6, opening: 0.36, step: 1.5 }; // pixels per metre
const EDGE = SIZE * 0.44; // how far from the middle of the island the view may be centred
const CLICK_SLOP = 5; // pixels a finger may slip and still count as a click
const MARKER_REACH = 24; // pixels around a marker that count as clicking it
const PIN = { width: 36, height: 48 }; // pixels
const DETAILS_GAP = 24; // pixels between a place and what is said about it
const BUILDINGS_FROM = 0.5;

const view = { x: 0, z: 0, zoom: ZOOM.opening };
let paths = null; // one Path2D for each road
let drawing = 0;
let described = ''; // the place the details beside the pointer are about
let picked = null; // the marker that was clicked, if any

const canvas = () => byId('wc');
const toScreen = (x, z) => [
  (x - view.x) * view.zoom + innerWidth / 2,
  (z - view.z) * view.zoom + innerHeight / 2,
];
const toWorld = (px, py) => [
  (px - innerWidth / 2) / view.zoom + view.x,
  (py - innerHeight / 2) / view.zoom + view.z,
];

/** Zoomed right out, the island fills the height of the window. */
const leastZoom = () => Math.max(innerHeight / SIZE, 0.12);

function keepInBounds() {
  view.zoom = clamp(view.zoom, leastZoom(), ZOOM.most);
  view.x = clamp(view.x, -EDGE, EDGE);
  view.z = clamp(view.z, -EDGE, EDGE);
}

/** Zooms by `factor`, keeping whatever is under the given pixel where it is. */
function zoomAt(factor, px = innerWidth / 2, py = innerHeight / 2) {
  const [x, z] = toWorld(px, py);
  view.zoom = clamp(view.zoom * factor, leastZoom(), ZOOM.most);
  view.x = x - (px - innerWidth / 2) / view.zoom;
  view.z = z - (py - innerHeight / 2) / view.zoom;
  redraw();
}

function centreOnPlayer() {
  const { p } = game.player.v;
  Object.assign(view, { x: p.x, z: p.z });
}

/** Called each time the map opens. */
export function openWorldMap() {
  view.zoom = ZOOM.opening;
  picked = null;
  hideDetails();
  centreOnPlayer();
  showCard();
  byId('wmj').textContent = `Stunt jumps ${jumpsDone()} of ${ramps.length}`;
  redraw();
}

function redraw() {
  keepInBounds();
  drawing ||= requestAnimationFrame(() => {
    drawing = 0;
    draw();
  });
}

// ---- drawing

function draw() {
  const c = canvas();
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const [w, h] = [Math.round(innerWidth * ratio), Math.round(innerHeight * ratio)];
  if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
  const g = c.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.fillStyle = SEA;
  g.fillRect(0, 0, innerWidth, innerHeight);

  g.save();
  g.translate(innerWidth / 2, innerHeight / 2);
  g.scale(view.zoom, view.zoom);
  g.translate(-view.x, -view.z);
  g.imageSmoothingQuality = 'high';
  g.drawImage(game.landImage, -SIZE / 2, -SIZE / 2, SIZE, SIZE);
  if (view.zoom > BUILDINGS_FROM) drawBuildings(g);
  drawRoads(g);
  drawRoute(g);
  g.restore();

  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const symbols = [...markers()];
  drawRoadNames(g, view.zoom, toScreen, symbols);
  for (const marker of symbols) marker.draw(g, ...toScreen(marker.x, marker.z));
  drawDestination(g);
  drawPlayer(g);
}

function drawBuildings(g) {
  g.fillStyle = '#59616e';
  for (const { x, z, a, b, c, s } of buildings) {
    g.beginPath();
    for (const [i, j] of [
      [1, 1],
      [1, -1],
      [-1, -1],
      [-1, 1],
    ]) {
      g.lineTo(x + i * a * c + j * b * s, z - i * a * s + j * b * c);
    }
    g.fill();
  }
}

/** Roads at their real width when close, and never thinner than a line that can still be read. */
function drawRoads(g) {
  paths ||= new Map(roads.map(R => [R, tracePath(new Path2D(), R, (x, z) => [x, z])]));
  const px = 1 / view.zoom;
  const width = R => Math.max(R.hw * 2, (R.id === 'highway' ? 5 : R.kind === 'dirt' ? 2.4 : 3.4) * px);
  g.lineJoin = g.lineCap = 'round';
  const order = roadsByImportance();
  g.strokeStyle = MAP_COLOURS.casing;
  for (const R of order) {
    g.lineWidth = width(R) + 3 * px;
    g.stroke(paths.get(R));
  }
  for (const R of order) {
    g.lineWidth = width(R);
    g.strokeStyle = roadColour(R);
    g.setLineDash(R.kind === 'dirt' ? [12 * px, 9 * px] : []);
    g.stroke(paths.get(R));
  }
  g.setLineDash([]);
}

function drawRoute(g) {
  const { route } = game;
  if (!route || game.race) return;
  const px = 1 / view.zoom;
  const line = new Path2D();
  line.moveTo(game.player.v.p.x, game.player.v.p.z);
  for (let i = route.at; i < route.points.length; i++) line.lineTo(route.points[i].x, route.points[i].z);
  for (const [colour, width] of [
    ['#ffffff', 9],
    [THEME.route, 6],
  ]) {
    g.strokeStyle = colour;
    g.lineWidth = Math.max(width * px, 8);
    g.stroke(line);
  }
}

function disc(g, x, y, radius, fill, rim = '#fff', width = 2) {
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = width;
  g.strokeStyle = rim;
  g.stroke();
}

/** Everything that can be clicked: { x, z, name, draw, note?, event? }. The last is drawn on top. */
function* markers() {
  for (const ramp of ramps) {
    const done = !!save.jumps[ramp.id];
    yield {
      ...ramp,
      jump: true,
      note: done ? `Best jump ${distanceText(save.jumps[ramp.id], true)}` : 'Stunt jump, not done yet',
      draw: (g, x, y) => {
        disc(g, x, y, 11, done ? THEME.ink : THEME.accent);
        rampIcon(g, x, y, 12, '#fff');
      },
    };
  }
  for (const station of fuelStations) {
    yield {
      ...station,
      draw: (g, x, y) => {
        disc(g, x, y, 12, THEME.ink);
        pumpIcon(g, x, y, 13, '#ffc83d');
      },
    };
  }
  for (const [i, event] of EVENTS.entries()) {
    const { x, z } = startOf(event);
    yield {
      x,
      z,
      event,
      name: roadById[event.road].name,
      draw: (g, px, py) => {
        disc(g, px, py, 14, event.colour, '#fff', 2.5);
        g.font = numberFont(18);
        g.textAlign = 'center';
        g.fillStyle = '#fff';
        g.fillText(i + 1, px - 1, py + 1);
      },
    };
  }
}

function drawDestination(g) {
  if (!game.route || game.race) return;
  const { to } = game.route;
  const [x, y] = toScreen(to.x, to.z);
  g.beginPath();
  g.moveTo(x, y);
  g.bezierCurveTo(x - 4, y - 14, x - 15, y - 18, x - 15, y - 30);
  g.arc(x, y - 30, 15, Math.PI, 0);
  g.bezierCurveTo(x + 15, y - 18, x + 4, y - 14, x, y);
  g.fillStyle = THEME.route;
  g.fill();
  g.lineWidth = 2.5;
  g.strokeStyle = '#fff';
  g.stroke();
  disc(g, x, y - 30, 5, '#fff', '#fff', 0.1);
}

function drawPlayer(g) {
  const { p, fwd } = game.player.v;
  g.save();
  g.translate(...toScreen(p.x, p.z));
  g.rotate(Math.PI - Math.atan2(fwd.x, fwd.z));
  g.fillStyle = THEME.accent;
  g.strokeStyle = '#fff';
  g.lineWidth = 3.5;
  g.beginPath();
  g.moveTo(0, -17);
  g.lineTo(12, 13);
  g.lineTo(0, 6);
  g.lineTo(-12, 13);
  g.closePath();
  g.stroke();
  g.fill();
  g.restore();
}

// ---- picking a place

function markerAt(px, py) {
  let best = MARKER_REACH;
  let found = null;
  for (const marker of markers()) {
    const [x, y] = toScreen(marker.x, marker.z);
    const d = Math.hypot(x - px, y - py);
    if (d > best) continue;
    best = d;
    found = marker;
  }
  return found;
}

// ---- pointing at a place

const ROAD_REACH = 9; // pixels from a road that count as pointing at it

/** Shows what is under the pointer beside it: a race, a jump, a fuel station or a road. */
function pointAt(px, py) {
  const marker = markerAt(px, py);
  canvas().style.cursor = marker ? 'pointer' : 'crosshair';
  if (marker) return showDetails(markerDetails(marker), ...toScreen(marker.x, marker.z));
  const road = nearRoad(...toWorld(px, py), 30)?.road;
  const near = road && projectOnRoad(road, ...toWorld(px, py));
  const reach = near && Math.hypot(...toScreen(near.x, near.z).map((at, i) => at - [px, py][i]));
  if (near && reach < Math.max(ROAD_REACH, road.hw * view.zoom))
    return showDetails(roadDetails(road), px, py);
  hideDetails();
}

const hideDetails = () => {
  show('wmi', false);
  described = '';
};

function showDetails({ title, kind, colour, rows }, x, y) {
  const card = byId('wmi');
  if (described !== title) {
    described = title;
    card.style.borderColor = colour;
    card.replaceChildren(
      element('b', '', title),
      element('span', '', kind),
      ...rows.flatMap(([label, value]) => [element('i', '', label), element('em', '', String(value))]),
    );
    show('wmi', true);
  }
  // beside the place, on whichever side has room
  const { offsetWidth: w, offsetHeight: h } = card;
  const left = x + DETAILS_GAP + w < innerWidth ? x + DETAILS_GAP : x - DETAILS_GAP - w;
  card.style.left = `${Math.max(8, left)}px`;
  card.style.top = `${clamp(y - h / 2, 8, innerHeight - h - 8)}px`;
}

/** Is this the place the route already goes to, or the pin that stands on it? */
function isDestination(marker, px, py) {
  if (!game.route) return false;
  const [x, y] = toScreen(game.route.to.x, game.route.to.z);
  const nearPin = Math.abs(px - x) < PIN.width / 2 && py < y && py > y - PIN.height;
  if (nearPin) return true;
  return marker ? marker.name === game.route.name : Math.hypot(px - x, py - y) < MARKER_REACH;
}

function pick(px, py) {
  if (game.race) return;
  const marker = markerAt(px, py);
  game.sound.select();
  if (isDestination(marker, px, py)) return mapAction('map-clear');
  picked = marker;
  if (marker) setDestination(marker.x, marker.z, marker.name);
  else setDestination(...toWorld(px, py));
  showCard();
  redraw();
}

/** The card at the bottom: where the route goes, and what to do about it. */
function showCard() {
  const { route, race } = game;
  const active = !!route && !race;
  show('wmc', active);
  show('wmh', !active);
  byId('wmh').textContent = race
    ? 'Finish or quit the race to set a route'
    : 'Click anywhere to set a route. Click the pin again to clear it.';
  if (!active) return;
  byId('wmn').textContent = route.name;
  byId('wmd').textContent = [`${distanceText(metresLeft())} by road`, picked?.note]
    .filter(Boolean)
    .join('. ');
  // never more than two choices: a start line offers its race, anywhere else a quick way there
  const atRace = !!picked?.event;
  show('wmr', atRace);
  show('wmt', !atRace);
  byId('wmg').classList.toggle('p', !atRace);
}

export const pickedEvent = () => picked.event;

/** Buttons on the map screen. Travelling and leaving are handled in game/modes.js. */
export function mapAction(action) {
  if (action === 'map-in') zoomAt(ZOOM.step);
  if (action === 'map-out') zoomAt(1 / ZOOM.step);
  if (action === 'map-me') {
    centreOnPlayer();
    redraw();
  }
  if (action === 'map-clear') {
    clearDestination();
    picked = null;
    showCard();
    redraw();
  }
}

export function bindWorldMap() {
  const c = canvas();
  const pointers = new Map();
  let travelled = 0;
  let pinch = 0;
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  c.addEventListener('pointerdown', e => {
    c.setPointerCapture(e.pointerId);
    hideDetails();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) travelled = 0;
    if (pointers.size === 2) pinch = spread();
  });
  c.addEventListener('pointermove', e => {
    const last = pointers.get(e.pointerId);
    if (!last) {
      if (e.pointerType !== 'touch') pointAt(e.clientX, e.clientY);
      return;
    }
    const [dx, dy] = [e.clientX - last.x, e.clientY - last.y];
    travelled += Math.hypot(dx, dy);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const now = spread();
      const [a, b] = [...pointers.values()];
      zoomAt(now / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = now;
    } else if (travelled > CLICK_SLOP) {
      c.style.cursor = 'grabbing';
      view.x -= dx / view.zoom;
      view.z -= dy / view.zoom;
      redraw();
    }
  });
  const release = e => {
    const wasOnly = pointers.size === 1;
    if (!pointers.delete(e.pointerId)) return;
    c.style.cursor = 'crosshair';
    if (e.type === 'pointerup' && wasOnly && travelled <= CLICK_SLOP) pick(e.clientX, e.clientY);
  };
  c.addEventListener('pointerup', release);
  c.addEventListener('pointercancel', release);
  c.addEventListener('pointerleave', hideDetails);
  c.addEventListener(
    'wheel',
    e => {
      hideDetails();
      zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX, e.clientY);
    },
    { passive: true },
  );
  addEventListener('resize', () => game.mode === 'map' && redraw());
}

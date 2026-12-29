/**
 * Speedometer, minimap, race board and credits.
 */
import { EVENTS } from '../config/events.js';
import { byId, show } from '../core/dom.js';
import { clamp, smoothstep } from '../core/math.js';
import { save } from '../core/save.js';
import { formatTime, nearEvent, ranking, startOf } from '../game/race.js';
import { nearestStation } from '../game/fuel.js';
import { metresLeft } from '../game/navigation.js';
import { game } from '../game/state.js';
import { FUEL } from '../config/fuel.js';
import { raceProgress } from '../game/checkpoints.js';
import { drawGauges } from './gauges.js';
import { pumpIcon, rampIcon } from './icons.js';
import { drawSpeedometer } from './speedometer.js';
import { THEME } from './theme.js';
import { toast } from './toast.js';
import { distanceText } from './units.js';
import { HALF, SIZE } from '../world/constants.js';
import { fuelStations } from '../world/fuel-stations.js';
import { biomeAt } from '../world/heightfield.js';
import { ramps } from '../world/ramps.js';
import { nearRoad, roadById } from '../world/road-network.js';

const speedoCtx = byId('spd').getContext('2d');

const gaugeCtx = byId('gau').getContext('2d');

const mapCtx = byId('map').getContext('2d');

let slowTimer = 0;

let hudPhase = 0;

/** Laps on a circuit, share of the distance on a sprint. */
function lapText() {
  const { race, player } = game;
  if (!race.R.closed) return `${clamp(Math.round((player.progress / race.length) * 100), 0, 100)}%`;
  const lap = clamp(Math.floor(player.progress / race.R.n) + 1, 1, race.event.laps);
  return `${lap}/${race.event.laps}`;
}

const MINIMAP = { centre: 196, arrow: 236, rim: 172 }; // pixels

/** Share of the way from the arrow to a point that still lies inside the rim, 1 when all of it does. */
function shareInside(x, y) {
  const lift = MINIMAP.arrow - MINIMAP.centre;
  const a = x * x + y * y;
  const b = y * lift;
  return Math.min(1, (-b + Math.sqrt(b * b + a * (MINIMAP.rim ** 2 - lift ** 2))) / (a || 1));
}

/** Fuel pumps and stunt jumps in view; the destination, and the nearest pump when the tank is low, wait at the rim. */
function drawMarkers(g, v, zoom, yaw) {
  const [c, s] = [Math.cos(yaw + Math.PI), Math.sin(yaw + Math.PI)];
  const mark = (place, always, draw) => {
    const [dx, dz] = [(place.x - v.p.x) * zoom, (place.z - v.p.z) * zoom];
    const x = dx * c - dz * s;
    const y = dx * s + dz * c;
    const share = shareInside(x, y);
    if (share < 1 && !always) return;
    draw(x * share, y * share);
  };
  const disc = (x, y, radius, colour) => {
    g.fillStyle = colour;
    g.beginPath();
    g.arc(x, y, radius, 0, 7);
    g.fill();
  };
  for (const ramp of ramps) {
    mark(ramp, false, (x, y) => {
      disc(x, y, 14, save.jumps[ramp.id] ? '#10141c' : THEME.accent);
      rampIcon(g, x, y, 16, '#fff');
    });
  }
  if (game.race) return;
  const nearest = v.fuel <= FUEL.low ? nearestStation(v.p.x, v.p.z) : null;
  for (const station of fuelStations) {
    const wanted = nearest?.name === station.name;
    mark(station, wanted, (x, y) => {
      disc(x, y, 17, '#10141c');
      pumpIcon(g, x, y, 20, wanted ? THEME.warning : '#fff');
    });
  }
  if (game.route) {
    mark(game.route.to, true, (x, y) => {
      disc(x, y, 16, '#fff');
      disc(x, y, 12, THEME.route);
      disc(x, y, 4, '#fff');
    });
  }
}

/** The way to follow, blue on white: the race course, or the route set on the map. */
function drawWay(g, v, zoom, points) {
  g.lineJoin = 'round';
  g.beginPath();
  points.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](x - v.p.x, z - v.p.z));
  for (const [colour, width] of [
    ['#ffffff', 15],
    [THEME.route, 10],
  ]) {
    g.strokeStyle = colour;
    g.lineWidth = width / zoom;
    g.stroke();
  }
}

const WAY_AHEAD = 190; // samples of road drawn ahead of the car

function courseAhead() {
  const { R } = game.race;
  const points = [];
  for (let i = -30; i < WAY_AHEAD; i += 2) {
    const q = R.w(game.playerDriver.i + i);
    points.push([R.x[q], R.z[q]]);
  }
  return points;
}

function routeAhead() {
  const { points, at } = game.route;
  return points.slice(at, at + WAY_AHEAD).map(({ x, z }) => [x, z]);
}

export function updateHud(dt) {
  if (!['free', 'race', 'count'].includes(game.mode) || (hudPhase ^= 1)) return;
  dt *= 2;
  const v = game.player.v;
  drawSpeedometer(speedoCtx, v);
  drawGauges(gaugeCtx, v, dt);

  {
    const g = mapCtx;
    const s = 392;
    const z = 0.62 - smoothstep(10, 80, v.speed) * 0.25;
    const px = game.mapImage.width / SIZE;

    g.save();
    g.beginPath();
    g.arc(196, 196, 194, 0, 7);
    g.clip();
    g.fillStyle = '#16415c';
    g.fillRect(0, 0, s, s);
    g.translate(196, 236);
    const yaw = Math.atan2(v.fwd.x, v.fwd.z);
    g.rotate(yaw + Math.PI);
    g.scale(z, z);
    g.save();
    g.scale(1 / px, 1 / px);
    g.drawImage(game.mapImage, -(v.p.x + HALF) * px, -(v.p.z + HALF) * px);
    g.restore();
    const dot = (x, y, c, r) => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(x - v.p.x, y - v.p.z, r / z, 0, 7);
      g.fill();
      g.lineWidth = 2.5 / z;
      g.strokeStyle = '#fff';
      g.stroke();
    };

    if (game.race) {
      const r = game.race.R;
      drawWay(g, v, z, courseAhead());
      const { race } = game;
      const finish = r.w(race.start + race.length);
      dot(r.x[finish], r.z[finish], THEME.accent, 13);
    } else {
      if (game.route) drawWay(g, v, z, routeAhead());
      for (const e of EVENTS) {
        const { x, z } = startOf(e);
        dot(x, z, e.colour, 13);
      }
    }

    for (const c of game.cars) if (!c.me) dot(c.v.p.x, c.v.p.z, game.race ? '#ffd000' : '#7fd6ff', 7);
    g.restore();
    g.save();
    g.translate(196, 236);
    drawMarkers(g, v, z, yaw);
    g.fillStyle = THEME.accent;
    g.strokeStyle = THEME.paint;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(0, -19);
    g.lineTo(14, 15);
    g.lineTo(0, 7);
    g.lineTo(-14, 15);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }

  show('afloat', v.afloat > 0.2 && v.speed > 10);

  byId('skill').style.opacity = game.skill.p > 20 ? 1 : 0;
  if (game.skill.p > 20) {
    byId('skill').firstChild.textContent = Math.round(game.skill.p).toLocaleString();
    byId('skill').lastChild.textContent =
      game.skill.n + (game.skill.m > 1 ? '  x' + game.skill.m.toFixed(1) : '');
  }

  slowTimer -= dt;
  if (slowTimer > 0) return;
  slowTimer = 0.1;
  const guiding = !!game.route && !game.race;
  show('nav', guiding);
  if (guiding) {
    byId('nav').firstChild.textContent = distanceText(metresLeft());
    byId('nav').lastChild.textContent = game.route.name;
  }
  if (game.race) {
    const o = ranking();
    byId('hp').textContent = `${o.indexOf(game.player) + 1}/8`;
    byId('hl').textContent = lapText();
    byId('hk').textContent = `${Math.floor(raceProgress(game.race) * 100)}%`;
    byId('ht').textContent = formatTime(game.race.time);
    byId('board').replaceChildren(
      ...o.map((c, i) => {
        const d = document.createElement('div');
        if (c.me) d.className = 'me';
        const a = document.createElement('span');
        const b = document.createElement('span');

        a.textContent = `${i + 1}  ${c.name}`;
        const g = (c.progress - game.player.progress) * game.race.R.step;
        b.textContent = c.me ? '' : c.finishedAt ? 'Finished' : `${g > 0 ? '+' : ''}${Math.round(g)} m`;
        d.append(a, b);
        return d;
      }),
    );
    const wrong =
      v.speed > 5 &&
      v.v.x * game.race.R.tx[game.playerDriver.i] + v.v.z * game.race.R.tz[game.playerDriver.i] < -3;

    if (game.mode === 'race' && !game.race.done) {
      if (game.playerDriver.dist > 55) toast('Off course. Press T to go back to the track.', 0.3);
      else if (wrong) toast('Wrong way', 0.3);
    }
  } else {
    const n = nearRoad(v.p.x, v.p.z, 14);
    const b = biomeAt(v.p.x, v.p.z);

    byId('hz').textContent =
      n && Math.abs(n.d) < n.road.hw + 2
        ? n.road.name
        : b[1] > 0.5
          ? 'Frostfang Mountains'
          : b[0] > 0.5
            ? 'Red Mesa Desert'
            : b[2] > 0.5
              ? 'Palm Coast'
              : Math.hypot(v.p.x, v.p.z) < 330
                ? 'Downtown'
                : 'Greenwood';
    byId('hc').textContent =
      `${String(game.sky.time | 0).padStart(2, '0')}:${String(((game.sky.time % 1) * 60) | 0).padStart(2, '0')}`;
    byId('cr').textContent = `${save.cr.toLocaleString()} CR`;
    const e = nearEvent();
    if (e) toast(`${roadById[e.road].name}: ${e.type.toLowerCase()}. Press Enter to race.`, 0.3);
  }
}

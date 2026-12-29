/**
 * Three small round meters beside the speedometer: nitro, fuel and the state of the car. Each is a
 * ring that empties around its icon.
 */
import { FUEL } from '../config/fuel.js';
import { clamp, damp } from '../core/math.js';
import { save } from '../core/save.js';
import { game } from '../game/state.js';
import { pumpIcon } from './icons.js';
import { THEME } from './theme.js';

const RADIUS = 38; // pixels, at two per screen point
const WIDTH = 9;
const TOP = -Math.PI / 2;

/** Centres, following the curve of the dial to their right. */
const PLACES = { nitro: [78, 142], fuel: [54, 246], car: [78, 350] };

let glow = 0;

export function drawGauges(g, v, dt) {
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  glow = damp(glow, v.nos ? 1 : 0, 10, dt);

  const nitro = clamp(v.nitro);
  const spent = !v.nos && nitro <= 0.05;
  meter(g, PLACES.nitro, nitro, spent ? '#35b6ff70' : THEME.nitro, glow);
  bottleIcon(g, ...PLACES.nitro, spent ? '#ffffff66' : glow > 0.4 ? '#d8f2ff' : THEME.paint, 1 + glow * 0.12);

  const fuel = clamp(v.fuel);
  const low = fuel <= FUEL.low;
  meter(g, PLACES.fuel, fuel, low ? THEME.warning : THEME.paint);
  pumpIcon(g, ...PLACES.fuel, 30, low ? THEME.warning : THEME.paint);

  const health = +save.dmg ? clamp((game.player.g.userData.dmg?.hp ?? 100) / 100) : 1;
  const hurt = health < 0.4;
  meter(g, PLACES.car, health, hurt ? THEME.warning : THEME.paint);
  engineIcon(g, ...PLACES.car, hurt ? THEME.warning : THEME.paint);
}

function meter(g, [x, y], share, colour, lit = 0) {
  const r = RADIUS + lit * 4;
  g.save();
  g.lineCap = 'butt';
  g.fillStyle = THEME.panel;
  g.beginPath();
  g.arc(x, y, r + WIDTH / 2 + 3, 0, 7);
  g.fill();
  g.lineWidth = WIDTH;
  g.strokeStyle = '#ffffff24';
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.stroke();
  if (share > 0.004) {
    if (lit > 0.02) {
      g.shadowColor = colour;
      g.shadowBlur = 26 * lit;
    }
    g.strokeStyle = colour;
    g.beginPath();
    g.arc(x, y, r, TOP, TOP + share * Math.PI * 2);
    g.stroke();
  }
  g.restore();
}

/** A nitrous bottle, tilted the way it sits in a boot. */
function bottleIcon(g, x, y, colour, scale) {
  g.save();
  g.translate(x, y);
  g.rotate(0.5);
  g.scale(scale, scale);
  g.fillStyle = colour;
  g.beginPath();
  g.roundRect(-8, -8, 16, 27, [7, 7, 4, 4]);
  g.fill();
  g.fillRect(-3, -14, 6, 7);
  g.fillRect(-7, -18, 14, 4);
  g.fillStyle = THEME.ink;
  g.fillRect(-8, 1, 16, 5);
  g.restore();
}

/** The engine outline from a dashboard warning light. */
function engineIcon(g, x, y, colour) {
  g.save();
  g.translate(x, y);
  g.strokeStyle = g.fillStyle = colour;
  g.lineWidth = 3.5;
  g.lineJoin = 'round';
  g.beginPath();
  for (const [i, [px, py]] of [
    [-12, -8],
    [8, -8],
    [13, -2],
    [18, -2],
    [18, 10],
    [12, 10],
    [8, 14],
    [-6, 14],
    [-12, 8],
  ].entries()) {
    g[i ? 'lineTo' : 'moveTo'](px, py);
  }
  g.closePath();
  g.stroke();
  g.fillRect(-19, -5, 3.5, 13);
  g.fillRect(-17, 0, 6, 3.5);
  g.fillRect(-7, -15, 13, 3.5);
  g.fillRect(-2, -14, 3.5, 6);
  g.restore();
}

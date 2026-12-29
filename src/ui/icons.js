/**
 * Small pictures drawn on the dial, the minimap and the map.
 */
import { THEME } from './theme.js';

/** A little fuel pump, `size` pixels tall. */
export function pumpIcon(g, x, y, size, colour) {
  const u = size / 20;
  g.save();
  g.translate(x, y);
  g.fillStyle = g.strokeStyle = colour;
  g.fillRect(-7 * u, -10 * u, 10 * u, 20 * u);
  g.lineWidth = 2 * u;
  g.beginPath();
  g.moveTo(3 * u, 0);
  g.lineTo(6 * u, 1 * u);
  g.lineTo(6 * u, 7 * u);
  g.lineTo(9 * u, 7 * u);
  g.lineTo(9 * u, -4 * u);
  g.lineTo(5.5 * u, -8 * u);
  g.stroke();
  g.fillStyle = THEME.ink;
  g.fillRect(-5 * u, -7.5 * u, 6 * u, 5.5 * u);
  g.restore();
}

/** A stunt ramp seen from the side, `size` pixels wide. */
export function rampIcon(g, x, y, size, colour) {
  const u = size / 12;
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(x - 6 * u, y + 4 * u);
  g.quadraticCurveTo(x + 1 * u, y + 3 * u, x + 5 * u, y - 5 * u);
  g.lineTo(x + 5 * u, y + 4 * u);
  g.closePath();
  g.fill();
}

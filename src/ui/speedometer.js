/**
 * The speedometer: a dial scaled to the car, with the revs inside it.
 */
import { clamp, lerp } from '../core/math.js';
import { save } from '../core/save.js';
import { THEME, labelFont, numberFont } from './theme.js';
import { speedUnit } from './units.js';

const SIZE = 532;
const C = SIZE / 2;
const START = Math.PI * 0.78;
const END = Math.PI * 2.22;

/** Last number on the dial, and the gap between numbers, for a car's top speed. */
export function dialScale(topSpeed) {
  const top = topSpeed * speedUnit() * 1.04;
  const gap = top > 420 ? 50 : top > 220 ? 40 : 20;
  return { gap, max: Math.ceil(top / gap) * gap };
}

let face = null;

/** The parts that never move, drawn once per car and unit. */
function dialFace(top) {
  const key = `${top}|${save.unit}`;
  if (face?.key === key) return face;
  const { gap, max } = dialScale(top);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d');
  g.fillStyle = THEME.panel;
  g.beginPath();
  g.arc(C, C, 232, 0, 7);
  g.fill();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = labelFont(27);
  for (let s = 0; s <= max; s += gap / 4) {
    const a = lerp(START, END, s / max);
    const numbered = s % gap === 0;
    const inner = numbered ? 196 : s % (gap / 2) === 0 ? 204 : 210;
    g.strokeStyle = s > max * 0.9 ? THEME.accent : numbered ? '#fff' : '#ffffff80';
    g.lineWidth = numbered ? 5 : 2.5;
    g.beginPath();
    g.moveTo(C + Math.cos(a) * inner, C + Math.sin(a) * inner);
    g.lineTo(C + Math.cos(a) * 220, C + Math.sin(a) * 220);
    g.stroke();
    if (!numbered) continue;
    g.fillStyle = '#fff';
    g.fillText(s, C + Math.cos(a) * 172, C + Math.sin(a) * 172);
  }
  arc(g, 138, 11, '#ffffff26', START, END);
  face = { key, canvas, max };
  return face;
}

function arc(g, r, width, colour, from, to) {
  g.lineWidth = width;
  g.strokeStyle = colour;
  g.beginPath();
  g.arc(C, C, r, from, to);
  g.stroke();
}

export function drawSpeedometer(g, v) {
  const { canvas, max } = dialFace(v.c.top);
  const speed = Math.abs(v.vl) * speedUnit();
  const revs = clamp(v.rpm, 0, 1);
  const redline = revs > 0.92;
  g.clearRect(0, 0, SIZE, SIZE);
  g.drawImage(canvas, 0, 0);
  g.lineCap = 'butt';
  arc(g, 138, 11, redline ? THEME.accent : '#fff', START, lerp(START, END, revs));
  needle(g, lerp(START, END, clamp(speed / max, 0, 1.02)));

  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.font = numberFont(122);
  g.fillText(Math.round(speed), C - 4, C + 46);
  g.font = labelFont(30);
  g.fillText(save.unit === 'mph' ? 'mph' : 'km/h', C, C + 100);
  g.font = numberFont(54);
  g.fillStyle = redline ? THEME.accent : '#fff';
  g.fillText(v.rev ? 'R' : v.speed < 0.5 ? 'N' : v.gear, C, C - 66);
}

function needle(g, a) {
  g.save();
  g.translate(C, C);
  g.rotate(a);
  g.fillStyle = THEME.accent;
  g.beginPath();
  g.moveTo(150, -5);
  g.lineTo(224, -2);
  g.lineTo(224, 2);
  g.lineTo(150, 5);
  g.closePath();
  g.fill();
  g.restore();
}

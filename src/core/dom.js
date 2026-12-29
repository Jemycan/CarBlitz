/**
 * Tiny DOM helpers shared by every screen.
 */
import * as THREE from 'three';

export const byId = id => document.getElementById(id);

export const show = (id, v) => byId(id).classList.toggle('hide', !v);

// garage tab, and a part being tried on but not bought yet
export const element = (t, cls, txt, f) => {
  const e = document.createElement(t);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  if (f) e.onclick = f;
  return e;
};

export const vec3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const nextTask = () =>
  new Promise(r => {
    const c = new MessageChannel();
    c.port1.onmessage = r;
    c.port2.postMessage(0);
  });

export const TIPS = [
  'Tap the handbrake as you turn in, then hold the gas, to start a drift.',
  'Hold R to rewind time after a crash.',
  'Press K at any time to see every control.',
  'Nitro refills as you drive. Drifts and jumps fill it faster.',
  'Rally cars and trucks keep their grip on dirt, snow and wet roads.',
  'Harder races pay up to twice as much.',
];

export const progress = async (p, t) => {
  byId('bar').firstChild.style.width = p * 100 + '%';
  byId('lt').textContent = t;
  await new Promise(r => setTimeout(r));
};

/**
 * What happens when metal meets something hard: dents, glass, loose panels, engine damage.
 */
import { vec3 } from '../core/dom.js';
import { clamp } from '../core/math.js';
import { save } from '../core/save.js';
import { game } from './state.js';
import { clearWreck } from './wreck.js';
import { toast } from '../ui/toast.js';
import { dentCar, setDamage, snapDamage } from '../vehicles/damage.js';

export const burstGlass = (p, v, n) => {
  for (let i = 0; i < n; i++) {
    game.effects.emit(
      p.x + (Math.random() - 0.5) * 0.8,
      p.y,
      p.z + (Math.random() - 0.5) * 0.8,
      v.x * 0.5 + (Math.random() - 0.5) * 5,
      1.5 + Math.random() * 3.5,
      v.z * 0.5 + (Math.random() - 0.5) * 5,
      0.018 + Math.random() * 0.02,
      0,
      0.8 + Math.random() * 0.5,
      1.1,
      1.3,
      1.4,
      0.9,
      0,
      11,
    );
  }
};

export function crashCar(o, at, k, n) {
  if (!+save.dmg) return;
  const D = o.g.userData.dmg;
  const v = o.v;
  const l = dentCar(D, v, at, k, n);
  const bit = (i, s, col) => {
    if ((D.off >> (i - 1)) & 1) return;
    D.off |= 1 << (i - 1);
    D.uOff.value = D.off;
    game.debris.add(
      vec3(l.x, l.y, l.z)
        .setY(l.y - v.c.hcg)
        .applyQuaternion(v.q)
        .add(v.p),
      vec3(
        v.v.x * 0.6 + (Math.random() - 0.5) * 4,
        2 + Math.random() * 3,
        v.v.z * 0.6 + (Math.random() - 0.5) * 4,
      ),
      s,
      col,
    );
  };

  const c = v.c;
  const fr = l.z > c.L * 0.6;
  const re = l.z < -c.L * 0.6;

  if (k > 7 && fr) bit(2, [c.hw * 1.6, 0.03, 0.32], '#141517');
  if (k > 8 && re) {
    bit(1, [c.hw * 1.8, 0.05, 0.34], '#141517');
    bit(5, [c.hw * 1.1, 0.12, 0.3], '#141517');
  }

  if (k > 4 && Math.abs(l.z) < 1.4 && Math.abs(l.x) > c.hw * 0.7) {
    bit(l.x < 0 ? 3 : 4, [0.18, 0.1, 0.14], '#0b0c0d');
  }

  if (k > 9) {
    const w = vec3(l.x, l.y - c.hcg, l.z)
      .applyQuaternion(v.q)
      .add(v.p);

    D.uBrk.value = Math.min(1, D.uBrk.value + (k - 7) * 0.06);
    burstGlass(w, v.v, Math.min(26, k));
    if (o.me) game.sound.glass(clamp(k / 20), 0);
    const col = o.g.userData.u.uPaint.value;
    for (let i = 0; i < Math.min(9, (k / 4) | 0); i++) {
      game.debris.add(
        w,
        vec3(
          v.v.x * 0.5 + (Math.random() - 0.5) * 6,
          2 + Math.random() * 4,
          v.v.z * 0.5 + (Math.random() - 0.5) * 6,
        ),
        i ? [0.08 + Math.random() * 0.3, 0.03, 0.06 + Math.random() * 0.22] : [0.75, 0.035, 0.3],
        i % 2 ? '#101113' : col,
      );
    }
  }

  if (!o.me) return;
  const was = D.hp;
  D.hp = Math.max(0, D.hp - Math.max(0, k - 4) * 1.15 * (v.c.armor || 1));
  v.pull ||= l.x > 0 ? 1 : -1;
  applyEngineDamage();
  for (const [q, m] of [
    [60, 'Engine damaged. Press T to repair.'],
    [25, 'Heavy damage. Press T to repair.'],
  ]) {
    if (was > q && D.hp <= q) toast(m, 3.2);
  }

  o.ds = snapDamage(D);
}

export const applyEngineDamage = () => {
  const h = game.player.g.userData.dmg.hp;
  game.player.v.hurt = +save.dmg === 2 ? (h <= 0 ? 1 : clamp((65 - h) / 75)) : 0;
  game.player.v.bent = +save.dmg === 2 ? game.player.g.userData.dmg.bent : null;
};

const JOLT = 0.028; // metres the camera is thrown for every m/s lost

/** What the player feels and sees at the moment of impact, on top of the damage itself. */
export function feelImpact(k, at, n) {
  const v = game.player.v;
  game.shake = Math.max(game.shake, Math.min(k * 0.06, 1.25));
  // the car stops, the camera carries on
  if (n) game.jolt.addScaledVector(n, -Math.min(k * JOLT, 1.3));
  if (k < 9) return;
  if (+save.dmg === 2 && k > 15) v.stall = Math.min(1.1, k * 0.035);
  const puff = Math.min(16, (k * 0.6) | 0);
  for (let i = 0; i < puff; i++) {
    const shade = 0.42 + Math.random() * 0.25;
    game.effects.emit(
      at.x + (Math.random() - 0.5) * 1.2,
      at.y + Math.random() * 0.5,
      at.z + (Math.random() - 0.5) * 1.2,
      v.v.x * 0.15 + (Math.random() - 0.5) * 5,
      0.6 + Math.random() * 1.6,
      v.v.z * 0.15 + (Math.random() - 0.5) * 5,
      0.3 + Math.random() * 0.3,
      1.6,
      0.7 + Math.random() * 0.9,
      shade,
      shade * 0.97,
      shade * 0.93,
      0.4,
    );
  }
}

/** Panels and lamps off a traffic car that has been hit hard. */
export function shedPanels(at, k, velocity, colour) {
  for (let i = 0; i < Math.min(6, (k / 5) | 0); i++) {
    game.debris.add(
      at,
      vec3(
        velocity.x * 0.5 + (Math.random() - 0.5) * 7,
        2 + Math.random() * 4,
        velocity.z * 0.5 + (Math.random() - 0.5) * 7,
      ),
      i ? [0.1 + Math.random() * 0.3, 0.03, 0.08 + Math.random() * 0.2] : [1.2, 0.05, 0.3],
      i % 3 === 1 ? colour : '#141517',
    );
  }
}

export function repairCar() {
  clearWreck();
  setDamage(game.player.g.userData.dmg, null);
  game.player.ds = null;
  game.player.v.hurt = 0;
  game.player.v.pull = 0;
  applyEngineDamage();
}

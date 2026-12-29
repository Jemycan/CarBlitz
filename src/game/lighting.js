/**
 * Feeds the nearest headlights and moving cars to the shaders.
 */
import { vec3 } from '../core/dom.js';
import { smoothstep } from '../core/math.js';
import { game } from './state.js';
import { uniforms } from '../render/uniforms.js';

// frame
const nearestCars = [];
const ahead = vec3();

export const updateMovingCars = dt => {
  const { uMv, uMvN } = game.post.u;
  const M = uMv.value;
  const moving = nearestCars.filter(c => !c.me).slice(0, 8);
  uMvN.value = moving.length;
  for (let i = 0; i < moving.length; i++) {
    const c = moving[i];

    M[i * 2].set(c.x, c.y, c.z, 1);
    M[i * 2 + 1].set(c.vx * dt, 0, c.vz * dt, Math.max(6, c.L * c.L * 1.15));
  }
};

export function updateCarLights(on, nt) {
  nearestCars.length = 0;
  for (const c of game.cars) {
    if (c.g.visible) {
      const v = c.v;
      nearestCars.push({
        me: c.me,
        d: c.me ? 0 : v.p.distanceToSquared(game.camera.position) + 9,
        x: v.p.x,
        y: v.p.y,
        z: v.p.z,
        fx: v.fwd.x,
        fy: v.fwd.y,
        fz: v.fwd.z,
        hy: v.c.HL[1] - v.c.hcg,
        L: v.c.L,
        on: (c.me ? on : nt) ? 1 : 0,
        br: v.brk > 0.1 || v.in.h ? 1 : 0,
        vx: v.v.x,
        vz: v.v.z,
      });
    }
  }

  for (const c of game.traffic.cars) {
    if (c.on && c.st !== 'park') {
      const d = c.p.distanceToSquared(game.camera.position);
      if (d < 14000) {
        const fx = Math.sin(c.yaw);
        const fz = Math.cos(c.yaw);

        nearestCars.push({
          d: d + 20,
          x: c.p.x,
          y: c.p.y,
          z: c.p.z,
          fx,
          fy: Math.sin(c.pitch),
          fz,
          hy: c.spec.HL[1],
          L: c.L,
          on: nt ? 0.75 : 0,
          br: c.br,
          vx: fx * c.sp + c.vx,
          vz: fz * c.sp + c.vz,
        });
      }
    }
  }

  nearestCars.sort((a, b) => a.d - b.d);
  // lit cars go first, so the shaders can stop at the last one
  const eye = game.camera.position;
  const look = game.camera.getWorldDirection(ahead);
  const lit = nearestCars
    .filter(q => q.on || q.me)
    .filter(q => q.d < 2500 || (q.x - eye.x) * look.x + (q.z - eye.z) * look.z > -20)
    .slice(0, 4);
  // by day only the nearest beams show at all
  const beams = uniforms.uLamp.value > 0.3 ? lit.length : Math.min(2, lit.length);
  uniforms.uCars.value = lit.some(q => q.on) ? beams : 0;
  const A = uniforms.uCL.value;
  for (let i = 0; i < 8; i++) {
    const q = lit[i];
    if (!q) {
      A[i * 2].w = 0;
      continue;
    }

    const k = q.L - 0.15;
    A[i * 2].set(q.x + q.fx * k, q.y + q.fy * k + q.hy + 0.05, q.z + q.fz * k, q.on);
    A[i * 2 + 1].set(q.fx, q.fy - 0.035, q.fz, q.br);
  }

  uniforms.uLamp.value = smoothstep(0.08, 0.4, game.sky.night);
}

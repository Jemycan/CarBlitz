/**
 * Skill chains: drifts, jumps and near misses pay credits.
 */
import { REWARDS } from '../config/rewards.js';
import { save, writeSave } from '../core/save.js';
import { game } from './state.js';

const NITRO_REFILL = 30; // seconds from empty to full
const PAY_EVERY = 500; // metres

let metres = 0;

function payForDistance(moved) {
  metres += moved;
  if (metres < PAY_EVERY) return;
  metres -= PAY_EVERY;
  save.cr += (REWARDS.perKilometre * PAY_EVERY) / 1000;
  writeSave();
}

export function addSkill(n, p, one) {
  game.skill.p += p * game.skill.m;
  game.skill.n = n;
  game.skill.t = 2.4;
  if (one) game.skill.m = Math.min(5, game.skill.m + 0.25);
}

export function updateSkills(dt) {
  const v = game.player.v;
  const b = Math.abs(v.beta);

  if (v.grounded > 2 && b > 0.2 && b < 1.7 && v.speed > 9) {
    addSkill(b > 0.6 ? 'Great drift' : 'Drift', dt * v.speed * b * 16);
    game.skill.dr = (game.skill.dr || 0) + dt;
    if (game.skill.dr > 2) {
      game.skill.dr = 0;
      game.skill.m = Math.min(5, game.skill.m + 0.5);
    }
  }

  if (v.air > 0.45) {
    game.skill.air = v.air;
  } else if (game.skill.air && v.grounded > 1) {
    addSkill(game.skill.air > 1.2 ? 'Massive air' : 'Air', game.skill.air * 420, 1);
    game.skill.air = 0;
  }

  if (v.speed > 78) addSkill('Top speed', dt * 60);
  for (const c of game.cars) {
    if (!c.me) {
      const d = c.v.p.distanceTo(v.p);
      if (d < 3.4 && v.speed - c.v.v.dot(v.v) / Math.max(v.speed, 1) > 9 && !c.nm) {
        c.nm = 1;
        addSkill('Near miss', 150, 1);
      }

      if (d > 16) c.nm = 0;
    }
  }

  if (game.skill.p > 0) {
    game.skill.t -= dt;
    if (game.skill.t <= 0) {
      const g = Math.round(game.skill.p);
      if (g > 40) {
        save.cr += Math.round(g * REWARDS.perSkillPoint);
        writeSave();
        game.player.v.nitro = Math.min(1, game.player.v.nitro + g / 2500);
        game.sound.chime([880, 1175]);
      }

      game.skill = { p: 0, m: 1, t: 0, n: '', air: 0 };
    }
  }

  // the bottle refills by itself in about half a minute
  if (!v.nos) v.nitro = Math.min(1, v.nitro + (dt / NITRO_REFILL) * (v.c.nos || 1));
  payForDistance(v.speed * dt);
}

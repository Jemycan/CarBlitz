/**
 * Creates the player's car and wires its collision events to sound, sparks and damage.
 */
import { CARS, PAINTS } from '../config/cars.js';
import { vec3 } from '../core/dom.js';
import { save } from '../core/save.js';
import { applyEngineDamage, burstGlass, crashCar, feelImpact, repairCar, shedPanels } from './crash.js';
import { emergencyFuel, loadFuel } from './fuel.js';
import { waterJets } from './loop.js';
import { addSkill } from './skills.js';
import { game } from './state.js';
import { burnTrafficCar, explodeTrafficCar } from './wreck.js';
import { toast } from '../ui/toast.js';
import { makeCarModel } from '../vehicles/car-model.js';
import { Vehicle } from '../vehicles/physics.js';
import { applyLooks, tuneSpec } from '../vehicles/tuning.js';
import { roads } from '../world/road-network.js';

export function addCar(spec, paint, name) {
  const v = new Vehicle(spec);
  const g = makeCarModel(spec, paint);

  game.scene.add(g);
  const o = { v, g, name, paint, d: null };

  game.cars.push(o);
  return o;
}

export function makePlayer() {
  const c = CARS.find(q => q.id === save.car) || CARS[0];
  const paint = save.paint[c.id] || PAINTS[(CARS.indexOf(c) * 5) % 12];

  if (!game.player) {
    game.player = addCar(c, paint, 'You');
    game.player.me = true;
    game.player.v.onHit = (k, at, gnd, n) => {
      if (game.mode === 'title' || k < 1.5) return;
      const t = performance.now();
      if (t - (game.player.lh || 0) < 130 && k < (game.player.lk || 0) * 1.5) return;
      game.player.lh = t;
      game.player.lk = k;
      game.sound.thud(k);
      feelImpact(k, at, gnd ? null : n);
      if (!gnd) game.effects.spark(at, Math.min(60, (k * 2.4) | 0), game.player.v.v);
      if (!gnd || k > 5) crashCar(game.player, at, gnd ? k * 0.6 : k, gnd ? null : n);
      if (k > 7) game.traffic.alarm(at.x, at.z, k);
      if (k > 7 && game.skill.p) {
        game.skill = { p: 0, m: 1, t: 0, n: '', air: 0 };
        toast('Skill chain lost', 1.4);
      }
    };

    listenToTraffic();
    game.player.v.onSmash = o => {
      if (o.city) {
        game.city.smash(o, game.player.v.v);
        if (o.smash === 'hydrant') {
          waterJets.push({ x: o.x, z: o.z, t: 0 });
        }
      } else if (o.knock) o.knock(game.player.v.v);
      else game.props.smash(o, game.player.v.v);
      game.sound.smash(
        o.knock ||
          o.smash === 'chev' ||
          o.smash === 'post' ||
          (o.city && !['bench', 'planter'].includes(o.smash))
          ? 'metal'
          : 'wood',
      );
      game.shake = Math.max(game.shake, 0.08);
      addSkill('Smash', 60, 1);
    };
  } else {
    game.scene.remove(game.player.g);
    game.player.g.userData.u.uPaint.value.set(paint);
    const s = game.player.v.snap();
    game.player.g = makeCarModel(tuneSpec(c, save.up[c.id], save.mod[c.id]), paint);
    game.player.ds = null;
    game.player.v.hurt = game.player.v.pull = 0;
    applyEngineDamage();
    game.scene.add(game.player.g);
    const y = Math.atan2(game.player.v.fwd.x, game.player.v.fwd.z);
    game.player.v.setSpec(game.player.g.userData.spec);
    game.player.v.place(s[0].x, s[0].z, y);
  }

  if (game.player.v.c !== game.player.g.userData.spec || !game.player.g.userData.dressed) {
    if (!game.player.g.userData.spec.base) {
      game.scene.remove(game.player.g);
      game.player.g = makeCarModel(tuneSpec(c, save.up[c.id], save.mod[c.id]), paint);
      game.scene.add(game.player.g);
      game.player.v.setSpec(game.player.g.userData.spec);
    }

    applyLooks(game.player.g, game.player.v.c, save.mod[c.id], save.p2?.[c.id]);
    game.player.g.userData.dressed = 1;
  }

  game.player.paint = paint;
  game.player.v.assist = +save.assist;
  game.sound.setCar(c.id);
  loadFuel();
  game.post && game.post.u.uCH.value.set(c.hw + 0.22, 1.35, c.L + 0.35);
}

/** Sound, sparks and damage for everything that happens in traffic. */
function listenToTraffic() {
  const { events } = game.traffic;
  events.hit = ({ force, x, y, z, nx, nz, car, distant }) => {
    if (distant) {
      const away = Math.hypot(x - game.camera.position.x, z - game.camera.position.z);
      if (away < 80) game.sound.thud(force * 0.6);
      return;
    }
    if (car && force > 6) burstGlass(vec3(x, y + 0.35, z), game.player.v.v, Math.min(24, force * 1.3));
    if (car && force > 10) shedPanels(vec3(x, y, z), force, game.player.v.v, car.paint);
    game.player.v.onHit(force, vec3(x, y, z), false, vec3(nx, 0, nz));
  };
  events.dent = (vehicle, { force, x, y, z, nx, nz }) => {
    const car = game.cars.find(c => c.v === vehicle);
    if (car) crashCar(car, vec3(x, y, z), force, vec3(nx, 0, nz));
  };
  events.smash = (obstacle, car) => {
    game.city.smash(obstacle, { x: car.vx, z: car.vz });
    game.sound.smash('metal');
  };
  events.smoke = c => {
    const wander = () => (Math.random() - 0.5) * 0.5;
    const bonnet = [c.p.x + Math.sin(c.yaw) * c.L * 0.7, c.p.y + 1, c.p.z + Math.cos(c.yaw) * c.L * 0.7];
    game.effects.emit(...bonnet, wander(), 1.5, wander(), 0.25, 0.7, 1.8, 0.55, 0.55, 0.57, 0.3);
  };
  events.runOver = (person, speed, vehicle) => {
    if (vehicle !== game.player.v) return;
    game.sound.body?.(speed);
    game.shake = Math.max(game.shake, Math.min(0.35, speed * 0.014));
    if (speed > 14) {
      const { fwd } = game.player.v;
      crashCar(game.player, vec3(person.x, 21.9, person.z), 3.2, vec3(-fwd.x, 0, -fwd.z));
    }
  };
  events.burn = burnTrafficCar;
  events.explode = explodeTrafficCar;
  events.horn = c => game.sound.horn(c);
  events.scream = person => game.sound.scream(person);
}

export function resetCar() {
  repairCar();
  emergencyFuel();
  let r, i;
  if (game.playerDriver) {
    r = game.playerDriver.R;
    i = game.playerDriver.i;
  } else {
    let bd = 1e18;
    for (const q of roads) {
      for (let k = 0; k < q.n; k += 2) {
        const d = (q.x[k] - game.player.v.p.x) ** 2 + (q.z[k] - game.player.v.p.z) ** 2;
        if (d < bd) {
          bd = d;
          r = q;
          i = k;
        }
      }
    }
  }

  const s = game.playerDriver || game.player.v.fwd.x * r.tx[i] + game.player.v.fwd.z * r.tz[i] > 0 ? 1 : -1;
  game.player.v.place(r.x[i], r.z[i], Math.atan2(r.tx[i] * s, r.tz[i] * s), 5);
  game.chasePosition.copy(game.player.v.p).addScaledVector(game.player.v.fwd, -7);
}

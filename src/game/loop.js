/**
 * The frame loop.
 */
import * as THREE from 'three';
import { cameraOf } from '../config/cameras.js';
import { QUALITY } from '../config/quality.js';
import { weatherOf } from '../config/weather.js';
import { vec3 } from '../core/dom.js';
import { clamp, damp, lerp, smoothstep } from '../core/math.js';
import { save } from '../core/save.js';
import { scratchA, scratchB, updateCamera } from './camera.js';
import { updateCollectibles } from './collectibles.js';
import { governFrameRate } from './frame-governor.js';
import { updateCarLights, updateMovingCars } from './lighting.js';
import { updateCheckpoints } from './checkpoints.js';
import { PHYSICS_STEP, simulate } from './simulation.js';
import { speedBlur } from './speed-blur.js';
import { game } from './state.js';
import { showDamage } from './wreck.js';
import { uniforms } from '../render/uniforms.js';
import { updateVisibility } from '../render/visibility.js';
import { updateDrivingLine } from '../ui/driving-line.js';
import { updateHud } from '../ui/hud.js';
import { biomeAt, terrainHeight } from '../world/heightfield.js';
import { environment } from '../world/puddles.js';

/** Screens with music behind them; see audio/music.js for the moods. */
const MUSIC_MOODS = {
  title: 'full',
  garage: 'full',
  events: 'full',
  setup: 'full',
  map: 'calm',
  settings: 'calm',
  controls: 'calm',
};

let lastFrameAt = 0;
let resting = false;

/**
 * A game left open behind another window shares the graphics card with whatever is in front, often another
 * game. It draws every other frame until it is clicked again; nobody can steer it meanwhile.
 */
function sitsOut() {
  resting = !resting && !document.hasFocus() && !game.alwaysAwake;
  return resting;
}

export function onFrame(now) {
  requestAnimationFrame(onFrame);
  if (sitsOut()) return;
  const ms = now - lastFrameAt;
  lastFrameAt = now;
  const dt = clamp(ms / 1000, 0.001, 0.05);
  if (game.clipBusy || game.mode === 'trailer') return;
  governFrameRate(ms, now);
  tick(dt);
}

export function tick(dt) {
  const paused = ['replay', 'pause', 'map', 'settings', 'controls', 'events', 'setup', 'garage'].includes(
    game.mode,
  );
  const title = game.mode === 'title';

  if (!paused && !title) simulate(dt);
  if (title || (paused && game.mode !== 'pause' && game.previousMode === 'title')) {
    game.player.v.in.h = 1;
    game.player.v.in.t = game.player.v.in.b = 0;
    game.stepRemainder += dt;
    while (game.stepRemainder > PHYSICS_STEP) {
      game.stepRemainder -= PHYSICS_STEP;
      game.player.v.step(PHYSICS_STEP);
    }
  }

  uniforms.uTime.value += dt;
  if (!paused && !title && save.dayMinutes > 0) {
    game.sky.time = (game.sky.time + (dt * 24) / (save.dayMinutes * 60)) % 24;
  }
  if (!title && !game.beforeRace) save.hour = game.sky.time;
  game.sky.cloud = damp(game.sky.cloud, game.cloudTarget, 0.5, dt);
  if (Math.abs(game.sky.cloud - game.cloudTarget) < 0.01) game.sky.cloud = game.cloudTarget;
  const sky = weatherOf(save.wx);
  game.wetness = damp(game.wetness, sky.rain, sky.rain ? 0.25 : 0.08, dt);
  game.mist = damp(game.mist, sky.mist, 0.5, dt);
  game.gloom = damp(game.gloom, sky.dim, 0.5, dt);
  uniforms.uMist.value = game.mist;
  uniforms.uWet.value = game.wetness;
  environment.wet = game.wetness;
  const nt =
    game.sky.night > 0.25 || game.sky.time < 6.6 || game.sky.time > 17.5 || sky.rain || sky.mist > 0.5;
  const on = game.headlights < 0 ? nt : game.headlights;

  for (const c of game.cars) {
    c.g.visible = c.me || c.v.p.distanceToSquared(game.camera.position) < 6.4e5;
    if (!c.g.visible) continue;
    if (!c.me) {
      c.g.userData.setLod(
        c.v.p.distanceToSquared(game.camera.position) > (c.lod ? 1100 : 1400) ? (c.lod = 1) : (c.lod = 0),
      );
    }

    c.v.pose(c.g, paused ? 0 : game.stepRemainder);
    const u = c.g.userData.u;
    u.uL.value.set((c.me ? on : nt) ? 1 : 0, c.v.brk > 0.1 || c.v.in.h ? 1 : 0, c.v.rev ? 1 : 0, 0);
    const s = c.v.W[2].s;
    if (c.v.speed > 5) {
      u.uDirt.value = clamp(u.uDirt.value + dt * (s ? 0.016 : game.wetness > 0.5 ? -0.02 : 0), 0, 0.9);
    }

    if (!paused && !title) {
      game.effects.car(game.cars.indexOf(c), c.v, dt, c.v.p.distanceToSquared(game.camera.position) < 6400);
    }

    if (!paused && !title && uniforms.uRain.value > 0.05) {
      if (c.v.p.distanceToSquared(game.camera.position) < 500) game.effects.patter(c.v, dt);
    }

    if (!paused && c.v.nos && c.v.speed > 1) {
      const length = 1.1 + 1.1 * Math.exp(-c.v.nosFor * 3); // bursts out as it lights
      for (const sd of [-1, 1]) {
        game.effects.flame(
          scratchA
            .copy(c.v.p)
            .addScaledVector(c.v.fwd, -c.v.c.L - 0.12)
            .addScaledVector(c.v.left, sd * c.v.c.hw * 0.5)
            .addScaledVector(c.v.up, -c.v.c.hcg + 0.36),
          c.v.fwd,
          c.v.v,
          length,
        );
      }
    }
  }

  game.traffic.active = !game.race;
  game.traffic.update(
    paused ? 0 : dt,
    uniforms.uTime.value,
    game.player.v,
    game.cars.filter(c => c.g.visible).map(c => c.v),
    game.camera.position,
    game.camera.getWorldDirection(scratchB),
  );
  if (!paused && !title && game.wetness > 0.3) spraySurroundingTraffic(dt);
  updateCarLights(on, nt);
  uniforms.uCar.value.copy(game.player.v.p);
  uniforms.uCarV.value.copy(game.player.v.v);
  const { fwd, c: spec } = game.player.v;
  uniforms.uCarBox.value.set(fwd.x, fwd.z, spec.hw, spec.L);
  if (game.player.g.userData.glow) {
    game.player.g.userData.glow.material.opacity = lerp(0.05, 1, uniforms.uLamp.value);
  }

  updateCamera(dt);
  game.sky.update(game.camera);
  game.sky.shine(smoothstep(330, 230, Math.hypot(game.camera.position.x, game.camera.position.z)));
  game.terrain.update(game.camera.position);
  game.water.update(game.camera.position);
  game.grass.update(game.camera);
  game.scatter.update(game.camera);
  updateVisibility(game.camera);
  if (!paused) {
    game.city.step(dt, game.player.v.p);
    updateCollectibles(uniforms.uTime.value, game.mode === 'free' || game.mode === 'race');
    game.debris.update(dt, game.player.v.p);
    if (!title) showDamage(dt);

    for (let i = waterJets.length - 1; i >= 0; i--) {
      const j = waterJets[i];
      j.t += dt;
      if (j.t > 40) {
        waterJets.splice(i, 1);
        continue;
      }

      if (Math.hypot(j.x - game.camera.position.x, j.z - game.camera.position.z) < 120) {
        for (let k = 0; k < 2; k++) {
          game.effects.emit(
            j.x,
            21.3,
            j.z,
            (Math.random() - 0.5) * 1.6,
            8.5 + Math.random() * 2.5,
            (Math.random() - 0.5) * 1.6,
            0.14,
            0.5,
            1.5,
            0.8,
            0.88,
            0.95,
            0.4,
            0,
            10,
          );
        }
      }
    }
  }

  game.city.update(game.camera);
  game.props.update(uniforms.uTime.value, dt, game.player.v.p);
  game.roadLamps.update(paused ? 0 : dt, game.player.v.p);
  if (!paused) game.effects.update(dt);
  game.tracks.update(game.player.v.p);
  const bi = biomeAt(game.camera.position.x, game.camera.position.z);
  game.effects.weather(
    bi[1] > 0.55 && game.camera.position.y > 20 ? (save.wx === 'clear' ? 0 : 2) : sky.rain,
    paused ? vec3() : scratchA.set(-sky.wind, 0, -sky.wind * 0.4).add(game.player.v.v),
  );
  updateDrivingLine();
  updateCheckpoints();
  updateMovingCars(paused ? 0 : dt);
  uniforms.uRain.value = damp(uniforms.uRain.value, bi[1] < 0.55 ? sky.rain : 0, 1.5, dt);
  adjustToSnow(bi[1], dt);
  renderFrame(dt);
  let rv = null;
  if (!paused) {
    let bd = 60;
    for (const c of game.cars) {
      if (!c.me) {
        const d = c.v.p.distanceTo(game.camera.position);
        if (d < bd) {
          bd = d;
          rv = c.v;
        }
      }
    }
  }

  game.flash = Math.max(0, game.flash - dt * (1.6 + 6 * Math.random()));
  {
    const cp = game.camera.position;
    const near = [];
    const cd = Math.hypot(cp.x, cp.z);

    let folk = 0;
    let walk = null;
    let wd = 14;
    if (!paused) {
      for (const c of game.traffic.cars) {
        if (c.on && c.st === 'lane') {
          const d = c.p.distanceTo(cp);
          if (d < 70) {
            near.push(c);
            c._d = d;
          }
        }
      }

      near.sort((a, b) => a._d - b._d);
      if (!game.race) {
        for (const p of game.traffic.people) {
          if (p.on) {
            const d = Math.hypot(p.x - cp.x, p.z - cp.z);
            if (d < 32) folk++;
            if (d < wd && p.speed > 0.5) {
              wd = d;
              walk = p;
            }
          }
        }
      }
    }

    game.sound.update(game.player.v, {
      dt,
      mute: paused || title,
      music: save.music ? MUSIC_MOODS[game.mode] || null : null,
      cam: cp,
      right: scratchB.set(1, 0, 0).applyQuaternion(game.camera.quaternion).clone(),
      vel: game.player.v.v,
      city: smoothstep(420, 230, cd),
      folk,
      walk,
      near,
      rain: uniforms.uRain.value,
      thunder: sky.thunder,
      wet: game.wetness,
      inside: cameraOf(save.camera).mounted ? 1 : 0,
      night: game.sky.night,
      high: smoothstep(0.4, 0.8, bi[1]),
      sea: smoothstep(11, 2, terrainHeight(cp.x, cp.z)) * smoothstep(60, 8, cp.y),
      riv: rv,
      bolt: k => {
        game.flash = k ? 0.3 : 0.1;
      },
    });
  }

  updateHud(dt);
}

const SNOW_GLARE = 0.34; // share of the light eyes shut out on sunlit snow

/** Eyes narrow in bright snow, so it keeps its shape instead of washing out to white. */
function adjustToSnow(snow, dt) {
  const bright = snow * (1 - game.sky.night) * (1 - 0.6 * game.sky.over);
  game.glare = damp(game.glare, 1 - SNOW_GLARE * bright, 1.5, dt);
}

/** Water thrown up behind the traffic. */
function spraySurroundingTraffic(dt) {
  for (const c of game.traffic.cars) {
    if (!c.on || c.st !== 'lane' || c.sp < 6) continue;
    if (c.p.distanceToSquared(game.camera.position) > 3600) continue;
    const [fx, fz] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    const back = -c.L * 0.8;
    game.effects.spray(c.p.x + fx * back, c.p.y + 0.15, c.p.z + fz * back, fx * c.sp, fz * c.sp, dt);
  }
}

const carMatrix = new THREE.Matrix4();

const currentQuality = () => QUALITY[save.q];

export function renderFrame(dt) {
  game.renderer.info.reset();
  const v = game.player.v;
  const rain = uniforms.uWet.value;

  carMatrix.compose(
    scratchA
      .copy(v.p)
      .addScaledVector(v.v, game.stepRemainder)
      .addScaledVector(v.up, -v.c.hcg + 0.95),
    v.q,
    scratchB.set(1, 1, 1),
  );
  const ph = game.mode === 'garage' || game.mode === 'title';
  game.renderer.shadowMap.autoUpdate = !game.sky.sunless;
  const frame = (game.post.fr || 0) + 1;
  game.sky.sun.shadow.frame = frame;
  if (frame % 4 === 0 && !game.sky.sunless) game.renderer.shadowMap.needsUpdate = true;

  const blur = speedBlur(dt);
  game.post.render(game.scene, game.camera, {
    front: game.effects.front,
    around: v.p,
    car: carMatrix,
    exposure:
      game.sky.exposure *
      game.glare *
      (1 - game.gloom * (1 - game.sky.night)) *
      (game.mode === 'garage' && (!game.sky.sunless || game.sky.night > 0.5) ? SHOWROOM_LIGHT : 1),
    acc: game.subFrame,
    streak: ph || game.subFrame || game.mode === 'pause' ? null : blur.streak,
    nitro: ph ? 0 : v.nosGlow,
    streaks: blur.strength,
    showroom: ph,
    lens: !ph && cameraOf(save.camera).mounted ? uniforms.uRain.value : 0,
    speed: ph ? 0 : smoothstep(30, 95, v.speed),
    fog: lerp(0.000085, 0.0005, rain),
    hf: lerp(0.00016, 0.0011, rain) + smoothstep(1.5, 0, Math.abs(game.sky.time - 6.9)) * 0.0009,
    over: rain > 0.5,
    mirror:
      currentQuality().mir &&
      rain > 0.04 &&
      Math.abs(game.camera.position.x) < 310 &&
      Math.abs(game.camera.position.z) < 285 &&
      game.camera.position.y < 90
        ? 21.03
        : 0,
    air:
      Math.max(uniforms.uLamp.value * (0.55 + 0.9 * game.mist), rain * 0.75) *
      (uniforms.uLamp.value > 0.01 || rain > 0.3 ? 1 : 0),
    dof: !game.fixedCamera && game.mode === 'garage' ? game.camera.position.distanceTo(v.p) - 0.6 : 0,
    flash: game.flash,
    rew: game.rewinding,
  });
}

const SHOWROOM_LIGHT = 1.5; // the garage opens wherever the car is, often in shade

// replay clip: the last few seconds, rendered again off the clock with eight samples per frame
export const waterJets = [];

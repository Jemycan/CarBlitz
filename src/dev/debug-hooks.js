/**
 * Console helpers for testing (`window.BLITZ`). Only present when running `npm run dev`.
 */
import * as benchmark from './benchmark.js';
import { CARS, PAINTS, TRAFFIC_CARS } from '../config/cars.js';
import { EVENTS } from '../config/events.js';
import { save } from '../core/save.js';
import { cutCamera, updateCamera } from '../game/camera.js';
import { tick } from '../game/loop.js';
import { runAction, setMode } from '../game/modes.js';
import { startRace } from '../game/race.js';
import { setQuality, setWeather } from '../game/settings.js';
import { simulate } from '../game/simulation.js';
import { game } from '../game/state.js';
import { uniforms } from '../render/uniforms.js';
import * as heightfield from '../world/heightfield.js';
import { obstaclesAt } from '../world/obstacles.js';
import { ramps } from '../world/ramps.js';
import * as network from '../world/road-network.js';

export function exposeDebugHooks() {
  game.alwaysAwake = true; // timings are taken from a console, which has the focus
  globalThis.BLITZ = {
    game,
    save,
    uniforms,
    benchmark,
    heightfield,
    network,
    ramps,
    obstaclesAt,
    CARS,
    PAINTS,
    TRAFFIC_CARS,
    EVENTS,
    tick,
    simulate,
    setMode,
    act: runAction,
    weather: setWeather,
    quality: setQuality,
    startRace: index => startRace(EVENTS[index]),
    keys: pressed => Object.assign(game.keys, pressed),
    camera: id => {
      save.camera = id;
      cutCamera();
    },
    /** Pin the camera at `position` looking at `target`, or release it with no arguments. */
    view(position, target, fov) {
      game.fixedCamera = position ? { p: position, t: target, f: fov } : null;
    },
    /** Put the car on a road, `share` of the way along it, at an hour of the day. */
    drive(roadId, share, hour) {
      const road = network.roadById[roadId];
      const i = Math.floor(road.n * share);
      if (hour !== undefined) game.sky.time = hour;
      this.warp(
        road.x[i] - road.tz[i] * 2.2,
        road.z[i] + road.tx[i] * 2.2,
        Math.atan2(road.tx[i], road.tz[i]),
      );
      game.sky.update(game.camera, true);
    },
    /** Move the player's car. */
    warp(x, z, yaw) {
      game.player.v.place(x, z, yaw);
      game.history.length = 0;
      updateCamera(0.016, true);
    },
  };
}

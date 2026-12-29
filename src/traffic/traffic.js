/**
 * Everyday life around the player: traffic and people, updated and rewound together.
 */
import * as THREE from 'three';
import { TrafficCars } from './cars.js';
import { People } from './people.js';
import { buildStreetGraph } from './streets.js';

const JUMP = 60; // metres in one frame that can only be a teleport

/**
 * Event callbacks, all optional, set by game/player.js:
 * hit(contact), dent(vehicle, contact), smash(obstacle, car), smoke(car), burn(car, dt), explode(car), horn(car),
 * runOver(person, speed, vehicle), scream(person).
 */
export function makeTraffic(scene, benches) {
  buildStreetGraph();
  const events = {};
  const cars = new TrafficCars(scene, events);
  const people = new People(scene, events, benches);
  const lastSeen = new THREE.Vector3(Infinity, 0, 0);

  return {
    events,
    cars: cars.list,
    people: people.list,
    active: true, // off during races

    /** A loud crash: people nearby run, others stop and stare. */
    alarm: (x, z, size) => people.alarm(x, z, size),

    /** An explosion: cars and people nearby are thrown, everyone else runs. */
    blast(at, reach, source) {
      if (this.active) cars.blast(at, reach, source);
      people.blast(at, reach);
    },

    /** The player's horn: drivers ahead make room, people in the way hurry out of it. */
    hearHorn(vehicle) {
      if (this.active) cars.hearHorn(vehicle);
      people.hearHorn(vehicle);
    },

    reset(player) {
      cars.reset(player);
      people.reset(player);
    },

    /** Moves everyone and everything near a point somewhere else, for an unblocked view of the car. */
    clearAround({ x, z }, radius) {
      for (const c of cars.list) if (Math.hypot(c.p.x - x, c.p.z - z) < radius) c.on = false;
      for (const p of people.list) if (Math.hypot(p.x - x, p.z - z) < radius) p.on = 0;
    },

    /** `player` and `vehicles` are physics vehicles; `eye` and `look` are the camera. */
    update(dt, time, player, vehicles, eye, look) {
      // first frame, fast travel or a race start: fill the streets around the new place
      if (lastSeen.distanceToSquared(player.p) > JUMP ** 2) this.reset(player.p);
      lastSeen.copy(player.p);
      const world = { player, vehicles, cars: cars.list, people: people.list, eye, look };
      if (dt > 0) {
        if (this.active) cars.update(dt, time, world);
        else cars.clear();
      }
      cars.draw(time, eye, look);
      people.update(dt, time, world);
    },

    snapshot: () => ({ cars: cars.snapshot(), people: people.snapshot() }),

    restore(from, to, t = 0) {
      cars.restore(from.cars, to?.cars, t);
      people.restore(from.people, to?.people, t);
    },
  };
}

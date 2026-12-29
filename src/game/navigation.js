/**
 * The route to the place picked on the map: finds it, keeps it up to date while driving, and notices
 * when the player gets there. Drawn by the minimap and the map; fast travel is a separate choice.
 */
import { repairCar } from './crash.js';
import { startFreeRoam } from './race.js';
import { game } from './state.js';
import { toast } from '../ui/toast.js';
import { terrainHeight } from '../world/heightfield.js';
import { findRoute, nearestRoadPoint } from '../world/route-finder.js';

const ARRIVED = 28; // metres
const OFF_ROUTE = 60; // metres from the line before another way is worked out
const REPLAN_EVERY = 1.5; // seconds
const LOOK = 60; // points either side of the last known one

let sinceReplan = 0;

/** Sets the destination and works out how to get there. `name` is what the player sees. */
export function setDestination(x, z, name) {
  const road = nearestRoadPoint(x, z);
  const reachable = terrainHeight(x, z) > 2 && road.distance < 400;
  const to = reachable && road.distance > 20 ? { x, z } : { x: road.x, z: road.z };
  game.route = { to, name: name || road.road.name, points: [], left: [], at: 0 };
  replan();
}

export function clearDestination() {
  game.route = null;
}

function replan() {
  const { route, player } = game;
  sinceReplan = 0;
  const points = findRoute(player.v.p, route.to) || [];
  points.push(route.to);
  const left = new Float32Array(points.length); // metres still to go from each point
  for (let i = points.length - 2; i >= 0; i--) {
    left[i] = left[i + 1] + Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
  }
  Object.assign(route, { points, left, at: 0 });
}

/** Metres left to drive. */
export const metresLeft = () => (game.route ? game.route.left[game.route.at] : 0);

export function updateNavigation(dt) {
  const { route } = game;
  if (!route) return;
  sinceReplan += dt;
  const { p } = game.player.v;
  let nearest = Infinity;
  const { points } = route;
  for (let i = Math.max(0, route.at - LOOK); i < Math.min(points.length, route.at + LOOK); i++) {
    const d = Math.hypot(points[i].x - p.x, points[i].z - p.z);
    if (d >= nearest) continue;
    nearest = d;
    route.at = i;
  }
  if (Math.hypot(route.to.x - p.x, route.to.z - p.z) < ARRIVED) {
    toast(`You have arrived: ${route.name}`, 3);
    game.sound.chime([784, 1047]);
    clearDestination();
  } else if (nearest > OFF_ROUTE && sinceReplan > REPLAN_EVERY) replan();
}

/** Moves the car straight to the road nearest the destination. Leaves a race if one is on. */
export function fastTravel() {
  const { to } = game.route;
  const { road, index } = nearestRoadPoint(to.x, to.z);
  clearDestination();
  if (game.race) startFreeRoam();
  repairCar();
  const lane = -road.hw * 0.4; // drives on the right
  const { v } = game.player;
  v.place(
    road.x[index] + road.tz[index] * lane,
    road.z[index] - road.tx[index] * lane,
    Math.atan2(road.tx[index], road.tz[index]),
  );
  game.history.length = 0;
  game.chasePosition.copy(v.p).addScaledVector(v.fwd, -8);
}

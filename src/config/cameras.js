/**
 * The views C cycles through, in order: the set a player knows from GTA 5. Distances are metres.
 *
 *   follow   behind the car: how far back, how high, and how high up the car it looks
 *   mounted  fixed to the car, at the driver's eye line over the hood
 *   roadside a camera beside the road that swings round as the car goes by
 */
export const CAMERAS = [
  { id: 'near', name: 'Third person, near', follow: { back: 4.7, up: 1.35, look: 0.66 } },
  { id: 'chase', name: 'Third person, medium', follow: { back: 6.1, up: 1.75, look: 0.82 } },
  { id: 'far', name: 'Third person, far', follow: { back: 8.8, up: 2.8, look: 1 } },
  { id: 'hood', name: 'First person', mounted: true },
  { id: 'cinema', name: 'Cinematic', roadside: true },
];

export const DEFAULT_CAMERA = 'chase';

/** Views the game used to have, and what stands in for them in old saves. */
export const RETIRED_CAMERAS = { low: 'near', high: 'far', bumper: 'hood' };

export const cameraOf = id =>
  CAMERAS.find(camera => camera.id === id) || CAMERAS.find(camera => camera.id === DEFAULT_CAMERA);

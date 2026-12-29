/**
 * Graphics presets. The frame-rate governor may lower a preset while driving, and raises it again.
 *
 *   px      output pixels per screen point, capped by the display
 *   most    most output pixels in all, millions, so a huge window does not cost a huge amount
 *   scale   share of the output resolution drawn each frame; the upscaler rebuilds the rest
 *   best    the most the governor may raise that share to
 *   grass   density, sh: shadow map size, ao: contact shadows, near: metres of full-detail trees
 *   around  pixels across each side of what car paint mirrors; 0 mirrors the last frame instead
 *   god     sun shafts, mir: mirror reflections on wet streets, vol: light in the air
 */
export const QUALITY = {
  low: {
    px: 1.25,
    most: 1.9,
    scale: 0.72,
    best: 1,
    grass: 0.35,
    sh: 1536,
    ao: 0,
    around: 0,
    near: 90,
    god: true,
    mir: 0,
    vol: 0,
  },
  med: {
    px: 1.5,
    most: 1.9,
    scale: 0.66,
    best: 1,
    grass: 0.7,
    sh: 2048,
    ao: 1,
    around: 96,
    near: 115,
    god: true,
    mir: 1,
    vol: 0,
  },
  high: {
    px: 2,
    most: 2.1,
    scale: 0.62,
    best: 1,
    grass: 1,
    sh: 2048,
    ao: 1,
    around: 128,
    near: 130,
    god: true,
    mir: 1,
    vol: 1,
  },
  ultra: {
    px: 2,
    most: 2.9,
    scale: 0.6,
    best: 1,
    grass: 1,
    sh: 3072,
    ao: 1,
    around: 192,
    near: 165,
    god: true,
    mir: 1,
    vol: 1,
  },
};

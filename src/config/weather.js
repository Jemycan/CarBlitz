/**
 * The weather on offer. To add one, add an entry: the menus are built from this list.
 *
 *   cloud    share of the sky covered, 0..1. Above about 0.9 the sun is gone
 *   rain     0 or 1. Wets the roads, which cuts grip
 *   mist     how thick the air is, 0..1
 *   wind     m/s, slants the rain
 *   thunder  seconds between lightning strikes: a least, and up to this much more
 *   dim      share of the daylight lost
 */
export const WEATHER = {
  clear: { name: 'Clear', cloud: 0.36, rain: 0, mist: 0, wind: 0, dim: 0 },
  cloudy: { name: 'Cloudy', cloud: 0.74, rain: 0, mist: 0, wind: 0, dim: 0 },
  fog: { name: 'Fog', cloud: 0.95, rain: 0, mist: 1, wind: 0, dim: 0.08 },
  rain: { name: 'Rain', cloud: 0.97, rain: 1, mist: 0, wind: 0, dim: 0 },
  storm: { name: 'Storm', cloud: 1, rain: 1, mist: 0.12, wind: 11, dim: 0.3, thunder: [5, 9] },
};

export const weatherOf = id => WEATHER[id] || WEATHER.clear;

/** [value, label] pairs for a menu. */
export const weatherChoices = () => Object.entries(WEATHER).map(([id, { name }]) => [id, name]);

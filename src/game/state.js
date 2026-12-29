/**
 * Everything about the running game that more than one module needs, in one object.
 */
import { Sound } from '../audio/sound.js';
import { weatherOf } from '../config/weather.js';
import { vec3 } from '../core/dom.js';
import { save } from '../core/save.js';

export const game = {
  debris: null,
  traffic: null,
  city: null,
  lightCount: 0,
  renderer: null,
  scene: null,
  camera: null,
  sky: null,
  terrain: null,
  water: null,
  grass: null,
  scatter: null,
  props: null,
  effects: null,
  tracks: null,
  post: null,
  sound: new Sound(),
  player: null,
  playerDriver: null,
  cars: [],
  mode: 'load',
  previousMode: 'title',
  setupReturn: 'events', // where Back goes from the race setup screen
  race: null,
  beforeRace: null, // weather and time to put back afterwards
  openPanel: null, // shows a screen by name; set by modes.js, for screens that lead to other screens
  headlights: -1,
  keys: {},
  spot: null,
  lineMesh: null,
  landImage: null, // the painted island, without and with its roads
  mapImage: null,
  route: null, // where the player is heading; see navigation.js
  history: [],
  shake: 0,
  jolt: vec3(), // how far the last impact threw the camera, metres
  cameraRoom: 1, // share of the chase distance that is clear of buildings
  flash: 0,
  rewinding: 0,
  wreck: null, // the player's car on fire or blown up; see wreck.js
  orbit: { a: 0, e: 0.12, t: 0 },
  chasePosition: vec3(),
  lookTarget: vec3(),
  fieldOfView: 60,
  glare: 1, // exposure left after eyes narrow in bright snow
  outputShare: 1, // of the picture size the graphics level asks for; see frame-governor.js
  skill: { p: 0, m: 1, t: 0, n: '', air: 0 },
  garageIndex: 0,
  debug: {},
  stepRemainder: 0,
  historyTimer: 0,
  fixedCamera: null,
  wetness: weatherOf(save.wx).rain,
  mist: weatherOf(save.wx).mist, // on its way to what the weather asks for, like the clouds
  gloom: 0, // share of the daylight a storm takes
  cloudTarget: 0.4,
  frameTime: 16,
  clipBusy: false,
  clipStop: false,
  subFrame: null,
  garageTab: 0,
  tryingOn: null,
};

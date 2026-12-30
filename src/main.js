/**
 * Start-up: build the world, then hand over to the frame loop.
 */
import * as THREE from 'three';
import { CARS, PAINTS } from './config/cars.js';
import { RIVAL_NAMES } from './config/events.js';
import { TIPS, byId, progress, show } from './core/dom.js';
import { seededRandom } from './core/math.js';
import { save } from './core/save.js';
import { exposeDebugHooks } from './dev/debug-hooks.js';
import { updateCamera } from './game/camera.js';
import { makeCollectibles } from './game/collectibles.js';
import { bindInput } from './game/input.js';
import { onFrame, renderFrame } from './game/loop.js';
import { setMode } from './game/modes.js';
import { addCar, makePlayer } from './game/player.js';
import { startFreeRoam } from './game/race.js';
import { bindSettings, resize, setQuality, setWeather } from './game/settings.js';
import { game } from './game/state.js';
import { makeEffects } from './render/effects.js';
import { makeGrass } from './render/grass.js';
import { bakeLights } from './render/lights.js';
import { Post } from './render/post.js';
import { makeRoads } from './render/road-mesh.js';
import { makeScatter } from './render/scatter.js';
import { Sky } from './render/sky.js';
import { makeTerrain } from './render/terrain.js';
import { makeTextures } from './render/textures.js';
import { makeTracks } from './render/tracks.js';
import { uniforms } from './render/uniforms.js';
import { updateVisibility } from './render/visibility.js';
import { makeWater } from './render/water.js';
import { makeCity } from './scenery/city.js';
import { bindTrailer } from './ui/trailer.js';
import { FEEDBACK_FORM } from './config/links.js';
import { makeFuelStations } from './scenery/fuel-station.js';
import { makeProps } from './scenery/props.js';
import { makeRoadLamps } from './scenery/road-lamps.js';
import { makeStuntRamps } from './scenery/stunt-ramps.js';
import { makeSignposts } from './scenery/signposts.js';
import { makeTraffic } from './traffic/traffic.js';
import { buildControlsScreen } from './ui/controls.js';
import { makeDrivingLine } from './ui/driving-line.js';
import { paintLand, paintMinimap } from './ui/map.js';
import { bindWorldMap } from './ui/world-map.js';
import { makeDebris } from './vehicles/damage.js';
import { generateIsland } from './world/generate.js';
import { ground } from './world/ground.js';

async function start() {
  byId('tip').textContent = TIPS[(Math.random() * TIPS.length) | 0];
  const canvas = byId('gl');
  try {
    game.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: false, // the scene has its own; the canvas only ever receives finished pictures
    });
  } catch {
    byId('lt').textContent =
      'This browser has WebGL turned off, which the game needs. Turn on hardware acceleration and reload.';
    return;
  }

  game.renderer.shadowMap.enabled = true;
  game.renderer.shadowMap.type = THREE.PCFShadowMap;
  game.renderer.toneMapping = THREE.NoToneMapping;
  game.renderer.info.autoReset = false;
  game.scene = new THREE.Scene();
  game.camera = new THREE.PerspectiveCamera(60, 1, 0.25, 16000);
  await generateIsland((p, t) => progress(p * 0.55, t));
  await progress(0.57, 'Weaving textures');
  makeTextures(game.renderer);
  game.sky = new Sky(game.renderer, game.scene);
  game.sky.time = save.hour;
  {
    const S = game.sky.sun.shadow;
    const f = game.renderer.shadowMap.render;

    S.view = game.camera;
    game.renderer.shadowMap.render = (...a) => {
      S.draw = 1;
      f.apply(game.renderer.shadowMap, a);
      S.draw = 0;
    };
  }

  await progress(0.62, 'Shaping terrain');
  game.terrain = makeTerrain(game.scene);
  game.water = makeWater(game.scene);
  game.grass = makeGrass(game.scene);
  await progress(0.68, 'Paving roads');
  makeRoads(game.scene);
  await progress(0.74, 'Planting trees');
  game.scatter = makeScatter(game.renderer, game.scene);
  await progress(0.84, 'Building the city');
  game.city = makeCity(game.scene);
  game.props = makeProps(game.scene);
  makeSignposts(game.scene);
  makeStuntRamps(game.scene);
  makeFuelStations(game.scene);
  game.roadLamps = makeRoadLamps(game.scene);
  game.lightCount = bakeLights(uniforms);
  game.traffic = makeTraffic(game.scene, game.city.benches);
  game.debris = makeDebris(game.scene, ground);
  makeCollectibles();
  game.tracks = makeTracks(game.renderer);
  game.effects = makeEffects(game.scene, game.tracks);
  game.post = new Post(game.renderer);
  game.post.surroundings.include(game.scene, game.sky.dome, game.sky.sun);
  game.landImage = paintLand();
  game.mapImage = paintMinimap(game.landImage);
  game.lineMesh = makeDrivingLine(game.effects.front);
  await progress(0.88, 'Tuning the engines');
  game.sound.want = save.car;
  game.sound.start(); // silent until the first click
  await progress(0.9, 'Rolling out the cars');
  game.sky.time = save.hour;
  makePlayer();
  const rn = seededRandom(12);
  for (let i = 0; i < 7; i++) {
    addCar(CARS[[0, 1, 3, 4, 2, 5, 8][i]], PAINTS[(i * 5 + 3) % 12], RIVAL_NAMES[i]);
  }
  game.sound.prepare(game.cars.map(car => car.v.c.id));

  setQuality(save.q, true);
  setWeather(save.wx);
  bindInput();
  bindWorldMap();
  buildControlsScreen();
  bindSettings();
  bindTrailer(() => setMode('title'));
  byId('fbk').href = FEEDBACK_FORM;
  show('fbk', FEEDBACK_FORM);
  resize();
  addEventListener('resize', resize);
  startFreeRoam(true);
  game.mode = 'title';
  game.sky.update(game.camera, true);
  await progress(0.95, 'Compiling shaders');
  await warmUp();
  await progress(1, 'Ready');
  await firstPress();
  requestAnimationFrame(onFrame);
  byId('load').style.opacity = 0;
  setTimeout(() => show('load', 0), 750);
  show('title', 1);
  setMode('title');
}

/** Browsers keep a page silent until it is pressed, so the menu waits for that and opens with its music playing. */
async function firstPress() {
  if (game.sound.running) return;
  const events = ['pointerup', 'keydown'];
  byId('load').classList.add('ready');
  byId('lt').textContent = 'Click or press any key to start';
  await new Promise(resolve => {
    const start = () => {
      for (const kind of events) removeEventListener(kind, start);
      clearInterval(gamepad);
      game.sound.start();
      resolve();
    };
    const gamepad = setInterval(() => {
      if (navigator.getGamepads?.().some(pad => pad?.buttons.some(button => button.pressed))) start();
    }, 100);
    for (const kind of events) addEventListener(kind, start);
  });
}

/** Starts every shader compiling at once, waits for the driver, then draws one frame of each. */
async function warmUp() {
  updateCamera(0.016, true);
  game.city.update(game.camera);
  game.scatter.update(game.camera);
  game.terrain.update(game.camera.position);
  game.grass.update(game.camera);
  updateVisibility(game.camera, true);
  game.renderer.setRenderTarget(game.post.sc);
  await game.renderer.compileAsync(game.scene, game.camera);
  await game.post.warmUp(game.effects.front, game.camera);
  renderFrame(0.016);
  game.renderer.info.reset();
}

if (DEV) exposeDebugHooks();
start().catch(error => {
  console.error(error);
  byId('lt').textContent = 'The game could not start. Reload the page, or try the latest Chrome.';
});

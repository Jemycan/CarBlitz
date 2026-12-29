/**
 * Graphics timing for development, reached from the console as BLITZ.benchmark.
 *
 * Browsers cannot time one pass reliably, so frames are drawn back to back and the page waits for
 * the graphics card to finish them. Everything is compared with a baseline taken in the same loop.
 *
 *   await BLITZ.benchmark.compare({ grass: { hide: /^(grass|tuft)/ } })   milliseconds each option saves
 *   await BLITZ.benchmark.pace(0.75)                                     real frame intervals at a scale
 *   await BLITZ.benchmark.places(0.75)                                   one full frame in each typical scene
 *   BLITZ.benchmark.triangles()                                          who draws how much
 */
import { game } from '../game/state.js';

const rest = ms => new Promise(done => setTimeout(done, ms));
const nameOf = object => object.material?.customProgramCacheKey?.() || object.material?.type || '';

/** The arguments of the next real frame, so it can be drawn again on demand. */
async function captureFrame() {
  const { post } = game;
  const render = post.render;
  let frame = null;
  post.render = function (...args) {
    frame = args;
    return render.apply(post, args);
  };
  while (!frame) await rest(20);
  post.render = render;
  return frame;
}

function drawFrames(frame, { scale = 0.75, hide = null, shadows = true, frames = 6 } = {}) {
  const { post, renderer, scene } = game;
  const gl = renderer.getContext();
  const hidden = hide ? scene.children.filter(o => o.visible && hide.test(nameOf(o))) : [];
  hidden.forEach(o => (o.visible = false));
  post.scale = scale;
  post.resize();
  const run = count => {
    for (let i = 0; i < count; i++) {
      renderer.shadowMap.needsUpdate = shadows;
      post.render(...frame);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  };
  run(3);
  const start = performance.now();
  run(frames);
  const time = (performance.now() - start) / frames;
  hidden.forEach(o => (o.visible = true));
  return time;
}

export async function compare(options = {}, rounds = 5) {
  const frame = await captureFrame();
  const all = { baseline: {}, ...options };
  const best = {};
  for (let i = 0; i < rounds; i++) {
    for (const name in all) {
      best[name] = Math.min(best[name] ?? Infinity, drawFrames(frame, all[name]));
      await rest(40);
    }
  }
  const saved = { baseline: +best.baseline.toFixed(1) };
  for (const name in options) saved[name] = +(best.baseline - best[name]).toFixed(1);
  return saved;
}

export function pace(scale, duration = 2500) {
  const times = [];
  const start = performance.now();
  let last = 0;
  return new Promise(done => {
    const step = now => {
      if (last) times.push(now - last);
      last = now;
      game.post.scale = scale;
      game.post.resize();
      if (performance.now() - start < duration) return requestAnimationFrame(step);
      const sorted = times.slice(20).sort((a, b) => a - b);
      const late = sorted.filter(t => t > 21).length / sorted.length;
      done({ scale, median: +sorted[sorted.length >> 1].toFixed(1), late: +late.toFixed(2) });
    };
    requestAnimationFrame(step);
  });
}

export async function triangles() {
  const frame = await captureFrame();
  const { renderer, post } = game;
  const { info, shadowMap } = renderer;
  const totals = {};
  const draw = renderer.renderBufferDirect;
  const drawShadows = shadowMap.render;
  let pass = '';
  shadowMap.render = (...args) => {
    pass = 'shadow of ';
    drawShadows.apply(shadowMap, args);
    pass = '';
  };
  renderer.renderBufferDirect = (...args) => {
    const before = info.render.triangles;
    draw.apply(renderer, args);
    const name = pass + nameOf(args[4]).slice(0, 14);
    totals[name] = (totals[name] || 0) + info.render.triangles - before;
  };
  info.autoReset = false;
  info.reset();
  shadowMap.needsUpdate = true;
  post.render(...frame);
  const total = info.render.triangles;
  info.autoReset = true;
  renderer.renderBufferDirect = draw;
  shadowMap.render = drawShadows;
  return { total, by: Object.entries(totals).sort((a, b) => b[1] - a[1]) };
}

const PLACES = {
  cityDay: { road: 'city', share: 0.1, hour: 13, rain: 0 },
  cityRain: { road: 'city', share: 0.1, hour: 13, rain: 1 },
  cityNight: { road: 'city', share: 0.1, hour: 22, rain: 0 },
  cityNightRain: { road: 'city', share: 0.1, hour: 22, rain: 1 },
  mountains: { road: 'pass', share: 0.45, hour: 13, rain: 0 },
  forestRain: { road: 'pinewood', share: 0.3, hour: 16, rain: 1 },
};

/** Drives to a typical place with the weather already settled in. */
export function visit(name) {
  const { road, share, hour, rain } = PLACES[name];
  const { BLITZ } = globalThis;
  BLITZ.weather(rain ? 'rain' : 'clear');
  BLITZ.act('free');
  game.wetness = rain;
  game.sky.cloud = rain ? 0.97 : 0.3;
  BLITZ.uniforms.uRain.value = rain;
  BLITZ.drive(road, share, hour);
  BLITZ.keys({ KeyW: 1 });
  for (let i = 0; i < 50; i++) BLITZ.tick(1 / 60);
  BLITZ.keys({ KeyW: 0 });
}

/** A shader that fails to compile draws nothing, which looks wonderfully fast. */
function assertShadersCompile() {
  const broken = game.renderer.info.programs.filter(p => p.diagnostics && !p.diagnostics.runnable);
  if (broken.length) throw new Error(`Broken shaders: ${broken.map(p => p.name || p.cacheKey.slice(0, 40))}`);
}

/** Milliseconds for one whole frame in each place, with the graphics card up to speed first. */
export async function places(scale = 0.75, names = Object.keys(PLACES)) {
  const result = {};
  assertShadersCompile();
  for (const name of names) {
    visit(name);
    await rest(100);
    const frame = await captureFrame();
    const start = performance.now();
    while (performance.now() - start < 1200) drawFrames(frame, { scale, shadows: false });
    const times = Array.from({ length: 7 }, () => drawFrames(frame, { scale, shadows: false, frames: 8 }));
    assertShadersCompile();
    result[name] = +times.sort((a, b) => a - b)[2].toFixed(1);
  }
  return result;
}

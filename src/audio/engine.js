/**
 * Engine sound. A short recording of the engine is worked out for every few hundred revs: each
 * cylinder's burst of exhaust in its true firing order, sent down a pipe that echoes, through a
 * silencer and out into the air. Playing the two nearest recordings together gives the note in
 * between. They are close enough that the pipes keep their own voice instead of speeding up like a
 * tape, and they start in step, so the change from one to the next cannot be heard.
 */
import { LAYOUTS, engineOf } from '../config/engines.js';
import { clamp, lerp } from '../core/math.js';

const HOT_GAS = 520; // speed of sound in the exhaust, metres a second
const STEP = 1.26; // each recording is this much faster than the last
const COARSE_STEP = 1.6; // for other cars, which are further away
const SECONDS = 0.55; // shortest recording
const LOUDNESS = 0.2; // every recording is brought to this level

const rand = Math.random;

/** One recording. `turns` is crank revolutions a second, `load` 1 on the throttle and 0 off it. */
export function recordEngine(engine, turns, load, rate) {
  const cycles = Math.max(6, Math.ceil((SECONDS * turns) / 2)); // a cycle is two turns of the crank
  const length = Math.round((cycles * 2 * rate) / turns);
  const out = new Float32Array(length);
  if (engine.motor) recordMotor(out, engine, cycles * 2, turns, load, rate);
  else {
    LAYOUTS[engine.layout].forEach((angles, bank) => {
      const gas = new Float32Array(length);
      fireCylinders(gas, engine, angles, bank, cycles, load, rate);
      addExhaust(out, gas, engine, bank, load, rate);
    });
    addMachinery(out, engine, cycles, load, rate);
  }
  level(out);
  return out;
}

/** A burst of gas for every firing: a hard edge, a quick fall, and turbulence riding on it. */
function fireCylinders(gas, engine, angles, bank, cycles, load, rate) {
  const length = gas.length;
  const perCycle = length / cycles;
  const uneven = lerp(0.12, 0.04, load); // light throttle burns less evenly
  const strength = angles.map(() => 1 + (rand() - 0.5) * 0.14);
  const degree = perCycle / 720 / rate; // seconds per degree of crank
  const fall = Math.max(0.00045, degree * lerp(16, 24, load));
  const rise = lerp(0.00035, 0.00012, load);
  const count = Math.min(perCycle, fall * 9 * rate) | 0;
  // a boxer's pipes differ in length, so one side always arrives late and softer
  const late = engine.layout === 'boxer4' && bank ? 0.0021 : 0;
  // seen from behind, one side of a big V8 is nearer than the other, which is what makes it burble
  const share = late ? 0.72 : engine.layout === 'v8cross' && bank ? 0.3 : 1;
  for (let cycle = 0; cycle < cycles; cycle++) {
    angles.forEach((angle, i) => {
      const at = Math.round((cycle + angle / 720) * perCycle + late * rate);
      const force = share * strength[i] * (1 + (rand() - 0.5) * uneven * 2) * lerp(0.45, 1, load);
      let rough = 0;
      for (let n = 0; n < count; n++) {
        const t = n / rate;
        const burst = (1 - Math.exp(-t / rise)) * Math.exp(-t / fall);
        rough += (rand() * 2 - 1 - rough) * 0.5;
        gas[(at + n) % length] += force * burst * (1 + rough * lerp(0.15, 0.55, load));
      }
    });
  }
}

/** Header and tailpipe echoes, then the silencer, then the open air, which carries changes in flow. */
function addExhaust(out, gas, engine, bank, load, rate) {
  const length = gas.length;
  const spread = bank ? 1.09 : 1; // no two sides are quite the same length
  const header = echo(((0.55 + engine.pipe * 0.09) * 2 * spread * rate) / HOT_GAS, 0.5, 0.55);
  const pipe = echo((engine.pipe * 2 * spread * rate) / HOT_GAS, 0.62, 0.32);
  const cutoff = lerp(650, 5200, engine.open ** 1.2) * lerp(0.5, 1, load);
  const soften = 1 - Math.exp((-6.283 * cutoff) / rate);
  const bright = engine.open * load;
  let a = 0;
  let b = 0;
  let before = 0;
  // once round to fill the pipes, once more to record, so the end runs into the beginning
  for (let n = -length; n < length; n++) {
    const flow = gas[(n + length) % length];
    const x = pipe(header(flow));
    const y = Math.tanh(x * (0.7 + bright)) / (0.7 + bright);
    a += (y - a) * soften;
    b += (a - b) * soften;
    const muffled = lerp(b, a, bright * 0.7);
    const sound = muffled - before * 0.991;
    before = muffled;
    if (n >= 0) out[n] += sound;
  }
}

/** A pipe with an open end: what comes back is upside down, weaker and duller. */
function echo(delay, back, dull) {
  const line = new Float32Array(Math.max(2, Math.round(delay)));
  let at = 0;
  let soft = 0;
  return x => {
    soft += (line[at] - soft) * dull;
    const y = x - soft * back;
    line[at] = y;
    at = (at + 1) % line.length;
    return y;
  };
}

/** Intake growl, valve gear, a supercharger, diesel knock: everything that is not the exhaust. */
function addMachinery(out, engine, cycles, load, rate) {
  const length = out.length;
  const turns = cycles * 2;
  const firings = LAYOUTS[engine.layout].flat().length * cycles;
  const peak = loudest(out);
  const growl = (engine.layout === 'v8cross' ? 0.05 : 0.13) * load * peak;
  for (let n = 0; n < length; n++) {
    const phase = (n / length) * 6.28318;
    const beat = Math.sin(phase * firings);
    out[n] += growl * beat * (0.7 + 0.3 * Math.sin(phase * cycles));
    if (engine.blower) {
      const whine = Math.sin(phase * turns * 10) + 0.35 * Math.sin(phase * turns * 20);
      out[n] += engine.blower * lerp(0.02, 0.07, load) * peak * whine;
    }
  }
  const tick = (engine.diesel ? 0.3 : 0.035) * peak;
  const tickLength = (rate * (engine.diesel ? 0.004 : 0.0015)) | 0;
  for (let i = 0; i < firings; i++) {
    const at = ((i / firings) * length) | 0;
    const force = tick * (0.6 + rand() * 0.8);
    let last = 0;
    for (let n = 0; n < tickLength; n++) {
      const white = rand() * 2 - 1;
      out[(at + n) % length] += (white - last * 0.6) * force * Math.exp((-5 * n) / tickLength);
      last = white;
    }
  }
}

/** Electric: the hum of the magnets passing the coils, their overtones, and the reduction gear. */
function recordMotor(out, engine, whole, turns, load, rate) {
  const poles = engine.motor;
  const parts = [
    [poles, 0.34],
    [poles * 2, 0.5],
    [poles * 6, 0.26 * (0.4 + load)],
    [poles * 12, 0.07 * (0.3 + load)],
    [23, 0.16],
    [46, 0.05],
  ];
  for (const [order, force] of parts) {
    if (order * turns > rate * 0.4) continue;
    const start = rand() * 6.283;
    for (let n = 0; n < out.length; n++) {
      out[n] += force * Math.sin((n / out.length) * 6.28318 * whole * order + start);
    }
  }
}

const loudest = wave => wave.reduce((most, x) => Math.max(most, Math.abs(x)), 0);

function level(wave) {
  let mean = 0;
  for (const x of wave) mean += x;
  mean /= wave.length;
  let power = 0;
  for (const x of wave) power += (x - mean) ** 2;
  const gain = LOUDNESS / Math.sqrt(power / wave.length || 1);
  for (let n = 0; n < wave.length; n++) wave[n] = Math.tanh((wave[n] - mean) * gain);
}

const library = new Map(); // other cars' recordings, which come and go during a race

export class EngineSound {
  /** `distant` is for other cars: fewer recordings, and it can be placed left or right. */
  constructor(context, output, id, distant = false) {
    this.id = id;
    this.engine = engineOf(id);
    this.context = context;

    this.tone = context.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.4;
    this.low = context.createBiquadFilter();
    this.low.type = 'highpass';
    this.low.frequency.value = 32;
    this.body = context.createBiquadFilter(); // the boom you feel more than hear
    this.body.type = 'lowshelf';
    this.body.frequency.value = 190;
    this.body.gain.value = this.engine.motor ? 0 : 8;
    this.gain = context.createGain();
    this.gain.gain.value = 0;
    const chain = this.tone.connect(this.body).connect(this.low);
    if (distant) {
      this.pan = context.createStereoPanner();
      chain.connect(this.pan).connect(this.gain);
    } else chain.connect(this.gain);
    this.gain.connect(output);

    const { pulling, resting } = distant ? this.borrow() : this.record(STEP, true);
    const start = context.currentTime + 0.02;
    this.pulling = pulling.map(r => this.play(r, start));
    this.resting = resting.map(r => this.play(r, start));
  }

  record(step, both) {
    const { context, engine } = this;
    const from = this.turnsAt(0);
    const steps = Math.ceil(Math.log(this.turnsAt(1.05) / from) / Math.log(step));
    const make = load =>
      Array.from({ length: steps + 1 }, (_, i) => {
        const turns = from * step ** i;
        const wave = recordEngine(engine, turns, load, context.sampleRate);
        const buffer = context.createBuffer(1, wave.length, context.sampleRate);
        buffer.copyToChannel(wave, 0);
        return { buffer, turns };
      });
    return { pulling: make(1), resting: both ? make(0) : [] };
  }
  borrow() {
    if (!library.has(this.id)) library.set(this.id, this.record(COARSE_STEP, false));
    return library.get(this.id);
  }
  play({ buffer, turns }, start) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = this.turnsAt(0.13) / turns; // all in step from the first moment
    const gain = this.context.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(this.tone);
    source.start(start);
    return { source, gain: gain.gain, turns };
  }
  /** Crank turns a second for the physics' rev counter, where 0.13 is idle and 1 the limiter. */
  turnsAt(revs) {
    const { idle, redline, motor } = this.engine;
    if (motor) return lerp(4, redline / 60, clamp(revs, 0, 1.1));
    return lerp(idle, redline, clamp((revs - 0.13) / 0.87, 0, 1.06)) / 60;
  }
  /** Records another car's engine ahead of time, so meeting it does not cost a frame. */
  static prepare(context, id) {
    if (library.has(id)) return;
    const engine = Object.assign(Object.create(EngineSound.prototype), { id, engine: engineOf(id), context });
    engine.borrow();
  }
  /** `muffle` 0..1 dulls it with distance or bodywork, `shift` is the Doppler effect. */
  drive(revs, throttle, volume, { shift = 1, muffle = 0 } = {}) {
    const now = this.context.currentTime;
    const turns = this.turnsAt(revs) * shift;
    const load = clamp(throttle * 1.1);
    const has = this.resting.length > 0;
    this.blend(this.pulling, turns, has ? load : 1, now);
    if (has) this.blend(this.resting, turns, 1 - load, now);

    const quiet = this.engine.motor ? 0.1 : lerp(0.35, 1, this.engine.open);
    const effort = this.engine.motor
      ? clamp(revs * 3) * lerp(0.25, 0.7, load) * lerp(1, 0.6, clamp(revs))
      : lerp(0.24, 0.66, load) * lerp(0.62, 1.15, clamp(revs));
    const top = lerp(1500, 9500, load) + revs * 3500;
    this.tone.frequency.setTargetAtTime(top * lerp(1, 0.16, muffle), now, 0.03);
    this.gain.gain.setTargetAtTime(volume * effort * quiet * 3.6, now, 0.035);
  }
  /** Plays the two recordings on either side of `turns`. They are in step, so the levels simply add up. */
  blend(set, turns, amount, now) {
    const step = Math.log(set[1].turns / set[0].turns);
    const place = clamp(Math.log(turns / set[0].turns) / step, 0, set.length - 1);
    set.forEach((r, i) => {
      r.source.playbackRate.setTargetAtTime(turns / r.turns, now, 0.025);
      r.gain.setTargetAtTime(Math.max(0, 1 - Math.abs(place - i)) * amount, now, 0.03);
    });
  }
  silence(over = 0.1) {
    this.gain.gain.setTargetAtTime(0, this.context.currentTime, over);
  }
  stop() {
    this.silence(0.03);
    const end = this.context.currentTime + 0.2;
    for (const { source } of [...this.pulling, ...this.resting]) source.stop(end);
    this.pulling[0].source.onended = () => this.gain.disconnect();
  }
}

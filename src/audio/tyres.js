/**
 * Tyres rolling and sliding, with a sound of its own for every kind of ground. Each has two loops:
 * `slow`, where single crunches can be told apart, and `fast`, where they run together. Both are
 * made of noise only. Real ground never rings, so nothing here has a pitch.
 */
import { clamp, lerp, smoothstep } from '../core/math.js';
import { SURFACE } from '../world/constants.js';

const rand = Math.random;
const SECONDS = 3.2;
const LOUDNESS = 0.2;

/**
 * bed      steady noise between two frequencies, with `swell` 0..1 of slow unevenness
 * grains   short bursts: how many a second, between which frequencies, how long (ms), how loud
 * rolling  loudness when rolling, `sliding` what a full slide adds
 * tone     where the treble ends at a standstill, and how much each metre a second opens it, hertz
 */
const GROUNDS = {
  // tread blocks slapping and hissing on a hard road
  [SURFACE.ASPHALT]: {
    slow: { bed: [60, 420, 0.1] },
    fast: { bed: [70, 1300, 0.08] },
    rolling: 0.8,
    sliding: 0.35,
    tone: [500, 38],
  },
  // stones crunching under the tread and rattling in the arches
  [SURFACE.DIRT]: {
    slow: {
      bed: [50, 300, 0.4, 0.5],
      grains: [
        [130, 700, 3600, 5, 1],
        [26, 220, 600, 16, 1.3],
      ],
    },
    fast: {
      bed: [55, 1300, 0.3, 1],
      grains: [
        [900, 600, 3200, 4, 0.8],
        [60, 180, 520, 18, 1.4],
      ],
    },
    rolling: 0.95,
    sliding: 0.8,
    tone: [2600, 60],
  },
  // blades brushing past, over soft lumpy soil
  [SURFACE.GRASS]: {
    slow: {
      bed: [900, 3000, 0.75, 0.55],
      grains: [
        [9, 50, 130, 60, 2.2],
        [40, 1200, 3200, 14, 0.4],
      ],
    },
    fast: { bed: [500, 2600, 0.55, 0.8], grains: [[16, 45, 120, 55, 2.6]] },
    rolling: 0.6,
    sliding: 0.45,
    tone: [1500, 40],
  },
  // a smooth dry hiss, dull and close, as if through cloth
  [SURFACE.SAND]: {
    slow: { bed: [250, 1300, 0.5, 1], grains: [[420, 900, 2400, 3, 0.18]] },
    fast: { bed: [140, 1100, 0.35, 1] },
    rolling: 0.75,
    sliding: 0.7,
    tone: [900, 32],
  },
  // packing down: dense muffled crumps, then a soft rush
  [SURFACE.SNOW]: {
    slow: {
      bed: [120, 600, 0.5, 0.35],
      grains: [
        [75, 260, 900, 20, 1],
        [170, 700, 1700, 7, 0.45],
      ],
    },
    fast: { bed: [90, 750, 0.4, 1], grains: [[190, 250, 900, 14, 0.5]] },
    rolling: 0.75,
    sliding: 0.6,
    tone: [900, 26],
  },
  // hard knocks and loose chips
  [SURFACE.ROCK]: {
    slow: {
      bed: [60, 260, 0.4, 0.5],
      grains: [
        [30, 110, 340, 28, 1.7],
        [60, 900, 3400, 5, 0.7],
      ],
    },
    fast: {
      bed: [80, 900, 0.3, 0.7],
      grains: [
        [70, 100, 320, 26, 1.7],
        [260, 800, 3000, 5, 0.6],
      ],
    },
    rolling: 0.95,
    sliding: 0.6,
    tone: [2200, 45],
  },
  // packed snow on tarmac: the road, muffled, with a fine crisp crunch on top
  [SURFACE.ICE]: {
    slow: { bed: [70, 420, 0.2, 0.6], grains: [[150, 800, 2200, 6, 0.5]] },
    fast: { bed: [110, 850, 0.2, 1], grains: [[340, 700, 1900, 6, 0.3]] },
    rolling: 0.6,
    sliding: 0.5,
    tone: [900, 30],
  },
};

/** How much of the hiss and wash of standing water each ground makes. */
const SPLASH = { [SURFACE.ASPHALT]: 1, [SURFACE.ROCK]: 0.8, [SURFACE.DIRT]: 0.6, [SURFACE.GRASS]: 0.4 };

/** One seamless loop of a ground, brought to the same loudness as all the others. */
export function recordGround({ bed, grains = [] }, rate, seconds = SECONDS) {
  const out = new Float32Array((seconds * rate) | 0);
  addBed(out, bed, rate);
  for (const grain of grains) addGrains(out, grain, rate, seconds);
  let power = 0;
  for (const x of out) power += x * x;
  const gain = LOUDNESS / Math.sqrt(power / out.length);
  for (let n = 0; n < out.length; n++) out[n] = Math.tanh(out[n] * gain);
  return out;
}

const follow = (hertz, rate) => 1 - Math.exp((-6.283 * hertz) / rate);

function addBed(out, [low, high, swell, force = 1], rate) {
  const length = out.length;
  const white = Float32Array.from({ length }, () => rand() * 2 - 1);
  const [upper, lower] = [follow(high, rate), follow(low, rate)];
  // three slow waves that fit the loop a whole number of times
  const waves = [2, 5, 11].map(times => [times, rand() * 6.283]);
  let a = 0;
  let b = 0;
  let c = 0;
  const wave = new Float32Array(length);
  let power = 0;
  // round twice, so the end runs into the beginning
  for (let n = -length; n < length; n++) {
    a += (white[(n + length) % length] - a) * upper;
    b += (a - b) * upper;
    c += (b - c) * lower;
    if (n < 0) continue;
    let height = 0;
    for (const [times, start] of waves) height += Math.sin((n / length) * 6.28318 * times + start) / 3;
    wave[n] = (b - c) * (1 + swell * height);
    power += wave[n] ** 2;
  }
  const gain = (0.1 * force) / Math.sqrt(power / length);
  for (let n = 0; n < length; n++) out[n] += wave[n] * gain;
}

/** Short bursts of noise, each with its own weight and grain size, scattered over the loop. */
function addGrains(out, [perSecond, low, high, ms, force], rate, seconds) {
  const length = out.length;
  for (let i = 0; i < perSecond * seconds; i++) {
    const at = (rand() * length) | 0;
    const count = (rate * ms * (0.5 + rand()) * 0.001 * 4) | 0;
    const middle = low * (high / low) ** rand();
    const [upper, lower] = [follow(middle * 1.5, rate), follow(middle * 0.6, rate)];
    const weight = 0.05 + rand() ** 3;
    // narrow noise is quieter, so make up for it
    const gain = force * weight * 0.55 * Math.sqrt(rate / 8 / middle);
    const attack = count * 0.06 + 1;
    let a = 0;
    let b = 0;
    for (let n = 0; n < count; n++) {
      a += (rand() * 2 - 1 - a) * upper;
      b += (a - b) * lower;
      const shape = Math.min(1, n / attack) * Math.exp((-5 * n) / count);
      out[(at + n) % length] += (a - b) * shape * gain;
    }
  }
}

export class TyreSound {
  constructor(context, output) {
    this.context = context;
    this.grounds = Object.entries(GROUNDS).map(([surface, ground]) => {
      const tone = context.createBiquadFilter();
      tone.type = 'lowpass';
      tone.Q.value = 0.3;
      tone.connect(output);
      return {
        ...ground,
        surface: +surface,
        filter: tone.frequency,
        slow: this.loop(ground.slow, tone),
        fast: this.loop(ground.fast, tone),
      };
    });
  }
  loop(recipe, output) {
    const { context } = this;
    const wave = recordGround(recipe, context.sampleRate);
    const buffer = context.createBuffer(1, wave.length, context.sampleRate);
    buffer.copyToChannel(wave, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(output);
    source.start(0, rand() * SECONDS);
    return { gain: gain.gain, rate: source.playbackRate };
  }
  /** Listens to all four wheels. Returns how much water noise the ground they are on allows, 0..1. */
  update(wheels, speed) {
    const now = this.context.currentTime;
    const set = (param, value) => param.setTargetAtTime(value, now, 0.07);
    let splash = 0;
    for (const g of this.grounds) {
      let share = 0;
      let slip = 0;
      for (const w of wheels) {
        if (!w.on || w.s !== g.surface) continue;
        share += 0.25;
        slip = Math.max(slip, w.slip);
      }
      splash += share * (SPLASH[g.surface] || 0);
      const pace = clamp(speed / 45);
      const roll = share * g.rolling * clamp(speed / 5) * lerp(0.35, 1, pace);
      const slide = Math.sqrt(share) * g.sliding * clamp(slip) * clamp(speed / 6);
      const fast = smoothstep(3, 17, speed);
      set(g.slow.gain, (roll + slide * 0.6) * (1 - fast));
      set(g.fast.gain, roll * fast + slide * lerp(0.4, 1, fast));
      set(g.slow.rate, 0.8 + clamp(speed / 17) * 0.35);
      set(g.fast.rate, 0.85 + pace * 0.3);
      set(g.filter, g.tone[0] + speed * g.tone[1] + slip * 1200);
    }
    return splash;
  }
}

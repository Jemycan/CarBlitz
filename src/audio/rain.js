/**
 * The sound of rain, in layers: the wash of the whole street, drops slapping the tarmac around the
 * listener, drops drumming on the car's panels and glass, and the last drips once it has stopped.
 */
import { clamp, lerp } from '../core/math.js';

const rand = Math.random;
const SECONDS = 5; // length of each loop

/** Ringing notes of a thin steel panel, as [hertz, loudness, seconds to die away]. */
const PANEL = [
  [190, 1, 0.045],
  [345, 0.7, 0.034],
  [610, 0.45, 0.022],
  [1120, 0.28, 0.012],
];
const GLASS = [
  [880, 0.6, 0.014],
  [1900, 0.55, 0.009],
  [3300, 0.35, 0.005],
];

/** Adds one short sound to a loop, wrapping round the end so the loop has no seam. */
function strike(channels, at, pan, seconds, rate, sample) {
  const length = (seconds * rate) | 0;
  const [left, right] = channels;
  const gainL = Math.sqrt(1 - pan);
  const gainR = Math.sqrt(pan);
  for (let i = 0; i < length; i++) {
    const s = sample(i / rate, i / length);
    const o = (at + i) % left.length;
    left[o] += s * gainL;
    right[o] += s * gainR;
  }
}

function fill(context, draw) {
  const buffer = context.createBuffer(2, context.sampleRate * SECONDS, context.sampleRate);
  draw([buffer.getChannelData(0), buffer.getChannelData(1)], context.sampleRate);
  return buffer;
}

/** Thousands of far-off drops, too many to tell apart: a soft hiss with no harsh top end. */
const drawWash = channels => {
  for (const d of channels) {
    const fade = 4000; // blend the end into the start, so the loop does not click
    const raw = new Float32Array(d.length + fade);
    let low = 0;
    let smooth = 0;
    for (let i = 0; i < raw.length; i++) {
      const white = rand() * 2 - 1;
      smooth += (white - smooth) * 0.55;
      low += (smooth - low) * 0.05;
      raw[i] = (smooth - low * 0.75) * 0.5;
    }
    for (let i = 0; i < d.length; i++) {
      const k = i < fade ? i / fade : 1;
      d[i] = k < 1 ? raw[i] * Math.sqrt(k) + raw[d.length + i] * Math.sqrt(1 - k) : raw[i];
    }
  }
};

/** Drops close enough to hear one by one: dull slaps on tarmac and round plops in puddles. */
const drawPatter = (channels, rate) => {
  for (let k = 0; k < 420 * SECONDS; k++) {
    const at = (rand() * channels[0].length) | 0;
    const loud = 0.03 + 0.4 * rand() ** 5;
    if (rand() < 0.8) {
      const dull = 0.12 + rand() * 0.4;
      let s = 0;
      strike(channels, at, rand(), 0.007 + rand() * 0.008, rate, (t, u) => {
        s += (rand() * 2 - 1 - s) * dull;
        return s * loud * 1.6 * (1 - u) ** 3;
      });
    } else {
      // an air bubble closing under the surface: its note rises as it shrinks
      const f = 700 + rand() * 1700;
      strike(channels, at, rand(), 0.02 + rand() * 0.025, rate, (t, u) => {
        return (
          Math.sin(6.283 * f * t * (1 + 5 * t)) *
          loud *
          0.5 *
          Math.sin(3.14 * Math.min(1, u * 6)) *
          (1 - u) ** 2
        );
      });
    }
  }
};

/** Drops on the car: a tick where each one lands, then the ring of whatever it landed on. */
const drawBodywork = (channels, rate) => {
  for (let k = 0; k < 130 * SECONDS; k++) {
    const at = (rand() * channels[0].length) | 0;
    const loud = 0.05 + 0.55 * rand() ** 3;
    const modes = rand() < 0.68 ? PANEL : GLASS;
    const tune = 0.8 + rand() * 0.5;
    strike(channels, at, 0.15 + rand() * 0.7, 0.09, rate, t => {
      let s = (rand() * 2 - 1) * 0.5 * Math.exp(-t / 0.0012);
      for (const [f, g, die] of modes) s += Math.sin(6.283 * f * tune * t) * g * Math.exp(-t / die);
      return s * loud * 0.5;
    });
  }
};

/** Water running off ledges after the rain. */
const drawDrips = (channels, rate) => {
  for (let k = 0; k < 7 * SECONDS; k++) {
    const f = 900 + rand() * 1500;
    const loud = 0.1 + 0.3 * rand() ** 2;
    strike(channels, (rand() * channels[0].length) | 0, rand(), 0.06, rate, (t, u) => {
      return Math.sin(6.283 * f * t * (1 + 7 * t)) * loud * Math.min(1, u * 14) * (1 - u) ** 3;
    });
  }
};

export class RainSound {
  constructor(context, out) {
    this.context = context;
    this.out = out;
    this.wash = this.layer(drawWash, 7000);
    this.patter = this.layer(drawPatter, 9000);
    this.bodywork = this.layer(drawBodywork, 6000);
    this.drips = this.layer(drawDrips, 8000);
  }

  layer(draw, cutoff) {
    const c = this.context;
    const source = c.createBufferSource();
    source.buffer = fill(c, draw);
    source.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    filter.Q.value = 0.3;
    const gain = c.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.out);
    source.start(0, rand() * SECONDS);
    return { gain: gain.gain, cutoff: filter.frequency, rate: source.playbackRate };
  }

  /** `rain` and `wet` run 0..1, `speed` is the car's in m/s, `inside` is 1 for the in-car views. */
  update({ rain, wet, speed, inside }) {
    const now = this.context.currentTime;
    const ease = (param, value) => param.setTargetAtTime(value, now, 0.12);
    // it comes in sheets, never at one steady strength
    const gust = 1 + 0.2 * Math.sin(now * 0.43) + 0.13 * Math.sin(now * 1.17 + 2);
    const rush = clamp(speed / 45); // driving into it: more drops, landing harder

    ease(this.wash.gain, rain * gust * lerp(0.8, 0.45, inside));
    ease(this.wash.cutoff, lerp(7000, 1500, inside));
    ease(this.patter.gain, rain * gust * lerp(1.2, 0.4, inside) * (1 - 0.45 * rush));
    ease(this.patter.cutoff, lerp(9000, 1800, inside));
    ease(this.bodywork.gain, rain * lerp(0.55, 1.1, inside) * (1 + 0.5 * rush));
    ease(this.bodywork.cutoff, lerp(3800, 2600, inside));
    ease(this.bodywork.rate, 1 + 0.35 * rush);
    ease(this.drips.gain, clamp(wet * 1.5) * (1 - rain) * 0.6 * (1 - rush));
  }
}

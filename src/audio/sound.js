/**
 * All sound is synthesised in the browser: the mixer, the one-off noises, and the places. Engines,
 * tyres and rain each have a file of their own.
 */
import { clamp, lerp } from '../core/math.js';
import { SURFACE } from '../world/constants.js';
import { EngineSound } from './engine.js';
import { Music } from './music.js';
import { RainSound } from './rain.js';
import { TyreSound } from './tyres.js';

const rand = Math.random;

/** One channel per volume slider. `trim` is how loud the group sits in the mix when its slider is at the default. */
export const CHANNELS = {
  engine: { name: 'Engines', trim: 0.62 },
  tyres: { name: 'Tyres and road', trim: 0.42 },
  weather: { name: 'Rain and wind', trim: 0.34 },
  effects: { name: 'Crashes', trim: 0.62 },
  city: { name: 'Traffic and people', trim: 0.5 },
  menu: { name: 'Menus', trim: 1.6 },
  music: { name: 'Music', trim: 0.62 },
};

/** Channels that belong to the menus, and go on while the world is muted. */
const IN_MENUS = ['menu', 'music'];

export const DEFAULT_LEVEL = 0.7;

const PREVIEW_WHEELS = Array(4).fill({ on: true, s: SURFACE.ASPHALT, slip: 0 });

/** Slider position to gain. Ears hear loudness on a curve, so the slider follows one: 1 at the default, 0 at the bottom. */
const gainOf = level => (level / DEFAULT_LEVEL) ** 1.7;

export class Sound {
  constructor() {
    this.vol = DEFAULT_LEVEL;
    this.levels = {}; // slider positions by channel, 0..1
  }
  channelGain(id) {
    return CHANNELS[id].trim * gainOf(this.levels[id] ?? DEFAULT_LEVEL);
  }
  /** Moves one slider. `id` is a key of CHANNELS, or 'master' for everything. */
  setLevel(id, level) {
    if (id === 'master') this.vol = level;
    else {
      this.levels[id] = level;
      this.bus?.[id].gain.setTargetAtTime(this.channelGain(id), this.c.currentTime, 0.05);
    }
  }
  /** False until the player's first click: browsers keep a page silent until then. */
  get running() {
    return this.c?.state === 'running';
  }
  /** Records the engines of rivals before a race. */
  prepare(ids) {
    if (this.c) for (const id of ids) EngineSound.prepare(this.c, id);
  }
  /** Falls silent while the tab is out of sight. */
  sleep(asleep) {
    if (asleep && this.running) {
      this.slept = true;
      this.c.suspend();
    } else if (!asleep && this.slept) {
      this.slept = false;
      this.c.resume();
    }
  }
  /** The first call builds everything, best done while loading. Later ones, from a click, let it be heard. */
  start() {
    if (this.c) {
      this.c.resume();
      return;
    }

    const c = (this.c = new (window.AudioContext || window.webkitAudioContext)());
    const G = v => {
      const g = c.createGain();
      g.gain.value = v;
      return g;
    };

    this.master = G(gainOf(this.vol));
    const cp = c.createDynamicsCompressor();
    cp.threshold.value = -12; // gentle, so quiet things stay quiet and hits still stand out
    cp.ratio.value = 2.2;
    cp.attack.value = 0.015;
    cp.release.value = 0.25;
    const li = c.createDynamicsCompressor();
    li.threshold.value = -5;
    li.knee.value = 0;
    li.ratio.value = 20;
    li.attack.value = 0.001;
    li.release.value = 0.08;
    const og = G(0.5); // the compressors turn everything up on their own; this takes it back out
    this.master.connect(cp).connect(li).connect(og).connect(c.destination);
    this.rec = og;
    this.out = G(1);
    this.out.connect(this.master);
    this.bus = {};
    for (const id in CHANNELS) {
      this.bus[id] = G(this.channelGain(id));
      this.bus[id].connect(IN_MENUS.includes(id) ? this.master : this.out);
    }
    // street echo: short, dense slaps between walls
    const ir = c.createBuffer(2, c.sampleRate * 1.5, c.sampleRate);
    for (let k = 0; k < 2; k++) {
      const d = ir.getChannelData(k);
      let l = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / c.sampleRate;
        l = lerp(rand() * 2 - 1, l, clamp(0.35 + t * 0.5));
        d[i] = l * Math.exp(-t * 4.6) * 0.5;
      }

      for (let e = 0; e < 7; e++) {
        const o = ((0.018 + e * 0.021 + rand() * 0.012) * c.sampleRate) | 0;
        for (let i = 0; i < 90; i++) d[o + i] += (rand() * 2 - 1) * 0.5 * Math.exp(-i / 24) * (1 - e / 8);
      }
    }

    const cv = c.createConvolver();
    cv.buffer = ir;
    this.echo = G(0);
    this.out.connect(this.echo).connect(cv).connect(this.master);
    const nb = (this.nb = c.createBuffer(1, c.sampleRate * 4, c.sampleRate));
    const d = nb.getChannelData(0);

    for (let i = 0; i < d.length; i++) d[i] = rand() * 2 - 1;
    const br = (this.bb = c.createBuffer(1, c.sampleRate * 4, c.sampleRate));
    const b = br.getChannelData(0);

    let q = 0;
    for (let i = 0; i < b.length; i++) {
      q = (q + (rand() * 2 - 1) * 0.06) / 1.012;
      b[i] = q * 2.6;
    }

    const ns = (bus, buf, type, f, Q, pan) => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.loopStart = rand();
      s.loopEnd = buf.duration;
      const fl = c.createBiquadFilter();
      fl.type = type;
      fl.frequency.value = f;
      fl.Q.value = Q;
      const g = G(0);
      let l = s.connect(fl).connect(g);
      if (pan !== undefined) {
        const p = c.createStereoPanner();
        p.pan.value = pan;
        l = l.connect(p);
      }

      l.connect(this.bus[bus]);
      s.start(0, rand() * 2);
      return { f: fl.frequency, g: g.gain, s, r: s.playbackRate };
    };

    this.music = new Music(c, this.bus.music, nb);
    this.wind = ns('weather', nb, 'bandpass', 500, 0.5);
    this.buf = ns('weather', br, 'lowpass', 160, 0.5);
    this.sk = [
      ns('tyres', nb, 'bandpass', 780, 8),
      ns('tyres', nb, 'bandpass', 1190, 9),
      ns('tyres', nb, 'bandpass', 1920, 6),
    ];
    this.tyres = new TyreSound(c, this.bus.tyres);
    this.spray = ns('tyres', nb, 'highpass', 2400, 0.4);
    this.wash = ns('tyres', nb, 'bandpass', 620, 0.6);
    this.rain = new RainSound(c, this.bus.weather);
    this.scr = [ns('effects', nb, 'bandpass', 2300, 9), ns('effects', nb, 'bandpass', 3650, 14)];
    this.nos = ns('engine', nb, 'bandpass', 5200, 0.7);
    this.roar = ns('engine', br, 'lowpass', 320, 0.8);
    this.turbo = ns('engine', nb, 'bandpass', 5000, 16);
    this.city = [ns('city', br, 'lowpass', 210, 0.6, -0.4), ns('city', nb, 'bandpass', 330, 1.1, 0.4)];
    this.sea = ns('weather', nb, 'lowpass', 520, 0.4);
    this.gust = ns('weather', nb, 'bandpass', 420, 2.2);
    this.crick = ns('weather', this.chirps(), 'highpass', 2500, 0.3);
    // straight-cut gear whine
    this.whine = c.createOscillator();
    this.whine.type = 'triangle';
    this.whineG = G(0);
    this.whine.connect(this.whineG).connect(this.bus.engine);
    this.whine.start();
    // people talking: noise through vowel resonators with syllable-rate gates
    this.talk = Array.from({ length: 5 }, (_, i) => {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 105 + i * 27;
      const f = [c.createBiquadFilter(), c.createBiquadFilter()];
      f[0].type = f[1].type = 'bandpass';
      f[0].Q.value = 6;
      f[1].Q.value = 9;
      const g = G(0);
      const p = c.createStereoPanner();

      p.pan.value = i / 2 - 1;
      for (const q of f) o.connect(q).connect(g);
      g.connect(p);
      o.start();
      return { o, f, g: g.gain, p, t: 0 };
    });
    this.crowd = G(0);
    this.talk.forEach(t => t.p.connect(this.crowd));
    this.crowd.connect(this.bus.city);
    this.eng = new EngineSound(c, this.bus.engine, this.want || 'vortex');
    this.riv = new EngineSound(c, this.bus.engine, 'ronin', true);
    this.tv = ['car', 'car', 'bus'].map(id => new EngineSound(c, this.bus.city, id, true));
    this.tyre = [0, 1, 2].map(() => {
      const n = ns('city', nb, 'bandpass', 900, 0.6, 0);
      return n;
    });
    this.pt = 0;
    this.sp = 0;
    this.th = 14 + rand() * 20;
    this.sir = 40 + rand() * 50;
    this.bird = 2;
    this.foot = 0;
    this.scl = 0;
  }
  chirps() {
    const c = this.c;
    const b = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
    const d = b.getChannelData(0);
    const sr = c.sampleRate;

    for (const [f, per, a, ph] of [
      [4300, 0.62, 0.5, 0],
      [4720, 0.81, 0.35, 0.3],
      [3900, 1.02, 0.3, 0.1],
    ]) {
      for (let i = 0; i < d.length; i++) {
        const t = i / sr + ph;
        const u = t % per;

        if (u < 0.16) {
          d[i] +=
            Math.sin(t * 6.283 * f) * a * Math.abs(Math.sin(u * 6.283 * 24)) * Math.sin((u / 0.16) * 3.14);
        }
      }
    }

    return b;
  }
  setCar(id) {
    this.want = id;
    if (!this.c || this.eng.id === id) return;
    this.eng.stop();
    this.eng = new EngineSound(this.c, this.bus.engine, id);
  }
  /** Lets a volume slider be heard while the game is paused: a moment of what that channel carries. */
  preview(id) {
    if (!this.running || id === 'music') return; // music is already playing behind the sliders
    const samples = {
      engine: () => this.eng.drive(0.55, 0.9, 0.4),
      tyres: () => this.tyres.update(PREVIEW_WHEELS, 28),
      weather: () => this.rain.update({ rain: 1, wet: 1, speed: 8, inside: 0 }),
      effects: () => this.thud(5),
      city: () => this.playerHorn(),
      menu: () => this.click(),
    };
    const oneShot = ['effects', 'city', 'menu'].includes(id);
    if (oneShot && this.previewing === id) return;
    this.endPreview();
    this.previewing = id;
    if (!IN_MENUS.includes(id)) this.bus[id].connect(this.master);
    samples[id]();
    this.previewTimer = setTimeout(() => this.endPreview(), 700);
  }
  endPreview() {
    clearTimeout(this.previewTimer);
    const id = this.previewing;
    this.previewing = null;
    if (id && !IN_MENUS.includes(id)) this.bus[id].disconnect(this.master);
    if (id === 'engine') this.eng.silence();
    if (id === 'tyres') this.tyres.update([], 0);
    if (id === 'weather') this.rain.update({ rain: 0, wet: 0, speed: 0, inside: 0 });
  }
  // one-shot building blocks
  noise(d, f, g, q = 0.7, type = 'lowpass', o = {}) {
    if (!this.running) return;
    const c = this.c;
    const n = c.currentTime + (o.t || 0);
    const s = c.createBufferSource();

    s.buffer = o.b || this.nb;
    s.loop = true;
    const fl = c.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, n);
    if (o.to) fl.frequency.exponentialRampToValueAtTime(o.to, n + d);
    fl.Q.value = q;
    const a = c.createGain();
    a.gain.setValueAtTime(o.at ? 0.0005 : g, n);
    if (o.at) a.gain.linearRampToValueAtTime(g, n + o.at);
    a.gain.exponentialRampToValueAtTime(0.0004, n + d);
    let l = s.connect(fl).connect(a);
    if (o.pan !== undefined) {
      const p = c.createStereoPanner();
      p.pan.value = clamp(o.pan, -1, 1);
      l = l.connect(p);
    }

    l.connect(this.bus[o.bus || 'effects']);
    s.start(n, rand() * 3);
    s.stop(n + d + 0.02);
  }
  tone(f, d, g, type = 'triangle', t = 0, o = {}) {
    if (!this.running) return;
    const c = this.c;
    const s = c.createOscillator();
    const a = c.createGain();
    const n = c.currentTime + t;

    s.type = type;
    s.frequency.setValueAtTime(f, n);
    if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, n + d);
    a.gain.setValueAtTime(0, n);
    a.gain.linearRampToValueAtTime(g, n + (o.at || 0.006));
    if (o.hold) a.gain.setValueAtTime(g, n + o.hold);
    a.gain.exponentialRampToValueAtTime(0.0004, n + d);
    let l = s.connect(a);
    if (o.lp) {
      const q = c.createBiquadFilter();
      q.type = 'lowpass';
      q.frequency.value = o.lp;
      l = l.connect(q);
    }

    if (o.pan !== undefined) {
      const p = c.createStereoPanner();
      p.pan.value = clamp(o.pan, -1, 1);
      l = l.connect(p);
    }

    l.connect(this.bus[o.bus || 'menu']);
    s.start(n);
    s.stop(n + d + 0.03);
  }
  chime(a = [660, 880, 1320]) {
    a.forEach((f, i) => {
      this.tone(f, 0.6, 0.07, 'triangle', i * 0.08);
      this.tone(f * 2, 0.4, 0.02, 'sine', i * 0.08);
    });
  }
  /**
   * Credits well spent: a wheel gun runs the nuts home, coins fall, and a bright chord opens up.
   * A whole car (`big`) gets a deeper hit and a longer flourish.
   */
  purchase(big) {
    const menu = { bus: 'menu' };
    for (let i = 0; i < 9; i++) {
      this.noise(0.022, 2300 + i * 90, 0.16, 2.4, 'bandpass', { ...menu, t: i * 0.019 });
    }
    this.tone(150, 0.18, 0.05, 'sawtooth', 0, { to: 235, lp: 1100 });
    const landed = 0.2;
    this.tone(big ? 62 : 88, big ? 0.6 : 0.28, big ? 0.3 : 0.16, 'sine', landed, { to: big ? 36 : 52 });
    this.noise(0.06, 3800, 0.14, 0.9, 'bandpass', { ...menu, t: landed });
    for (let i = 0; i < (big ? 14 : 7); i++) {
      const t = landed + 0.03 + i * 0.045 + rand() * 0.02;
      const f = 2900 + rand() * 2300;
      this.tone(f, 0.16, 0.022, 'sine', t, { pan: rand() * 1.4 - 0.7 });
      this.tone(f * 1.51, 0.1, 0.012, 'sine', t, { pan: rand() * 1.4 - 0.7 });
    }
    const notes = big ? [440, 554, 659, 880, 1109, 1319, 1760] : [659, 880, 1109, 1319];
    notes.forEach((f, i) => {
      const t = landed + i * 0.06;
      this.tone(f, big ? 1.3 : 0.75, 0.055, 'triangle', t);
      this.tone(f * 2, big ? 0.9 : 0.5, 0.016, 'sine', t);
    });
  }
  /** Not enough credits. */
  refuse() {
    this.tone(196, 0.12, 0.09, 'square', 0, { lp: 900 });
    this.tone(147, 0.2, 0.09, 'square', 0.11, { lp: 900 });
  }
  click() {
    this.tone(1450, 0.05, 0.1, 'sine', 0, { to: 900 });
    this.noise(0.025, 4200, 0.09, 1, 'bandpass', { bus: 'menu' });
  }
  /** A place picked on the map. */
  select() {
    this.tone(720, 0.09, 0.09, 'triangle');
    this.tone(1080, 0.16, 0.09, 'triangle', 0.06);
  }
  hover() {
    this.tone(2100, 0.025, 0.028, 'sine');
  }
  glass(g, pan) {
    for (let i = 0; i < 16; i++) {
      this.tone(
        2600 + rand() * 6200,
        0.06 + rand() * 0.22,
        g * (0.03 + rand() * 0.05),
        'sine',
        rand() ** 2 * 0.4,
        { bus: 'effects', pan },
      );
    }

    this.noise(0.22, 5200, g * 0.5, 0.5, 'highpass', { pan });
  }
  thud(k) {
    if (!this.c) return;
    const h = clamp(k / 14, 0.05, 1);
    this.noise(0.1 + h * 0.3, 220 + h * 700, h * 1.1);
    this.tone(74, 0.2 + h * 0.2, h * 0.7, 'sine', 0, { to: 34, bus: 'effects' });
    for (const f of [310, 523, 811, 1290, 2140]) {
      this.tone(f * (0.9 + rand() * 0.2), 0.08 + h * 0.28 * rand(), h * 0.085, 'triangle', rand() * 0.02, {
        bus: 'effects',
      });
    }

    this.noise(0.16 + h * 0.2, 1700, h * 0.4, 1.4, 'bandpass', { t: 0.012 });
    if (k > 8) this.crunch(clamp(k / 26));
    if (k > 9) this.glass(h * 0.8, rand() - 0.5);
    this.scl = Math.max(this.scl, h * 0.7);
  }
  /** Metal folding: a deep boom, then a tail of creaks and tears. */
  crunch(h) {
    this.tone(46, 0.35 + h * 0.35, 0.5 + h * 0.6, 'sine', 0, { to: 24, bus: 'effects' });
    this.noise(0.3 + h * 0.35, 520, 0.6 + h * 0.6, 0.6);
    const tears = 4 + ((h * 8) | 0);
    for (let i = 0; i < tears; i++) {
      this.noise(0.04 + rand() * 0.07, 700 + rand() * 2300, h * (0.5 - i * 0.03), 2.2, 'bandpass', {
        t: 0.03 + rand() * (0.25 + h * 0.35),
      });
    }
    this.tone(190 + rand() * 90, 0.3 + h * 0.3, h * 0.1, 'sawtooth', 0.06, { to: 90, bus: 'effects' });
  }
  /** A car blowing up `away` metres off: the crack, the boom, then the rumble and falling metal. */
  explosion(away) {
    if (!this.c) return;
    const g = 1 / (1 + (away / 22) ** 1.4);
    const late = Math.min(0.5, away / 340); // sound is slower than light
    this.noise(0.09, 2600, g * 1.1 * g, 0.5, 'highpass', { t: late });
    this.noise(0.5, 1500, g * 1.5, 0.5, 'lowpass', { t: late, to: 180 });
    this.tone(82, 0.9, g * 1.3, 'sine', late, { to: 24, bus: 'effects' });
    this.noise(2.6, 300, g * 1.1, 0.6, 'lowpass', { t: late + 0.06, to: 48 });
    for (let i = 0; i < 9; i++) {
      const pitch = 500 + rand() * 2600;
      this.tone(pitch, 0.15 + rand() * 0.25, g * 0.05, 'triangle', late + 0.7 + rand() * 1.3, {
        bus: 'effects',
      });
    }
    this.scl = Math.max(this.scl, g * 0.8);
  }
  body(v) {
    if (!this.c) return;
    const h = clamp(v / 18, 0.2, 1);
    this.noise(0.09, 300, h * 0.8);
    this.tone(92, 0.14, h * 0.5, 'sine', 0, { to: 40, bus: 'effects' });
    this.noise(0.05, 1100, h * 0.25, 1, 'bandpass', { t: 0.02 });
  }
  smash(t) {
    if (t === 'metal') {
      for (const f of [420, 987, 1630, 2710]) {
        this.tone(f * (0.9 + rand() * 0.2), 0.35, 0.07, 'sine', 0, { bus: 'effects' });
      }

      this.noise(0.14, 1400, 0.5, 0.8, 'bandpass');
    } else {
      for (let i = 0; i < 4; i++) {
        this.noise(0.05 + rand() * 0.06, 500 + rand() * 1400, 0.5, 2, 'bandpass', {
          t: i * 0.018 + rand() * 0.02,
        });
      }
    }

    this.noise(0.12, 260, 0.6);
  }
  pop(g, n = 1) {
    for (let i = 0; i < n; i++) {
      const t = i * 0.055 + rand() * 0.06;
      const a = g * (0.5 + rand() * 0.7);

      this.noise(0.05 + rand() * 0.04, 900 + rand() * 900, a, 0.8, 'lowpass', { bus: 'engine', t });
      this.tone(115 + rand() * 60, 0.07, a * 0.7, 'sawtooth', t, { to: 60, lp: 900, bus: 'engine' });
    }
  }
  at(p) {
    const o = this.o;
    if (!o) return null;
    const dx = p.x - o.cam.x;
    const dy = p.y - o.cam.y;
    const dz = p.z - o.cam.z;
    const d = Math.hypot(dx, dy, dz) || 1;

    return { d, pan: (dx * o.right.x + dz * o.right.z) / d };
  }
  horn(q) {
    if (!this.c) return;
    const a = this.at(q.p);
    if (!a) return;
    const g = 0.16 / (1 + a.d / 13);
    const bus = q.k === 5;
    const F = bus
      ? [233, 277, 311]
      : [
          [405, 510],
          [350, 440],
          [466, 587],
          [392, 494],
          [330, 415],
        ][q.k] || [405, 510];

    const n = rand() < 0.45 ? 2 : 1;

    for (let i = 0; i < n; i++) {
      for (const f of F) {
        this.tone(f, i === n - 1 ? 0.6 : 0.16, g, 'sawtooth', i * 0.24, {
          hold: i === n - 1 ? 0.46 : 0.12,
          lp: 2600 / (1 + a.d / 60),
          bus: 'city',
          pan: a.pan,
          at: 0.012,
        });
      }
    }
  }
  playerHorn() {
    for (const f of [370, 466]) {
      this.tone(f, 0.5, 0.12, 'sawtooth', 0, { hold: 0.4, lp: 2400, bus: 'city', at: 0.012 });
    }
  }
  scream(p) {
    const a = this.at(p);
    if (!a || !this.c || a.d > 40) return;
    const f = 420 + rand() * 420;
    this.tone(f, 0.34, 0.07 / (1 + a.d / 8), 'sawtooth', 0, {
      to: f * 1.5,
      lp: 1900,
      bus: 'city',
      pan: a.pan,
      at: 0.05,
    });
  }
  thunder(near) {
    this.noise(3.6, near ? 700 : 260, near ? 1.1 : 0.55, 0.4, 'lowpass', {
      bus: 'weather',
      b: this.bb,
      at: near ? 0.02 : 0.5,
      to: 70,
    });
    if (near) this.noise(0.35, 2600, 0.35, 0.5, 'lowpass', { bus: 'weather' });
    for (let i = 0; i < 4; i++) {
      this.noise(1.2, 160, 0.4 * rand(), 0.5, 'lowpass', {
        bus: 'weather',
        b: this.bb,
        t: 0.4 + i * 0.6 * rand(),
        at: 0.15,
      });
    }
  }
  siren(pan) {
    if (!this.c) return;
    const c = this.c;
    const n = c.currentTime;
    const s = c.createOscillator();
    const l = c.createOscillator();
    const lg = c.createGain();
    const a = c.createGain();
    const f = c.createBiquadFilter();
    const p = c.createStereoPanner();

    s.type = 'sawtooth';
    s.frequency.value = 900;
    l.type = 'sine';
    l.frequency.value = rand() < 0.5 ? 0.28 : 2.6;
    lg.gain.value = 330;
    l.connect(lg).connect(s.frequency);
    f.type = 'lowpass';
    f.frequency.value = 760;
    p.pan.setValueAtTime(pan, n);
    p.pan.linearRampToValueAtTime(-pan, n + 13);
    a.gain.setValueAtTime(0, n);
    a.gain.linearRampToValueAtTime(0.035, n + 6);
    a.gain.linearRampToValueAtTime(0, n + 13);
    s.connect(f).connect(a).connect(p).connect(this.bus.city);
    s.start();
    l.start();
    s.stop(n + 13.1);
    l.stop(n + 13.1);
  }
  update(v, o) {
    if (!this.running) return;
    this.o = o;
    this.music.setMood(o.music);
    const T = this.c.currentTime;
    const dt = o.dt || 0.016;
    const set = (n, g, f, k = 0.06) => {
      n.g.setTargetAtTime(g, T, k);
      if (f) n.f.setTargetAtTime(f, T, k);
    };

    this.master.gain.setTargetAtTime(gainOf(this.vol), T, 0.05);
    this.out.gain.setTargetAtTime(o.mute ? 0 : 1, T, 0.08);
    this.echo.gain.setTargetAtTime(o.city * 0.34, T, 0.3);
    if (o.mute) {
      this.pt = 0;
      return;
    }

    const sp = v.speed;
    const w = v.env || 0;

    const on = v.W.filter(q => q.on).length;
    // only a hard road makes tyres cry out
    let hs = v.W.reduce((most, q) => (q.on && q.s === SURFACE.ASPHALT ? Math.max(most, q.slip) : most), 0);
    if (sp < 2) hs *= 0.4;
    const thr = v.thr || 0;
    const k = this.eng.engine;
    // a gear change lets go of the throttle for a moment, and the limiter cuts it many times a second
    const cut = v.shift > 0 || (v.rpm > 1 && (T * 15) % 1 < 0.45);
    const revs = k.motor ? sp / v.c.top : clamp(v.rpm, 0.13, 1.03);
    this.eng.drive(revs, cut ? 0.05 : thr, 0.4, { muffle: o.inside ? 0.45 : 0 });
    // lift-off crackle, gearbox and turbo
    if (this.pt > 0.7 && thr < 0.25 && v.rpm > 0.55) {
      if (rand() < k.crackle) this.pop(0.3 * k.crackle, (2 + rand() * 5) | 0);
      if (k.turbo) {
        this.noise(0.34, 3200, 0.07, 2, 'bandpass', { bus: 'engine', to: 1500 });
        for (let i = 0; i < 5; i++) {
          this.noise(0.035, 2200 - i * 200, 0.045, 1.6, 'bandpass', { bus: 'engine', t: 0.05 + i * 0.042 });
        }
      }
    }

    this.pt = lerp(this.pt, thr, 0.3);
    this.spool = lerp(this.spool || 0, thr * clamp(v.rpm * 1.2), 0.05);
    set(this.turbo, (k.turbo || 0) * this.spool ** 2 * 0.22, 3000 + this.spool * 5200);
    this.whine.frequency.setTargetAtTime(160 + (sp * 21) / (1 + v.gear * 0.22), T, 0.05);
    this.whineG.gain.setTargetAtTime(clamp(sp / 40) * 0.012 * (0.4 + thr), T, 0.08);
    if (v.shifted && !k.motor) {
      this.noise(0.05, 1300, 0.1, 1.2, 'bandpass', { bus: 'engine' });
      this.tone(88, 0.08, 0.22, 'sine', 0, { to: 50, bus: 'engine' });
      if (v.shifted > 0 && v.rpm > 0.75) this.pop(0.26 * (0.3 + k.crackle), 1);
    }
    v.shifted = 0;

    if (v.nos && !this.wasNos) {
      this.noise(0.7, 700, 0.3, 0.7, 'bandpass', { bus: 'engine', to: 3400, at: 0.09 });
      this.noise(0.5, 380, 0.45, 0.6, 'lowpass', { bus: 'engine', b: this.bb, to: 90, at: 0.04 });
      this.tone(58, 0.5, 0.25, 'sine', 0, { to: 110, bus: 'engine', at: 0.05 });
    } else if (!v.nos && this.wasNos)
      this.noise(0.4, 4800, 0.07, 0.9, 'bandpass', { bus: 'engine', to: 2400 });
    this.wasNos = v.nos;
    set(this.nos, v.nos ? 0.09 : 0, 3400 + rand() * 900, 0.12);
    set(this.roar, v.nos ? 0.6 : 0, 240 + rand() * 120, 0.12);
    // tyres on whatever is under them
    const wet = o.wet;
    const wob = 1 + Math.sin(T * 31) * 0.03 + Math.sin(T * 47) * 0.02;
    const sq = clamp((hs - 0.22) * 1.4) * (1 - wet * 0.72);

    this.sk.forEach((n, i) =>
      set(
        n,
        sq * [0.62, 0.36, 0.12][i] * (i ? clamp(hs) : 1),
        ([760, 1130, 1880][i] + sp * 4 + hs * 90) * wob,
        0.08,
      ),
    );
    const splash = this.tyres.update(v.W, sp) * wet;
    // water: the hiss off the tread, the wash under the arches, and a whoosh through each puddle
    set(this.spray, splash * clamp(sp / 42) * 0.16, 2000 + sp * 14);
    set(this.wash, splash * clamp(sp / 30) * 0.2, 480 + sp * 9);
    const pool = sp > 5 ? Math.max(...v.W.map(w => w.water)) : 0;
    if (pool > 0.35 && !this.inPool) {
      const force = pool * clamp(sp / 32);
      this.noise(0.35 + force * 0.35, 2600, force * 0.6, 0.5, 'bandpass', {
        bus: 'tyres',
        to: 500,
        at: 0.03,
      });
      this.noise(0.25, 300, force * 0.6, 0.6, 'lowpass', { bus: 'tyres' });
    }
    this.inPool = pool > 0.15;
    set(this.wind, clamp(sp / 88) ** 2 * 0.34 * (o.inside ? 0.55 : 1), 380 + sp * 10);
    set(this.buf, clamp(sp / 75) ** 2 * 0.8, 130 + sp);
    this.scl = Math.max(0, this.scl - dt * 2.4);
    set(this.scr[0], this.scl * 0.5 * clamp(sp / 12), 1900 + sp * 22);
    set(this.scr[1], this.scl * 0.3 * clamp(sp / 12), 3300 + rand() * 700);
    if (this.airT > 0.35 && on > 1) {
      this.tone(58, 0.22, clamp(this.airT) * 0.8, 'sine', 0, { to: 30, bus: 'effects' });
      this.noise(0.2, 420, clamp(this.airT) * 0.8);
      this.noise(0.12, 1900, 0.16, 2, 'bandpass', { t: 0.03 });
    }

    this.airT = on ? 0 : v.air;
    // weather and places
    const r = o.rain;
    this.rain.update({ rain: r, wet, speed: sp, inside: o.inside });
    if (r > 0.5) {
      this.th = Math.min(this.th, o.thunder ? o.thunder[0] + o.thunder[1] : 99) - dt;
      if (this.th < 0) {
        const near = rand() < 0.4;
        const [least, more] = o.thunder || [24, 50]; // a storm brings much more of it
        this.th = least + rand() * more;
        o.bolt?.(near);
        setTimeout(() => this.thunder(near), near ? 350 : 1900);
      }
    }

    const c = o.city;
    set(this.city[0], c * 0.13);
    set(this.city[1], c * 0.02);
    this.crowd.gain.setTargetAtTime(c * 0.1 * clamp(o.folk / 9), T, 0.4);
    if (c > 0.05) {
      for (const t of this.talk) {
        t.t -= dt;
        if (t.t < 0) {
          const say = rand() < 0.72;
          t.t = say ? 0.09 + rand() * 0.16 : 0.3 + rand() * 1.3;
          t.g.setTargetAtTime(say ? 0.35 + rand() * 0.5 : 0, T, 0.03);
          t.f[0].frequency.setTargetAtTime(330 + rand() * 480, T, 0.03);
          t.f[1].frequency.setTargetAtTime(950 + rand() * 1400, T, 0.03);
          t.o.frequency.setTargetAtTime(100 + rand() * 120, T, 0.05);
        }
      }
    }

    if (c > 0.5 && (this.sir -= dt) < 0) {
      this.sir = 50 + rand() * 80;
      this.siren(rand() < 0.5 ? -0.8 : 0.8);
    }

    set(
      this.sea,
      o.sea * (0.16 + 0.1 * Math.sin(T * 0.55) + 0.05 * Math.sin(T * 0.91)),
      420 + 200 * Math.sin(T * 0.55),
    );
    set(
      this.gust,
      o.high * (0.13 + 0.08 * Math.sin(T * 0.37) * Math.sin(T * 0.83)),
      380 + 130 * Math.sin(T * 0.43),
      0.3,
    );
    const wild = (1 - c) * (1 - o.high) * (1 - r) * clamp(1 - sp / 30);
    set(this.crick, wild * o.night * 0.05);
    if (wild * (1 - o.night) > 0.3 && (this.bird -= dt) < 0) {
      this.bird = 0.8 + rand() * 4;
      const f = 2600 + rand() * 2200;
      const n = (2 + rand() * 5) | 0;
      const p = rand() * 2 - 1;

      for (let i = 0; i < n; i++) {
        this.tone(f * (0.9 + rand() * 0.3), 0.09, 0.02, 'sine', i * (0.1 + rand() * 0.05), {
          to: f * (0.8 + rand() * 0.5),
          bus: 'weather',
          pan: p,
        });
      }
    }

    // rivals and traffic with distance, direction and Doppler shift
    const voice = (e, q, rp, th, vol) => {
      const a = this.at(q.p);
      const vx = (q.vx || 0) - o.vel.x;
      const vz = (q.vz || 0) - o.vel.z;
      const cl = -((q.p.x - o.cam.x) * vx + (q.p.z - o.cam.z) * vz) / a.d;

      e.drive(rp, th, vol / (1 + (a.d / 9) ** 1.5), {
        shift: clamp(1 + cl / 343, 0.75, 1.35),
        muffle: clamp(a.d / 90),
      });
      e.pan.pan.setTargetAtTime(clamp(a.pan * 0.85, -1, 1), T, 0.05);
      return a;
    };

    if (o.riv) {
      const q = o.riv;
      if (this.riv.id !== q.c.id && !(this.rc > T)) {
        this.rc = T + 4;
        this.riv.stop();
        this.riv = new EngineSound(this.c, this.bus.engine, q.c.id, true);
      }

      voice(this.riv, { p: q.p, vx: q.v.x, vz: q.v.z }, q.rpm, q.thr || 0, 0.42);
    } else this.riv.silence();
    this.tv.forEach((e, i) => {
      const q = o.near.find(q => !q._v && (i === 2) === (q.k === 5));
      const n = this.tyre[i];

      if (!q) {
        e.silence(0.15);
        n.g.setTargetAtTime(0, T, 0.1);
        return;
      }

      q._v = 1;
      const a = voice(
        e,
        q,
        0.15 + ((q.sp % 9) / 9) * 0.22 + q.sp * 0.004,
        q.br ? 0.1 : 0.5,
        i === 2 ? 0.5 : 0.26,
      );

      set(
        n,
        (clamp(q.sp / 14) * (0.09 + o.wet * 0.1)) / (1 + (a.d / 6) ** 2),
        (o.wet > 0.4 ? 2300 : 900) / (1 + a.d / 40),
      );
    });
    for (const q of o.near) q._v = 0;
    if (o.walk && (this.foot -= dt) < 0) {
      const a = this.at(o.walk);
      this.foot = 0.27;
      if (a.d < 14 && sp < 9) {
        this.noise(0.035, 1500 + rand() * 900, 0.07 / (1 + a.d / 4), 1.6, 'bandpass', {
          bus: 'city',
          pan: a.pan,
        });
      }
    }
  }
}

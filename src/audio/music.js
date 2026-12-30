/**
 * Menu music, played live from the score below: a slow night-drive groove of pads, bass, plucks and drums.
 *
 * Notes are booked a moment ahead on the audio clock, so a busy frame never makes the beat stumble.
 */

const TEMPO = 98;
const STEP = 60 / TEMPO / 4; // a sixteenth note, seconds
const STEPS_IN_BAR = 16;
const BOOK_AHEAD = 0.35; // seconds
const LOOK_EVERY = 90; // milliseconds
const FADE = { in: 0.25, out: 0.45 }; // time constants, seconds

/** One chord a bar, as MIDI notes: bass first, then the pad. */
const CHORDS = {
  Am: [33, 57, 64, 67, 71],
  F: [29, 53, 60, 64, 69],
  C: [36, 55, 60, 64, 71],
  G: [31, 55, 59, 62, 69],
  Dm: [38, 53, 60, 64, 65],
  E: [28, 56, 59, 62, 69],
};
const VERSE = ['Am', 'F', 'C', 'G'];
const BRIDGE = ['Dm', 'F', 'Am', 'E'];

/** The piece, four bars at a time: which chords, and which parts play. It repeats from the third section. */
const SECTIONS = [
  { chords: VERSE, parts: 'pad pluck' },
  { chords: VERSE, parts: 'pad pluck bass hats' },
  { chords: VERSE, parts: 'pad pluck bass hats beat' },
  { chords: VERSE, parts: 'pad pluck bass hats beat lead' },
  { chords: BRIDGE, parts: 'pad bass hats beat lead' },
  { chords: VERSE, parts: 'pad pluck bass hats beat' },
  { chords: BRIDGE, parts: 'pad pluck hats' },
  { chords: VERSE, parts: 'pad pluck bass hats beat lead' },
];
const REPEAT_FROM = 2;

// one character for each sixteenth: how hard it is played, 0 to 9, or a rest
const PATTERNS = {
  kick: '9.....5...9.....',
  clap: '....8.......8..2',
  hats: '4.6.4.6.4.6.4.63',
  bass: '9..6..7...8.6...',
  pluck: '6..4..5..4..6.3.',
};
const PLUCK_NOTES = [1, 3, 2, 4, 3, 2]; // which chord notes the pluck walks through
/** Bars of melody: [step, semitones above A4, length in steps]. */
const LEAD = [
  [
    [0, 7, 3],
    [4, 10, 3],
    [8, 12, 6],
  ],
  [
    [2, 12, 2],
    [6, 10, 3],
    [10, 7, 5],
  ],
  [
    [0, 3, 3],
    [4, 7, 3],
    [8, 10, 7],
  ],
  [
    [0, 5, 4],
    [6, 2, 9],
  ],
];

const pitch = note => 440 * 2 ** ((note - 69) / 12);
const strength = (pattern, step) => (pattern[step] === '.' ? 0 : pattern[step] / 9);

export class Music {
  /** `noise` is a buffer of white noise to make the drums from. */
  constructor(context, output, noise) {
    this.context = context;
    this.noise = noise;
    this.mood = null;
    this.step = 0;
    this.nextAt = 0;

    const gain = value => {
      const node = context.createGain();
      node.gain.value = value;
      return node;
    };
    const filter = (type, frequency) => {
      const node = context.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      return node;
    };
    this.volume = gain(0);
    this.volume.connect(output);
    this.drums = gain(1);
    this.drums.connect(this.volume);
    this.duck = gain(1); // everything but the drums dips on each kick
    this.duck.connect(this.volume);
    this.pads = filter('lowpass', 900);
    this.pads.connect(this.duck);

    // an echo, a dotted eighth apart, darker each time
    this.echo = gain(0.32);
    const delay = context.createDelay(1);
    delay.delayTime.value = STEP * 3;
    const again = gain(0.42);
    const dull = filter('lowpass', 2600);
    this.echo.connect(delay).connect(dull).connect(this.duck);
    dull.connect(again).connect(delay);
  }

  /** 'full' for the title and garage, 'calm' behind screens that are read, null for silence. */
  setMood(mood) {
    if (mood === this.mood) return;
    const now = this.context.currentTime;
    if (mood && !this.mood) {
      if (now - (this.stoppedAt ?? -Infinity) > 20) this.step = 0; // after a drive, from the top
      this.nextAt = now + 0.08;
      this.timer = setInterval(() => this.book(this.context.currentTime + BOOK_AHEAD), LOOK_EVERY);
    }
    if (!mood) {
      clearInterval(this.timer);
      this.stoppedAt = now;
    }
    this.mood = mood;
    this.volume.gain.setTargetAtTime(mood ? 1 : 0, now, mood ? FADE.in : FADE.out);
    this.drums.gain.setTargetAtTime(mood === 'calm' ? 0.45 : 1, now, 0.6);
  }

  /** Books every note that starts before `until`. */
  book(until) {
    const now = this.context.currentTime;
    if (this.nextAt < now) this.nextAt = now + 0.05; // the page slept: carry on rather than catch up
    while (this.nextAt < until) {
      this.play(this.step, this.nextAt);
      this.nextAt += STEP;
      this.step++;
      if (this.step >= SECTIONS.length * 4 * STEPS_IN_BAR) this.step = REPEAT_FROM * 4 * STEPS_IN_BAR;
    }
  }

  play(step, at) {
    const bar = Math.floor(step / STEPS_IN_BAR);
    const inBar = step % STEPS_IN_BAR;
    const { chords, parts } = SECTIONS[Math.floor(bar / 4)];
    const chord = CHORDS[chords[bar % 4]];
    const has = part => parts.includes(part);
    const time = at + (inBar % 2 ? STEP * 0.12 : 0); // a little swing

    if (has('pad') && inBar === 0) this.pad(chord.slice(1), at);
    if (has('bass')) {
      const hard = strength(PATTERNS.bass, inBar);
      if (hard) this.bass(chord[0] + (inBar === 10 ? 12 : 0), time, hard);
    }
    if (has('pluck')) {
      const hard = strength(PATTERNS.pluck, inBar);
      if (hard) this.pluck(chord[PLUCK_NOTES[(step * 5) % PLUCK_NOTES.length]] + 12, time, hard);
    }
    if (has('hats')) {
      const hard = strength(PATTERNS.hats, inBar);
      const open = inBar === 14 && bar % 2 === 1;
      if (hard) this.hit(time, { frequency: 8200, length: open ? 0.22 : 0.045, level: 0.1 * hard });
    }
    if (has('beat')) {
      const kick = strength(PATTERNS.kick, inBar);
      const clap = strength(PATTERNS.clap, inBar);
      if (kick) this.kick(at, kick);
      if (clap) {
        for (const [late, level] of [
          [0, 0.18],
          [0.012, 0.16],
          [0.026, 0.3],
        ]) {
          this.hit(time + late, { frequency: 1500, type: 'bandpass', length: 0.15, level: level * clap });
        }
      }
    }
    if (has('lead')) {
      for (const [when, note, length] of LEAD[bar % 4])
        if (when === inBar) this.lead(note + 69, time, length * STEP);
    }
  }

  /** One oscillator with a swell and a fade. Returns its gain node, not yet connected. */
  voice(type, frequency, at, { level, attack, length, release, detune = 0 }) {
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    oscillator.detune.value = detune;
    const { gain } = envelope;
    gain.setValueAtTime(0, at);
    gain.linearRampToValueAtTime(level, at + attack);
    gain.setTargetAtTime(0, at + length, release);
    oscillator.connect(envelope);
    oscillator.start(at);
    oscillator.stop(at + length + release * 6);
    return envelope;
  }

  pad(notes, at) {
    const bar = STEP * STEPS_IN_BAR;
    this.pads.frequency.setTargetAtTime(700 + 700 * Math.abs(Math.sin(at * 0.11)), at, 1.2);
    for (const note of notes) {
      for (const detune of [-7, 6]) {
        this.voice('sawtooth', pitch(note), at, {
          level: 0.05,
          attack: 0.35,
          length: bar * 0.9,
          release: 0.35,
          detune,
        }).connect(this.pads);
      }
    }
  }

  bass(note, at, hard) {
    const tone = this.context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 3;
    tone.frequency.setValueAtTime(260 + 500 * hard, at);
    tone.frequency.setTargetAtTime(150, at, 0.09);
    const shape = { level: 0.13 * hard, attack: 0.006, length: STEP * 1.6, release: 0.05 };
    this.voice('sawtooth', pitch(note + 12), at, shape).connect(tone);
    this.voice('sine', pitch(note + 12), at, { ...shape, level: 0.17 * hard }).connect(this.duck);
    tone.connect(this.duck);
  }

  pluck(note, at, hard) {
    const voice = this.voice('triangle', pitch(note), at, {
      level: 0.16 * hard,
      attack: 0.004,
      length: 0.02,
      release: 0.11,
    });
    voice.connect(this.duck);
    voice.connect(this.echo);
  }

  lead(note, at, length) {
    for (const [type, level] of [
      ['triangle', 0.07],
      ['sine', 0.05],
    ]) {
      const voice = this.voice(type, pitch(note), at, { level, attack: 0.04, length, release: 0.14 });
      voice.connect(this.duck);
      voice.connect(this.echo);
    }
  }

  kick(at, hard) {
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.frequency.setValueAtTime(140, at);
    oscillator.frequency.exponentialRampToValueAtTime(46, at + 0.09);
    envelope.gain.setValueAtTime(0.42 * hard, at);
    envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.32);
    oscillator.connect(envelope).connect(this.drums);
    oscillator.start(at);
    oscillator.stop(at + 0.34);
    this.duck.gain.setTargetAtTime(1 - 0.38 * hard, at, 0.012);
    this.duck.gain.setTargetAtTime(1, at + 0.07, 0.11);
  }

  /** A burst of filtered noise: hats and claps. */
  hit(at, { frequency, type = 'highpass', length, level }) {
    const source = this.context.createBufferSource();
    const tone = this.context.createBiquadFilter();
    const envelope = this.context.createGain();
    source.buffer = this.noise;
    tone.type = type;
    tone.frequency.value = frequency;
    envelope.gain.setValueAtTime(level, at);
    envelope.gain.exponentialRampToValueAtTime(0.0005, at + length);
    source.connect(tone).connect(envelope).connect(this.drums);
    source.start(at, Math.random() * 3);
    source.stop(at + length + 0.02);
  }
}

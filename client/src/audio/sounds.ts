/**
 * All sounds are synthesized with the Web Audio API – no audio assets ship
 * with the app. Alarms are short note sequences; white noises are generated
 * noise buffers shaped with filters/LFOs and procedural events (ticks, drops).
 */

let ctx: AudioContext | null = null;
function ac(): AudioContext {
  if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

// ---------------- alarms ----------------

type Note = [freq: number, start: number, dur: number, type?: OscillatorType, gain?: number];

const tone = (notes: Note[]) => notes;
const arp = (freqs: number[], step: number, dur: number, type: OscillatorType = 'sine', repeat = 1): Note[] => {
  const out: Note[] = [];
  for (let r = 0; r < repeat; r++) freqs.forEach((f, i) => out.push([f, r * freqs.length * step + i * step + r * 0.25, dur, type]));
  return out;
};

export const ALARMS: Record<string, Note[]> = {
  none: [],
  timer: arp([880, 0, 880, 0, 880, 0, 880], 0.14, 0.1, 'square', 3).filter((n) => n[0] > 0),
  beeps: arp([1046, 1046, 1046], 0.2, 0.12, 'square', 2),
  bell: tone([[784, 0, 1.6, 'sine'], [1568, 0, 1.2, 'sine', 0.3], [784, 1.2, 1.6, 'sine'], [1568, 1.2, 1.2, 'sine', 0.3]]),
  chime: arp([1318, 1046, 784, 1046, 1318], 0.35, 1.2, 'sine'),
  marimba: arp([523, 659, 784, 1046, 784, 1046], 0.16, 0.35, 'triangle'),
  digital: arp([1400, 1800, 1400, 1800], 0.08, 0.07, 'square', 3),
  fanfare: tone([[523, 0, 0.18, 'sawtooth'], [659, 0.18, 0.18, 'sawtooth'], [784, 0.36, 0.18, 'sawtooth'], [1046, 0.54, 0.7, 'sawtooth']]),
  piano: arp([523, 587, 659, 698, 784, 880, 988, 1046], 0.15, 0.6, 'triangle'),
  harp: arp([392, 494, 587, 784, 988, 1175], 0.09, 0.9, 'sine'),
  victory: tone([[659, 0, 0.15, 'triangle'], [659, 0.15, 0.15, 'triangle'], [659, 0.3, 0.15, 'triangle'], [880, 0.45, 0.6, 'triangle'], [784, 1.05, 0.2, 'triangle'], [880, 1.25, 0.8, 'triangle']]),
  whistle: tone([[1800, 0, 0.25, 'sine'], [2200, 0.3, 0.5, 'sine']]),
  cuckoo: tone([[784, 0, 0.25, 'sine'], [622, 0.3, 0.4, 'sine'], [784, 0.9, 0.25, 'sine'], [622, 1.2, 0.4, 'sine']]),
  bicycle: arp([2093, 2637, 2093, 2637], 0.07, 0.25, 'sine', 2),
  school: arp([1046, 1046, 1046, 1046, 1046, 1046, 1046, 1046], 0.06, 0.05, 'square', 4),
  windup: arp([300, 340, 300, 340, 300, 340, 300, 340, 300, 340], 0.05, 0.03, 'square'),
  ringtone: arp([1318, 988, 1318, 988, 1318, 988], 0.09, 0.08, 'sine', 3),
};

export const ALARM_IDS = Object.keys(ALARMS);

export function playAlarm(id: string, volume: number) {
  const notes = ALARMS[id];
  if (!notes?.length || volume <= 0) return;
  const c = ac();
  const t0 = c.currentTime + 0.02;
  const master = c.createGain();
  master.gain.value = volume * 0.5;
  master.connect(c.destination);
  for (const [f, start, dur, type = 'sine', g = 1] of notes) {
    const o = c.createOscillator();
    const env = c.createGain();
    o.type = type;
    o.frequency.value = f;
    const s = t0 + start;
    env.gain.setValueAtTime(0, s);
    env.gain.linearRampToValueAtTime(type === 'square' || type === 'sawtooth' ? 0.25 * g : g, s + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    o.connect(env).connect(master);
    o.start(s);
    o.stop(s + dur + 0.05);
  }
}

/** Short pleasant "ding" for task completion. */
export function playComplete(volume = 0.6) {
  const c = ac();
  const t0 = c.currentTime + 0.01;
  [1046, 1568].forEach((f, i) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t0 + i * 0.08);
    g.gain.linearRampToValueAtTime(0.35 * volume, t0 + i * 0.08 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.08 + 0.5);
    o.connect(g).connect(c.destination);
    o.start(t0 + i * 0.08);
    o.stop(t0 + i * 0.08 + 0.6);
  });
}

// ---------------- white noise ----------------

export const NOISES = ['none', 'ticking', 'fastTicking', 'metronome', 'rain', 'stream', 'ocean', 'wind', 'crickets', 'fire', 'cafe', 'white', 'pink', 'brown'] as const;
export type NoiseId = (typeof NOISES)[number];

function noiseBuffer(c: AudioContext, kind: 'white' | 'pink' | 'brown', seconds = 4): AudioBuffer {
  const len = c.sampleRate * seconds;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'white') d[i] = w * 0.5;
    else if (kind === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    } else {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
  }
  return buf;
}

interface Running {
  stop: () => void;
  gain: GainNode;
}
let running: Running | null = null;
let runningId: string | null = null;

function loopSource(c: AudioContext, buf: AudioBuffer) {
  const s = c.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  return s;
}

function lfo(c: AudioContext, freq: number, depth: number, target: AudioParam) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.value = freq;
  g.gain.value = depth;
  o.connect(g).connect(target);
  o.start();
  return o;
}

function build(id: NoiseId, c: AudioContext, out: GainNode): () => void {
  const stops: (() => void)[] = [];
  const timers: ReturnType<typeof setInterval>[] = [];
  const src = (kind: 'white' | 'pink' | 'brown') => {
    const s = loopSource(c, noiseBuffer(c, kind));
    s.start();
    stops.push(() => s.stop());
    return s;
  };
  const click = (freq: number, dur: number, gain: number, when = c.currentTime) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'square';
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(out);
    o.start(when);
    o.stop(when + dur + 0.01);
  };
  const every = (ms: number, fn: () => void) => {
    fn();
    timers.push(setInterval(fn, ms));
  };

  switch (id) {
    case 'white':
    case 'pink':
    case 'brown':
      src(id).connect(out);
      break;
    case 'ticking':
      every(1000, () => click(2500, 0.02, 0.5));
      break;
    case 'fastTicking':
      every(500, () => click(3000, 0.015, 0.45));
      break;
    case 'metronome': {
      let n = 0;
      every(750, () => click(n++ % 4 === 0 ? 1600 : 1000, 0.05, 0.4));
      break;
    }
    case 'rain': {
      const f = c.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 900;
      src('pink').connect(f).connect(out);
      every(60, () => {
        if (Math.random() < 0.5) click(3000 + Math.random() * 4000, 0.01, 0.05 * Math.random());
      });
      break;
    }
    case 'stream': {
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1200;
      f.Q.value = 0.8;
      const l = lfo(c, 0.3, 500, f.frequency);
      stops.push(() => l.stop());
      src('white').connect(f).connect(out);
      break;
    }
    case 'ocean': {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 700;
      const g = c.createGain();
      g.gain.value = 0.6;
      const l = lfo(c, 0.09, 0.4, g.gain);
      stops.push(() => l.stop());
      src('pink').connect(f).connect(g).connect(out);
      break;
    }
    case 'wind': {
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 500;
      f.Q.value = 1.5;
      const l = lfo(c, 0.12, 300, f.frequency);
      stops.push(() => l.stop());
      src('brown').connect(f).connect(out);
      break;
    }
    case 'crickets': {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 400;
      const g = c.createGain();
      g.gain.value = 0.5;
      src('brown').connect(f).connect(g).connect(out);
      every(1300, () => {
        const t = c.currentTime;
        for (let i = 0; i < 3; i++) click(4200 + Math.random() * 300, 0.04, 0.06, t + i * 0.07);
      });
      break;
    }
    case 'fire': {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 600;
      src('brown').connect(f).connect(out);
      every(120, () => {
        if (Math.random() < 0.35) click(200 + Math.random() * 1500, 0.02 + Math.random() * 0.03, 0.15 * Math.random());
      });
      break;
    }
    case 'cafe': {
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 450;
      f.Q.value = 0.7;
      const g = c.createGain();
      g.gain.value = 0.8;
      const l = lfo(c, 0.7, 0.25, g.gain);
      stops.push(() => l.stop());
      src('pink').connect(f).connect(g).connect(out);
      every(2500, () => {
        if (Math.random() < 0.4) click(2400 + Math.random() * 800, 0.12, 0.03); // cups
      });
      break;
    }
    case 'none':
      break;
  }
  return () => {
    timers.forEach(clearInterval);
    stops.forEach((s) => {
      try {
        s();
      } catch {
        /* already stopped */
      }
    });
  };
}

export function playNoise(id: string, volume: number) {
  if (runningId === id && running) {
    running.gain.gain.value = volume;
    return;
  }
  stopNoise();
  if (id === 'none' || !NOISES.includes(id as NoiseId)) return;
  const c = ac();
  const gain = c.createGain();
  gain.gain.value = volume;
  gain.connect(c.destination);
  const stop = build(id as NoiseId, c, gain);
  running = {
    gain,
    stop: () => {
      stop();
      gain.disconnect();
    },
  };
  runningId = id;
}

export function stopNoise() {
  running?.stop();
  running = null;
  runningId = null;
}

/** Preview a noise for a few seconds (settings screen). */
let previewTimer: ReturnType<typeof setTimeout> | undefined;
export function previewNoise(id: string, volume: number, restore: () => void) {
  clearTimeout(previewTimer);
  playNoise(id, volume);
  previewTimer = setTimeout(restore, 4000);
}

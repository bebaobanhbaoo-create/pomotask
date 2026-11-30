/**
 * The built-in alarms are synthesized with the Web Audio API, so no audio
 * assets ship with the app: each one is a short sequence of notes. An alarm
 * the user uploaded is played back as a file instead — see data/media.ts for
 * why those stay on the device.
 */

import { mediaId, mediaURL } from '@/data/media';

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

// ---------------- alarms the user uploaded ----------------

/** One <audio> per upload, reused so a file is not re-read on every alarm. */
const players = new Map<string, HTMLAudioElement>();

async function playUploaded(id: string, volume: number) {
  let el = players.get(id);
  if (!el) {
    const url = await mediaURL(id);
    if (!url) return false; // uploaded on another device
    el = new Audio(url);
    players.set(id, el);
  }
  el.volume = Math.max(0, Math.min(1, volume));
  el.currentTime = 0;
  try {
    await el.play();
  } catch {
    return false; // the browser wants a gesture first; the next alarm will work
  }
  return true;
}

/** Forget a deleted upload, so a later one with the same id cannot be stale. */
export function forgetSound(id: string) {
  players.get(id)?.pause();
  players.delete(id);
}

/**
 * Play an alarm by id: a built-in name, or "custom:<id>" for an upload. An
 * upload that is not on this device falls back to the default chime rather
 * than letting a break end in silence.
 */
export function playSound(id: string, volume: number) {
  const custom = mediaId(id);
  if (!custom) return playAlarm(id, volume);
  void playUploaded(custom, volume).then((ok) => {
    if (!ok) playAlarm('bell', volume);
  });
}

/** Preview an alarm from the settings screen. */
export const previewSound = playSound;

/**
 * The companion stage that sits on the Windows taskbar.
 *
 * It is its own window and its own tiny app: no database, no network. The main
 * window pushes the timer and the chosen pets over IPC; everything here is
 * presentation — the pets wander across the stage, bump into each other, chat,
 * and show the time left in a bubble so it is readable without hovering.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { PetId } from '@/core/pet/config';
import { PetArt, type Mood } from './PetArt';
import './pet.css';

export interface StagePet {
  id: PetId;
  /** Growth level 0–2. */
  stage: 0 | 1 | 2;
  skin: boolean;
  hungry: boolean;
  /** The pet the timer belongs to; it carries the bubble. */
  lead?: boolean;
}

export interface TaskbarPetState {
  pets: StagePet[];
  /** Which painted platform to stand on (1–4), 0 = none. */
  bg?: number;
  /** Height of the taskbar itself; the rest of the window is headroom. */
  bar?: number;
  /** The taskbar is at the top of the screen, so the clock hangs below. */
  atTop?: boolean;
  phase: 'idle' | 'work' | 'workDone' | 'shortBreak' | 'longBreak';
  running: boolean;
  display: string;
  task: string;
}

const DEFAULT: TaskbarPetState = { pets: [{ id: 'tomi', stage: 0, skin: false, hungry: false, lead: true }], bg: 1, phase: 'idle', running: false, display: '', task: '' };

/** How the lead pet behaves, from the timer. */
export function moodFor(s: TaskbarPetState, pet: StagePet): Mood {
  if (pet.hungry) return 'sad';
  if (!pet.lead) return 'idle';
  if (s.phase === 'workDone') return 'cheer';
  if (s.phase === 'shortBreak' || s.phase === 'longBreak') return s.running ? 'happy' : 'idle';
  if (s.phase === 'work') return s.running ? 'focus' : 'idle';
  return 'sleep';
}

export function bubbleFor(s: TaskbarPetState): { text: string; tone: 'work' | 'break' | 'idle' } | null {
  if (s.phase === 'idle') return null;
  if (s.phase === 'workDone') return { text: '✓', tone: 'break' };
  const tone = s.phase === 'work' ? 'work' : 'break';
  return { text: s.display || '', tone: s.running ? tone : 'idle' };
}

// ---------------------------------------------------------------- wandering

interface Walker {
  /** 0–1 across the stage. */
  x: number;
  dir: 1 | -1;
  state: 'stand' | 'walk';
  /** ms left in the current state. */
  left: number;
  /** Time left greeting the pet next door. */
  greet: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * Each pet strolls inside its own lane, so they never stand on top of one
 * another; when two neighbours reach the fence between their lanes they turn
 * and greet each other.
 */
function useWander(pets: StagePet[], busy: boolean, leadId: PetId | undefined, startX: number) {
  const [, tick] = useState(0);
  const walkers = useRef(new Map<PetId, Walker>());
  const n = pets.length;
  // The timer pushes a fresh state every second; keep the stage's own loop out
  // of that, or the pets stutter each time it arrives.
  const ids = pets.map((p) => p.id).join(',');
  const order = useRef<PetId[]>([]);
  order.current = pets.map((p) => p.id);

  useEffect(() => {
    const m = walkers.current;
    pets.forEach((p, i) => {
      if (!m.has(p.id)) m.set(p.id, { x: startX + ((i + 0.5) / pets.length) * (1 - startX), dir: i % 2 ? -1 : 1, state: 'stand', left: rand(700, 2400), greet: 0 });
    });
    for (const id of [...m.keys()]) if (!pets.some((p) => p.id === id)) m.delete(id);
  }, [pets]);

  useEffect(() => {
    const STEP = 110;
    // Lanes share whatever is left of the stage once the clock has its corner.
    const lane = (1 - startX) / Math.max(1, n);
    const margin = Math.min(0.08, lane * 0.26);
    const t = setInterval(() => {
      const m = walkers.current;
      const list = order.current;
      for (const [id, w] of m) {
        const i = Math.max(0, list.indexOf(id));
        const lo = startX + i * lane + margin;
        const hi = startX + (i + 1) * lane - margin;
        w.left -= STEP;
        if (w.greet > 0) w.greet -= STEP;
        // A pet whose lane moved (one joined or left) walks back into it.
        if (w.x < lo - 0.004 || w.x > hi + 0.004) {
          w.dir = w.x < lo ? 1 : -1;
          w.state = 'walk';
          w.greet = 0;
          w.x = Math.min(hi, Math.max(lo, w.x + w.dir * 0.014));
          continue;
        }
        if (w.state === 'walk' && w.greet <= 0) {
          w.x += w.dir * 0.009;
          if (w.x <= lo) {
            w.x = lo;
            w.dir = 1;
          }
          if (w.x >= hi) {
            w.x = hi;
            w.dir = -1;
          }
        }
        if (w.left <= 0 && w.greet <= 0) {
          // The pet the timer belongs to keeps still while it runs.
          const walk = busy && id === leadId ? false : Math.random() < 0.5;
          w.state = walk ? 'walk' : 'stand';
          w.left = walk ? rand(900, 2200) : rand(1500, 4200);
          if (Math.random() < 0.4) w.dir = w.dir === 1 ? -1 : 1;
        }
      }
      // Neighbours that both reached the fence between their lanes say hello.
      for (let i = 0; i + 1 < list.length; i++) {
        const a = m.get(list[i]);
        const b = m.get(list[i + 1]);
        if (!a || !b || a.greet > 0 || b.greet > 0) continue;
        const fence = startX + (i + 1) * lane;
        if (fence - a.x < lane * 0.34 && b.x - fence < lane * 0.34 && Math.random() < 0.22) {
          a.greet = b.greet = 2600;
          a.state = b.state = 'stand';
          a.left = 2600;
          b.left = 2600;
          a.dir = 1;
          b.dir = -1;
        }
      }
      tick((v) => v + 1);
    }, 110);
    return () => clearInterval(t);
  }, [busy, leadId, n, ids, startX]);

  return walkers.current;
}

// ---------------------------------------------------------------- stage

export function TaskbarStage() {
  const [s, setS] = useState<TaskbarPetState>(DEFAULT);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    const d = window.pomotaskDesktop;
    d?.onPetState?.((next) => setS({ ...DEFAULT, ...(next as unknown as TaskbarPetState) }));
    d?.petReady?.();
    // The window lies over a strip of taskbar: let clicks through unless the
    // cursor is actually on a pet, so the taskbar underneath keeps working.
    // The same test decides whether the pet is thinking out loud — the bubble
    // is an answer to a glance, not something to sit over the taskbar all day.
    let over = false;
    const move = (e: MouseEvent) => {
      // `.tb-think` is the bubble itself: once it is up, staying on it keeps
      // it up, so it does not vanish as the cursor travels towards it.
      const hit = !!(document.elementFromPoint(e.clientX, e.clientY) as Element | null)?.closest('.pet-art, .tb-think');
      if (hit !== over) {
        over = hit;
        setHover(hit);
        d?.petInteractive?.(hit);
      }
    };
    const leave = () => {
      if (over) {
        over = false;
        setHover(false);
        d?.petInteractive?.(false);
      }
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseleave', leave);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseleave', leave);
    };
  }, []);
  const pets = s.pets.length ? s.pets : DEFAULT.pets;
  const busy = s.phase !== 'idle' && s.running;
  const lead = pets.find((p) => p.lead) ?? pets[0];
  // Only while the cursor is on a pet: see the hit test above.
  const bubble = hover ? bubbleFor(s) : null;
  const walkers = useWander(pets, busy, lead?.id, 0.04);
  // The thought bubble rides above whichever pet the timer belongs to.
  const leadX = (lead && walkers.get(lead.id)?.x) ?? 0.5;
  const send = (cmd: 'toggle' | 'open' | 'menu') => window.pomotaskDesktop?.petAction?.(cmd);
  const phases = useMemo(() => Object.fromEntries(pets.map((p, i) => [p.id, i * 0.37])), [pets]);
  // The stage is only as tall as the taskbar, so the pets are sized from it.
  const [petSize, setPetSize] = useState(42);
  useEffect(() => {
    const fit = () => setPetSize(Math.max(26, Math.min(64, Math.round((s.bar ?? 46) * 0.94))));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [s.bar]);

  return (
    <div className={'tb-stage' + (s.atTop ? ' at-top' : '')} style={{ ['--bar' as string]: `${s.bar ?? 46}px` }} onDoubleClick={() => send('open')} onContextMenu={(e) => (e.preventDefault(), send('menu'))}>
      {!!s.bg && <div className="tb-floor" style={{ borderImageSource: `url(./pets/stage/stage-${s.bg}.webp)` }} />}
      {bubble && (
        <div
          className={'tb-think ' + bubble.tone}
          title={s.task || undefined}
          style={{ left: `clamp(62px, ${(leadX * 100).toFixed(1)}%, calc(100% - 62px))` }}
        >
          <span className="bub">
            {bubble.text}
            {s.task && <small>{s.task}</small>}
          </span>
          <i className="d1" />
          <i className="d2" />
        </div>
      )}
      {pets.map((p) => {
        const w = walkers.get(p.id);
        const x = w ? w.x : 0.5;
        const greeting = (w?.greet ?? 0) > 0;
        const mood: Mood = greeting ? 'talk' : w?.state === 'walk' ? 'walk' : moodFor(s, p);
        return (
          <div key={p.id} className="tb-slot" style={{ left: `${x * 100}%` }}>
            {greeting && <span className="tb-heart">♥</span>}
            <PetArt pet={p.id} stage={p.stage} skin={p.skin} mood={mood} size={petSize} animate flip={w?.dir === -1} phase={phases[p.id] ?? 0} onClick={() => send('toggle')} title={p.id} />
          </div>
        );
      })}
    </div>
  );
}

/** Mounted by main.tsx when the window is opened with #pet. */
export function mountTaskbarPet() {
  document.documentElement.classList.add('tb-root');
  createRoot(document.getElementById('root')!).render(<TaskbarStage />);
}

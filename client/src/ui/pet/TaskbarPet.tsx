/**
 * The companion window that stands on the Windows taskbar: the active pet plus
 * a bubble with the time left, always visible without hovering. It is a plain
 * renderer — all state arrives over IPC, so it touches neither the database nor
 * the network.
 */
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { PetId, Pose } from '@/core/pet/config';
import { PetArt } from './PetArt';
import './pet.css';

export interface TaskbarPetState {
  pet: PetId;
  stage: 0 | 1 | 2;
  skin: boolean;
  phase: 'idle' | 'work' | 'workDone' | 'shortBreak' | 'longBreak';
  running: boolean;
  display: string;
  task: string;
  hungry: boolean;
}

const DEFAULT: TaskbarPetState = { pet: 'tomi', stage: 0, skin: false, phase: 'idle', running: false, display: '', task: '', hungry: false };

export function poseFor(s: TaskbarPetState): Pose {
  if (s.phase === 'workDone') return 'happy';
  if (s.phase === 'shortBreak' || s.phase === 'longBreak') return s.running ? 'happy' : 'idle';
  if (s.phase === 'work') return s.running ? 'focus' : 'idle';
  if (s.hungry) return 'sad';
  return 'sleep';
}

export function bubbleFor(s: TaskbarPetState): { text: string; tone: 'work' | 'break' | 'idle' } | null {
  if (s.phase === 'idle') return null;
  if (s.phase === 'workDone') return { text: '✓', tone: 'break' };
  const tone = s.phase === 'work' ? 'work' : 'break';
  return { text: s.display || '', tone: s.running ? tone : 'idle' };
}

export function TaskbarPet() {
  const [s, setS] = useState<TaskbarPetState>(DEFAULT);
  useEffect(() => {
    const d = window.pomotaskDesktop;
    d?.onPetState?.((next) => setS({ ...DEFAULT, ...next }));
    d?.petReady?.();
  }, []);
  const bubble = bubbleFor(s);
  const send = (cmd: 'toggle' | 'open' | 'menu') => window.pomotaskDesktop?.petAction?.(cmd);
  return (
    <div className="tb-pet" onDoubleClick={() => send('open')} onContextMenu={(e) => (e.preventDefault(), send('menu'))} title={s.task || 'Pomotask'}>
      {bubble && (
        <div className={'tb-bubble ' + bubble.tone}>
          {bubble.text}
          {s.task && <small>{s.task}</small>}
        </div>
      )}
      <button className="tb-body" onClick={() => send('toggle')} aria-label="Pomotask">
        <PetArt pet={s.pet} stage={s.stage} skin={s.skin} pose={poseFor(s)} size={56} animate />
      </button>
    </div>
  );
}

/** Mounted by main.tsx when the window is opened with #pet. */
export function mountTaskbarPet() {
  document.documentElement.classList.add('tb-root');
  createRoot(document.getElementById('root')!).render(<TaskbarPet />);
}

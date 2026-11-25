/**
 * Touch support for phones (iOS Safari/WKWebView has no contextmenu event on
 * long-press and no HTML5 drag & drop):
 * - press & hold (450 ms) without moving → `onMenu(x, y)` (the context menu)
 * - press & hold, then move → drag; on release the task is dropped on the
 *   element under the finger carrying a `data-drop` attribute:
 *     data-drop="task:<id>"   reorder before that task (same list)
 *     data-drop="project:<id>" move to project
 *     data-drop="due:<YYYY-MM-DD>|due:none" set due date
 * Mouse and pen input are left to the regular handlers.
 */
import { useRef, type PointerEvent as RPointerEvent } from 'react';
import { reorder, updateTask } from '@/data/actions';
import { haptic } from '@/platform/bridge';

const HOLD_MS = 450;
const SLOP = 10;

/**
 * Move `id` to the position of `target`: dragging down lands after the target,
 * dragging up lands before it (the usual list-reorder feel).
 */
export function moveId(ids: string[], id: string, target: string): string[] {
  const out = [...ids];
  const from = out.indexOf(id);
  const to = out.indexOf(target);
  if (to < 0 || id === target) return out;
  if (from >= 0) out.splice(from, 1);
  out.splice(to, 0, id);
  return out;
}

export async function dropTaskOn(taskId: string, target: string) {
  const [kind, value] = target.split(':');
  if (kind === 'project') await updateTask(taskId, { projectId: value });
  else if (kind === 'due') await updateTask(taskId, { dueDate: value === 'none' ? null : value });
  else if (kind === 'task' && value !== taskId) {
    // Reorder using the visual order of the target's list.
    const el = document.querySelector(`[data-drop="task:${value}"]`);
    const list = el?.closest('[data-task-list]');
    if (!list) return;
    const ids = [...list.querySelectorAll<HTMLElement>('[data-drop^="task:"]')].map((x) => x.dataset.drop!.slice(5));
    await reorder('tasks', moveId(ids, taskId, value));
  }
}

let ghost: HTMLDivElement | null = null;
let highlighted: Element | null = null;
const blockScroll = (e: TouchEvent) => e.preventDefault();

function setHighlight(el: Element | null) {
  if (highlighted === el) return;
  highlighted?.classList.remove('touch-over');
  highlighted = el;
  highlighted?.classList.add('touch-over');
}

const SWIPE_TRIGGER = 90;

interface TouchState {
  timer?: ReturnType<typeof setTimeout>;
  x: number;
  y: number;
  armed: boolean;
  dragging: boolean;
  fired: boolean;
  swipeEl?: HTMLElement;
  dx?: number;
}

export function useTouchActions(opts: {
  taskId?: string;
  label?: string;
  onMenu: (x: number, y: number) => void;
  /** Quick horizontal swipe (phones): right = complete, left = delete. */
  onSwipeRight?: () => void;
  onSwipeLeft?: () => void;
}) {
  const st = useRef<TouchState | null>(null);

  const endSwipe = (s: TouchState) => {
    const el = s.swipeEl!;
    el.classList.remove('swiping');
    el.style.transform = '';
    const wrap = el.parentElement;
    setTimeout(() => wrap?.removeAttribute('data-dir'), 180);
  };

  const cleanup = () => {
    const s = st.current;
    if (s?.timer) clearTimeout(s.timer);
    document.removeEventListener('touchmove', blockScroll);
    ghost?.remove();
    ghost = null;
    setHighlight(null);
  };

  return {
    onPointerDown(e: RPointerEvent) {
      if (e.pointerType !== 'touch') return;
      const x = e.clientX;
      const y = e.clientY;
      st.current = { x, y, armed: false, dragging: false, fired: false };
      st.current.timer = setTimeout(() => {
        if (!st.current) return;
        st.current.armed = true;
        st.current.fired = true;
        void haptic();
        // From now on, moving the finger drags instead of scrolling.
        if (opts.taskId) document.addEventListener('touchmove', blockScroll, { passive: false });
        else {
          opts.onMenu(x, y);
          cleanup();
        }
      }, HOLD_MS);
    },
    onPointerMove(e: RPointerEvent) {
      const s = st.current;
      if (!s || e.pointerType !== 'touch') return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      const moved = Math.hypot(dx, dy) > SLOP;
      if (!s.armed) {
        const canSwipe = opts.onSwipeLeft || opts.onSwipeRight;
        if (!s.swipeEl && canSwipe && Math.abs(dx) > 12 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
          clearTimeout(s.timer);
          s.swipeEl = e.currentTarget as HTMLElement;
          s.swipeEl.classList.add('swiping');
        }
        if (s.swipeEl) {
          const allowed = (dx > 0 && opts.onSwipeRight) || (dx < 0 && opts.onSwipeLeft) ? dx : dx / 6;
          s.dx = dx;
          s.swipeEl.style.transform = `translateX(${allowed}px)`;
          s.swipeEl.parentElement?.setAttribute('data-dir', dx > 0 ? 'right' : 'left');
          return;
        }
        if (moved) {
          clearTimeout(s.timer);
          st.current = null; // it's a scroll
        }
        return;
      }
      if (!opts.taskId) return;
      if (!s.dragging && moved) {
        s.dragging = true;
        ghost = document.createElement('div');
        ghost.className = 'touch-ghost';
        ghost.textContent = opts.label ?? '';
        document.body.appendChild(ghost);
      }
      if (s.dragging && ghost) {
        ghost.style.transform = `translate(${e.clientX - 40}px, ${e.clientY - 22}px)`;
        const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop]') ?? null;
        setHighlight(under && under.getAttribute('data-drop') !== `task:${opts.taskId}` ? under : null);
      }
    },
    onPointerUp(e: RPointerEvent) {
      const s = st.current;
      if (!s || e.pointerType !== 'touch') return;
      if (s.swipeEl) {
        const dx = s.dx ?? 0;
        endSwipe(s);
        if (dx > SWIPE_TRIGGER && opts.onSwipeRight) {
          void haptic();
          opts.onSwipeRight();
        } else if (dx < -SWIPE_TRIGGER && opts.onSwipeLeft) {
          void haptic();
          opts.onSwipeLeft();
        }
        // Swallow the click that follows the swipe.
        st.current = { ...s, fired: true, timer: undefined };
        setTimeout(() => (st.current = null), 400);
        return;
      }
      const target = highlighted?.getAttribute('data-drop');
      if (s.armed && s.dragging && target && opts.taskId) void dropTaskOn(opts.taskId, target);
      else if (s.armed && !s.dragging) opts.onMenu(s.x, s.y);
      cleanup();
      // Keep `fired` so the click that follows the long press is swallowed.
      st.current = s.fired ? { ...s, timer: undefined } : null;
      setTimeout(() => (st.current = null), 400);
    },
    onPointerCancel() {
      if (st.current?.swipeEl) endSwipe(st.current);
      cleanup();
      st.current = null;
    },
    /** Swallow the click generated after a long press. */
    onClickCapture(e: React.MouseEvent) {
      if (st.current?.fired) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
  };
}

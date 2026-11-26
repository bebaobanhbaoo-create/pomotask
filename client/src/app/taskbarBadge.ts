/**
 * Windows taskbar: the remaining minutes drawn as an image so they are visible
 * on the taskbar button (overlay icon) and in the notification area (tray
 * icon) at all times, without hovering and without the mini window.
 */
import type { Phase } from '@/core/timer';

export interface Badge {
  /** Text drawn on the badge, e.g. "24", "1h", "✓". */
  text: string;
  color: string;
}

const COLORS = { work: '#f05b4b', break: '#3fb27f', paused: '#8a8a93' };

/** What to show for a timer state; null = idle (normal app icon, no overlay). */
export function badgeFor(phase: Phase, running: boolean, seconds: number, countdown: boolean): Badge | null {
  if (phase === 'idle') return null;
  if (phase === 'workDone') return { text: '✓', color: COLORS.work };
  // Countdown: round up so "1" is shown during the last minute and "25" right after starting.
  const min = countdown ? Math.ceil(seconds / 60) : Math.floor(seconds / 60);
  const text = min >= 100 ? `${Math.floor(min / 60)}h` : String(min);
  const color = !running ? COLORS.paused : phase === 'work' ? COLORS.work : COLORS.break;
  return { text, color };
}

/** PNG data URL of a square badge (size px) – a filled circle with bold white text. */
export function drawBadge(b: Badge, size: number): string {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = b.color;
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // Largest bold font that fits ~86% of the width.
  let px = Math.round(size * (b.text.length <= 1 ? 0.72 : 0.6));
  const font = (n: number) => `700 ${n}px "Segoe UI", system-ui, sans-serif`;
  g.font = font(px);
  while (px > 6 && g.measureText(b.text).width > size * 0.86) g.font = font(--px);
  g.fillText(b.text, size / 2, size / 2 + size * 0.04);
  return c.toDataURL('image/png');
}

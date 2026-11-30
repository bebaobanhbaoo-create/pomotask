import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X, Check } from 'lucide-react';
import { addDays, addMonths, dayKey, parseDay, startOfMonth, today as todayKey } from '@/core/dates';
import type { DayKey } from '@/core/types';
import { monthNames, t, weekdayShort } from '@/i18n';

export function Modal({ title, onClose, children, actions, wide, onBack }: { title: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode; wide?: boolean; onBack?: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="overlay dim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="modal-head">
          {onBack && (
            <button className="icon-btn back" onClick={onBack} aria-label="back">
              <ChevronLeft size={18} />
            </button>
          )}
          {title}
          <button className="icon-btn close" onClick={onClose} aria-label="close">
            <X size={18} />
          </button>
        </div>
        {children}
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>,
    document.body,
  );
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  buttons?: { label: string; value: string; danger?: boolean; primary?: boolean }[];
}
type ConfirmState = (ConfirmOptions & { resolve: (v: string | null) => void }) | null;
let setConfirm: (s: ConfirmState) => void = () => undefined;

/** Promise-based confirm dialog. Resolves with the chosen button value or null. */
export function confirm(o: ConfirmOptions): Promise<string | null> {
  return new Promise((resolve) => setConfirm({ ...o, resolve }));
}

export function ConfirmHost() {
  const [s, set] = useState<ConfirmState>(null);
  setConfirm = set;
  if (!s) return null;
  const done = (v: string | null) => {
    set(null);
    s.resolve(v);
  };
  const buttons = s.buttons ?? [{ label: t('ok'), value: 'ok', primary: true }];
  return (
    <Modal
      title={s.title}
      onClose={() => done(null)}
      actions={
        <>
          <button className="btn" onClick={() => done(null)}>
            {t('cancel')}
          </button>
          {buttons.map((b) => (
            <button key={b.value} className={'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '')} onClick={() => done(b.value)} autoFocus={b.primary}>
              {b.label}
            </button>
          ))}
        </>
      }
    >
      {s.message && <div className="modal-body" style={{ whiteSpace: 'pre-wrap', color: 'var(--text-2)' }}>{s.message}</div>}
    </Modal>
  );
}

/** Simple prompt dialog for names. */
type PromptState = { title: string; value: string; placeholder?: string; resolve: (v: string | null) => void } | null;
let setPromptState: (s: PromptState) => void = () => undefined;
export function prompt(title: string, value = '', placeholder?: string): Promise<string | null> {
  return new Promise((resolve) => setPromptState({ title, value, placeholder, resolve }));
}
export function PromptHost() {
  const [s, set] = useState<PromptState>(null);
  const [v, setV] = useState('');
  setPromptState = (x) => {
    set(x);
    setV(x?.value ?? '');
  };
  if (!s) return null;
  const done = (val: string | null) => {
    set(null);
    s.resolve(val);
  };
  return (
    <Modal
      title={s.title}
      onClose={() => done(null)}
      actions={
        <>
          <button className="btn" onClick={() => done(null)}>
            {t('cancel')}
          </button>
          <button className="btn primary" disabled={!v.trim()} onClick={() => done(v.trim())}>
            {t('save')}
          </button>
        </>
      }
    >
      <div className="modal-body">
        <input className="input" autoFocus value={v} placeholder={s.placeholder} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && v.trim() && done(v.trim())} />
      </div>
    </Modal>
  );
}

/** Popover positioned near an anchor rect (or a point), clamped into the viewport. */
const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;

export function Popover({ anchor, onClose, children, align = 'left' }: { anchor: DOMRect | { x: number; y: number }; onClose: () => void; children: ReactNode; align?: 'left' | 'right' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999 });
  const sheet = isPhone();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || sheet) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const isRect = 'width' in anchor;
    let left = isRect ? (align === 'right' ? anchor.right - w : anchor.left) : anchor.x;
    let top = isRect ? anchor.bottom + 4 : anchor.y;
    if (top + h > window.innerHeight - 8) top = Math.max(8, (isRect ? anchor.top - h - 4 : anchor.y - h));
    left = Math.min(Math.max(8, left), window.innerWidth - w - 8);
    setPos({ left, top });
  }, [anchor, align, sheet]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <>
      <div className={'overlay' + (sheet ? ' sheet-scrim' : '')} onMouseDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div className={'popover' + (sheet ? ' sheet' : '')} ref={ref} style={sheet ? undefined : pos} onMouseDown={(e) => e.stopPropagation()} role="dialog">
        {children}
      </div>
    </>,
    document.body,
  );
}

export function usePopover() {
  const [anchor, setAnchor] = useState<DOMRect | { x: number; y: number } | null>(null);
  return {
    anchor,
    open: (e: { currentTarget: Element }) => setAnchor(e.currentTarget.getBoundingClientRect()),
    openAt: (x: number, y: number) => setAnchor({ x, y }),
    close: () => setAnchor(null),
  };
}

export function MenuItem({ icon, label, onClick, danger, right, checked }: { icon?: ReactNode; label: ReactNode; onClick?: () => void; danger?: boolean; right?: ReactNode; checked?: boolean }) {
  return (
    <button className={'menu-item' + (danger ? ' danger' : '')} onClick={onClick}>
      {icon}
      <span className="grow">{label}</span>
      {checked && <Check size={15} color="var(--accent)" />}
      {right}
    </button>
  );
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      aria-label={label}
      className={'switch' + (on ? ' on' : '') + (disabled ? ' off-limits' : '')}
      onClick={() => !disabled && onChange(!on)}
    />
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o.value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Month calendar with optional quick picks. */
export function Calendar({ value, onPick, quick = true, onClear }: { value: DayKey | null; onPick: (d: DayKey) => void; quick?: boolean; onClear?: () => void }) {
  const today = todayKey();
  const [month, setMonth] = useState(startOfMonth(value ?? today));
  const first = parseDay(month);
  const lead = (first.getDay() + 6) % 7;
  const start = addDays(month, -lead);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const wds = weekdayShort();
  const wdOrder = [1, 2, 3, 4, 5, 6, 0];
  const nextMonday = addDays(today, ((8 - parseDay(today).getDay()) % 7) || 7);
  return (
    <div className="cal">
      {quick && (
        <div className="cal-quick">
          <button className={value === today ? 'on' : ''} onClick={() => onPick(today)}>
            ☀️<span>{t('today')}</span>
          </button>
          <button className={value === addDays(today, 1) ? 'on' : ''} onClick={() => onPick(addDays(today, 1))}>
            🌅<span>{t('tomorrow')}</span>
          </button>
          <button onClick={() => onPick(nextMonday)}>
            📅<span>{wds[1]}</span>
          </button>
          <button className={value === null ? 'on' : ''} onClick={onClear}>
            ∅<span>{t('no_date')}</span>
          </button>
        </div>
      )}
      <div className="cal-head">
        <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label="prev">
          <ChevronLeft size={16} />
        </button>
        <span>
          {monthNames()[first.getMonth()]} {first.getFullYear()}
        </span>
        <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label="next">
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="cal-grid">
        {wdOrder.map((d) => (
          <div className="wd" key={d}>
            {wds[d]}
          </div>
        ))}
        {days.map((d) => (
          <button key={d} className={[d.slice(0, 7) !== month.slice(0, 7) && 'other', d === today && 'today', d === value && 'sel'].filter(Boolean).join(' ')} onClick={() => onPick(d)}>
            {Number(d.slice(8))}
          </button>
        ))}
      </div>
    </div>
  );
}

export function formatDay(k: DayKey | null): string {
  if (!k) return t('none');
  const today = todayKey();
  if (k === today) return t('today');
  if (k === addDays(today, 1)) return t('tomorrow');
  if (k === addDays(today, -1)) return t('yesterday');
  const d = parseDay(k);
  const s = `${d.getDate()} ${monthNames()[d.getMonth()]}`;
  return d.getFullYear() === new Date().getFullYear() ? s : `${s} ${d.getFullYear()}`;
}

export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return `${formatDay(dayKey(d))} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function relativeTime(ms: number): string {
  const diff = Date.now() - ms;
  if (diff < 60_000) return t('just_now');
  if (diff < 3600_000) return t('minutes_ago', Math.floor(diff / 60_000));
  if (diff < 86400_000) return t('hours_ago', Math.floor(diff / 3600_000));
  return t('days_ago', Math.floor(diff / 86400_000));
}

export function Tomatoes({ done, est, max = 6 }: { done: number; est: number; max?: number }) {
  const total = Math.max(done, est);
  if (!total) return null;
  if (total > max)
    return (
      <span className="tomatoes">
        <i className="tomato" /> {done}/{est}
      </span>
    );
  return (
    <span className="tomatoes">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={'tomato' + (i < done ? '' : ' est')} />
      ))}
    </span>
  );
}

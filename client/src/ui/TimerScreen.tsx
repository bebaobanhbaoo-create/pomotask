import { useMemo, useState } from 'react';
import {
  Check, ChevronDown, Expand, Hourglass, Music, Pause, Play, Square, X, LayoutGrid, Image as ImageIcon, Plus, Eye, EyeOff,
  VolumeX, Clock, Timer, Music2, CloudRain, Droplets, Waves, Wind, Moon, Flame, Coffee, AudioLines, AudioWaveform, Activity, Maximize2, Minimize2, ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { isDesktop, setMiniMode } from '@/platform/bridge';
import { useIsMobile } from '@/app/ui';
import { StrictModeDialog } from './StrictMode';
import * as M from '@/core/timer';
import { dayKey, formatClock, formatDuration, today as todayKey } from '@/core/dates';
import { tasksForList } from '@/core/lists';
import { useData, useSettings, updateSettings } from '@/data/store';
import { finishStopwatch, pauseTimer, resumeTimer, selectTask as selectTimerTask, setTimerMode, skipBreak, startBreak, startFocus, stopTimer, useTimer, refreshIdle } from '@/timer/timerStore';
import { completeTaskFx } from '@/app/effects';
import { useUI } from '@/app/ui';
import { NOISES, playNoise, previewNoise } from '@/audio/sounds';
import { TIMER_BACKGROUNDS, WIDGETS } from '@/data/defaults';
import { t, type Key } from '@/i18n';
import { MenuItem, Popover, Tomatoes, confirm, usePopover } from './common';
import { projectName } from './dialogs';

export const BACKGROUNDS: Record<string, string> = {
  forest: 'radial-gradient(ellipse at 30% 20%, #2f6b4f 0%, #173a2c 45%, #0b1a14 100%)',
  ocean: 'linear-gradient(160deg, #0f4c75 0%, #1b6ca8 40%, #0a2342 100%)',
  mountain: 'linear-gradient(180deg, #3a4a6b 0%, #6b7fa3 45%, #2b3346 100%)',
  desert: 'linear-gradient(170deg, #c8794a 0%, #9c4f2e 50%, #3e1f14 100%)',
  city: 'linear-gradient(180deg, #1a1a2e 0%, #3b2d5c 55%, #e07a5f 120%)',
  starry: 'radial-gradient(circle at 70% 10%, #2a3c7a 0%, #10163a 45%, #05060f 100%)',
  lake: 'linear-gradient(180deg, #5c8d89 0%, #2f5d62 50%, #12302f 100%)',
  leaf: 'radial-gradient(circle at 20% 80%, #8bbf5a 0%, #3e7a36 45%, #16301a 100%)',
  beach: 'linear-gradient(180deg, #59b7d8 0%, #9ed9e8 45%, #e8cf9a 75%, #c49a5c 100%)',
  trees: 'linear-gradient(160deg, #4b5d3a 0%, #2c3a24 55%, #121a0f 100%)',
};

const NOISE_ICON: Record<string, LucideIcon> = {
  none: VolumeX, ticking: Clock, fastTicking: Timer, metronome: Music2, rain: CloudRain, stream: Droplets, ocean: Waves, wind: Wind, crickets: Moon, fire: Flame, cafe: Coffee, white: AudioLines, pink: AudioWaveform, brown: Activity,
};
export function NoiseIcon({ id, size = 15 }: { id: string; size?: number }) {
  const I = NOISE_ICON[id] ?? Music;
  return <I size={size} />;
}
const NOISE_NAMES: Record<'vi' | 'en', Record<string, string>> = {
  vi: { none: 'Tắt', ticking: 'Tích tắc', fastTicking: 'Đếm ngược', metronome: 'Máy đếm nhịp', rain: 'Mưa', stream: 'Suối', ocean: 'Biển', wind: 'Gió', crickets: 'Dế đêm', fire: 'Lửa trại', cafe: 'Quán cà phê', white: 'Nhiễu trắng', pink: 'Nhiễu hồng', brown: 'Nhiễu nâu' },
  en: { none: 'None', ticking: 'Tic-tac', fastTicking: 'Countdown', metronome: 'Metronome', rain: 'Rain', stream: 'Stream', ocean: 'Ocean Shore', wind: 'Wind', crickets: 'Crickets', fire: 'Bonfire', cafe: 'Cafe', white: 'White Noise', pink: 'Pink Noise', brown: 'Brown Noise' },
};
export const noiseName = (id: string) => NOISE_NAMES.vi[id] ?? id;

export function phaseLabel(s: M.TimerState): string {
  if (s.phase === 'workDone') return t('pomo_done_title');
  if (s.phase !== 'idle' && !s.running) return t('paused');
  if (s.phase === 'shortBreak') return t('short_break');
  if (s.phase === 'longBreak') return t('long_break');
  if (s.phase === 'work') return t('focusing');
  return '';
}

function Dial({ s, now }: { s: M.TimerState; now: number }) {
  const p = M.progress(s, now);
  const ticks = 60;
  const isBreak = s.phase === 'shortBreak' || s.phase === 'longBreak';
  const color = isBreak ? '#4cc38a' : 'var(--accent)';
  const thin = useIsMobile();
  const paused = s.phase !== 'idle' && s.phase !== 'workDone' && !s.running;
  if (thin) {
    // iPhone (original app): a thin white circle; progress drawn on top of it.
    const R = 92;
    const C = 2 * Math.PI * R;
    return (
      <div className={'dial thin' + (paused ? ' paused' : '')}>
        <svg viewBox="0 0 200 200" aria-hidden>
          <circle cx="100" cy="100" r={R} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="1.5" />
          {s.phase !== 'idle' && s.phase !== 'workDone' && (
            <circle cx="100" cy="100" r={R} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${p * C} ${C}`} transform="rotate(-90 100 100)" />
          )}
        </svg>
        <div className="time" role="timer" aria-live="off">{formatClock(M.display(s, now))}</div>
        <div className="phase">{phaseLabel(s)}</div>
      </div>
    );
  }
  return (
    <div className={'dial' + (paused ? ' paused' : '')}>
      <svg viewBox="0 0 200 200" aria-hidden>
        {Array.from({ length: ticks }, (_, i) => {
          const a = (i / ticks) * Math.PI * 2 - Math.PI / 2;
          const on = i / ticks < p;
          const r1 = 88;
          const r2 = i % 5 === 0 ? 76 : 80;
          return <line key={i} x1={100 + r1 * Math.cos(a)} y1={100 + r1 * Math.sin(a)} x2={100 + r2 * Math.cos(a)} y2={100 + r2 * Math.sin(a)} stroke={on ? color : 'rgba(255,255,255,0.35)'} strokeWidth={i % 5 === 0 ? 2.2 : 1.4} strokeLinecap="round" />;
        })}
        {s.phase !== 'idle' && (
          <circle cx={100 + 94 * Math.cos(p * Math.PI * 2 - Math.PI / 2)} cy={100 + 94 * Math.sin(p * Math.PI * 2 - Math.PI / 2)} r={3.5} fill={color} />
        )}
      </svg>
      <div className="time" role="timer" aria-live="off">{formatClock(M.display(s, now))}</div>
      <div className="phase">{phaseLabel(s)}</div>
    </div>
  );
}

export async function askStop() {
  const { s } = useTimer.getState();
  if (s.phase === 'work' && s.mode === 'countdown') {
    if (!(await confirm({ title: t('stop_title'), message: t('stop_prompt'), buttons: [{ label: t('stop'), value: 's', danger: true }] }))) return;
  }
  await stopTimer();
}

export function TimerControls({ big = true }: { big?: boolean }) {
  const s = useTimer((x) => x.s);
  const cls = big ? 'pill' : 'btn';
  if (s.phase === 'idle')
    return (
      <button className={cls + ' solid'} onClick={() => void startFocus()}>
        <Play size={13} fill="currentColor" style={{ verticalAlign: '-1px', marginRight: 6 }} />
        {t('start_focus')}
      </button>
    );
  if (s.phase === 'workDone')
    return (
      <>
        <button className={cls + ' solid'} onClick={() => void startBreak()}>{t('start_break')}</button>
        <button className={cls} onClick={() => void skipBreak()}>{t('skip_break')}</button>
      </>
    );
  if (s.phase === 'shortBreak' || s.phase === 'longBreak')
    return (
      <>
        {s.running ? <button className={cls} onClick={() => void pauseTimer()}>{t('pause')}</button> : <button className={cls + ' solid'} onClick={() => void resumeTimer()}>{t('continue')}</button>}
        <button className={cls} onClick={() => void skipBreak()}>{t('skip_break')}</button>
      </>
    );
  // work
  if (s.mode === 'stopwatch')
    return (
      <>
        {s.running ? <button className={cls} onClick={() => void pauseTimer()}>{t('pause')}</button> : <button className={cls + ' solid'} onClick={() => void resumeTimer()}>{t('continue')}</button>}
        <button className={cls + ' solid'} onClick={() => void finishStopwatch()}>{t('done')}</button>
      </>
    );
  if (s.running) return <button className={cls} onClick={() => void pauseTimer()}>{t('pause')}</button>;
  return (
    <>
      <button className={cls + ' solid'} onClick={() => void resumeTimer()}>{t('continue')}</button>
      <button className={cls} onClick={() => void askStop()}>{t('stop')}</button>
    </>
  );
}

export function TimerScreen() {
  const { s, now } = useTimer();
  const st = useSettings();
  const fullscreen = useUI((x) => x.fullscreen);
  const task = useData((x) => (s.taskId ? x.tasks[s.taskId] : undefined));
  const sub = useData((x) => (s.subtaskId ? x.subtasks[s.subtaskId] : undefined));
  const project = useData((x) => (task ? x.projects[task.projectId] : undefined));
  const taskPop = usePopover();
  const modePop = usePopover();
  const noisePop = usePopover();
  const bgPop = usePopover();
  const [widgetsOpen, setWidgetsOpen] = useState(true);
  const [strictOpen, setStrictOpen] = useState(false);
  const mobile = useIsMobile();
  const actual = useData((x) => (s.taskId ? Object.values(x.pomodoros).filter((p) => !p.deleted && p.taskId === s.taskId && p.kind === 'countdown').length : 0));

  if (fullscreen) return <FlipClock />;

  return (
    <div className="timer-screen" role="dialog" aria-label={t('timer_tab')}>
      <div className="bg" style={{ background: BACKGROUNDS[st.timerBackground] ?? BACKGROUNDS.forest }} />
      <div className="timer-center">
        <div className="timer-top">
          <button className="icon-btn" onClick={() => useUI.setState({ timerOpen: false })} aria-label="collapse">
            <ChevronDown size={22} />
          </button>
          <div style={{ display: 'flex' }}>
            <button className="icon-btn" onClick={bgPop.open} title={t('background')} aria-label={t('background')}><ImageIcon size={18} /></button>
            <button className="icon-btn" onClick={() => setWidgetsOpen(!widgetsOpen)} title={t('edit_widgets')} aria-label={t('edit_widgets')}><LayoutGrid size={18} /></button>
          </div>
        </div>
        <div className="timer-task" onClick={taskPop.open}>
          {task ? (
            <>
              <button
                className={'check' + (task.completed ? ' on' : '')}
                onClick={(e) => {
                  e.stopPropagation();
                  void completeTaskFx(task.id);
                }}
                aria-label={t('mark_complete')}
              >
                {task.completed && <Check size={12} />}
              </button>
              <div className="grow">
                <div>{sub ? `${task.name} › ${sub.name}` : task.name}</div>
                <div className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Tomatoes done={actual} est={task.estimatedPomodoros} />
                  {projectName(project)}
                </div>
              </div>
              {s.phase === 'idle' && (
                <button onClick={(e) => { e.stopPropagation(); void selectTimerTask(null); }} aria-label="clear task">
                  <X size={14} color="#999" />
                </button>
              )}
            </>
          ) : (
            <span className="grow muted">{t('select_task')}</span>
          )}
        </div>
        <Dial s={s} now={now} />
        <div className="timer-actions">
          <TimerControls />
        </div>
        {/* Same toolbar order as the original app: Strict mode · Timer mode · Fullscreen · White noise. */}
        <div className="timer-tools">
          <button onClick={() => setStrictOpen(true)} className={st.strictMode !== 'off' ? 'on' : ''}>
            <ShieldCheck size={20} />
            {t('strict_mode')}
          </button>
          <button onClick={modePop.open}>
            <Hourglass size={20} />
            {t('timer_mode')}
          </button>
          <button onClick={() => useUI.setState({ fullscreen: true })}>
            <Expand size={20} />
            {t('fullscreen')}
          </button>
          <button onClick={noisePop.open}>
            <Music size={20} />
            {t('white_noise')}
          </button>
          {isDesktop() && (
            <button
              onClick={() => {
                useUI.setState({ miniMode: true, timerOpen: false });
                setMiniMode(true);
              }}
            >
              <Minimize2 size={20} />
              {t('mini_window')}
            </button>
          )}
        </div>
        {strictOpen && <StrictModeDialog onClose={() => setStrictOpen(false)} />}
        <TodaySummary />
      </div>
      {widgetsOpen && <Widgets />}

      {taskPop.anchor && (
        <Popover anchor={taskPop.anchor} onClose={taskPop.close}>
          <TaskPicker onPick={(id) => { taskPop.close(); void selectTimerTask(id); }} />
        </Popover>
      )}
      {modePop.anchor && (
        <Popover anchor={modePop.anchor} onClose={modePop.close}>
          {s.phase !== 'idle' && <div className="small muted" style={{ padding: 8 }}>{t('mode_locked')}</div>}
          <MenuItem label={<div>{t('mode_countdown')}<div className="small muted">{t('mode_countdown_desc', formatClock(st.pomodoroLength * 60))}</div></div>} checked={s.mode === 'countdown'} onClick={() => { modePop.close(); void updateSettings({ timerMode: 'countdown' }).then(() => setTimerMode('countdown')); }} />
          <MenuItem label={<div>{t('mode_stopwatch')}<div className="small muted">{t('mode_stopwatch_desc')}</div></div>} checked={s.mode === 'stopwatch'} onClick={() => { modePop.close(); void updateSettings({ timerMode: 'stopwatch' }).then(() => setTimerMode('stopwatch')); }} />
        </Popover>
      )}
      {noisePop.anchor && (
        <Popover anchor={noisePop.anchor} onClose={noisePop.close}>
          <div style={{ width: 300 }}>
            {/* Phone: a radio list like the original app; desktop: a compact grid. */}
            <div className={mobile ? 'noise-list' : 'noise-grid'} role="radiogroup" aria-label={t('white_noise')}>
              {NOISES.map((n) => (
                <button
                  key={n}
                  role="radio"
                  aria-checked={st.whiteNoise === n}
                  className={st.whiteNoise === n ? 'on' : ''}
                  onClick={() => {
                    void updateSettings({ whiteNoise: n }).then(() => {
                      const cur = useTimer.getState().s;
                      if (cur.phase === 'work' && cur.running) playNoise(n, st.whiteNoiseVolume);
                      else previewNoise(n, st.whiteNoiseVolume, () => void refreshIdle());
                    });
                  }}
                >
                  <NoiseIcon id={n} /> <span className="grow">{noiseName(n)}</span>
                  {mobile && <span className="radio" />}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 4px 2px' }}>
              <span className="small">{t('volume')}</span>
              <input type="range" min={0} max={1} step={0.05} value={st.whiteNoiseVolume} onChange={(e) => void updateSettings({ whiteNoiseVolume: Number(e.target.value) }).then(refreshIdle)} />
            </div>
          </div>
        </Popover>
      )}
      {bgPop.anchor && (
        <Popover anchor={bgPop.anchor} onClose={bgPop.close} align="right">
          <div className="bg-swatches" style={{ width: 300 }}>
            {TIMER_BACKGROUNDS.map((b) => (
              <button key={b} className={st.timerBackground === b ? 'on' : ''} style={{ background: BACKGROUNDS[b] }} onClick={() => void updateSettings({ timerBackground: b })} aria-label={b} />
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

/** Today's focus at a glance (the widgets column is hidden on phones). */
function TodaySummary() {
  const pomosMap = useData((s) => s.pomodoros);
  const today = todayKey();
  const list = Object.values(pomosMap).filter((p) => !p.deleted && dayKey(p.end) === today);
  const secs = list.reduce((a, p) => a + p.duration, 0);
  const count = list.filter((p) => p.kind === 'countdown').length;
  return <div className="today-summary">{t('today_summary', formatDuration(secs), count)}</div>;
}

function TaskPicker({ onPick }: { onPick: (id: string | null) => void }) {
  const tasksMap = useData((s) => s.tasks);
  const projects = useData((s) => s.projects);
  const today = todayKey();
  const list = tasksForList({ kind: 'smart', id: 'all' }, Object.values(tasksMap), Object.values(projects), today).filter((x) => !x.completed);
  const todays = new Set(tasksForList({ kind: 'smart', id: 'today' }, list, Object.values(projects), today).map((x) => x.id));
  list.sort((a, b) => Number(todays.has(b.id)) - Number(todays.has(a.id)) || a.order - b.order);
  return (
    <div style={{ width: 300 }}>
      <MenuItem label={t('no_task_selected')} onClick={() => onPick(null)} />
      <div className="menu-sep" />
      {list.slice(0, 60).map((x) => (
        <MenuItem key={x.id} icon={<span className="proj-dot" style={{ background: projects[x.projectId]?.color }} />} label={x.name} right={todays.has(x.id) ? <span className="small muted">{t('today')}</span> : undefined} onClick={() => onPick(x.id)} />
      ))}
    </div>
  );
}

const WIDGET_TITLES: Record<string, Key> = { focusToday: 'focus_today', todayTasks: 'today_tasks', todayRecords: 'today_records' };

function Widgets() {
  const st = useSettings();
  const pomosMap = useData((s) => s.pomodoros);
  const tasksMap = useData((s) => s.tasks);
  const projects = useData((s) => s.projects);
  const today = todayKey();
  const addPop = usePopover();
  const todayPomos = useMemo(() => Object.values(pomosMap).filter((p) => !p.deleted && dayKey(p.end) === today).sort((a, b) => a.start - b.start), [pomosMap, today]);
  const total = todayPomos.reduce((a, p) => a + p.duration, 0);
  const todayTasks = tasksForList({ kind: 'smart', id: 'today' }, Object.values(tasksMap), Object.values(projects), today).filter((x) => !x.completed);
  const hidden = WIDGETS.filter((w) => !st.widgets.includes(w));
  const hide = (w: string) => void updateSettings({ widgets: st.widgets.filter((x) => x !== w) });

  const firstHour = Math.min(new Date().getHours(), ...todayPomos.map((p) => new Date(p.start).getHours()));
  const hours = Array.from({ length: Math.max(3, new Date().getHours() - firstHour + 2) }, (_, i) => firstHour + i).filter((h) => h < 24);
  const HOUR_PX = 34;

  const body = (w: string) => {
    if (w === 'focusToday') return <div className="big">{formatDuration(total)}</div>;
    if (w === 'todayTasks')
      return todayTasks.length ? (
        <>
          {todayTasks.slice(0, 8).map((x) => (
            <div key={x.id} className="wtask" onClick={() => void selectTimerTask(x.id)}>
              <button className="check" onClick={(e) => { e.stopPropagation(); void completeTaskFx(x.id); }} aria-label={t('mark_complete')} />
              <span>{x.name}</span>
              <Play size={13} onClick={(e) => { e.stopPropagation(); void startFocus(x.id); }} />
            </div>
          ))}
        </>
      ) : (
        <div className="small" style={{ opacity: 0.6 }}>{t('no_task')}</div>
      );
    return (
      <div className="records" style={{ height: hours.length * HOUR_PX }}>
        {hours.map((h) => (
          <div className="hour" key={h}>{String(h).padStart(2, '0')}:00</div>
        ))}
        {todayPomos.map((p) => {
          const s = new Date(p.start);
          const top = (s.getHours() - firstHour + s.getMinutes() / 60) * HOUR_PX;
          const h = Math.max(3, (p.end - p.start) / 3600000 * HOUR_PX);
          const tn = p.taskId ? tasksMap[p.taskId]?.name : '';
          return <div key={p.id} className="seg" style={{ top, height: h }} title={tn}>{h > 14 ? tn || formatDuration(p.duration) : ''}</div>;
        })}
      </div>
    );
  };

  return (
    <div className="widgets">
      {st.widgets.filter((w) => WIDGETS.includes(w as (typeof WIDGETS)[number])).map((w) => (
        <div className="widget" key={w}>
          <h4>
            <span style={{ flex: 1 }}>{t(WIDGET_TITLES[w])}</span>
            <button onClick={() => hide(w)} aria-label="hide" style={{ opacity: 0.6 }}><EyeOff size={13} /></button>
          </h4>
          {body(w)}
        </div>
      ))}
      {hidden.length > 0 && (
        <button className="widget" style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'center', color: '#fff' }} onClick={addPop.open}>
          <Plus size={16} /> {t('edit_widgets')}
        </button>
      )}
      {addPop.anchor && (
        <Popover anchor={addPop.anchor} onClose={addPop.close}>
          {hidden.map((w) => (
            <MenuItem key={w} icon={<Eye size={15} />} label={t(WIDGET_TITLES[w])} onClick={() => { addPop.close(); void updateSettings({ widgets: [...st.widgets, w] }); }} />
          ))}
        </Popover>
      )}
    </div>
  );
}

function FlipClock() {
  const { s, now } = useTimer();
  const txt = formatClock(M.display(s, now));
  const [mm, ss] = txt.split(':').slice(-2);
  return (
    <div className="fullscreen-clock" onDoubleClick={() => useUI.setState({ fullscreen: false })}>
      <div className="flip">
        <div className="card">{mm}</div>
        <div className="card">{ss}</div>
      </div>
      <div style={{ display: 'flex', gap: 16 }}>
        <TimerControls />
        <button className="pill" onClick={() => useUI.setState({ fullscreen: false })} aria-label={t('exit_fullscreen')}>
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

/** iPhone (original app): round red timer button floating at the bottom. */
export function TimerFab() {
  const { s, now } = useTimer();
  const active = s.phase !== 'idle';
  const isBreak = s.phase === 'shortBreak' || s.phase === 'longBreak';
  const secs = M.display(s, now);
  const p = M.progress(s, now);
  const R = 30;
  const C = 2 * Math.PI * R;
  return (
    <button className={'timer-fab' + (isBreak ? ' break' : '') + (active && !s.running ? ' paused' : '')} onClick={() => useUI.setState({ timerOpen: true })} aria-label={t('timer_tab')}>
      {active && (
        <svg viewBox="0 0 64 64" aria-hidden>
          <circle cx="32" cy="32" r={R} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="2.5" />
          <circle cx="32" cy="32" r={R} fill="none" stroke="#fff" strokeWidth="2.5" strokeDasharray={`${p * C} ${C}`} strokeLinecap="round" transform="rotate(-90 32 32)" />
        </svg>
      )}
      <span className={active ? 'small-time' : ''}>{active ? formatClock(secs) : Math.round(s.length / 60)}</span>
    </button>
  );
}

/** Windows compact always-on-top window (toggle from the timer screen or tray). */
export function MiniWindow() {
  const { s, now } = useTimer();
  const task = useData((x) => (s.taskId ? x.tasks[s.taskId] : undefined));
  const st = useSettings();
  const active = s.phase !== 'idle';
  const exit = () => {
    useUI.setState({ miniMode: false });
    setMiniMode(false);
  };
  return (
    <div className="mini-window" style={{ background: BACKGROUNDS[st.timerBackground] ?? BACKGROUNDS.forest }}>
      <div className="mw-drag">
        <div className="mw-time">{formatClock(M.display(s, now))}</div>
        <div className="mw-task">{task?.name ?? (phaseLabel(s) || t('no_task_selected'))}</div>
      </div>
      <div className="mw-ctl">
        {s.phase === 'idle' || s.phase === 'workDone' ? (
          <button onClick={() => void (s.phase === 'workDone' ? startBreak() : startFocus())} aria-label={t('start_focus')}><Play size={14} fill="#fff" /></button>
        ) : (
          <button onClick={() => void (s.running ? pauseTimer() : resumeTimer())} aria-label={s.running ? t('pause') : t('continue')}>
            {s.running ? <Pause size={14} fill="#fff" /> : <Play size={14} fill="#fff" />}
          </button>
        )}
        {active && (
          <button onClick={() => void (s.phase === 'work' ? (s.mode === 'stopwatch' ? finishStopwatch() : askStop()) : skipBreak())} aria-label={t('stop')}>
            <Square size={12} fill="#fff" />
          </button>
        )}
        <button onClick={exit} aria-label={t('exit_mini')} title={t('exit_mini')}><Maximize2 size={14} /></button>
      </div>
      {active && <div className="mw-progress" style={{ width: `${M.progress(s, now) * 100}%` }} />}
    </div>
  );
}

export function MiniTimer() {
  const { s, now } = useTimer();
  const st = useSettings();
  const task = useData((x) => (s.taskId ? x.tasks[s.taskId] : undefined));
  const active = s.phase !== 'idle';
  const secs = M.display(s, now);
  const label = active ? formatClock(secs) : String(Math.round(s.length / 60));
  return (
    <div className="mini-timer" onClick={() => useUI.setState({ timerOpen: true })} role="button" aria-label={t('timer_tab')}>
      <div className="bg" style={{ background: BACKGROUNDS[st.timerBackground] }} />
      {active && <div className={'progress' + (s.phase === 'shortBreak' || s.phase === 'longBreak' ? ' break' : '')} style={{ width: `${M.progress(s, now) * 100}%` }} />}
      <div className={'ring' + (active ? ' wide' : '')}>{label}</div>
      {(task || active) && <span className="tname">{task?.name ?? phaseLabel(s)}</span>}
      {s.phase === 'idle' || s.phase === 'workDone' ? (
        <button className="ctl" onClick={(e) => { e.stopPropagation(); void (s.phase === 'workDone' ? startBreak() : startFocus()); }} aria-label={t('start_focus')}>
          <Play size={11} fill="#fff" />
        </button>
      ) : (
        <>
          <button className="ctl" onClick={(e) => { e.stopPropagation(); void (s.running ? pauseTimer() : resumeTimer()); }} aria-label={s.running ? t('pause') : t('continue')}>
            {s.running ? <Pause size={11} fill="#fff" /> : <Play size={11} fill="#fff" />}
          </button>
          <button className="ctl" onClick={(e) => { e.stopPropagation(); void (s.phase === 'work' ? (s.mode === 'stopwatch' ? finishStopwatch() : askStop()) : skipBreak()); }} aria-label={t('stop')}>
            {s.mode === 'stopwatch' && s.phase === 'work' ? <Check size={11} /> : <Square size={9} fill="#fff" />}
          </button>
        </>
      )}
    </div>
  );
}

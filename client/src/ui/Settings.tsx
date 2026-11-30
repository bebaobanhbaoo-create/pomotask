import { useEffect, useState, type ReactNode } from 'react';
import { Check, Crown, Info, Palette, SlidersHorizontal, Timer, User, List, Play, FileJson, Trash2, Upload } from 'lucide-react';
import { DataSettings } from './DataExchange';
import { TrashPanel } from './Trash';
import { useUploads } from './uploads';
import { mediaId, mediaRef } from '@/data/media';
import { useData, useSettings, updateSettings } from '@/data/store';
import { updateProject } from '@/data/actions';
import { closeModal, toast, useUI, type SettingsTab } from '@/app/ui';
import { disablePush, enablePush, usePush } from '@/platform/webpush';
import { useAuth } from '@/data/api';
import { errText } from './Account';
import { ALARM_IDS, playSound } from '@/audio/sounds';
import { refreshIdle } from '@/timer/timerStore';
import { ALL_SMART_LISTS } from '@/core/lists';
import type { SmartListId } from '@/core/types';
import { THEMES, TIMER_BACKGROUNDS } from '@/data/defaults';
import { DIFFICULTY_LABEL, type Difficulty } from '@/core/pet/config';
import { t, type Key } from '@/i18n';
import { Modal, Segmented, Switch } from './common';
import { AccountPanel } from './Account';
import { Connectors } from './Connectors';
import { SMART_META } from './Sidebar';
import { BACKGROUNDS } from './TimerScreen';
import { projectName } from './dialogs';
import { isDesktop, quickAddShortcut } from '@/platform/bridge';

const TABS: { id: SettingsTab; icon: ReactNode; label: Key }[] = [
  { id: 'account', icon: <User size={16} />, label: 'account' },
  { id: 'premium', icon: <Crown size={16} color="#f4b400" />, label: 'premium' },
  { id: 'general', icon: <SlidersHorizontal size={16} />, label: 'general' },
  { id: 'timer', icon: <Timer size={16} />, label: 'pomo_timer' },
  { id: 'projects', icon: <List size={16} />, label: 'projects_settings' },
  { id: 'appearance', icon: <Palette size={16} />, label: 'appearance' },
  { id: 'data', icon: <FileJson size={16} />, label: 'data_tab' },
  { id: 'trash', icon: <Trash2 size={16} />, label: 'trash' },
  { id: 'about', icon: <Info size={16} />, label: 'about' },
];

export const APP_VERSION = '0.5.0';

export function SettingsModal() {
  const tab = useUI((s) => s.settingsTab);
  return (
    <Modal title={t('settings')} onClose={closeModal} wide>
      <div className="settings">
        <div className="settings-nav">
          {TABS.map((x) => (
            <div key={x.id} className={'nav-item' + (tab === x.id ? ' active' : '')} onClick={() => useUI.setState({ settingsTab: x.id })}>
              {x.icon}
              <span className="label">{t(x.label)}</span>
            </div>
          ))}
        </div>
        <div className="settings-body">
          {tab === 'account' && (
            <>
              <AccountPanel />
              <div className="set-title">{t('connector_title')}</div>
              <Connectors />
            </>
          )}
          {tab === 'premium' && <Premium />}
          {tab === 'general' && <General />}
          {tab === 'timer' && <TimerSettings />}
          {tab === 'projects' && <ProjectsSettings />}
          {tab === 'appearance' && <Appearance />}
          {tab === 'data' && <DataSettings />}
          {tab === 'trash' && <TrashPanel />}
          {tab === 'about' && <About />}
        </div>
      </div>
    </Modal>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="set-row">
      <span className="k">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </div>
  );
}

function Premium() {
  const items: Key[] = ['pur_sync', 'pur_history', 'pur_cloud', 'pur_pomo_add', 'pur_report', 'pur_repeat', 'pur_project', 'pur_reminder', 'pur_tag', 'pur_sound', 'pur_folder', 'pur_theme', 'pur_task_pomo', 'pur_pomodoro'];
  return (
    <div>
      <div className="set-title">{t('premium_title')}</div>
      <div className="premium-grid" style={{ margin: '14px 0 22px' }}>
        {items.map((k) => (
          <div key={k}>
            <Check size={16} color="var(--accent)" /> {t(k)}
          </div>
        ))}
      </div>
      <div className="card" style={{ textAlign: 'center', color: 'var(--text-2)' }}>
        <Crown size={22} color="#f4b400" />
        <div style={{ marginTop: 6 }}>{t('premium_all_included')}</div>
      </div>
    </div>
  );
}

function General() {
  const st = useSettings();
  return (
    <div>
      <PushRow />
      <Row label={t('play_complete_sound')}>
        <Switch on={st.playCompleteSound} onChange={(v) => void updateSettings({ playCompleteSound: v })} label={t('play_complete_sound')} />
      </Row>
      <Row label={t('new_task_on_top')}>
        <Switch on={st.newTaskOnTop} onChange={(v) => void updateSettings({ newTaskOnTop: v })} label={t('new_task_on_top')} />
      </Row>
      <Row label={t('show_completed_in_today')}>
        <Switch on={st.showCompletedInToday} onChange={(v) => void updateSettings({ showCompletedInToday: v })} label={t('show_completed_in_today')} />
      </Row>
      <Row label={t('default_due')}>
        <select className="select" value={st.defaultDue} onChange={(e) => void updateSettings({ defaultDue: e.target.value as 'none' | 'today' | 'tomorrow' })}>
          <option value="none">{t('none')}</option>
          <option value="today">{t('today')}</option>
          <option value="tomorrow">{t('tomorrow')}</option>
        </select>
      </Row>
      <div className="set-title">{t('feature_toggles')}</div>
      <Row label={t('ranking')}>
        <Switch on={st.featureRanking} onChange={(v) => void updateSettings({ featureRanking: v })} label={t('ranking')} />
      </Row>
      <Row label={t('pet')}>
        <Switch on={st.featurePet} onChange={(v) => void updateSettings({ featurePet: v })} label={t('pet')} />
      </Row>
      {st.featurePet && (
        <Row label={t('pet_difficulty')} hint={t('pet_difficulty_hint')}>
          <select className="select" value={st.petDifficulty} onChange={(e) => void updateSettings({ petDifficulty: e.target.value as Difficulty })}>
            {(['harsh', 'normal', 'easy'] as Difficulty[]).map((d) => (
              <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>
            ))}
          </select>
        </Row>
      )}
      <Row label={t('group')}>
        <Switch on={st.featureGroup} onChange={(v) => void updateSettings({ featureGroup: v })} label={t('group')} />
      </Row>
      {isDesktop() && (
        <>
          <div className="set-title">{t('desktop_options')}</div>
          <Row label={t('launch_at_login')} hint={t('launch_at_login_hint')}>
            <Switch on={st.launchAtLogin} onChange={(v) => void updateSettings({ launchAtLogin: v })} label={t('launch_at_login')} />
          </Row>
          <p className="small muted">{t('close_to_tray')}</p>
          <QuickAddHint />
          {st.featurePet && (
            <Row label={t('taskbar_pet')} hint={t('taskbar_pet_hint')}>
              <Switch on={st.taskbarPet} onChange={(v) => void updateSettings({ taskbarPet: v })} label={t('taskbar_pet')} />
            </Row>
          )}
          {st.featurePet && st.taskbarPet && <StageSettings />}
        </>
      )}
      {!window.matchMedia('(hover: none)').matches && (
        <>
          <div className="set-title">{t('shortcuts')}</div>
          <p className="small muted">{t('shortcuts_list')}</p>
        </>
      )}
    </div>
  );
}

/** Where the pets stand on the taskbar, and what they stand on. */
function StageSettings() {
  const st = useSettings();
  const num = (v: string, fallback: number) => Math.max(60, Math.min(1200, Number(v) || fallback));
  return (
    <>
      <Row label={t('stage_bg')} hint={t('stage_bg_hint')}>
        <div className="stage-picks">
          {[1, 2, 3, 4].map((n) => (
            <button key={n} className={'pick' + (st.taskbarStageBg === n ? ' on' : '')} onClick={() => void updateSettings({ taskbarStageBg: n })} aria-label={`${n}`}>
              <img src={`./pets/stage/stage-${n}.webp`} alt="" />
            </button>
          ))}
          <button className={'pick none' + (st.taskbarStageBg === 0 ? ' on' : '')} onClick={() => void updateSettings({ taskbarStageBg: 0 })}>
            {t('stage_bg_none')}
          </button>
        </div>
      </Row>
      <Row label={t('stage_size')} hint={t('stage_size_hint')}>
        <div className="stage-nums">
          <label>
            {t('stage_width')}
            <input className="input" type="number" value={st.taskbarStageWidth} min={60} max={1200} step={10} onChange={(e) => void updateSettings({ taskbarStageWidth: num(e.target.value, 224) })} />
          </label>
          <label>
            {t('stage_right')}
            <input className="input" type="number" value={st.taskbarStageRight} min={60} max={1200} step={10} onChange={(e) => void updateSettings({ taskbarStageRight: num(e.target.value, 338) })} />
          </label>
        </div>
      </Row>
    </>
  );
}

function QuickAddHint() {
  const [sc, setSc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void quickAddShortcut().then(setSc);
  }, []);
  if (sc === undefined) return null;
  return <p className="small muted">{sc ? t('quick_add_hint', sc) : t('quick_add_none')}</p>;
}

function PushRow() {
  const push = usePush();
  const auth = useAuth((s) => s.auth);
  if (push.support === 'unsupported') return null;
  // On iOS Safari the app has to be on the Home Screen first, and a push needs
  // an account to send it to: in both cases the switch is shown but inert, so
  // say so rather than letting it be tapped to no effect.
  const ready = push.support === 'ok' && !!auth;
  const hint = push.support === 'needs-install' ? t('push_needs_install') : !auth ? t('push_need_signin') : t('push_hint');
  return (
    <Row label={t('push_title')} hint={hint}>
      <Switch
        on={push.enabled}
        label={t('push_title')}
        disabled={!ready}
        onChange={async (v) => {
          if (!ready) return;
          if (!v) return void disablePush();
          try {
            if (!(await enablePush())) toast(t('push_denied'));
          } catch (e) {
            toast(errText(e));
          }
        }}
      />
    </Row>
  );
}

const LENGTHS = [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 75, 90, 120];
const BREAKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 25, 30, 45, 60];

function TimerSettings() {
  const st = useSettings();
  const set = (c: Parameters<typeof updateSettings>[0]) => void updateSettings(c).then(refreshIdle);
  const minSel = (value: number, opts: number[], onChange: (v: number) => void) => (
    <select className="select" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {[...new Set([...opts, value])].sort((a, b) => a - b).map((m) => (
        <option key={m} value={m}>{t('n_minutes', m)}</option>
      ))}
    </select>
  );
  return (
    <div>
      <Row label={t('pomo_length')}>{minSel(st.pomodoroLength, LENGTHS, (v) => set({ pomodoroLength: v }))}</Row>
      <Row label={t('short_break_length')}>{minSel(st.shortBreakLength, BREAKS, (v) => set({ shortBreakLength: v }))}</Row>
      <Row label={t('long_break_length')}>{minSel(st.longBreakLength, BREAKS, (v) => set({ longBreakLength: v }))}</Row>
      <Row label={t('long_break_after')}>
        <select className="select" value={st.longBreakAfter} onChange={(e) => set({ longBreakAfter: Number(e.target.value) })}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>{t('n_pomodoros', n)}</option>
          ))}
        </select>
      </Row>
      <div style={{ height: 14 }} />
      <Row label={t('auto_start_pomo')}><Switch on={st.autoStartPomodoro} onChange={(v) => set({ autoStartPomodoro: v })} label={t('auto_start_pomo')} /></Row>
      <Row label={t('auto_start_break')}><Switch on={st.autoStartBreak} onChange={(v) => set({ autoStartBreak: v })} label={t('auto_start_break')} /></Row>
      <Row label={t('disable_break')}><Switch on={st.disableBreak} onChange={(v) => set({ disableBreak: v })} label={t('disable_break')} /></Row>

      <AlarmSettings />
    </div>
  );
}

const ALARM_NAMES: Record<string, [string, string]> = {
  none: ['Tắt', 'None'], timer: ['Hẹn giờ', 'Timer'], beeps: ['Bíp', 'Beeps'], bell: ['Chuông', 'Bell'], chime: ['Chuông gió', 'Chime'], marimba: ['Marimba', 'Marimba'],
  digital: ['Kỹ thuật số', 'Digital'], fanfare: ['Kèn chiến thắng', 'Fanfare'], piano: ['Dương cầm', 'Piano'], harp: ['Đàn hạc', 'Harp'], victory: ['Khải hoàn', 'Triumph'],
  whistle: ['Còi', 'Whistle'], cuckoo: ['Cúc cu', 'Cuckoo'], bicycle: ['Chuông xe đạp', 'Bicycle Bell'], school: ['Chuông trường', 'School Bell'], windup: ['Lên dây cót', 'Wind Up'], ringtone: ['Nhạc chuông', 'Ring Tone'],
};
export const alarmName = (id: string) => ALARM_NAMES[id]?.[0] ?? id;

function ProjectsSettings() {
  const st = useSettings();
  const projects = Object.values(useData((s) => s.projects)).filter((p) => !p.deleted && p.hidden);
  const toggle = (id: SmartListId, on: boolean) => void updateSettings({ visibleSmartLists: on ? [...st.visibleSmartLists, id] : st.visibleSmartLists.filter((x) => x !== id) });
  return (
    <div>
      <div className="set-title">{t('smart_lists')}</div>
      {ALL_SMART_LISTS.map((id) => (
        <Row key={id} label={t(SMART_META[id].label)}>
          <Switch on={st.visibleSmartLists.includes(id)} onChange={(v) => toggle(id, v)} label={t(SMART_META[id].label)} />
        </Row>
      ))}
      <div className="set-title">{t('completed_projects')}</div>
      {!projects.length && <p className="small muted">—</p>}
      {projects.map((p) => (
        <Row key={p.id} label={projectName(p)}>
          <button className="btn" onClick={() => void updateProject(p.id, { hidden: false })}>{t('restore')}</button>
        </Row>
      ))}
    </div>
  );
}

function Appearance() {
  const st = useSettings();
  return (
    <div>
      <Row label={t('dark_mode')}>
        <Segmented value={st.darkMode} options={[{ value: 'light', label: t('mode_light') }, { value: 'dark', label: t('mode_dark') }, { value: 'auto', label: t('mode_auto') }]} onChange={(v) => void updateSettings({ darkMode: v })} />
      </Row>
      <div className="set-title">{t('theme')}</div>
      <div className="theme-swatches">
        {THEMES.map((th) => (
          <button key={th.id} style={{ background: th.color }} onClick={() => void updateSettings({ theme: th.id })} aria-label={th.id}>
            {st.theme === th.id && <Check size={20} />}
          </button>
        ))}
      </div>
      <div className="set-title">{t('timer_background')}</div>
      <div className="bg-swatches">
        {TIMER_BACKGROUNDS.map((b) => (
          <button key={b} className={st.timerBackground === b ? 'on' : ''} style={{ background: BACKGROUNDS[b] }} onClick={() => void updateSettings({ timerBackground: b })} aria-label={b} />
        ))}
      </div>
    </div>
  );
}

function About() {
  return (
    <div>
      <div style={{ textAlign: 'center', padding: '20px 0' }}>
        <img src="./icon.svg" alt="" width={64} height={64} />
        <h2 style={{ margin: '8px 0 4px' }}>{t('app_name')}</h2>
        <p className="muted small">{t('about_desc')}</p>
      </div>
      <Row label={t('version')}><span className="muted">{APP_VERSION}</span></Row>
    </div>
  );
}

/**
 * Alarms: the built-in ones, plus any sound file the user has added on this
 * device. Uploads stay here rather than syncing — see data/media.ts — so a
 * sound chosen on the desktop falls back to a built-in on the phone.
 */
function AlarmSettings() {
  const st = useSettings();
  const { items, error, upload, drop } = useUploads('sound');
  const label = (id: string) => (mediaId(id) ? items.find((m) => m.id === mediaId(id))?.name ?? t('sound_missing') : alarmName(id));
  return (
    <>
      <div className="set-title">{t('alarm_sound')}</div>
      <Row label={t('volume')}>
        <input type="range" min={0} max={1} step={0.05} value={st.alarmVolume} onChange={(e) => void updateSettings({ alarmVolume: Number(e.target.value) })} onMouseUp={() => playSound(st.workAlarm, st.alarmVolume)} />
      </Row>
      {(['workAlarm', 'breakAlarm'] as const).map((k) => (
        <Row key={k} label={t(k === 'workAlarm' ? 'focus_alarm' : 'break_alarm')}>
          <button className="icon-btn" onClick={() => playSound(st[k], st.alarmVolume)} aria-label={t('preview')}><Play size={14} /></button>
          <select className="select" value={st[k]} onChange={(e) => { void updateSettings({ [k]: e.target.value }); playSound(e.target.value, st.alarmVolume); }}>
            {ALARM_IDS.map((a) => (
              <option key={a} value={a}>{alarmName(a)}</option>
            ))}
            {items.length > 0 && (
              <optgroup label={t('sound_yours')}>
                {items.map((m) => (
                  <option key={m.id} value={mediaRef(m.id)}>{m.name}</option>
                ))}
              </optgroup>
            )}
            {mediaId(st[k]) && !items.some((m) => mediaRef(m.id) === st[k]) && <option value={st[k]}>{label(st[k])}</option>}
          </select>
        </Row>
      ))}
      <Row label={t('sound_upload')} hint={t('sound_upload_hint')}>
        <label className="btn file-btn">
          <Upload size={15} /> {t('sound_choose')}
          <input type="file" accept="audio/*" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </Row>
      {error && <p className="small danger-text">{t(error === 'size' ? 'upload_too_big' : 'upload_wrong_type')}</p>}
      {items.length > 0 && (
        <div className="upload-list">
          {items.map((m) => (
            <div className="upload-row" key={m.id}>
              <button className="icon-btn" onClick={() => playSound(mediaRef(m.id), st.alarmVolume)} aria-label={t('preview')}><Play size={14} /></button>
              <span className="nm">{m.name}<small className="muted">{Math.round(m.size / 1024)} KB</small></span>
              <button className="icon-btn" onClick={() => void drop(m.id)} aria-label={t('delete')} title={t('delete')}><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

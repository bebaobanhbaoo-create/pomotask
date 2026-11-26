import { useEffect, useState } from 'react';
import { BarChart3, Bell, Crown, MoreHorizontal, Settings as SettingsIcon, PawPrint, Trophy, User, Users, CloudOff, RefreshCw } from 'lucide-react';
import { useData, useSettings } from '@/data/store';
import { useAuth } from '@/data/api';
import { useSync } from '@/data/sync';
import { THEMES } from '@/data/defaults';
import { goHome, openModal, useEdgeSwipeBack, useIsMobile, useMedia, useUI } from '@/app/ui';
import { markNotificationsRead, useNotifications } from '@/app/notifications';
import { t, useT } from '@/i18n';
import { Sidebar } from '@/ui/Sidebar';
import { MainList } from '@/ui/MainList';
import { CalendarView } from '@/ui/CalendarView';
import { useShortcuts } from '@/app/shortcuts';
import { TaskDetail } from '@/ui/TaskDetail';
import { MiniTimer, MiniWindow, TimerFab, TimerScreen } from '@/ui/TimerScreen';
import { SettingsModal } from '@/ui/Settings';
import { LoginModal } from '@/ui/Account';
import { ReportScreen } from '@/ui/Report';
import { GroupScreen, RankingModal } from '@/ui/Social';
import { PetModal } from '@/ui/pet/PetScreen';
import { CommandPalette } from '@/ui/CommandPalette';
import { ConfirmHost, MenuItem, Popover, PromptHost, relativeTime, usePopover } from '@/ui/common';

function useAppearance() {
  const st = useSettings();
  const systemDark = useMedia('(prefers-color-scheme: dark)');
  const dark = st.darkMode === 'dark' || (st.darkMode === 'auto' && systemDark);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.dark = String(dark);
    root.style.setProperty('--accent', THEMES.find((x) => x.id === st.theme)?.color ?? THEMES[0].color);
    root.lang = 'vi';
  }, [dark, st.theme]);
}

function Header() {
  const auth = useAuth((s) => s.auth);
  const st = useSettings();
  const sync = useSync((s) => s.status);
  const notes = useNotifications();
  const pop = usePopover();
  const more = usePopover();
  const mobile = useIsMobile();
  return (
    <header className="header">
      <button className="user" onClick={() => openModal(auth ? 'settings' : 'login', 'account')}>
        <span className="avatar">{auth?.avatar ? <img src={auth.avatar} alt="" /> : <User size={16} />}</span>
        <span>{auth ? auth.name : t('sign_in_up')}</span>
        {auth && sync === 'syncing' && (
          <span className="sync-dot" title={t('syncing')}>
            <RefreshCw size={13} className="spin" />
          </span>
        )}
        {auth && (sync === 'offline' || sync === 'error') && (
          <span className="sync-dot" title={sync === 'offline' ? t('sync_offline') : t('sync_error')}>
            <CloudOff size={13} />
          </span>
        )}
      </button>
      <span className="spacer" />
      {mobile ? (
        <>
          <button className="icon-btn" title={t('report')} aria-label={t('report')} onClick={() => openModal('report')}><BarChart3 size={20} /></button>
          <button className="icon-btn" title={t('settings')} aria-label={t('settings')} onClick={() => openModal('settings', 'timer')}><SettingsIcon size={20} /></button>
          <button className="icon-btn" aria-label={t('more')} onClick={(e) => { more.open(e); markNotificationsRead(); }}>
            <MoreHorizontal size={20} />
            {notes.unread > 0 && <span className="dot" />}
          </button>
          {more.anchor && (
            <Popover anchor={more.anchor} onClose={more.close} align="right">
              <MenuItem icon={<Crown size={18} color="#f4b400" />} label={t('premium')} onClick={() => { more.close(); openModal('settings', 'premium'); }} />
              {st.featurePet && <MenuItem icon={<PawPrint size={18} />} label={t('pet')} onClick={() => { more.close(); openModal('pet'); }} />}
              {st.featureRanking && <MenuItem icon={<Trophy size={18} />} label={t('ranking')} onClick={() => { more.close(); openModal('ranking'); }} />}
              {st.featureGroup && <MenuItem icon={<Users size={18} />} label={t('group')} onClick={() => { more.close(); openModal('group'); }} />}
              <div className="menu-sep" />
              <div className="small muted" style={{ padding: '4px 10px' }}>{t('notifications')}</div>
              {!notes.items.length && <div className="muted small" style={{ padding: '6px 10px' }}>{t('no_notifications')}</div>}
              {notes.items.slice(0, 5).map((n) => (
                <div key={n.id} style={{ padding: '6px 10px' }}>
                  <div>{n.title}</div>
                  <div className="small muted">{n.body} · {relativeTime(n.at)}</div>
                </div>
              ))}
            </Popover>
          )}
        </>
      ) : (
      <>
      <button className="icon-btn" title={t('premium')} aria-label={t('premium')} onClick={() => openModal('settings', 'premium')}><Crown size={19} color="#f4b400" /></button>
      {st.featureGroup && <button className="icon-btn" title={t('group')} aria-label={t('group')} onClick={() => openModal('group')}><Users size={19} /></button>}
      {st.featurePet && <button className="icon-btn" title={t('pet')} aria-label={t('pet')} onClick={() => openModal('pet')}><PawPrint size={19} /></button>}
      {st.featureRanking && <button className="icon-btn" title={t('ranking')} aria-label={t('ranking')} onClick={() => openModal('ranking')}><Trophy size={19} /></button>}
      <button className="icon-btn" title={t('report')} aria-label={t('report')} onClick={() => openModal('report')}><BarChart3 size={19} /></button>
      <button className="icon-btn" title={t('notifications')} aria-label={t('notifications')} onClick={(e) => { pop.open(e); markNotificationsRead(); }}>
        <Bell size={19} />
        {notes.unread > 0 && <span className="dot" />}
      </button>
      <button className="icon-btn" title={t('settings')} aria-label={t('settings')} onClick={() => openModal('settings', 'timer')}><SettingsIcon size={19} /></button>
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} align="right">
          <div style={{ width: 280 }}>
            {!notes.items.length && <div className="muted small" style={{ padding: 12 }}>{t('no_notifications')}</div>}
            {notes.items.map((n) => (
              <div key={n.id} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
                <div>{n.title}</div>
                <div className="small muted">{n.body} · {relativeTime(n.at)}</div>
              </div>
            ))}
          </div>
        </Popover>
      )}
      </>
      )}
    </header>
  );
}

const SIDEBAR_MIN = 220;
const SIDEBAR_MAX = 420;

/** Drag the sidebar edge to resize it (width remembered on this device). */
function SidebarResizer() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    try {
      const w = Number(localStorage.getItem('sidebarW'));
      if (w >= SIDEBAR_MIN && w <= SIDEBAR_MAX) document.documentElement.style.setProperty('--sidebar-w', `${w}px`);
    } catch {
      /* storage unavailable */
    }
  }, []);
  return (
    <div
      className={'sidebar-resizer' + (active ? ' active' : '')}
      role="separator"
      aria-orientation="vertical"
      onDoubleClick={() => {
        document.documentElement.style.removeProperty('--sidebar-w');
        try {
          localStorage.removeItem('sidebarW');
        } catch {
          /* ignore */
        }
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        setActive(true);
        let w = 0;
        const move = (ev: PointerEvent) => {
          w = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, ev.clientX));
          document.documentElement.style.setProperty('--sidebar-w', `${w}px`);
        };
        const up = () => {
          setActive(false);
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          try {
            if (w) localStorage.setItem('sidebarW', String(w));
          } catch {
            /* ignore */
          }
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    />
  );
}

function Modals() {
  const modal = useUI((s) => s.modal);
  switch (modal) {
    case 'settings':
      return <SettingsModal />;
    case 'login':
      return <LoginModal />;
    case 'report':
      return <ReportScreen />;
    case 'ranking':
      return <RankingModal />;
    case 'pet':
      return <PetModal />;
    case 'group':
      return <GroupScreen />;
    default:
      return null;
  }
}

function Toast() {
  const msg = useUI((s) => s.toast);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}

function Hosts() {
  return (
    <>
      <Modals />
      <CommandPalette />
      <ConfirmHost />
      <PromptHost />
      <Toast />
    </>
  );
}

export default function App() {
  useT();
  useAppearance();
  useShortcuts();
  const ready = useData((s) => s.ready);
  const mobile = useIsMobile();
  const selected = useUI((s) => s.selectedTaskId);
  const timerOpen = useUI((s) => s.timerOpen);
  const screen = useUI((s) => s.mobileScreen);
  const mini = useUI((s) => s.miniMode);
  const isCalendar = useUI((s) => s.list.kind === 'smart' && s.list.id === 'calendar');
  const edgeBack = useEdgeSwipeBack(goHome);
  if (!ready)
    return (
      <div className="splash">
        <img src="./icon.svg" alt="" />
      </div>
    );

  // Windows compact always-on-top window (checked before the phone layout:
  // the mini window is narrow enough to match the phone media query).
  if (mini)
    return (
      <>
        <MiniWindow />
        <Hosts />
      </>
    );

  // iPhone: like the original app – project list (home) → task list with "‹" back,
  // and a round red timer button floating at the bottom.
  if (mobile)
    return (
      <div className="app phone">
        {screen === 'home' ? (
          <div className="phone-home">
            <Header />
            <aside className="sidebar home">
              <Sidebar />
            </aside>
          </div>
        ) : (
          <div className="main" {...edgeBack}>
            {isCalendar ? <CalendarView onBack={goHome} /> : <MainList onBack={goHome} />}
          </div>
        )}
        {!timerOpen && !selected && <TimerFab />}
        {selected && <TaskDetail taskId={selected} />}
        {timerOpen && <TimerScreen />}
        <Hosts />
      </div>
    );

  return (
    <div className="app">
      <Header />
      <div className="body">
        <aside className="sidebar">
          <Sidebar />
          <SidebarResizer />
        </aside>
        <div className="main">
          {isCalendar ? <CalendarView /> : <MainList />}
          {!timerOpen && <MiniTimer />}
        </div>
        {selected && <TaskDetail taskId={selected} />}
      </div>
      {timerOpen && <TimerScreen />}
      <Hosts />
    </div>
  );
}
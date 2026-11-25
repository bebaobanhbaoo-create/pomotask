import { useEffect, useState } from 'react';
import { BarChart3, Bell, CheckSquare, Crown, Settings as SettingsIcon, Sprout, Timer as TimerIcon, Trophy, User, Users, CloudOff, RefreshCw } from 'lucide-react';
import { useData, useSettings } from '@/data/store';
import { useAuth } from '@/data/api';
import { useSync } from '@/data/sync';
import { THEMES } from '@/data/defaults';
import { openModal, useIsMobile, useMedia, useUI, type MobileTab } from '@/app/ui';
import { markNotificationsRead, useNotifications } from '@/app/notifications';
import { t, useT } from '@/i18n';
import { Sidebar } from '@/ui/Sidebar';
import { MainList } from '@/ui/MainList';
import { CalendarView } from '@/ui/CalendarView';
import { useShortcuts } from '@/app/shortcuts';
import { TaskDetail } from '@/ui/TaskDetail';
import { MiniTimer, TimerScreen } from '@/ui/TimerScreen';
import { SettingsModal } from '@/ui/Settings';
import { LoginModal, AccountPanel } from '@/ui/Account';
import { ReportScreen } from '@/ui/Report';
import { ForestModal, GroupScreen, RankingModal } from '@/ui/Social';
import { ConfirmHost, Popover, PromptHost, relativeTime, usePopover } from '@/ui/common';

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
      <button className="icon-btn" title={t('premium')} aria-label={t('premium')} onClick={() => openModal('settings', 'premium')}><Crown size={19} color="#f4b400" /></button>
      {st.featureGroup && <button className="icon-btn" title={t('group')} aria-label={t('group')} onClick={() => openModal('group')}><Users size={19} /></button>}
      {st.featureForest && <button className="icon-btn" title={t('forest')} aria-label={t('forest')} onClick={() => openModal('forest')}><Sprout size={19} /></button>}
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
    case 'forest':
      return <ForestModal />;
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

function TabBar() {
  const tab = useUI((s) => s.mobileTab);
  const timerOpen = useUI((s) => s.timerOpen);
  const current: MobileTab = timerOpen ? 'timer' : tab;
  const go = (x: MobileTab) => useUI.setState({ mobileTab: x, timerOpen: x === 'timer', modal: null });
  const items: [MobileTab, React.ReactNode, string][] = [
    ['tasks', <CheckSquare size={22} />, t('tasks_tab')],
    ['timer', <TimerIcon size={22} />, t('timer_tab')],
    ['report', <BarChart3 size={22} />, t('report')],
    ['me', <User size={22} />, t('me_tab')],
  ];
  return (
    <nav className="tabbar">
      {items.map(([id, icon, label]) => (
        <button key={id} className={current === id ? 'on' : ''} onClick={() => go(id)} aria-label={label}>
          {icon}
          {label}
        </button>
      ))}
    </nav>
  );
}

function MobileMe() {
  const st = useSettings();
  return (
    <div className="main-scroll">
      <AccountPanel />
      <div className="set-title">{t('settings')}</div>
      <div className="set-row" onClick={() => openModal('settings', 'timer')}><span className="k">{t('pomo_timer')}</span></div>
      <div className="set-row" onClick={() => openModal('settings', 'general')}><span className="k">{t('general')}</span></div>
      <div className="set-row" onClick={() => openModal('settings', 'projects')}><span className="k">{t('projects_settings')}</span></div>
      <div className="set-row" onClick={() => openModal('settings', 'appearance')}><span className="k">{t('appearance')}</span></div>
      <div className="set-row" onClick={() => openModal('settings', 'premium')}><span className="k">{t('premium')}</span></div>
      {st.featureForest && <div className="set-row" onClick={() => openModal('forest')}><span className="k">{t('forest')}</span></div>}
      {st.featureRanking && <div className="set-row" onClick={() => openModal('ranking')}><span className="k">{t('ranking')}</span></div>}
      {st.featureGroup && <div className="set-row" onClick={() => openModal('group')}><span className="k">{t('group')}</span></div>}
      <div className="set-row" onClick={() => openModal('settings', 'about')}><span className="k">{t('about')}</span></div>
    </div>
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
  const drawer = useUI((s) => s.drawerOpen);
  const mobileTab = useUI((s) => s.mobileTab);
  const isCalendar = useUI((s) => s.list.kind === 'smart' && s.list.id === 'calendar');
  if (!ready)
    return (
      <div className="splash">
        <img src="./icon.svg" alt="" />
      </div>
    );

  let main: React.ReactNode;
  if (mobile && mobileTab === 'report') main = <div className="main" style={{ overflowY: 'auto' }}><ReportScreen embedded /></div>;
  else if (mobile && mobileTab === 'me') main = <div className="main">{<MobileMe />}</div>;
  else
    main = (
      <div className="main">
        {isCalendar ? (
          <CalendarView onMenu={mobile ? () => useUI.setState({ drawerOpen: true }) : undefined} />
        ) : (
          <MainList onMenu={mobile ? () => useUI.setState({ drawerOpen: true }) : undefined} />
        )}
        {!timerOpen && <MiniTimer />}
      </div>
    );

  return (
    <div className={'app' + (mobile && mobileTab === 'tasks' ? ' no-header' : '')}>
      {mobile ? (
        // On the task list, the list title itself is the title bar (see .main-title).
        mobileTab !== 'tasks' && (
          <header className="header mobile-title">
            <span>{mobileTab === 'report' ? t('report') : t('me_tab')}</span>
          </header>
        )
      ) : (
        <Header />
      )}
      <div className="body">
        <aside className={'sidebar' + (drawer ? ' open' : '')}>
          <Sidebar />
          {!mobile && <SidebarResizer />}
        </aside>
        {mobile && drawer && <div className="drawer-scrim" onClick={() => useUI.setState({ drawerOpen: false })} />}
        {main}
        {selected && (!mobile || mobileTab === 'tasks') && <TaskDetail taskId={selected} />}
      </div>
      {mobile && <TabBar />}
      {timerOpen && <TimerScreen />}
      <Modals />
      <ConfirmHost />
      <PromptHost />
      <Toast />
    </div>
  );
}

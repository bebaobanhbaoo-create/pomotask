/** Ctrl+K command palette: jump to tasks and lists, run commands — keyboard only. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BarChart3, CornerDownLeft, FileJson, PawPrint, Inbox, ListTodo, Minimize2, Moon, Pause, Play, Plus, Search, Settings as SettingsIcon, Tag as TagIcon, Timer } from 'lucide-react';
import { useData, updateSettings, settings } from '@/data/store';
import { openList, openModal, selectTask, useUI } from '@/app/ui';
import { pauseTimer, resumeTimer, startFocus, useTimer } from '@/timer/timerStore';
import { isDesktop, setMiniMode } from '@/platform/bridge';
import { t } from '@/i18n';
import { SMART_META } from './Sidebar';
import { projectName } from './dialogs';

interface Item {
  id: string;
  icon: ReactNode;
  label: string;
  hint?: string;
  group: string;
  run: () => void;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

export function CommandPalette() {
  const open = useUI((s) => s.paletteOpen);
  if (!open) return null;
  return <Palette />;
}

function Palette() {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const tasks = useData((s) => s.tasks);
  const projects = useData((s) => s.projects);
  const tags = useData((s) => s.tags);
  const timer = useTimer((s) => s.s);
  const close = () => useUI.setState({ paletteOpen: false });

  useEffect(() => input.current?.focus(), []);

  const items = useMemo<Item[]>(() => {
    const cmds: Item[] = [
      { id: 'c-add', group: t('cmd_commands'), icon: <Plus size={16} />, label: t('cmd_new_task'), hint: 'N', run: () => setTimeout(() => document.querySelector<HTMLInputElement>('.add-task input')?.focus(), 30) },
      timer.phase === 'work' && timer.running
        ? { id: 'c-pause', group: t('cmd_commands'), icon: <Pause size={16} />, label: t('pause'), hint: 'Space', run: () => void pauseTimer() }
        : timer.phase === 'work'
          ? { id: 'c-resume', group: t('cmd_commands'), icon: <Play size={16} />, label: t('continue'), hint: 'Space', run: () => void resumeTimer() }
          : { id: 'c-start', group: t('cmd_commands'), icon: <Play size={16} />, label: t('start_focus'), hint: 'Space', run: () => void startFocus() },
      { id: 'c-timer', group: t('cmd_commands'), icon: <Timer size={16} />, label: t('cmd_open_timer'), run: () => useUI.setState({ timerOpen: true }) },
      { id: 'c-report', group: t('cmd_commands'), icon: <BarChart3 size={16} />, label: t('report'), run: () => openModal('report') },
      { id: 'c-settings', group: t('cmd_commands'), icon: <SettingsIcon size={16} />, label: t('settings'), run: () => openModal('settings', 'timer') },
      { id: 'c-pet', group: t('cmd_commands'), icon: <PawPrint size={16} />, label: t('cmd_pet'), run: () => openModal('pet') },
      { id: 'c-export', group: t('cmd_commands'), icon: <FileJson size={16} />, label: t('cmd_export'), run: () => openModal('settings', 'data') },
      { id: 'c-import', group: t('cmd_commands'), icon: <FileJson size={16} />, label: t('cmd_import'), run: () => openModal('settings', 'data') },
      { id: 'c-dark', group: t('cmd_commands'), icon: <Moon size={16} />, label: t('cmd_toggle_dark'), run: () => void updateSettings({ darkMode: document.documentElement.dataset.dark === 'true' ? 'light' : 'dark' }) },
    ];
    if (isDesktop())
      cmds.push({ id: 'c-mini', group: t('cmd_commands'), icon: <Minimize2 size={16} />, label: t('mini_window'), run: () => { useUI.setState({ miniMode: true }); setMiniMode(true); } });

    const lists: Item[] = [
      // A list id can arrive from another device running a different version;
      // skip what this build does not know rather than throwing the palette away.
      ...settings()
        .visibleSmartLists.filter((id) => SMART_META[id])
        .map((id) => ({ id: 's-' + id, group: t('cmd_lists'), icon: SMART_META[id].icon, label: t(SMART_META[id].label), run: () => openList({ kind: 'smart', id }) })),
      ...Object.values(projects)
        .filter((p) => !p.deleted && !p.hidden)
        .sort((a, b) => a.order - b.order)
        .map((p) => ({ id: 'p-' + p.id, group: t('cmd_lists'), icon: p.isDefault ? <Inbox size={16} color={p.color} /> : <span className="proj-dot" style={{ background: p.color }} />, label: projectName(p), run: () => openList({ kind: 'project', id: p.id }) })),
      ...Object.values(tags)
        .filter((x) => !x.deleted)
        .map((x) => ({ id: 't-' + x.id, group: t('cmd_lists'), icon: <TagIcon size={16} color={x.color} />, label: x.name, run: () => openList({ kind: 'tag', id: x.id }) })),
    ];

    const nq = norm(q.trim());
    const match = (s: string) => !nq || norm(s).includes(nq);
    const taskItems: Item[] = nq
      ? Object.values(tasks)
          .filter((x) => !x.deleted && match(x.name))
          .sort((a, b) => Number(a.completed) - Number(b.completed))
          .slice(0, 8)
          .map((x) => ({
            id: 'k-' + x.id,
            group: t('tasks_tab'),
            icon: <ListTodo size={16} />,
            label: x.name,
            hint: x.completed ? '✓' : projectName(projects[x.projectId]),
            run: () => {
              openList({ kind: 'project', id: x.projectId });
              selectTask(x.id);
            },
          }))
      : [];
    return [...taskItems, ...cmds.filter((c) => match(c.label)), ...lists.filter((l) => match(l.label))];
  }, [q, tasks, projects, tags, timer.phase, timer.running]);

  useEffect(() => setIdx(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector('.pal-item.on')?.scrollIntoView({ block: 'nearest' });
  }, [idx]);

  const run = (it: Item | undefined) => {
    if (!it) return;
    close();
    it.run();
  };

  let lastGroup = '';
  return createPortal(
    <div className="overlay dim palette-overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette" role="dialog" aria-label={t('cmd_palette')}>
        <div className="pal-search">
          <Search size={17} />
          <input
            ref={input}
            value={q}
            placeholder={t('cmd_placeholder')}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(items[idx]);
              } else if (e.key === 'Escape') close();
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="pal-list" ref={listRef}>
          {!items.length && <div className="muted small" style={{ padding: 16 }}>{t('no_search_result')}</div>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? <div className="pal-group">{it.group}</div> : null;
            lastGroup = it.group;
            return (
              <div key={it.id}>
                {head}
                <button className={'pal-item' + (i === idx ? ' on' : '')} onMouseEnter={() => setIdx(i)} onClick={() => run(it)}>
                  {it.icon}
                  <span className="grow">{it.label}</span>
                  {it.hint && <span className="muted small">{it.hint}</span>}
                  {i === idx && <CornerDownLeft size={14} className="muted" />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}

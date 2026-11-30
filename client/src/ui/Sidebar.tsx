import { useMemo, useState, type DragEvent, type ReactNode } from 'react';
import {
  Archive, CalendarCheck, CalendarDays, CalendarRange, CheckCircle2, ChevronDown, ChevronRight, Flag, FolderPlus, Folder as FolderIcon,
  Inbox, List, MoreHorizontal, Calendar as CalendarIcon, Plus, Search, Sun, Sunrise, Tag as TagIcon, TagsIcon, AlarmClockOff, X,
} from 'lucide-react';
import { useData, useSettings } from '@/data/store';
import { listStats, tasksForList, type ListRef } from '@/core/lists';
import { addDays, formatDuration, today as todayKey } from '@/core/dates';
import type { Folder, ID, Project, SmartListId, Tag } from '@/core/types';
import { openList, useUI } from '@/app/ui';
import { reorder, updateProject, updateTask, updateFolder } from '@/data/actions';
import { t, type Key } from '@/i18n';
import { MenuItem, Popover, usePopover } from './common';
import { useTouchActions } from './touch';
import { confirmCompleteProject, confirmDeleteProject, FolderDialog, ProjectDialog, projectName, TagDialog } from './dialogs';

export const SMART_META: Record<SmartListId, { icon: ReactNode; label: Key }> = {
  today: { icon: <Sun size={18} color="#3fb55f" />, label: 'list_today' },
  tomorrow: { icon: <Sunrise size={18} color="#f6893a" />, label: 'list_tomorrow' },
  week: { icon: <CalendarDays size={18} color="#8e62e0" />, label: 'list_week' },
  next7: { icon: <CalendarRange size={18} color="#2fb4a5" />, label: 'list_next7' },
  overdue: { icon: <AlarmClockOff size={18} color="#f05b4b" />, label: 'list_overdue' },
  planned: { icon: <CalendarCheck size={18} color="#3d9df3" />, label: 'list_planned' },
  someday: { icon: <Archive size={18} color="#8d8d8d" />, label: 'list_someday' },
  high: { icon: <Flag size={18} color="var(--pri-high)" />, label: 'list_high' },
  medium: { icon: <Flag size={18} color="var(--pri-medium)" />, label: 'list_medium' },
  low: { icon: <Flag size={18} color="var(--pri-low)" />, label: 'list_low' },
  all: { icon: <List size={18} color="#5b6ef0" />, label: 'list_all' },
  completed: { icon: <CheckCircle2 size={18} color="#a3a3ad" />, label: 'list_completed' },
  calendar: { icon: <CalendarIcon size={18} color="#e2558f" />, label: 'list_calendar' },
};

const ORDER: SmartListId[] = ['today', 'tomorrow', 'week', 'next7', 'overdue', 'planned', 'calendar', 'high', 'medium', 'low', 'all', 'someday', 'completed'];

const sameList = (a: ListRef, b: ListRef) => a.kind === b.kind && (a.kind === 'search' || (a as { id: string }).id === (b as { id: string }).id);

type Dialog = { kind: 'project'; project?: Project; folderId?: string | null } | { kind: 'tag'; tag?: Tag } | { kind: 'folder'; folder?: Folder; parentId?: ID | null } | null;

export function Sidebar() {
  const tasks = useData((s) => s.tasks);
  const projectsMap = useData((s) => s.projects);
  const foldersMap = useData((s) => s.folders);
  const tagsMap = useData((s) => s.tags);
  const pomodoros = useData((s) => s.pomodoros);
  const st = useSettings();
  const list = useUI((s) => s.list);
  const search = useUI((s) => s.search);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const menu = usePopover();
  const [menuFor, setMenuFor] = useState<Project | null>(null);

  const projects = useMemo(() => Object.values(projectsMap).filter((p) => !p.deleted && !p.hidden).sort((a, b) => a.order - b.order), [projectsMap]);
  const folders = useMemo(() => Object.values(foldersMap).filter((f) => !f.deleted).sort((a, b) => a.order - b.order), [foldersMap]);
  const tags = useMemo(() => Object.values(tagsMap).filter((x) => !x.deleted).sort((a, b) => a.order - b.order), [tagsMap]);
  const today = todayKey();
  const allTasks = useMemo(() => Object.values(tasks), [tasks]);
  const allPomos = useMemo(() => Object.values(pomodoros), [pomodoros]);
  const allProjects = useMemo(() => Object.values(projectsMap), [projectsMap]);

  const stats = (ref: ListRef) => {
    const ts = tasksForList(ref, allTasks, allProjects, today, Date.now(), { showCompletedInToday: st.showCompletedInToday }).filter((x) => !x.completed);
    const s = listStats(ts, allPomos, st, today);
    return { time: formatDuration(s.estimatedSeconds), count: s.remainingCount };
  };

  const onTaskDrop = (e: DragEvent, target: { projectId?: string; due?: string | null; today?: boolean }) => {
    const id = e.dataTransfer.getData('text/x-task');
    setDragOver(null);
    if (!id) return;
    e.preventDefault();
    if (target.projectId) void updateTask(id, { projectId: target.projectId });
    else if (target.due !== undefined) void updateTask(id, { dueDate: target.due });
  };

  const onProjectDrop = (e: DragEvent, target: Project | null, folderId: string | null) => {
    const pid = e.dataTransfer.getData('text/x-project');
    if (!pid) return onTaskDrop(e, target ? { projectId: target.id } : {});
    e.preventDefault();
    setDragOver(null);
    const ids = projects.map((p) => p.id).filter((id) => id !== pid);
    const idx = target ? ids.indexOf(target.id) : ids.length;
    ids.splice(idx < 0 ? ids.length : idx, 0, pid);
    void updateProject(pid, { folderId }).then(() => reorder('projects', ids));
  };

  const dropProps = (key: string, handler: (e: DragEvent) => void) => ({
    onDragOver: (e: DragEvent) => {
      if (e.dataTransfer.types.includes('text/x-task') || e.dataTransfer.types.includes('text/x-project')) {
        e.preventDefault();
        setDragOver(key);
      }
    },
    onDragLeave: () => setDragOver((k) => (k === key ? null : k)),
    onDrop: handler,
  });

  const Item = ({ lref: r, icon, label, extra, children, drop }: { lref: ListRef; icon: ReactNode; label: string; extra?: ReactNode; children?: ReactNode; drop?: (e: DragEvent) => void }) => {
    const s = r.kind === 'smart' && (r.id === 'completed' || r.id === 'calendar') ? null : stats(r);
    const key = JSON.stringify(r);
    // Touch: drop targets for dragged tasks, long-press menu on projects.
    const touchDrop =
      r.kind === 'project' ? `project:${r.id}` : r.kind === 'smart' && r.id === 'today' ? `due:${today}` : r.kind === 'smart' && r.id === 'tomorrow' ? `due:${addDays(today, 1)}` : r.kind === 'smart' && r.id === 'someday' ? 'due:none' : undefined;
    const touch = useTouchActions({
      onMenu: (x, y) => {
        if (r.kind !== 'project') return;
        setMenuFor(projectsMap[r.id]);
        menu.openAt(x, y);
      },
    });
    return (
      <div
        className={'nav-item' + (sameList(list, r) ? ' active' : '') + (dragOver === key ? ' drop-target' : '')}
        data-drop={touchDrop}
        {...(r.kind === 'project' ? touch : {})}
        onClick={() => openList(r)}
        {...(drop ? dropProps(key, drop) : {})}
        {...(r.kind === 'project'
          ? {
              draggable: true,
              onDragStart: (e: DragEvent) => e.dataTransfer.setData('text/x-project', r.id),
              onContextMenu: (e: React.MouseEvent) => {
                e.preventDefault();
                setMenuFor(projectsMap[r.id]);
                menu.openAt(e.clientX, e.clientY);
              },
            }
          : {})}
      >
        {icon}
        <span className="label">{label}</span>
        {s && (
          <span className="meta">
            <span>{s.time}</span>
            <span>{s.count}</span>
          </span>
        )}
        {extra}
        {children}
      </div>
    );
  };

  const projectItem = (p: Project) => (
    <Item
      key={p.id}
      lref={{ kind: 'project', id: p.id }}
      icon={p.isDefault ? <Inbox size={18} color={p.color} /> : <span className="proj-dot" style={{ background: p.color }} />}
      label={projectName(p)}
      drop={(e) => onProjectDrop(e, p, p.folderId)}
      extra={
        <button
          className="icon-btn more"
          style={{ width: 26, height: 26 }}
          aria-label={t('edit_project')}
          onClick={(e) => {
            e.stopPropagation();
            setMenuFor(p);
            menu.open(e);
          }}
        >
          <MoreHorizontal size={16} />
        </button>
      }
    />
  );

  const childFolders = (parent: string | null) => folders.filter((f) => (f.parentId ?? null) === parent);
  /** Top level, plus any folder orphaned by a parent that is gone. */
  const rootFolders = folders.filter((f) => !f.parentId || !foldersMap[f.parentId] || foldersMap[f.parentId].deleted);

  const folderNode = (f: Folder): ReactNode => {
    const subs = childFolders(f.id);
    const children = projects.filter((p) => p.folderId === f.id);
    return (
      <div key={f.id}>
        <div
          className={'nav-item' + (dragOver === 'f' + f.id ? ' drop-target' : '')}
          onClick={() => void updateFolder(f.id, { collapsed: !f.collapsed })}
          onContextMenu={(e) => {
            e.preventDefault();
            setDialog({ kind: 'folder', folder: f });
          }}
          {...dropProps('f' + f.id, (e) => onProjectDrop(e, null, f.id))}
        >
          {f.collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
          <FolderIcon size={16} color={f.color || 'var(--text-2)'} />
          <span className="label">{f.name}</span>
          <button className="icon-btn more" style={{ width: 26, height: 26 }} onClick={(e) => { e.stopPropagation(); setDialog({ kind: 'folder', parentId: f.id }); }} aria-label={t('folder_new_sub')} title={t('folder_new_sub')}>
            <FolderPlus size={15} />
          </button>
          <button className="icon-btn more" style={{ width: 26, height: 26 }} onClick={(e) => { e.stopPropagation(); setDialog({ kind: 'folder', folder: f }); }} aria-label={t('edit_folder')}>
            <MoreHorizontal size={16} />
          </button>
        </div>
        {!f.collapsed && (
          <div className="folder-children">
            {subs.map(folderNode)}
            {children.map(projectItem)}
            {!children.length && !subs.length && (
              <div className="nav-item muted small" onClick={() => setDialog({ kind: 'project', folderId: f.id })}>
                <Plus size={14} /> {t('folder_empty')}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const visibleSmart = ORDER.filter((id) => st.visibleSmartLists.includes(id));
  const looseProjects = projects.filter((p) => !p.folderId || !foldersMap[p.folderId] || foldersMap[p.folderId].deleted);

  return (
    <>
      <div className="search-box">
        <Search size={16} />
        <input
          placeholder={t('search')}
          value={search}
          onChange={(e) => {
            useUI.setState({ search: e.target.value });
            openList(e.target.value ? { kind: 'search', query: e.target.value } : { kind: 'smart', id: 'today' });
          }}
        />
        {search && (
          <button onClick={() => { useUI.setState({ search: '' }); openList({ kind: 'smart', id: 'today' }); }} aria-label="clear">
            <X size={14} />
          </button>
        )}
      </div>
      <nav className="nav">
        {visibleSmart.map((id) => (
          <Item
            key={id}
            lref={{ kind: 'smart', id }}
            icon={SMART_META[id].icon}
            label={t(SMART_META[id].label)}
            drop={id === 'today' ? (e) => onTaskDrop(e, { due: today }) : id === 'tomorrow' ? (e) => onTaskDrop(e, { due: addDays(today, 1) }) : id === 'someday' ? (e) => onTaskDrop(e, { due: null }) : undefined}
          />
        ))}
        <div className="nav-sep" />
        {looseProjects.filter((p) => p.isDefault).map(projectItem)}
        {rootFolders.map(folderNode)}
        {looseProjects.filter((p) => !p.isDefault).map(projectItem)}
        {tags.length > 0 && (
          <>
            <div className="nav-section">
              <span>{t('tags')}</span>
            </div>
            {tags.map((tg) => (
              <div key={tg.id} onContextMenu={(e) => { e.preventDefault(); setDialog({ kind: 'tag', tag: tg }); }}>
                <Item
                  lref={{ kind: 'tag', id: tg.id }}
                  icon={<TagIcon size={16} color={tg.color} />}
                  label={tg.name}
                  extra={
                    <button className="icon-btn more" style={{ width: 26, height: 26 }} aria-label={t('edit_tag')} onClick={(e) => { e.stopPropagation(); setDialog({ kind: 'tag', tag: tg }); }}>
                      <MoreHorizontal size={16} />
                    </button>
                  }
                />
              </div>
            ))}
          </>
        )}
      </nav>
      <div className="sidebar-footer">
        <button className="add" onClick={() => setDialog({ kind: 'project' })}>
          <Plus size={18} /> {t('add_project')}
        </button>
        <button className="icon-btn" title={t('new_tag')} aria-label={t('new_tag')} onClick={() => setDialog({ kind: 'tag' })}>
          <TagsIcon size={18} color="var(--accent)" />
        </button>
        <button className="icon-btn" title={t('new_folder')} aria-label={t('new_folder')} onClick={() => setDialog({ kind: 'folder' })}>
          <FolderPlus size={18} color="var(--accent)" />
        </button>
      </div>

      {menu.anchor && menuFor && (
        <Popover anchor={menu.anchor} onClose={menu.close}>
          <MenuItem label={t('edit_project')} onClick={() => { menu.close(); setDialog({ kind: 'project', project: menuFor }); }} />
          {!menuFor.isDefault && <MenuItem label={t('complete_project')} onClick={() => { menu.close(); void confirmCompleteProject(menuFor); }} />}
          <div className="menu-sep" />
          <MenuItem danger label={t('delete_project')} onClick={() => { menu.close(); void confirmDeleteProject(menuFor); }} />
        </Popover>
      )}
      {dialog?.kind === 'project' && <ProjectDialog project={dialog.project} folderId={dialog.folderId} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'tag' && <TagDialog tag={dialog.tag} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'folder' && <FolderDialog folder={dialog.folder} parentId={dialog.parentId} onClose={() => setDialog(null)} />}
    </>
  );
}

export function listTitle(ref: ListRef): string {
  const s = useData.getState();
  switch (ref.kind) {
    case 'smart':
      return t(SMART_META[ref.id].label);
    case 'project':
      return projectName(s.projects[ref.id]);
    case 'tag':
      return s.tags[ref.id]?.name ?? '';
    case 'search':
      return t('search_results');
  }
}

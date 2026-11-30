/** Settings → Trash: what was deleted lately, and putting it back. */
import { useMemo, useState } from 'react';
import { errText } from './Account';
import { RotateCcw, Trash2 } from 'lucide-react';
import { TRASH_DAYS, byEntity, trashEntries, type TrashEntry } from '@/core/trash';
import { purgeRecords, restoreRecords } from '@/data/actions';
import { useData } from '@/data/store';
import type { EntityName } from '@/core/types';
import { toast } from '@/app/ui';
import { t } from '@/i18n';
import { confirm, relativeTime } from './common';

const LABEL: Partial<Record<EntityName, string>> = {
  folders: 'trash_folders',
  projects: 'trash_projects',
  tasks: 'trash_tasks',
  subtasks: 'trash_subtasks',
  tags: 'trash_tags',
  pomodoros: 'trash_records',
};

export function TrashPanel() {
  const data = useData();
  const [busy, setBusy] = useState('');
  const entries = useMemo(
    () => trashEntries({ folders: Object.values(data.folders), projects: Object.values(data.projects), tasks: Object.values(data.tasks), subtasks: Object.values(data.subtasks), tags: Object.values(data.tags), pomodoros: Object.values(data.pomodoros) }),
    [data],
  );

  const apply = async (entry: TrashEntry, kind: 'restore' | 'purge') => {
    setBusy(entry.group);
    try {
      for (const [entity, ids] of Object.entries(byEntity(entry)) as [EntityName, string[]][]) {
        if (kind === 'restore') await restoreRecords(entity, ids);
        else await purgeRecords(entity, ids);
      }
      toast(kind === 'restore' ? t('trash_restored', entry.head.name) : t('trash_purged'));
    } catch (e) {
      toast(errText(e));
    } finally {
      setBusy('');
    }
  };

  const purge = async (entry: TrashEntry) => {
    if (!(await confirm({ title: t('trash_purge'), message: t('trash_purge_ask'), buttons: [{ label: t('trash_purge'), value: 'x', danger: true }] }))) return;
    await apply(entry, 'purge');
  };

  const emptyAll = async () => {
    if (!(await confirm({ title: t('trash_empty'), message: t('trash_empty_ask', entries.length), buttons: [{ label: t('trash_empty'), value: 'x', danger: true }] }))) return;
    for (const e of entries) await apply(e, 'purge');
  };

  if (!entries.length) return <p className="muted small">{t('trash_empty_now', TRASH_DAYS)}</p>;

  return (
    <div className="trash">
      <p className="muted small">{t('trash_hint', TRASH_DAYS)}</p>
      <div className="trash-list">
        {entries.map((e) => {
          const extra = Object.entries(e.counts)
            .map(([entity, n]) => [entity as EntityName, n] as const)
            .filter(([entity]) => entity !== e.head.entity)
            .map(([entity, n]) => `${n} ${t(LABEL[entity] as never)}`)
            .join(', ');
          return (
            <div className="trash-row" key={e.group}>
              <span className="nm">
                {e.head.name || t(LABEL[e.head.entity] as never)}
                <small className="muted">
                  {t(LABEL[e.head.entity] as never)} · {relativeTime(e.at)}
                  {extra && ` · ${t('trash_with', extra)}`}
                </small>
              </span>
              <button className="icon-btn" disabled={!!busy} aria-label={t('trash_restore')} title={t('trash_restore')} onClick={() => void apply(e, 'restore')}>
                <RotateCcw size={16} />
              </button>
              <button className="icon-btn" disabled={!!busy} aria-label={t('trash_purge')} title={t('trash_purge')} onClick={() => void purge(e)}>
                <Trash2 size={16} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="row-btns">
        <button className="btn danger" disabled={!!busy} onClick={() => void emptyAll()}>
          {t('trash_empty')}
        </button>
      </div>
    </div>
  );
}

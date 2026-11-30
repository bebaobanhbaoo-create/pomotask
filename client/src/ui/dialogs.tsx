import { useState } from 'react';
import { Check } from 'lucide-react';
import { Modal, confirm } from './common';
import { PROJECT_COLORS } from '@/data/defaults';
import { createFolder, createProject, createTag, deleteFolder, deleteProject, deleteTag, updateFolder, updateProject, updateTag, wouldLoop } from '@/data/actions';
import { useData } from '@/data/store';
import { t } from '@/i18n';
import type { Folder, ID, Project, Tag } from '@/core/types';
import { TRASH_DAYS } from '@/core/trash';
import { openList, toast, useUI } from '@/app/ui';

function Colors({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="colors">
      {PROJECT_COLORS.map((c) => (
        <button key={c} style={{ background: c }} onClick={() => onChange(c)} aria-label={c}>
          {c === value && <Check size={14} />}
        </button>
      ))}
    </div>
  );
}

export function projectName(p: Project | undefined): string {
  if (!p) return t('no_project');
  return p.isDefault && !p.name ? t('default_project') : p.name;
}

export function ProjectDialog({ project, folderId, onClose }: { project?: Project; folderId?: string | null; onClose: () => void }) {
  const folders = Object.values(useData((s) => s.folders)).filter((f) => !f.deleted);
  const [name, setName] = useState(project ? projectName(project) : '');
  const [color, setColor] = useState(project?.color ?? PROJECT_COLORS[Object.keys(useData.getState().projects).length % PROJECT_COLORS.length]);
  const [folder, setFolder] = useState<string | null>(project?.folderId ?? folderId ?? null);
  const save = async () => {
    if (!name.trim()) return;
    if (project) await updateProject(project.id, { name: name.trim(), color, folderId: folder });
    else {
      const p = await createProject(name, color, folder);
      openList({ kind: 'project', id: p.id });
    }
    onClose();
  };
  return (
    <Modal
      title={project ? t('edit_project') : t('new_project')}
      onClose={onClose}
      actions={
        <>
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={!name.trim()} onClick={save}>{t('save')}</button>
        </>
      }
    >
      <div className="modal-body">
        <label className="field">
          <span>{t('project_name')}</span>
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </label>
        <div className="field">
          <span>{t('color')}</span>
          <Colors value={color} onChange={setColor} />
        </div>
        <label className="field">
          <span>{t('folder')}</span>
          <select className="select" value={folder ?? ''} onChange={(e) => setFolder(e.target.value || null)}>
            <option value="">{t('no_folder')}</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </label>
      </div>
    </Modal>
  );
}

export async function confirmDeleteProject(p: Project) {
  const ok = await confirm({ title: t('delete_project_title', projectName(p)), message: t('delete_project_prompt'), buttons: [{ label: t('delete'), value: 'del', danger: true }] });
  if (!ok) return;
  if (!(await deleteProject(p.id))) return toast(t('keep_one_project'));
  const ui = useUI.getState();
  if (ui.list.kind === 'project' && ui.list.id === p.id) openList({ kind: 'smart', id: 'today' });
}

export async function confirmCompleteProject(p: Project) {
  const ok = await confirm({ title: t('complete_project'), message: t('complete_project_prompt'), buttons: [{ label: t('ok'), value: 'ok', primary: true }] });
  if (!ok) return;
  const visible = Object.values(useData.getState().projects).filter((x) => !x.deleted && !x.hidden);
  if (visible.length <= 1) return toast(t('keep_one_project'));
  await updateProject(p.id, { hidden: true });
  openList({ kind: 'smart', id: 'today' });
}

export function TagDialog({ tag, onClose }: { tag?: Tag; onClose: () => void }) {
  const [name, setName] = useState(tag?.name ?? '');
  const [color, setColor] = useState(tag?.color ?? PROJECT_COLORS[3]);
  const save = async () => {
    if (!name.trim()) return;
    if (tag) await updateTag(tag.id, { name: name.trim(), color });
    else await createTag(name, color);
    onClose();
  };
  return (
    <Modal
      title={tag ? t('edit_tag') : t('new_tag')}
      onClose={onClose}
      actions={
        <>
          {tag && (
            <button
              className="btn danger"
              style={{ marginRight: 'auto' }}
              onClick={async () => {
                if (await confirm({ title: t('delete_tag'), message: tag.name, buttons: [{ label: t('delete'), value: 'd', danger: true }] })) {
                  await deleteTag(tag.id);
                  onClose();
                }
              }}
            >
              {t('delete')}
            </button>
          )}
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={!name.trim()} onClick={save}>{t('save')}</button>
        </>
      }
    >
      <div className="modal-body">
        <label className="field">
          <span>{t('tag_name')}</span>
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </label>
        <div className="field">
          <span>{t('color')}</span>
          <Colors value={color} onChange={setColor} />
        </div>
      </div>
    </Modal>
  );
}

export function FolderDialog({ folder, parentId, onClose }: { folder?: Folder; parentId?: ID | null; onClose: () => void }) {
  const all = Object.values(useData((s) => s.folders)).filter((f) => !f.deleted);
  const [name, setName] = useState(folder?.name ?? '');
  const [parent, setParent] = useState<ID | null>(folder ? (folder.parentId ?? null) : (parentId ?? null));
  // A folder cannot move inside itself or inside one of its own children.
  const choices = all.filter((f) => !folder || (f.id !== folder.id && !wouldLoop(folder.id, f.id)));
  const save = async () => {
    if (!name.trim()) return;
    if (folder) await updateFolder(folder.id, { name: name.trim(), parentId: parent });
    else await createFolder(name, parent);
    onClose();
  };
  const del = async () => {
    if (!folder) return;
    if (!(await confirm({ title: t('delete_folder_q', folder.name), message: t('folder_delete_ask', TRASH_DAYS), buttons: [{ label: t('delete'), value: 'x', danger: true }] }))) return;
    const r = await deleteFolder(folder.id);
    if (r) toast(t('folder_deleted', folder.name, r.projects, r.tasks));
    onClose();
  };
  return (
    <Modal
      title={folder ? t('edit_folder') : t('new_folder')}
      onClose={onClose}
      actions={
        <>
          {folder && (
            <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => void del()}>
              {t('delete')}
            </button>
          )}
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={!name.trim()} onClick={save}>{t('save')}</button>
        </>
      }
    >
      <div className="modal-body">
        <label className="field">
          <span>{t('folder_name')}</span>
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </label>
        <label className="field">
          <span>{t('folder_parent')}</span>
          <select className="select" value={parent ?? ''} onChange={(e) => setParent(e.target.value || null)}>
            <option value="">{t('folder_parent_none')}</option>
            {choices.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </label>
      </div>
    </Modal>
  );
}

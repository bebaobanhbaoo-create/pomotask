/** Settings → Data: JSON export (context for a person/AI) and JSON plan import with preview. */
import { errText } from './Account';
import { useRef, useState } from 'react';
import { Copy, Download, FolderOpen } from 'lucide-react';
import type { ImportPlan } from '@/core/exchange';
import { planningGuide } from '@/core/exchange';
import { today } from '@/core/dates';
import { applyImport, exportFileName, exportJson, previewImport } from '@/data/exchange';
import { toast } from '@/app/ui';
import { settings } from '@/data/store';
import { t } from '@/i18n';

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(t('copied'));
}

async function saveFile(name: string, text: string) {
  const file = new File([text], name, { type: 'application/json' });
  // iPhone home-screen apps can't download; the share sheet offers "Save to Files".
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (/iPhone|iPad/.test(navigator.userAgent) && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
    } catch {
      /* cancelled */
    }
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DataSettings() {
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const check = (v = text) => setPlan(v.trim() ? previewImport(v) : null);
  const openFile = async (f: File | undefined) => {
    if (!f) return;
    const v = await f.text();
    setText(v);
    check(v);
  };
  const apply = async () => {
    if (!plan || !plan.ops.length && !plan.newProjects.length && !plan.newTags.length) return toast(t('import_nothing'));
    setBusy(true);
    try {
      await applyImport(plan);
      toast(t('json_import_done', plan.created, plan.updated));
      setText('');
      setPlan(null);
    } catch (e) {
      // Keep the JSON in the box: the import may have gone in part way, and
      // the person needs to see that something went wrong before retrying.
      toast(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="data-x">
      <div className="set-title">{t('export_title')}</div>
      <p className="muted small">{t('export_hint')}</p>
      <div className="row-btns">
        <button className="btn primary" onClick={() => void saveFile(exportFileName(), exportJson())}>
          <Download size={15} /> {t('export_file')}
        </button>
        <button className="btn" onClick={() => void copyText(exportJson())}>
          <Copy size={15} /> {t('export_copy')}
        </button>
      </div>

      <div className="set-title">{t('import_title')}</div>
      <p className="muted small">{t('import_hint')}</p>
      <textarea
        className="input mono"
        rows={7}
        spellCheck={false}
        placeholder={t('import_paste')}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setPlan(null);
        }}
        onPaste={(e) => {
          const v = e.clipboardData.getData('text');
          if (v && !text.trim()) setTimeout(() => check(v), 0);
        }}
      />
      <input ref={fileRef} type="file" accept=".json,application/json,text/plain" hidden onChange={(e) => void openFile(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
      <div className="row-btns">
        <button className="btn" onClick={() => fileRef.current?.click()}>
          <FolderOpen size={15} /> {t('import_open')}
        </button>
        <button className="btn" disabled={!text.trim()} onClick={() => check()}>
          {t('import_check')}
        </button>
        {plan && (plan.created > 0 || plan.updated > 0 || plan.newProjects.length > 0) && (
          <button className="btn primary" disabled={busy} onClick={() => void apply()}>
            {t('import_apply')}
          </button>
        )}
      </div>
      {plan && <ImportPreview plan={plan} />}

      <div className="set-title">{t('guide_title')}</div>
      <p className="muted small">{t('guide_hint')}</p>
      <div className="row-btns">
        <button className="btn" onClick={() => void copyText(planningGuide(today(), settings().pomodoroLength))}>
          <Copy size={15} /> {t('guide_copy')}
        </button>
      </div>
    </div>
  );
}

function ImportPreview({ plan }: { plan: ImportPlan }) {
  const titles = plan.ops.map((o) => (o.kind === 'create' ? o.fields : o.fields).name).filter(Boolean);
  return (
    <div className="import-preview" role="status">
      {plan.created > 0 && <div className="ok">+ {t('import_new', plan.created)}</div>}
      {plan.updated > 0 && <div className="ok">↻ {t('import_upd', plan.updated)}</div>}
      {plan.newProjects.length > 0 && <div>{t('import_newproj', plan.newProjects.join(', '))}</div>}
      {plan.newTags.length > 0 && <div>{t('import_newtag', plan.newTags.join(', '))}</div>}
      {titles.length > 0 && (
        <ul className="muted">
          {titles.slice(0, 8).map((n, i) => (
            <li key={i}>{n}</li>
          ))}
          {titles.length > 8 && <li>… +{titles.length - 8}</li>}
        </ul>
      )}
      {plan.errors.length > 0 && (
        <div className="err">
          {t('import_errors', plan.errors.length)}
          <ul>
            {plan.errors.slice(0, 10).map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {!plan.ops.length && !plan.errors.length && <div className="muted">{t('import_nothing')}</div>}
    </div>
  );
}

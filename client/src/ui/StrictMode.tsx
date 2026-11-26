import { useState } from 'react';
import { Ban, Check, Smartphone, ShieldOff } from 'lucide-react';
import { updateSettings, useSettings } from '@/data/store';
import { canFlip, requestOrientationPermission } from '@/timer/strict';
import { toast } from '@/app/ui';
import { t } from '@/i18n';
import { Modal } from './common';

type Mode = 'off' | 'flip' | 'noexit';

/** Same choices and buttons as the original app's Strict Mode dialog. */
export function StrictModeDialog({ onClose }: { onClose: () => void }) {
  const st = useSettings();
  const [mode, setMode] = useState<Mode>(st.strictMode);
  const options: { id: Mode; icon: React.ReactNode; label: string; desc: string; hidden?: boolean }[] = [
    { id: 'off', icon: <ShieldOff size={18} />, label: t('strict_off'), desc: '' },
    { id: 'flip', icon: <Smartphone size={18} />, label: t('strict_flip'), desc: t('strict_flip_desc'), hidden: !canFlip() },
    { id: 'noexit', icon: <Ban size={18} />, label: t('strict_noexit'), desc: t('strict_noexit_desc') },
  ];
  const confirmChoice = async () => {
    if (mode === 'flip' && !(await requestOrientationPermission())) {
      toast(t('strict_flip_denied'));
      return;
    }
    await updateSettings({ strictMode: mode });
    onClose();
  };
  return (
    <Modal
      title={t('strict_mode')}
      onClose={onClose}
      actions={
        <>
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" onClick={() => void confirmChoice()}>{t('ok')}</button>
        </>
      }
    >
      <div className="modal-body strict-options" role="radiogroup">
        {options
          .filter((o) => !o.hidden)
          .map((o) => (
            <button key={o.id} role="radio" aria-checked={mode === o.id} className={'strict-option' + (mode === o.id ? ' on' : '')} onClick={() => setMode(o.id)}>
              {o.icon}
              <span className="grow">
                {o.label}
                {o.desc && <small>{o.desc}</small>}
              </span>
              {mode === o.id && <Check size={16} color="var(--accent)" />}
            </button>
          ))}
      </div>
    </Modal>
  );
}

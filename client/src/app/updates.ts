/**
 * "New version" prompt for the Windows app (reference app strings upg_*).
 * The web/iPhone app updates itself through the service worker.
 */
import { api } from '@/data/api';
import { isDesktop, openURL } from '@/platform/bridge';
import { confirm } from '@/ui/common';
import { APP_VERSION } from '@/ui/Settings';
import { t } from '@/i18n';

export function newer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

export async function checkForUpdate() {
  if (!isDesktop()) return;
  try {
    const v = await api<{ desktop: string | null; desktopUrl: string | null }>('/version', { auth: false });
    if (v.desktop && v.desktopUrl && newer(v.desktop, APP_VERSION)) {
      const ok = await confirm({ title: t('upg_title'), message: t('upg_msg'), buttons: [{ label: t('upg_now'), value: 'u', primary: true }] });
      if (ok) openURL(v.desktopUrl);
    }
  } catch {
    /* offline */
  }
}

/**
 * The React side of data/media.ts: list what this device has uploaded, keep an
 * object URL for each, and add or remove one.
 *
 * A setting can point at a file uploaded on another device, so every reader
 * here falls back to a built-in rather than showing a blank wallpaper or
 * letting a break end in silence.
 */
import { useCallback, useEffect, useState } from 'react';
import { addMedia, deleteMedia, listMedia, mediaId, mediaURL, type AddError, type MediaKind } from '@/data/media';
import { forgetSound } from '@/audio/sounds';
import { BACKGROUNDS } from './TimerScreen';

export interface Upload {
  id: string;
  name: string;
  size: number;
  addedAt: number;
}

export function useUploads(kind: MediaKind) {
  const [items, setItems] = useState<Upload[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState<AddError>(null);

  const reload = useCallback(async () => {
    const rows = await listMedia(kind);
    setItems(rows.map(({ id, name, size, addedAt }) => ({ id, name, size, addedAt })));
    const next: Record<string, string> = {};
    for (const r of rows) {
      const u = await mediaURL(r.id);
      if (u) next[r.id] = u;
    }
    setUrls(next);
  }, [kind]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const upload = useCallback(
    async (file: File | undefined | null) => {
      setError(null);
      if (!file) return null;
      const r = await addMedia(kind, file);
      if ('error' in r) {
        setError(r.error);
        return null;
      }
      await reload();
      return r.id;
    },
    [kind, reload],
  );

  const drop = useCallback(
    async (id: string) => {
      forgetSound(id);
      await deleteMedia(id);
      await reload();
    },
    [reload],
  );

  return { items, urls, error, upload, drop, reload };
}

/** What to paint behind the timer: an uploaded picture, or a built-in gradient. */
export function backgroundStyle(setting: string, urls: Record<string, string>): string {
  const id = mediaId(setting);
  if (id) {
    const url = urls[id];
    // Uploaded on another device: fall back rather than show a black screen.
    if (url) return `center/cover no-repeat url("${url}")`;
    return BACKGROUNDS.forest;
  }
  return BACKGROUNDS[setting] ?? BACKGROUNDS.forest;
}

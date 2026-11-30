/**
 * Pictures and sounds the user uploads: wallpapers for the timer, and their
 * own alarms.
 *
 * These stay on the device. Everything else in the app syncs as a small JSON
 * record through D1, and a two-megabyte photo does not belong in that pipe —
 * the server would reject it and every device would pay for it on every pull.
 * What syncs is the reference ("custom:<id>"); the file itself lives in this
 * browser's IndexedDB. Open the account on another device and the setting
 * points at a file that is not there, so every reader falls back to a built-in.
 */
import { db } from './db';
import { uuid } from './id';

export type MediaKind = 'image' | 'sound';

export interface MediaRow {
  id: string;
  kind: MediaKind;
  name: string;
  type: string;
  size: number;
  addedAt: number;
  blob: Blob;
}

/** What a settings field stores. */
export const mediaRef = (id: string) => `custom:${id}`;
export const mediaId = (ref: string | undefined) => (ref?.startsWith('custom:') ? ref.slice(7) : null);
export const isMediaRef = (ref: string | undefined) => mediaId(ref) !== null;

/** Generous enough for a phone photo or a short alarm, mean enough to protect the device. */
export const LIMITS: Record<MediaKind, number> = { image: 6 * 1024 * 1024, sound: 3 * 1024 * 1024 };
export type AddError = 'type' | 'size' | null;

const ACCEPT: Record<MediaKind, RegExp> = { image: /^image\//, sound: /^audio\// };

export async function addMedia(kind: MediaKind, file: File): Promise<{ id: string } | { error: AddError }> {
  if (!ACCEPT[kind].test(file.type)) return { error: 'type' };
  if (file.size > LIMITS[kind]) return { error: 'size' };
  const row: MediaRow = { id: uuid(), kind, name: file.name.replace(/\.[^.]+$/, '').slice(0, 40), type: file.type, size: file.size, addedAt: Date.now(), blob: file };
  await db.media.put(row);
  return { id: row.id };
}

export async function listMedia(kind: MediaKind): Promise<Omit<MediaRow, 'blob'>[]> {
  const rows = await db.media.where('kind').equals(kind).toArray();
  return rows.sort((a, b) => b.addedAt - a.addedAt).map(({ blob: _blob, ...rest }) => rest);
}

export const removeMedia = (id: string) => db.media.delete(id);

/**
 * A URL for one upload, created once and kept. Object URLs live until the page
 * goes away; handing the same one back keeps an <img> from flickering every
 * render and keeps a sound from being re-read on every alarm.
 */
const urls = new Map<string, string>();
export async function mediaURL(id: string): Promise<string | null> {
  const cached = urls.get(id);
  if (cached) return cached;
  const row = await db.media.get(id);
  if (!row) return null;
  const url = URL.createObjectURL(row.blob);
  urls.set(id, url);
  return url;
}

/** Forget a URL once its file is gone, so the blob can be freed. */
export function forgetMediaURL(id: string) {
  const url = urls.get(id);
  if (!url) return;
  URL.revokeObjectURL(url);
  urls.delete(id);
}

/** Delete an upload and release its URL. */
export async function deleteMedia(id: string) {
  forgetMediaURL(id);
  await removeMedia(id);
}

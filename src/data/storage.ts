// 端末内の保存。すべて eventId ごとに分け、他の併せと混ざらないようにする。
import type { EventFile } from '../model/types.ts';

const PREFIX = 'awase:';

function get<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function set(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* 容量不足などは無視（表示は続ける） */
  }
}
function del(key: string) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* noop */
  }
}

// 参加者の「自分」選択（表示フィルター。本人確認ではない）
export interface Selection {
  personId: string | null;
}
export function loadSelection(eventId: string): Selection {
  return get<Selection>(`sel:${eventId}`) ?? { personId: null };
}
export function saveSelection(eventId: string, sel: Selection) {
  set(`sel:${eventId}`, sel);
}

// 最後に確認できた公開データ（取得できないときの参考表示用）
export interface CachedFile {
  file: EventFile;
  fetchedAt: number;
}
export function loadCache(eventId: string): CachedFile | null {
  const c = get<CachedFile>(`cache:${eventId}`);
  return c && c.file?.eventId === eventId ? c : null;
}
export function saveCache(eventId: string, c: CachedFile) {
  set(`cache:${eventId}`, c);
}
/** 公開終了時：アプリ内で保持している予定と選択を消す */
export function purgeEvent(eventId: string) {
  del(`cache:${eventId}`);
  del(`sel:${eventId}`);
}

// この端末で確認したスプレッドシート（管理用）
export interface RecentSheet {
  sheetId: string;
  name: string;
  date: string;
  openedAt: number;
}
const SHEET_ID_RE = /^[A-Za-z0-9_-]{20,100}$/;
export function loadRecentSheets(): RecentSheet[] {
  return (get<RecentSheet[]>('recent-sheets') ?? []).filter((r) => SHEET_ID_RE.test(r.sheetId));
}
export function touchRecentSheet(r: Omit<RecentSheet, 'openedAt'>) {
  const list = loadRecentSheets().filter((x) => x.sheetId !== r.sheetId);
  list.unshift({ ...r, openedAt: Date.now() });
  set('recent-sheets', list.slice(0, 20));
}
export function removeRecentSheet(sheetId: string) {
  set('recent-sheets', loadRecentSheets().filter((x) => x.sheetId !== sheetId));
}

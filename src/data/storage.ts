// 端末内の保存。すべて eventId ごとに分け、他の併せと混ざらないようにする。
import { isEventId } from '../model/ids.ts';
import type { EventFile, Plan } from '../model/types.ts';

const PREFIX = 'awase:';
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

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

// 管理者の下書き（明示的に保存したときだけ。期限つき）
export interface Draft {
  eventId: string;
  baseRevision: number;
  plan: Plan;
  savedAt: number;
  expiresAt: number;
}
export function loadDraft(eventId: string, now = Date.now()): Draft | null {
  const d = get<Draft>(`draft:${eventId}`);
  if (!d || d.eventId !== eventId) return null;
  if (d.expiresAt <= now) {
    del(`draft:${eventId}`);
    return null;
  }
  return d;
}
export function saveDraft(eventId: string, baseRevision: number, plan: Plan, now = Date.now()): Draft {
  const d: Draft = { eventId, baseRevision, plan, savedAt: now, expiresAt: now + DRAFT_TTL_MS };
  set(`draft:${eventId}`, d);
  return d;
}
export function deleteDraft(eventId: string) {
  del(`draft:${eventId}`);
}

// 管理者の提出状況
export interface Submission {
  revision: number;
  json: string;
  createdAt: number;
  /** 管理者が「GitHubに提出した」と記録したか */
  submitted: boolean;
}
export function loadSubmission(eventId: string): Submission | null {
  return get<Submission>(`sub:${eventId}`);
}
export function saveSubmission(eventId: string, s: Submission | null) {
  if (s) set(`sub:${eventId}`, s);
  else del(`sub:${eventId}`);
}

// この端末の最近の併せ（管理用）
export interface RecentEvent {
  eventId: string;
  name: string;
  date: string;
  openedAt: number;
}
export function loadRecent(): RecentEvent[] {
  return (get<RecentEvent[]>('recent') ?? []).filter((r) => isEventId(r.eventId));
}
export function touchRecent(r: Omit<RecentEvent, 'openedAt'>) {
  const list = loadRecent().filter((x) => x.eventId !== r.eventId);
  list.unshift({ ...r, openedAt: Date.now() });
  set('recent', list.slice(0, 20));
}
export function removeRecent(eventId: string) {
  set('recent', loadRecent().filter((x) => x.eventId !== eventId));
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

// Googleスプレッドシート（リンクを知っている全員が閲覧可）を読む loader。
import type { FeedIssue, Loader } from '../data/poller.ts';
import { normalizePlan } from '../model/serialize.ts';
import { SCHEMA_VERSION, type EventFile } from '../model/types.ts';
import { parseCsv } from './csv.ts';
import { parseSheetTables, stableId, type SheetTables } from './parseSheet.ts';
import { TABS, type TabKey } from './template.ts';
import { gvizCsvUrl, isSheetId } from './url.ts';

/** 端末内の保存キー（選択や前回の内容を併せごとに分ける） */
export const sheetKey = (sheetId: string) => `sheet:${sheetId}`;

class SheetHttpError extends Error {
  constructor(
    readonly kind: 'not-found' | 'not-shared',
    message: string,
  ) {
    super(message);
  }
}

async function fetchTab(fetchImpl: typeof fetch, sheetId: string, tab: string, signal: AbortSignal): Promise<string[][]> {
  const res = await fetchImpl(gvizCsvUrl(sheetId, tab), { cache: 'no-store', signal, credentials: 'omit' });
  if (res.status === 404) throw new SheetHttpError('not-found', 'シートが見つかりません');
  if (res.status === 401 || res.status === 403) throw new SheetHttpError('not-shared', '共有の設定で読めません');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  const text = await res.text();
  // 共有されていないシートはログイン画面などのHTMLが返る
  if (/text\/html/i.test(type) || /^\s*<(!doctype|html)/i.test(text)) throw new SheetHttpError('not-shared', '共有の設定で読めません');
  return parseCsv(text);
}

/**
 * 4つのタブを読み、予定データにする。内容が変わるたびに、この端末の中で版番号を1つ増やす
 * （シートには版番号がないため。「データ更新時刻」は変化に気づいた時刻）。
 */
export function sheetLoader(sheetId: string, seed: EventFile | null = null): Loader {
  if (!isSheetId(sheetId)) throw new Error('シートIDが不正です');
  // 前回この端末で確認した内容から続きの版番号を数える（再読込で版が戻らないように）
  let lastHash = seed ? stableId('h', seed.status === 'closed' ? 'closed' : JSON.stringify(normalizePlan(seed.plan))) : '';
  let revision = seed?.revision ?? 0;
  let detectedAt = seed?.updatedAt ?? '';
  return async ({ signal, fetchImpl, now }) => {
    let tables: SheetTables;
    try {
      const keys = Object.keys(TABS) as TabKey[];
      const data = await Promise.all(keys.map((k) => fetchTab(fetchImpl, sheetId, TABS[k], signal)));
      tables = Object.fromEntries(keys.map((k, i) => [k, data[i]])) as SheetTables;
    } catch (e) {
      if (e instanceof SheetHttpError) return { kind: 'error', error: e.kind, detail: e.message };
      throw e;
    }
    const r = parseSheetTables(tables);
    const issues: FeedIssue[] = r.issues;
    if (!r.plan && !r.closed) return { kind: 'error', error: 'invalid', detail: 'シートの書き方に問題があり、予定を読み込めません', issues };
    const content = r.closed ? 'closed' : JSON.stringify(normalizePlan(r.plan!));
    const hash = stableId('h', content);
    if (hash !== lastHash) {
      lastHash = hash;
      revision++;
      detectedAt = new Date(now).toISOString();
    }
    const head = { schemaVersion: SCHEMA_VERSION, eventId: sheetKey(sheetId), revision, baseRevision: revision - 1, updatedAt: detectedAt };
    const file: EventFile = r.closed ? { ...head, status: 'closed' } : { ...head, status: 'live', plan: normalizePlan(r.plan!) };
    return { kind: 'ok', file, issues };
  };
}

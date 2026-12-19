// 公開用JSONの自動取得。
// 初回・前面復帰・通信復旧・手動で取得し、前面表示中は30秒ごとに再確認する。
import { eventJsonPath, isEventId } from '../model/ids.ts';
import { parseEventFile } from '../model/parse.ts';
import type { EventFile } from '../model/types.ts';

export type FeedError = 'not-found' | 'unavailable' | 'invalid' | 'mismatch' | 'not-shared';

/** 読み込みの注意（スプレッドシートの書式の崩れなど）。参加者の画面は壊さずに表示を続ける */
export interface FeedIssue {
  level: 'error' | 'warning';
  message: string;
  tab?: string;
  row?: number;
}

/** データの読み込み方法。GitHub Pages のJSON（既定）とスプレッドシートで差し替える */
export type LoadResult =
  | { kind: 'ok'; file: EventFile; issues?: FeedIssue[] }
  | { kind: 'error'; error: FeedError; detail?: string; issues?: FeedIssue[] };
export type Loader = (ctx: { signal: AbortSignal; fetchImpl: typeof fetch; now: number }) => Promise<LoadResult>;

/** 既定：GitHub Pages で配信した events/<eventId>.json を読む */
export function jsonLoader(baseUrl: string, eventId: string): Loader {
  const url = eventJsonPath(baseUrl, eventId);
  if (!url) throw new Error('eventId が不正です');
  return async ({ signal, fetchImpl, now }) => {
    const res = await fetchImpl(`${url}?t=${now}`, { cache: 'no-store', signal });
    if (res.status === 404) return { kind: 'error', error: 'not-found' };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    let file: EventFile;
    try {
      file = parseEventFile(body);
    } catch (e) {
      return { kind: 'error', error: 'invalid', detail: (e as Error).message };
    }
    if (file.eventId !== eventId) return { kind: 'error', error: 'mismatch', detail: '別の併せのデータを受信しました' };
    return { kind: 'ok', file };
  };
}

export interface FeedState {
  eventId: string;
  file: EventFile | null;
  /** 直前の版（変更案内用） */
  previous: EventFile | null;
  /** 最後に取得を試みて成功した時刻 */
  lastFetchedAt: number | null;
  /** 最後に試した時刻 */
  lastAttemptAt: number | null;
  error: FeedError | null;
  errorDetail?: string;
  /** 取得中の版と同じ revision で内容が違うものを受信した（管理者の確認用） */
  sameRevisionConflict: EventFile | null;
  /** 端末に保存していた版を表示しているか */
  fromCache: boolean;
  /** 最後に読み込んだときの注意 */
  issues: FeedIssue[];
  loading: boolean;
}

export interface PollerOptions {
  baseUrl: string;
  intervalMs?: number;
  maxIntervalMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** 前面表示かどうか（テストで差し替え可能） */
  isVisible?: () => boolean;
  initial?: { file: EventFile; fetchedAt: number } | null;
  /** 読み込み方法。省略時は baseUrl の events/<eventId>.json */
  loader?: Loader;
}

export class EventPoller {
  readonly eventId: string;
  private opts: Required<Omit<PollerOptions, 'initial' | 'loader'>>;
  private loader: Loader;
  private state: FeedState;
  private listeners = new Set<(s: FeedState) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private controller: AbortController | null = null;
  private failures = 0;
  private running = false;
  private generation = 0;

  /** eventId：既定の読み込みでは併せのUUID。loader を渡す場合は端末内の保存キー（例：sheet:<id>） */
  constructor(eventId: string, options: PollerOptions) {
    if (!options.loader && !isEventId(eventId)) throw new Error('eventId が不正です');
    this.eventId = eventId;
    this.loader = options.loader ?? jsonLoader(options.baseUrl, eventId);
    this.opts = {
      baseUrl: options.baseUrl,
      intervalMs: options.intervalMs ?? 30_000,
      maxIntervalMs: options.maxIntervalMs ?? 5 * 60_000,
      fetchImpl: options.fetchImpl ?? ((...a) => fetch(...a)),
      now: options.now ?? (() => Date.now()),
      isVisible: options.isVisible ?? (() => typeof document === 'undefined' || document.visibilityState === 'visible'),
    };
    this.state = {
      eventId,
      file: options.initial?.file ?? null,
      previous: null,
      lastFetchedAt: options.initial?.fetchedAt ?? null,
      lastAttemptAt: null,
      error: null,
      sameRevisionConflict: null,
      fromCache: !!options.initial,
      loading: false,
      issues: [],
    };
  }

  getState(): FeedState {
    return this.state;
  }

  subscribe(fn: (s: FeedState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(patch: Partial<FeedState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  private onVisibility = () => {
    if (this.opts.isVisible()) {
      void this.refresh();
    } else {
      this.clearTimer();
    }
  };
  private onOnline = () => void this.refresh();

  start() {
    if (this.running) return;
    this.running = true;
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);
    if (typeof window !== 'undefined') window.addEventListener('online', this.onOnline);
    void this.refresh();
  }

  stop() {
    this.running = false;
    this.generation++;
    this.clearTimer();
    this.controller?.abort();
    this.controller = null;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    if (typeof window !== 'undefined') window.removeEventListener('online', this.onOnline);
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule() {
    this.clearTimer();
    if (!this.running || !this.opts.isVisible()) return;
    const delay = Math.min(this.opts.intervalMs * 2 ** this.failures, this.opts.maxIntervalMs);
    this.timer = setTimeout(() => void this.refresh(), delay);
  }

  currentDelay(): number {
    return Math.min(this.opts.intervalMs * 2 ** this.failures, this.opts.maxIntervalMs);
  }

  /** 今すぐ取得する。取得中のリクエストは中断する（タイマーは1本だけ） */
  async refresh(): Promise<void> {
    if (!this.running) return;
    this.clearTimer();
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    const gen = ++this.generation;
    const t = this.opts.now();
    this.emit({ loading: true, lastAttemptAt: t });
    try {
      const r = await this.loader({ signal: controller.signal, fetchImpl: this.opts.fetchImpl, now: t });
      if (gen !== this.generation) return; // 古い応答は捨てる
      if (r.kind === 'error') {
        this.failures++;
        this.emit({ loading: false, error: r.error, errorDetail: r.detail, issues: r.issues ?? this.state.issues });
        return;
      }
      this.failures = 0;
      this.accept(r.file, this.opts.now(), r.issues ?? []);
    } catch (e) {
      if ((e as Error).name === 'AbortError' || gen !== this.generation) return;
      this.failures++;
      this.emit({ loading: false, error: 'unavailable', errorDetail: (e as Error).message });
    } finally {
      if (gen === this.generation) {
        if (this.controller === controller) this.controller = null;
        this.schedule();
      }
    }
  }

  private accept(file: EventFile, at: number, issues: FeedIssue[]) {
    const cur = this.state.file;
    const base = { loading: false, error: null, errorDetail: undefined, lastFetchedAt: at, issues };
    const isNewer = !cur || file.revision > cur.revision || (this.state.fromCache && file.revision === cur.revision);
    if (isNewer) {
      // 新しい版だけに切り替える（キャッシュ表示中は同じ版でも確定させる）
      const changed = !cur || file.revision !== cur.revision;
      this.emit({ ...base, file, previous: changed ? cur : this.state.previous, fromCache: false, sameRevisionConflict: null });
      return;
    }
    if (file.revision === cur.revision) {
      const differs = JSON.stringify(file) !== JSON.stringify(cur);
      this.emit({ ...base, sameRevisionConflict: differs ? file : null });
      return;
    }
    // 古い版は無視して画面を戻さない
    this.emit({ ...base });
  }
}

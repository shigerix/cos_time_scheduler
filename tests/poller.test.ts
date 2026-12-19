// 参加者側の自動取得（EventPoller）。読み込み方法は差し替えられるので、ここでは単純な loader で確かめる。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventPoller, type LoadResult, type Loader } from '../src/data/poller.ts';
import { normalizePlan } from '../src/model/serialize.ts';
import type { EventFile, Plan } from '../src/model/types.ts';
import { A, B, moveSlot } from './helpers.ts';

const live = (key: string, plan: Plan, revision: number): EventFile => ({
  schemaVersion: 1,
  eventId: key,
  revision,
  baseRevision: revision - 1,
  updatedAt: '2027-05-16T01:00:00.000Z',
  status: 'live',
  plan: normalizePlan(plan),
});
const closed = (key: string, revision: number): EventFile => ({ schemaVersion: 1, eventId: key, revision, baseRevision: revision - 1, updatedAt: '2027-05-16T02:00:00.000Z', status: 'closed' });

type Step = LoadResult | Error | (() => Promise<LoadResult>);
/** 呼ばれるたびに次の結果を返す（最後のものは繰り返す） */
function queue(steps: Step[]) {
  const calls: { now: number }[] = [];
  const loader: Loader = async ({ now, signal }) => {
    calls.push({ now });
    const next = steps.length > 1 ? steps.shift()! : steps[0];
    if (next instanceof Error) throw next;
    if (typeof next === 'function') {
      const r = await next();
      if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      return r;
    }
    return next;
  };
  return { loader, calls };
}
const ok = (file: EventFile, issues = []): LoadResult => ({ kind: 'ok', file, issues });
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
};
const KEY = 'sheet:aaaaaaaaaaaaaaaaaaaaaaaa';
const v1 = live(KEY, A(), 1);
const v2 = live(KEY, moveSlot(A(), 'S3', 10), 2);

describe('EventPoller', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('30秒ごとに再確認する（手動更新でもタイマーは1本）', async () => {
    const q = queue([ok(v1)]);
    const p = new EventPoller(KEY, { loader: q.loader, isVisible: () => true });
    p.start();
    await flush();
    expect(p.getState().file?.revision).toBe(1);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(q.calls.length).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(q.calls.length).toBe(2);
    void p.refresh();
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(q.calls.length).toBe(4);
    p.stop();
  });

  it('新しい版だけに切り替え、直前の版を残す', async () => {
    const q = queue([ok(v1), ok(v2)]);
    const p = new EventPoller(KEY, { loader: q.loader, isVisible: () => true });
    p.start();
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(p.getState().file?.revision).toBe(2);
    expect(p.getState().previous?.revision).toBe(1);
    p.stop();
  });

  it('T15 古い版では戻らない。読めないときは前の版を保ち、注意も残す', async () => {
    const issues = [{ level: 'error' as const, message: '基本タブの開催日が読めません', tab: '基本', row: 4 }];
    const q = queue([ok(v2), ok(v1), { kind: 'error', error: 'invalid', issues }]);
    const p = new EventPoller(KEY, { loader: q.loader, isVisible: () => true });
    p.start();
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(p.getState().file?.revision).toBe(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(p.getState().error).toBe('invalid');
    expect(p.getState().issues).toEqual(issues);
    expect(p.getState().file?.revision).toBe(2);
    p.stop();
  });

  it('T15 終了版を受け取ると closed に切り替わる', async () => {
    const q = queue([ok(v2), ok(closed(KEY, 3))]);
    const p = new EventPoller(KEY, { loader: q.loader, isVisible: () => true });
    p.start();
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(p.getState().file?.status).toBe('closed');
    p.stop();
  });

  it('T10 失敗が続くと間隔を延ばし、復帰後は新しい版に追従して間隔も戻る', async () => {
    const q = queue([{ kind: 'error', error: 'not-found' }, new TypeError('Failed to fetch'), new TypeError('Failed to fetch'), ok(v1)]);
    const p = new EventPoller(KEY, { loader: q.loader, isVisible: () => true });
    p.start();
    await flush();
    expect(p.getState().error).toBe('not-found');
    expect(p.currentDelay()).toBe(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(p.getState().error).toBe('unavailable');
    expect(p.currentDelay()).toBe(120_000);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(p.currentDelay()).toBe(240_000);
    await vi.advanceTimersByTimeAsync(240_000);
    expect(p.getState().error).toBeNull();
    expect(p.getState().file?.revision).toBe(1);
    expect(p.currentDelay()).toBe(30_000);
    p.stop();
  });

  it('非表示中は定期取得を止め、前面復帰と通信復旧で取得する', async () => {
    let visible = true;
    const q = queue([ok(v1)]);
    const p = new EventPoller(KEY, { loader: q.loader, isVisible: () => visible });
    p.start();
    await flush();
    visible = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(q.calls.length).toBe(1);
    visible = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(q.calls.length).toBe(2);
    window.dispatchEvent(new Event('online'));
    await flush();
    expect(q.calls.length).toBe(3);
    p.stop();
  });

  it('T07 併せを切り替えたら、遅れて届いた前の併せの応答は捨てる', async () => {
    let resolveA: (r: LoadResult) => void = () => {};
    const slow = queue([() => new Promise<LoadResult>((r) => (resolveA = r))]);
    const pa = new EventPoller('sheet:A', { loader: slow.loader, isVisible: () => true });
    const states: string[] = [];
    pa.subscribe((s) => s.file && states.push(s.file.eventId));
    pa.start();
    pa.stop();
    const pb = new EventPoller('sheet:B', { loader: queue([ok(live('sheet:B', B(), 1))]).loader, isVisible: () => true });
    pb.start();
    await flush();
    resolveA(ok(live('sheet:A', A(), 1)));
    await flush();
    expect(states).toEqual([]);
    expect(pb.getState().file?.eventId).toBe('sheet:B');
    pb.stop();
  });
});

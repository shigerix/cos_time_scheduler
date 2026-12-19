// 参加者側の自動取得。T07・T10・T12・T15 の取得部分
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventPoller } from '../src/data/poller.ts';
import { buildClosedFile, buildLiveFile } from '../src/model/serialize.ts';
import { shiftSlots } from '../src/model/shift.ts';
import { A, B, EVENT_A, EVENT_B } from './helpers.ts';

type Resp = { status: number; body?: unknown } | Error | (() => Promise<Response>);

function mockFetch(queue: Resp[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    if (next instanceof Error) throw next;
    if (typeof next === 'function') return next();
    return new Response(next.body === undefined ? '' : JSON.stringify(next.body), { status: next.status });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
};

const v1 = buildLiveFile(EVENT_A, A(), 0);
const v2 = buildLiveFile(EVENT_A, shiftSlots(A(), 'S3', 'one', 10).plan, 1);

describe('EventPoller', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('cache: no-store で取得し、30秒ごとに再確認する（タイマーは1本）', async () => {
    const m = mockFetch([{ status: 200, body: v1 }]);
    const p = new EventPoller(EVENT_A, { baseUrl: '/repo/', fetchImpl: m.fn, isVisible: () => true });
    p.start();
    await flush();
    expect(m.calls[0].url).toMatch(new RegExp(`^/repo/events/${EVENT_A}\\.json\\?t=\\d+$`));
    expect(m.calls[0].init?.cache).toBe('no-store');
    expect(p.getState().file?.revision).toBe(1);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(m.calls.length).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(m.calls.length).toBe(2);
    void p.refresh(); // 手動更新でもタイマーは重複しない
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(m.calls.length).toBe(4);
    p.stop();
  });

  it('T12 新しい版だけに切り替え、直前の版を残す', async () => {
    const m = mockFetch([{ status: 200, body: v1 }, { status: 200, body: v2 }]);
    const p = new EventPoller(EVENT_A, { baseUrl: '/', fetchImpl: m.fn, isVisible: () => true });
    p.start();
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(p.getState().file?.revision).toBe(2);
    expect(p.getState().previous?.revision).toBe(1);
    p.stop();
  });

  it('T15 古い版では画面を戻さない。壊れたデータは「確認できません」で前の版を保つ', async () => {
    const m = mockFetch([{ status: 200, body: v2 }, { status: 200, body: v1 }, { status: 200, body: { hello: 1 } }]);
    const p = new EventPoller(EVENT_A, { baseUrl: '/', fetchImpl: m.fn, isVisible: () => true });
    p.start();
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(p.getState().file?.revision).toBe(2);
    expect(p.getState().error).toBeNull();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(p.getState().error).toBe('invalid');
    expect(p.getState().file?.revision).toBe(2);
    p.stop();
  });

  it('T15 終了版を正常に受け取ると closed に切り替わる', async () => {
    const m = mockFetch([{ status: 200, body: v2 }, { status: 200, body: buildClosedFile(EVENT_A, 2) }]);
    const p = new EventPoller(EVENT_A, { baseUrl: '/', fetchImpl: m.fn, isVisible: () => true });
    p.start();
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(p.getState().file?.status).toBe('closed');
    p.stop();
  });

  it('初回404は not-found、通信失敗は unavailable。失敗が続くと間隔を延ばす', async () => {
    const m = mockFetch([{ status: 404 }, new TypeError('Failed to fetch'), new TypeError('Failed to fetch'), { status: 200, body: v1 }]);
    const p = new EventPoller(EVENT_A, { baseUrl: '/', fetchImpl: m.fn, isVisible: () => true });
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
    // T10 復帰後は新しい版に追従し、間隔も戻る
    expect(p.getState().error).toBeNull();
    expect(p.getState().file?.revision).toBe(1);
    expect(p.currentDelay()).toBe(30_000);
    p.stop();
  });

  it('非表示中は定期取得を止め、前面復帰で取得する', async () => {
    let visible = true;
    const m = mockFetch([{ status: 200, body: v1 }]);
    const p = new EventPoller(EVENT_A, { baseUrl: '/', fetchImpl: m.fn, isVisible: () => visible });
    p.start();
    await flush();
    visible = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(m.calls.length).toBe(1);
    visible = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(m.calls.length).toBe(2);
    window.dispatchEvent(new Event('online'));
    await flush();
    expect(m.calls.length).toBe(3);
    p.stop();
  });

  it('T07 併せを切り替えたら、遅れて届いた前の併せの応答は捨てる', async () => {
    let resolveA: (r: Response) => void = () => {};
    const slowA = mockFetch([() => new Promise<Response>((r) => (resolveA = r))]);
    const pa = new EventPoller(EVENT_A, { baseUrl: '/', fetchImpl: slowA.fn, isVisible: () => true });
    const states: string[] = [];
    pa.subscribe((s) => s.file && states.push(s.file.eventId));
    pa.start();
    pa.stop(); // 画面がBへ移った
    const pb = new EventPoller(EVENT_B, { baseUrl: '/', fetchImpl: mockFetch([{ status: 200, body: buildLiveFile(EVENT_B, B(), 0) }]).fn, isVisible: () => true });
    pb.start();
    await flush();
    resolveA(new Response(JSON.stringify(v1), { status: 200 }));
    await flush();
    expect(states).toEqual([]);
    expect(pb.getState().file?.eventId).toBe(EVENT_B);
    pb.stop();
  });

  it('別の併せのJSONが返ってきたら採用しない', async () => {
    const m = mockFetch([{ status: 200, body: buildLiveFile(EVENT_B, B(), 0) }]);
    const p = new EventPoller(EVENT_A, { baseUrl: '/', fetchImpl: m.fn, isVisible: () => true });
    p.start();
    await flush();
    expect(p.getState().file).toBeNull();
    expect(p.getState().error).toBe('mismatch');
    p.stop();
  });

  it('同じ版で内容が違うものは切り替えず、管理者向けに記録する', async () => {
    const tampered = { ...v1, updatedAt: '2030-01-01T00:00:00.000Z' };
    const m = mockFetch([{ status: 200, body: v1 }, { status: 200, body: tampered }]);
    const p = new EventPoller(EVENT_A, { baseUrl: '/', fetchImpl: m.fn, isVisible: () => true });
    p.start();
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(p.getState().file?.updatedAt).toBe(v1.updatedAt);
    expect(p.getState().sameRevisionConflict?.updatedAt).toBe('2030-01-01T00:00:00.000Z');
    p.stop();
  });

  it('不正なeventIdではそもそも作れない', () => {
    expect(() => new EventPoller('../../x', { baseUrl: '/' })).toThrow();
  });
});

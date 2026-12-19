// スプレッドシート版の画面（jsdom）
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import type { SheetTables } from '../src/sheet/parseSheet.ts';
import { at } from './helpers.ts';
import { SHEET_ID, fixtureTables } from './sheet-helpers.ts';

let tables: SheetTables;
let mode: 'ok' | 'html' | 'down' = 'ok';

function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (!url.startsWith(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?`)) return new Response('', { status: 404 });
      if (mode === 'down') throw new TypeError('Failed to fetch');
      if (mode === 'html') return new Response('<html>sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      const tab = decodeURIComponent(/sheet=([^&]+)/.exec(url)![1]);
      const map: Record<string, string[][]> = { 基本: tables.basic, 会場: tables.venue, 参加者: tables.people, 予定: tables.slots };
      const csv = map[tab].map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
      return new Response(csv, { status: 200, headers: { 'content-type': 'text/csv' } });
    }),
  );
}
const settle = async (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const open = (hash: string) => {
  window.location.hash = hash;
  return render(<App />);
};
function setSlot(id: string, col: string, v: string) {
  const ci = tables.slots[0].indexOf(col);
  tables.slots.find((r) => r[0] === id)![ci] = v;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(at('10:18'));
  localStorage.clear();
  tables = JSON.parse(JSON.stringify(fixtureTables()));
  mode = 'ok';
  installFetch();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('参加者画面（シート）', () => {
  it('T01 シートの記入例で、ミナの最初の画面が出る', async () => {
    localStorage.setItem(`awase:sel:sheet:${SHEET_ID}`, JSON.stringify({ personId: 'P01' }));
    open(`#/s/${SHEET_ID}`);
    await settle();
    expect(document.querySelector('.now-status')!.textContent).toBe('今は出番なし　次の撮影まで 12分');
    const next = document.querySelector('.next-card')!.textContent!;
    expect(next).toContain('10:30–10:50　白ホリ');
    expect(next).toContain('アオ（ミナ）・レン（ユキ）');
    expect(next).toContain('カメラマン　サト');
    expect(screen.getByText('内容の版')).toBeTruthy();
  });

  it('シートを直すと、同じURLのまま30秒後の確認で切り替わり、変更を案内する', async () => {
    localStorage.setItem(`awase:sel:sheet:${SHEET_ID}`, JSON.stringify({ personId: 'P01' }));
    open(`#/s/${SHEET_ID}`);
    await settle();
    setSlot('S03', '開始', '10:40');
    setSlot('S03', '終了', '11:00');
    setSlot('S03', 'ブース', '黒ホリ');
    await settle(30_000);
    expect(screen.getByText('次の撮影が10分遅れます（10:40–11:00）。移動先は黒ホリです')).toBeTruthy();
    expect(screen.getByText('第2版', { exact: true })).toBeTruthy();
  });

  it('書き方の崩れた行があっても、ほかの予定は表示して一言知らせる', async () => {
    setSlot('S04', '開始', 'あとで');
    open(`#/s/${SHEET_ID}`);
    await settle();
    expect(screen.getByRole('heading', { name: '全体の予定' })).toBeTruthy();
    expect(document.querySelector('[data-slot-id="S03"]')).toBeTruthy();
    expect(document.querySelector('[data-slot-id="S04"]')).toBeNull();
    expect(screen.getByText(/シートの一部（1か所）を読み込めなかった/)).toBeTruthy();
  });

  it('直したあとに壊れても、前に読めた内容を表示し続ける', async () => {
    open(`#/s/${SHEET_ID}`);
    await settle();
    tables.basic[3][1] = '';
    await settle(30_000);
    expect(document.querySelector('[data-slot-id="S03"]')).toBeTruthy();
    expect(screen.getByText(/最新版を確認できません/)).toBeTruthy();
  });

  it('共有されていないシートは、主催者に共有設定を確かめてもらう案内', async () => {
    mode = 'html';
    open(`#/s/${SHEET_ID}`);
    await settle();
    expect(screen.getByText(/シートの共有設定（リンクを知っている全員が閲覧可）/)).toBeTruthy();
  });

  it('公開状態を「終了」にすると、終了を表示して端末の予定を消す', async () => {
    open(`#/s/${SHEET_ID}`);
    await settle();
    expect(localStorage.getItem(`awase:cache:sheet:${SHEET_ID}`)).toBeTruthy();
    tables.basic[7][1] = '終了';
    await settle(30_000);
    expect(screen.getByText('この併せの公開は終了しました')).toBeTruthy();
    expect(localStorage.getItem(`awase:cache:sheet:${SHEET_ID}`)).toBeNull();
  });

  it('再読込しても版が戻らず、前回の内容から表示する', async () => {
    open(`#/s/${SHEET_ID}`);
    await settle();
    setSlot('S03', 'タイトル', 'ペア撮影（変更）');
    await settle(30_000);
    expect(screen.getByText('第2版', { exact: true })).toBeTruthy();
    cleanup();
    open(`#/s/${SHEET_ID}`);
    await settle();
    expect(screen.getByText('第2版', { exact: true })).toBeTruthy();
  });
});

describe('管理者：シートの確認', () => {
  it('管理トップでURLを貼ると確認画面へ。ウェブに公開のURLは断る', async () => {
    open('#/admin');
    await settle();
    const input = screen.getByLabelText('スプレッドシートのURL');
    fireEvent.change(input, { target: { value: 'https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pubhtml' } });
    fireEvent.click(screen.getByRole('button', { name: '確認する' }));
    expect(screen.getByText(/「ウェブに公開」のURLは使えません/)).toBeTruthy();
    fireEvent.change(input, { target: { value: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=0` } });
    fireEvent.click(screen.getByRole('button', { name: '確認する' }));
    expect(window.location.hash).toBe(`#/sheet/${SHEET_ID}`);
    expect(screen.getByRole('link', { name: 'Excel形式のテンプレ' }).getAttribute('href')).toBe(`${import.meta.env.BASE_URL}template/awase-template.xlsx`);
  });

  it('行番号つきの直してほしいところ、重なり、参加者用URLを出す', async () => {
    setSlot('S02', '開始', 'あとで');
    setSlot('S04', 'ブース', '白ホリ'); // S03 と同じブースで重なる
    open(`#/sheet/${SHEET_ID}`);
    await settle();
    expect(screen.getByText('予定タブ 3行目：開始時刻が読めません（例：10:30）')).toBeTruthy();
    expect(screen.getByText(/同じブース「白ホリ」で重なっています/)).toBeTruthy();
    expect(screen.getByText(new RegExp(`#/s/${SHEET_ID}$`))).toBeTruthy();
    expect(screen.getByRole('link', { name: 'シートを開く' }).getAttribute('href')).toBe(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`);
  });

  it('共有されていなければ、共有の手順を出す', async () => {
    mode = 'html';
    open(`#/sheet/${SHEET_ID}`);
    await settle();
    expect(screen.getByText('シートを読めません。共有の設定を確認してください。')).toBeTruthy();
    expect(screen.getByText(/「リンクを知っている全員」にし、役割を「閲覧者」/)).toBeTruthy();
  });

  it('不正なシートIDのURLでは読みに行かない', async () => {
    open('#/s/abc');
    await settle();
    expect(screen.getByText(/URLのシートIDが正しくありません/)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
});

// スプレッドシート版の画面（jsdom）
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import type { SheetTables } from '../src/sheet/parseSheet.ts';
import { at } from './helpers.ts';
import { SHEET_ID, fixtureTables } from './sheet-helpers.ts';

let tables: SheetTables;
let mode: 'ok' | 'html' | 'down' = 'ok';
/** 2つ目の併せ（同名のミナがいる別の併せ） */
const SHEET_B = '1ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210_-zz';
const tablesB: SheetTables = {
  basic: [['項目', '内容'], ['テンプレ版', '1'], ['併せ名', '霞の森併せ'], ['開催日', '2027/5/16'], ['開始', '12:00'], ['終了', '15:00']],
  venue: [['スタジオ', 'ブース'], ['スタジオ霞', '森']],
  people: [['ID', '活動名', '役割', 'キャラ'], ['P01', 'ミナ', 'レイヤー', 'ホシ'], ['P02', 'カイ', 'カメラマン', '']],
  slots: [['ID', '開始', '終了', '種別', 'タイトル', 'スタジオ', 'ブース', '出演', 'カメラマン'], ['B1', '13:00', '13:30', '撮影', '森ソロ', 'スタジオ霞', '森', 'ミナ', 'カイ']],
};

function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const id = /spreadsheets\/d\/([^/]+)\/gviz\/tq\?/.exec(url)?.[1];
      if (id !== SHEET_ID && id !== SHEET_B) return new Response('', { status: 404 });
      if (mode === 'down') throw new TypeError('Failed to fetch');
      const t = id === SHEET_B ? tablesB : tables;
      if (mode === 'html') return new Response('<html>sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      const tab = decodeURIComponent(/sheet=([^&]+)/.exec(url)![1]);
      const map: Record<string, string[][]> = { 基本: t.basic, 会場: t.venue, 参加者: t.people, 予定: t.slots };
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


describe('参加者画面（共通の動き）', () => {
  it('初回は全体を表示し、自分を選ぶと自分の予定になる。選択は端末と併せごとに保存', async () => {
    open(`#/s/${SHEET_ID}`);
    await settle();
    expect(screen.getByRole('heading', { name: '全体の予定' })).toBeTruthy();
    expect(screen.getByText('2027年5月16日（日） / スタジオ月庭')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: '自分を選ぶ' })[0]);
    fireEvent.change(screen.getByRole('searchbox', { name: '検索' }), { target: { value: 'アオ' } });
    fireEvent.click(within(screen.getByRole('dialog', { name: '自分を選ぶ' })).getByRole('button', { name: /ミナ/ }));
    expect(screen.getByRole('heading', { name: '自分の予定 ・ ミナ（アオ役）' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: '画面切り替え' });
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['自分の予定', '全体', '参加者', '会場']);
    expect(JSON.parse(localStorage.getItem(`awase:sel:sheet:${SHEET_ID}`)!)).toEqual({ personId: 'P01' });
  });

  it('T01 ハルはS02進行中で、次はS04', async () => {
    localStorage.setItem(`awase:sel:sheet:${SHEET_ID}`, JSON.stringify({ personId: 'P05' }));
    open(`#/s/${SHEET_ID}`);
    await settle();
    expect(document.querySelector('.now-status')!.textContent).toContain('撮影中：ソロ（10:30まで）');
    expect(document.querySelector('.next-card')!.getAttribute('data-next-slot')).toBe('S04');
  });

  it('大人数は先頭3名と「ほか○名」。選択中の本人は省略しない', async () => {
    const extra = ['P06', 'P07', 'P08', 'P09'].map((id, i) => [id, `モブ${i}`, 'レイヤー', `役${i}`, '', '', '', '']);
    extra.forEach((row) => (tables.people[tables.people.findIndex((r) => r[0] === row[0])] = row));
    setSlot('S05', '出演', 'モブ0、モブ1、モブ2、モブ3、ミナ、ユキ、ナギ');
    localStorage.setItem(`awase:sel:sheet:${SHEET_ID}`, JSON.stringify({ personId: 'P03' }));
    open(`#/s/${SHEET_ID}`);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '全体' }));
    const card = document.querySelector('#slot-S05') as HTMLElement;
    expect(card.textContent).toContain('ソラ（ナギ）');
    fireEvent.click(within(card).getByRole('button', { name: 'ほか4名' }));
    expect(card.textContent).toContain('役3（モブ3）');
  });

  it('参加者をタップするとその人の予定。戻っても自分の設定は変わらない。SNSは同意済みだけ', async () => {
    localStorage.setItem(`awase:sel:sheet:${SHEET_ID}`, JSON.stringify({ personId: 'P01' }));
    open(`#/s/${SHEET_ID}`);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '参加者' }));
    expect(screen.getByRole('link', { name: 'X @mina_example' }).getAttribute('rel')).toBe('noopener noreferrer');
    fireEvent.click(screen.getByRole('button', { name: /ナギ/ }));
    expect(screen.getByRole('heading', { name: /ナギさんの予定/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '← 戻る' }));
    fireEvent.click(screen.getByRole('button', { name: '自分の予定' }));
    expect(screen.getByRole('heading', { name: '自分の予定 ・ ミナ（アオ役）' })).toBeTruthy();
  });

  it('T10 取得できない間は「確認できません」と最終取得時刻を出し、復帰後に追従する', async () => {
    open(`#/s/${SHEET_ID}`);
    await settle();
    mode = 'down';
    await settle(30_000);
    expect(screen.getByText(/最新版を確認できません。.*に確認した内容を参考として表示しています/)).toBeTruthy();
    mode = 'ok';
    setSlot('S03', 'タイトル', 'ペア撮影2');
    fireEvent.click(screen.getByRole('button', { name: '今すぐ更新' }));
    await settle();
    expect(screen.getByText('第2版', { exact: true })).toBeTruthy();
    expect(screen.queryByText(/最新版を確認できません/)).toBeNull();
  });

  it('T07 2つの併せを往復しても、設定と予定が混ざらない', async () => {
    localStorage.setItem(`awase:sel:sheet:${SHEET_ID}`, JSON.stringify({ personId: 'P01' }));
    open(`#/s/${SHEET_ID}`);
    await settle();
    await act(async () => {
      window.location.hash = `#/s/${SHEET_B}`;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await settle();
    expect(screen.getByRole('heading', { name: '霞の森併せ' })).toBeTruthy();
    expect(screen.queryByText('ペア撮影')).toBeNull();
    expect(screen.getByRole('heading', { name: '全体の予定' })).toBeTruthy();
    await act(async () => {
      window.location.hash = `#/s/${SHEET_ID}`;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await settle();
    expect(screen.getByRole('heading', { name: '自分の予定 ・ ミナ（アオ役）' })).toBeTruthy();
    expect(screen.queryByText('森ソロ')).toBeNull();
  });

  it('古いGitHub方式のURL（#/p/…）は案内だけ出して読みに行かない', async () => {
    open('#/p/11111111-1111-4111-8111-111111111111');
    await settle();
    expect(screen.getByText(/ページが見つかりません/)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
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

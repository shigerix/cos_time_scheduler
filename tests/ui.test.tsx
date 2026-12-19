// 画面の結合テスト（jsdom）。実ブラウザでの確認は e2e/ と docs/manual-checks.md を参照。
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { buildClosedFile, buildLiveFile } from '../src/model/serialize.ts';
import { shiftSlots } from '../src/model/shift.ts';
import type { EventFile } from '../src/model/types.ts';
import { A, B, EVENT_A, EVENT_B, at } from './helpers.ts';

let served: Record<string, EventFile | 404 | 'down'> = {};
let fetchCount = 0;

function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      fetchCount++;
      const id = /events\/([0-9a-f-]+)\.json/.exec(url)?.[1] ?? '';
      const v = served[id];
      if (v === 'down' ) throw new TypeError('Failed to fetch');
      if (!v || v === 404) return new Response('Not Found', { status: 404 });
      return new Response(JSON.stringify(v), { status: 200 });
    }),
  );
}

const v1 = buildLiveFile(EVENT_A, A(), 0, new Date('2027-05-01T00:00:00Z'));
const v2 = buildLiveFile(EVENT_A, shiftSlots(A(), 'S3', 'one', 10).plan, 1, new Date('2027-05-16T01:20:00Z'));

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function open(hash: string) {
  window.location.hash = hash;
  return render(<App />);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(at('10:18'));
  localStorage.clear();
  served = { [EVENT_A]: v1, [EVENT_B]: buildLiveFile(EVENT_B, B(), 0) };
  fetchCount = 0;
  installFetch();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('参加者画面', () => {
  it('初回は全体を表示し、上部に「自分を選ぶ」がある', async () => {
    open(`#/p/${EVENT_A}`);
    await settle();
    expect(screen.getByRole('heading', { name: '全体の予定' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: '自分を選ぶ' }).length).toBeGreaterThan(0);
    expect(screen.getByText('2027年5月16日（日） / スタジオ月庭')).toBeTruthy();
  });

  it('T01 ミナを選ぶと 10:18 の最初の画面に必要な情報が並ぶ', async () => {
    open(`#/p/${EVENT_A}`);
    await settle();
    fireEvent.click(screen.getAllByRole('button', { name: '自分を選ぶ' })[0]);
    fireEvent.change(screen.getByRole('searchbox', { name: '検索' }), { target: { value: 'アオ' } });
    fireEvent.click(within(screen.getByRole('dialog', { name: '自分を選ぶ' })).getByRole('button', { name: /ミナ/ }));
    expect(screen.getByRole('heading', { name: '自分の予定 ・ ミナ（アオ役）' })).toBeTruthy();
    const status = document.querySelector('.now-status')!;
    expect(status.textContent).toBe('今は出番なし　次の撮影まで 12分');
    const next = document.querySelector('.next-card') as HTMLElement;
    expect(next.textContent).toContain('10:30–10:50　白ホリ');
    expect(next.textContent).toContain('ペア撮影');
    expect(next.textContent).toContain('アオ（ミナ）・レン（ユキ）');
    expect(next.textContent).toContain('カメラマン　サト');
    expect(next.textContent).toContain('10:25までに入口側へ集合');
    const nav = screen.getByRole('navigation', { name: '画面切り替え' });
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['自分の予定', '全体', '参加者', '会場']);
    // 選択は端末と併せごとに保存される
    expect(JSON.parse(localStorage.getItem(`awase:sel:${EVENT_A}`)!)).toEqual({ personId: 'pe-mina' });
  });

  it('T01 ハルはS2進行中で、次はS4', async () => {
    localStorage.setItem(`awase:sel:${EVENT_A}`, JSON.stringify({ personId: 'pe-haru' }));
    open(`#/p/${EVENT_A}`);
    await settle();
    expect(document.querySelector('.now-status')!.textContent).toContain('撮影中：ソロ（10:30まで）');
    expect(document.querySelector('.next-card')!.getAttribute('data-next-slot')).toBe('S4');
    expect(document.querySelector('[data-slot-id="S1"]')).toBeTruthy();
  });

  it('自分に関係する枠がないときは案内と「全体を見る」', async () => {
    const p = A();
    p.people.push({ personId: 'pe-free', name: 'フリー', roles: ['camera'], characters: [], sns: [] });
    p.slots = p.slots.filter((s) => !s.forAll);
    served[EVENT_A] = buildLiveFile(EVENT_A, p, 0);
    localStorage.setItem(`awase:sel:${EVENT_A}`, JSON.stringify({ personId: 'pe-free' }));
    open(`#/p/${EVENT_A}`);
    await settle();
    expect(screen.getByText('あなたの予定はまだありません')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '全体を見る' }));
    expect(screen.getByRole('heading', { name: '全体の予定' })).toBeTruthy();
  });

  it('大人数は先頭3名と「ほか○名」。選択中の本人は省略しない', async () => {
    const p = A();
    const s5 = p.slots.find((s) => s.slotId === 'S5')!;
    for (let i = 0; i < 4; i++) {
      p.people.push({ personId: `pe-x${i}`, name: `モブ${i}`, roles: ['layer'], characters: [{ characterId: `ch-x${i}`, name: `役${i}` }], sns: [] });
      s5.performers.unshift({ personId: `pe-x${i}`, characterId: `ch-x${i}` });
    }
    served[EVENT_A] = buildLiveFile(EVENT_A, p, 0);
    localStorage.setItem(`awase:sel:${EVENT_A}`, JSON.stringify({ personId: 'pe-nagi' }));
    open(`#/p/${EVENT_A}`);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '全体' }));
    const card = document.querySelector('#slot-S5') as HTMLElement;
    expect(card.textContent).toContain('ソラ（ナギ）');
    expect(within(card).getByRole('button', { name: 'ほか4名' })).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'ほか4名' }));
    expect(card.textContent).toContain('役3（モブ3）');
  });

  it('参加者をタップするとその人の予定。戻っても自分の設定は変わらない', async () => {
    localStorage.setItem(`awase:sel:${EVENT_A}`, JSON.stringify({ personId: 'pe-mina' }));
    open(`#/p/${EVENT_A}`);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '参加者' }));
    expect(screen.getByRole('link', { name: 'X @mina_example' }).getAttribute('rel')).toBe('noopener noreferrer');
    fireEvent.click(screen.getByRole('button', { name: /ナギ/ }));
    expect(screen.getByRole('heading', { name: /ナギさんの予定/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '← 戻る' }));
    fireEvent.click(screen.getByRole('button', { name: '自分の予定' }));
    expect(screen.getByRole('heading', { name: '自分の予定 ・ ミナ（アオ役）' })).toBeTruthy();
  });

  it('T04/T12 同じURLのまま新しい版に自動で切り替わり、自分の変更を先に案内する', async () => {
    localStorage.setItem(`awase:sel:${EVENT_A}`, JSON.stringify({ personId: 'pe-mina' }));
    open(`#/p/${EVENT_A}`);
    await settle();
    expect(screen.getByText('第1版')).toBeTruthy();
    served[EVENT_A] = v2;
    await settle(30_000);
    expect(screen.getByText('第2版')).toBeTruthy();
    expect(screen.getByText('次の撮影が10分遅れます（10:40–11:00）')).toBeTruthy();
    expect(document.querySelector('.next-card')!.textContent).toContain('10:40–11:00');
    expect(window.location.hash).toBe(`#/p/${EVENT_A}`);
  });

  it('T10 取得できない間は「確認できません」と最終取得時刻を出し、復帰後に追従する', async () => {
    open(`#/p/${EVENT_A}`);
    await settle();
    served[EVENT_A] = 'down';
    await settle(30_000);
    expect(screen.getByText(/最新版を確認できません。.*に確認した内容を参考として表示しています/)).toBeTruthy();
    served[EVENT_A] = v2;
    fireEvent.click(screen.getByRole('button', { name: '今すぐ更新' }));
    await settle();
    expect(screen.getByText('第2版')).toBeTruthy();
    expect(screen.queryByText(/最新版を確認できません/)).toBeNull();
  });

  it('T15 終了版を受け取ると予定を消して終了を表示する', async () => {
    localStorage.setItem(`awase:sel:${EVENT_A}`, JSON.stringify({ personId: 'pe-mina' }));
    open(`#/p/${EVENT_A}`);
    await settle();
    expect(localStorage.getItem(`awase:cache:${EVENT_A}`)).toBeTruthy();
    served[EVENT_A] = buildClosedFile(EVENT_A, 1);
    await settle(30_000);
    expect(screen.getByText('この併せの公開は終了しました')).toBeTruthy();
    expect(localStorage.getItem(`awase:cache:${EVENT_A}`)).toBeNull();
    expect(localStorage.getItem(`awase:sel:${EVENT_A}`)).toBeNull();
    expect(screen.queryByText('ペア撮影')).toBeNull();
  });

  it('初回の404は「まだ配信されていないか、URLが違います」', async () => {
    served[EVENT_A] = 404;
    open(`#/p/${EVENT_A}`);
    await settle();
    expect(screen.getByText(/まだ配信されていないか、URLが違います/)).toBeTruthy();
  });

  it('不正なIDのURLではデータを取りに行かない', async () => {
    open('#/p/..%2F..%2Fsecret');
    await settle();
    expect(screen.getByText(/URLの併せIDが正しくありません/)).toBeTruthy();
    expect(fetchCount).toBe(0);
  });

  it('T07 AとBを往復しても設定と予定が混ざらない', async () => {
    localStorage.setItem(`awase:sel:${EVENT_A}`, JSON.stringify({ personId: 'pe-mina' }));
    open(`#/p/${EVENT_A}`);
    await settle();
    expect(screen.getByText(/星灯り併せ/)).toBeTruthy();
    await act(async () => {
      window.location.hash = `#/p/${EVENT_B}`;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await settle();
    expect(screen.getByRole('heading', { name: '霞の森併せ' })).toBeTruthy();
    expect(screen.queryByText('ペア撮影')).toBeNull();
    expect(screen.getByRole('heading', { name: '全体の予定' })).toBeTruthy(); // Bでは自分を選んでいない
    await act(async () => {
      window.location.hash = `#/p/${EVENT_A}`;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await settle();
    expect(screen.getByRole('heading', { name: '自分の予定 ・ ミナ（アオ役）' })).toBeTruthy();
    expect(screen.queryByText('森ソロ')).toBeNull();
  });
});

describe('管理画面', () => {
  async function shiftS3By10() {
    fireEvent.click(screen.getByRole('button', { name: '当日変更' }));
    fireEvent.change(screen.getByLabelText('基準にする枠'), { target: { value: 'S3' } });
    fireEvent.click(screen.getByRole('button', { name: '+10分' }));
    fireEvent.click(screen.getByRole('button', { name: 'この内容で下書きに反映' }));
  }

  it('T11 公開ファイルを作っても未提出の間は参加者は旧版のまま、管理者には未反映と出る', async () => {
    open(`#/admin/${EVENT_A}`);
    await settle();
    await shiftS3By10();
    fireEvent.click(screen.getByRole('button', { name: '確認・提出' }));
    expect(screen.getByText('「ペア撮影」 開始 10:30 → 10:40')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '公開ファイルを作成' }));
    expect(screen.getByText('まだ提出していません')).toBeTruthy();
    const json = JSON.parse((screen.getByLabelText('公開ファイルの内容') as HTMLTextAreaElement).value);
    expect(json).toMatchObject({ revision: 2, baseRevision: 1, status: 'live' });
    expect(screen.queryByText('配信を確認しました')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'GitHubにプルリクエストを出した' }));
    expect(screen.getByText(/配信確認待ち/)).toBeTruthy();
    // 参加者側は旧版のまま
    cleanup();
    open(`#/p/${EVENT_A}`);
    await settle();
    expect(screen.getByText('第1版')).toBeTruthy();
  });

  it('提出した版が配信されて内容が一致したら「配信を確認しました」', async () => {
    open(`#/admin/${EVENT_A}`);
    await settle();
    await shiftS3By10();
    fireEvent.click(screen.getByRole('button', { name: '確認・提出' }));
    fireEvent.click(screen.getByRole('button', { name: '公開ファイルを作成' }));
    fireEvent.click(screen.getByRole('button', { name: 'GitHubにプルリクエストを出した' }));
    const submitted = JSON.parse((screen.getByLabelText('公開ファイルの内容') as HTMLTextAreaElement).value);
    served[EVENT_A] = submitted;
    await settle(30_000);
    expect(screen.getByText('配信を確認しました')).toBeTruthy();
    expect(screen.queryByText(/作業中に新しい版/)).toBeNull();
  });

  it('T13 作業中に別の管理者の版が配信されたら、上書きを止めて差分を示す', async () => {
    open(`#/admin/${EVENT_A}`);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '当日変更' }));
    fireEvent.change(screen.getByLabelText('基準にする枠'), { target: { value: 'S4' } });
    fireEvent.click(screen.getByRole('button', { name: '+5分' }));
    fireEvent.click(screen.getByRole('button', { name: 'この内容で下書きに反映' }));
    served[EVENT_A] = v2; // 別の管理者の変更が先に採用された
    await settle(30_000);
    expect(screen.getByText(/作業中に新しい版（第2版）が配信されました/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '確認・提出' }));
    expect((screen.getByRole('button', { name: '公開ファイルを作成' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '最新版を読み込んで編集し直す' }));
    expect(screen.queryByText(/作業中に新しい版/)).toBeNull();
    expect(screen.getByText(/もとにした版：第2版/)).toBeTruthy();
  });

  it('T05 不正な一括ずらしは確定前に止め、該当枠へ移動できる', async () => {
    open(`#/admin/${EVENT_A}`);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '当日変更' }));
    fireEvent.change(screen.getByLabelText('基準にする枠'), { target: { value: 'S3' } });
    fireEvent.change(screen.getByLabelText('任意の分数'), { target: { value: '25' } });
    expect(screen.getByText('次の問題があるため、どの枠も変更しません：')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'この内容で下書きに反映' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'この枠へ' })[0]);
    expect(screen.getByRole('heading', { name: '予定枠' })).toBeTruthy();
  });

  it('新規作成：revision=1・baseRevision=0 のファイルになり、GitHubの新規ファイル作成に誘導する', async () => {
    open('#/admin');
    await settle();
    fireEvent.change(screen.getByLabelText('名前'), { target: { value: 'テスト併せ' } });
    fireEvent.change(screen.getByLabelText('開催日'), { target: { value: '2027-06-01' } });
    fireEvent.click(screen.getByRole('button', { name: '作成して編集を始める' }));
    await act(async () => {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await settle();
    const id = /#\/admin\/([0-9a-f-]+)/.exec(window.location.hash)![1];
    expect(screen.getByRole('heading', { name: 'テスト併せ　管理' })).toBeTruthy();
    // 会場を連続入力
    fireEvent.change(screen.getByLabelText('スタジオ名'), { target: { value: 'スタジオ試験' } });
    fireEvent.click(screen.getByRole('button', { name: 'スタジオを追加' }));
    const boothInput = screen.getByLabelText('スタジオ試験にブースを追加');
    fireEvent.change(boothInput, { target: { value: '白ホリ' } });
    fireEvent.submit(boothInput.closest('form')!);
    fireEvent.change(boothInput, { target: { value: '廃墟' } });
    fireEvent.submit(boothInput.closest('form')!);
    expect(screen.getAllByLabelText('ブース名').map((e) => (e as HTMLInputElement).value)).toEqual(['白ホリ', '廃墟']);
    fireEvent.click(screen.getByRole('button', { name: '確認・提出' }));
    fireEvent.click(screen.getByRole('button', { name: '公開ファイルを作成' }));
    const json = JSON.parse((screen.getByLabelText('公開ファイルの内容') as HTMLTextAreaElement).value);
    expect(json).toMatchObject({ eventId: id, revision: 1, baseRevision: 0 });
    expect(document.querySelector('.steps')!.textContent).toContain(`ファイル名 ${id}.json で新しいファイルを作ります`);
  });

  it('参加者の追加：SNSは同意の初期値がオフで、同意しないと出力されない', async () => {
    open(`#/admin/${EVENT_A}`);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '参加者' }));
    fireEvent.click(screen.getByRole('button', { name: '参加者を追加' }));
    const dialog = screen.getByRole('dialog', { name: '参加者を追加' });
    const consent = within(dialog).getByLabelText(/インターネットに一般公開してよい/) as HTMLInputElement;
    expect(consent.checked).toBe(false);
    expect(within(dialog).queryByLabelText(/ID（@あり・なし）/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('活動名'), { target: { value: 'ミナ' } });
    expect(within(dialog).getByText(/同じ活動名の人がすでにいます/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('キャラ名'), { target: { value: 'アオ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '保存して次へ' }));
    expect(within(dialog).getByText('「ミナ」を保存しました。続けて入力できます。')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('活動名'), { target: { value: 'コウ' } });
    fireEvent.change(within(dialog).getByLabelText('キャラ名'), { target: { value: 'ヒカリ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '＋キャラ追加' }));
    fireEvent.change(within(dialog).getAllByLabelText('キャラ名')[1], { target: { value: 'ヒカリ' } });
    fireEvent.change(within(dialog).getAllByLabelText('衣装（任意）')[1], { target: { value: '私服' } });
    fireEvent.click(within(dialog).getByLabelText(/インターネットに一般公開してよい/));
    fireEvent.click(within(dialog).getByRole('button', { name: '＋SNSを追加' }));
    fireEvent.change(within(dialog).getByLabelText(/ID（@あり・なし）/), { target: { value: 'https://x.com/kou_example' } });
    expect(within(dialog).getByRole('link', { name: 'https://x.com/kou_example' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));
    fireEvent.click(screen.getByRole('button', { name: '確認・提出' }));
    fireEvent.click(screen.getByRole('button', { name: '公開ファイルを作成' }));
    const json = JSON.parse((screen.getByLabelText('公開ファイルの内容') as HTMLTextAreaElement).value);
    const added = json.plan.people.filter((p: { name: string }) => ['ミナ', 'コウ'].includes(p.name));
    expect(added.length).toBe(3);
    expect(added[1].sns).toEqual([]);
    expect(added[2].sns).toEqual([{ service: 'x', handle: 'kou_example', publicConsent: true }]);
    expect(added[2].characters.length).toBe(2);
  });

  it('使用中の人は参照枠を示して削除を止める', async () => {
    open(`#/admin/${EVENT_A}`);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '参加者' }));
    const row = screen.getByText('ユキ').closest('li')!;
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: '削除' }));
    expect(screen.getByText(/「ユキ」は次の枠で使われています/)).toBeTruthy();
    expect(screen.getByText(/10:30–10:50 ペア撮影/)).toBeTruthy();
  });

  it('共有：参加者用と管理者用を分け、QRは端末内で作る', async () => {
    open(`#/admin/${EVENT_A}`);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(screen.getByRole('button', { name: '参加者用URLをコピー' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '管理者用URLをコピー' })).toBeTruthy();
    expect(screen.getByText(new RegExp(`#/p/${EVENT_A}$`))).toBeTruthy();
    expect(screen.getByText(new RegExp(`#/admin/${EVENT_A}$`))).toBeTruthy();
  });
});

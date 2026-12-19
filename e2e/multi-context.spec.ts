// 独立したブラウザコンテキスト（＝別々の端末）で、スプレッドシートの変更が届くことを確かめる。
// Googleスプレッドシートの応答は、全端末で共通の「シートの中身」から返して模擬する（本物のGoogleには接続しない）。
import { test, expect, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const SHEET_A = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-ab';
const SHEET_B = '1ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210_-zz';
const TABS = ['基本', '会場', '参加者', '予定'];
const original: Record<string, string> = {};
for (const t of TABS) original[t] = readFileSync(`fixtures/sheet/${t}.csv`, 'utf8');
const sheetB: Record<string, string> = {
  基本: '項目,内容\nテンプレ版,1\n併せ名,霞の森併せ\n開催日,2027/5/16\n開始,12:00\n終了,15:00\n',
  会場: 'スタジオ,ブース\nスタジオ霞,森\n',
  参加者: 'ID,活動名,役割,キャラ\nP01,ミナ,レイヤー,ホシ\nP02,カイ,カメラマン,\n',
  予定: 'ID,開始,終了,種別,タイトル,スタジオ,ブース,出演,カメラマン\nB1,13:00,13:30,撮影,森ソロ,スタジオ霞,森,ミナ,カイ\n',
};

/** 全端末が読む「シートの中身」 */
let sheets: Record<string, Record<string, string> | 'html'> = {};

async function device(browser: Browser, contextOptions = {}): Promise<{ ctx: import('@playwright/test').BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ ...contextOptions, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  await ctx.route(/docs\.google\.com\/spreadsheets\/d\/[^/]+\/gviz\/tq/, async (route) => {
    const url = route.request().url();
    const id = /spreadsheets\/d\/([^/]+)\//.exec(url)![1];
    const tab = decodeURIComponent(/sheet=([^&]+)/.exec(url)![1]);
    const s = sheets[id];
    if (!s) return route.fulfill({ status: 404, body: '' });
    if (s === 'html') return route.fulfill({ status: 200, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: '<html>sign in</html>' });
    return route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', headers: { 'access-control-allow-origin': '*' }, body: s[tab] });
  });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date('2027-05-16T10:18:00+09:00') });
  return { ctx, page };
}

async function pickSelf(page: Page, query: string, name: RegExp) {
  await page.getByRole('button', { name: '自分を選ぶ' }).first().click();
  await page.getByRole('searchbox', { name: '検索' }).fill(query);
  await page.getByRole('dialog').getByRole('button', { name }).click();
}

test.beforeEach(() => {
  sheets = { [SHEET_A]: { ...original }, [SHEET_B]: { ...sheetB } };
});

test('T01 ミナとハルが別々の端末で自分を選ぶ', async ({ browser }) => {
  const mina = await device(browser);
  const haru = await device(browser);
  await mina.page.goto(`#/s/${SHEET_A}`);
  await haru.page.goto(`#/s/${SHEET_A}`);
  await pickSelf(mina.page, 'アオ', /ミナ/);
  await pickSelf(haru.page, 'ハル', /ハル/);
  await expect(mina.page.locator('.now-status')).toHaveText('今は出番なし　次の撮影まで 12分');
  await expect(mina.page.locator('.next-card')).toContainText('10:30–10:50　白ホリ');
  await expect(mina.page.locator('.next-card')).toContainText('アオ（ミナ）・レン（ユキ）');
  await expect(haru.page.locator('.now-status')).toContainText('撮影中：ソロ');
  await expect(haru.page.locator('.next-card')).toHaveAttribute('data-next-slot', 'S04');
  await expect(mina.page.locator('[data-slot-id="S01"]')).toBeVisible();
  await mina.ctx.close();
  await haru.ctx.close();
});

test('T12 シートを直すと、2台とも同じURLのまま切り替わり、変更を案内する', async ({ browser }) => {
  const a = await device(browser);
  const b = await device(browser);
  for (const d of [a, b]) await d.page.goto(`#/s/${SHEET_A}`);
  await pickSelf(a.page, 'アオ', /ミナ/);
  await expect(b.page.getByText('第1版', { exact: true })).toBeVisible();
  const urlBefore = a.page.url();
  (sheets[SHEET_A] as Record<string, string>)['予定'] = original['予定'].replace('"S03","10:30","10:50"', '"S03","10:40","11:00"');
  await a.page.clock.runFor(30_000);
  await b.page.clock.runFor(30_000);
  await expect(a.page.getByText('次の撮影が10分遅れます（10:40–11:00）')).toBeVisible();
  await expect(b.page.getByText('第2版', { exact: true })).toBeVisible();
  expect(a.page.url()).toBe(urlBefore);
  await a.ctx.close();
  await b.ctx.close();
});

test('T15 読めない書き方になっても前の内容を表示し続け、「終了」で予定を消す', async ({ browser }) => {
  const d = await device(browser);
  await d.page.goto(`#/s/${SHEET_A}`);
  await expect(d.page.getByText('第1版', { exact: true })).toBeVisible();
  const s = sheets[SHEET_A] as Record<string, string>;
  s['基本'] = original['基本'].replace('"2027/5/16"', '"来年"');
  await d.page.clock.runFor(30_000);
  await expect(d.page.getByText(/最新版を確認できません/)).toBeVisible();
  await expect(d.page.locator('[data-slot-id="S03"]')).toBeVisible();
  s['基本'] = original['基本'].replace('"公開中"', '"終了"');
  await d.page.clock.runFor(60_000);
  await expect(d.page.getByText('この併せの公開は終了しました')).toBeVisible();
  expect(await d.page.evaluate((id) => localStorage.getItem(`awase:cache:sheet:${id}`), SHEET_A)).toBeNull();
  await d.ctx.close();
});

test('共有されていないシートは、参加者には共有設定の確認を、管理者には手順を出す', async ({ browser }) => {
  sheets[SHEET_A] = 'html';
  const d = await device(browser);
  await d.page.goto(`#/s/${SHEET_A}`);
  await expect(d.page.getByText(/シートの共有設定（リンクを知っている全員が閲覧可）/)).toBeVisible();
  await d.page.goto(`#/sheet/${SHEET_A}`);
  await expect(d.page.getByText('シートを読めません。共有の設定を確認してください。')).toBeVisible();
  await d.ctx.close();
});

test('T07 2つの併せを往復・再読込しても混ざらない', async ({ browser }) => {
  const d = await device(browser);
  await d.page.goto(`#/s/${SHEET_A}`);
  await pickSelf(d.page, 'アオ', /ミナ/);
  await d.page.goto(`#/s/${SHEET_B}`);
  await expect(d.page.getByRole('heading', { name: '霞の森併せ' })).toBeVisible();
  await expect(d.page.getByText('ペア撮影')).toHaveCount(0);
  await d.page.reload();
  await expect(d.page.getByRole('heading', { name: '全体の予定' })).toBeVisible();
  await d.page.goto(`#/s/${SHEET_A}`);
  await expect(d.page.getByRole('heading', { name: '自分の予定 ・ ミナ（アオ役）' })).toBeVisible();
  await d.ctx.close();
});

test('T09 幅320pxで横スクロールがなく、参加者用・管理用URLを直接開いても404にならない', async ({ browser }) => {
  const d = await device(browser, { viewport: { width: 320, height: 640 } });
  for (const hash of [`#/s/${SHEET_A}`, `#/sheet/${SHEET_A}`, '#/admin']) {
    const res = await d.page.goto(hash);
    expect(res?.status() ?? 200).toBeLessThan(400);
    await d.page.waitForTimeout(200);
    const overflow = await d.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, hash).toBeLessThanOrEqual(0);
  }
  await d.page.reload();
  await expect(d.page.getByRole('heading', { name: /管理/ })).toBeVisible();
  await d.ctx.close();
});

test('T09 タップ領域は44px以上、入力欄の文字は16px以上', async ({ browser }) => {
  const d = await device(browser, { viewport: { width: 375, height: 700 } });
  for (const hash of ['#/admin', `#/s/${SHEET_A}`]) {
    await d.page.goto(hash);
    await d.page.waitForTimeout(200);
    const small = await d.page.evaluate(() =>
      [...document.querySelectorAll('button, a.btn, input, select, textarea')]
        .filter((e) => (e as HTMLElement).offsetParent !== null)
        .map((e) => {
          const r = e.getBoundingClientRect();
          const fs = parseFloat(getComputedStyle(e).fontSize);
          const isBox = e instanceof HTMLInputElement && ['checkbox', 'radio'].includes(e.type);
          return { tag: e.tagName, text: (e.textContent || '').slice(0, 20), h: r.height, fs, isBox };
        })
        .filter((x) => (!x.isBox && x.h < 44) || (x.tag !== 'BUTTON' && !x.isBox && x.fs < 16)),
    );
    expect(small, hash).toEqual([]);
  }
  await d.ctx.close();
});

test('T14 配信物にトークンや秘密鍵がなく、テンプレを配信している', async ({ request }) => {
  const html = await (await request.get('')).text();
  const js = [...html.matchAll(/src="([^"]+\.js)"/g)].map((m) => m[1]);
  for (const src of js) {
    const body = await (await request.get(src.replace(/^\/cos_time_scheduler\//, ''))).text();
    expect(body).not.toMatch(/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|PRIVATE KEY/);
  }
  expect((await request.get('template/awase-template.xlsx')).status()).toBe(200);
});

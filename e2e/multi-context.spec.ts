// 独立したブラウザコンテキスト（＝別々の端末）で、公開用JSONの版が切り替わることを確かめる。
// 配信の置き換えは、全コンテキスト共通の「サーバー上の現在の版」を差し替えて再現する。
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const v1 = JSON.parse(readFileSync(`fixtures/events/${A}.json`, 'utf8'));
const fileB = JSON.parse(readFileSync(`fixtures/events/${B}.json`, 'utf8'));

function bump(file: typeof v1, mutate: (plan: typeof v1.plan) => void) {
  const next = structuredClone(file);
  next.baseRevision = file.revision;
  next.revision = file.revision + 1;
  next.updatedAt = new Date('2027-05-16T01:19:00Z').toISOString();
  mutate(next.plan);
  return next;
}

/** 全端末が読む「配信中のファイル」 */
const server: Record<string, unknown> = {};

async function device(browser: import('@playwright/test').Browser, contextOptions = {}): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ ...contextOptions, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  await ctx.route(/\/events\/[0-9a-f-]+\.json/, async (route) => {
    const id = /events\/([0-9a-f-]+)\.json/.exec(route.request().url())![1];
    const body = server[id];
    if (!body) return route.fulfill({ status: 404, body: 'Not Found' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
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
  server[A] = v1;
  server[B] = fileB;
});

test('T01 ミナとハルが別々の端末で自分を選ぶ', async ({ browser }) => {
  const mina = await device(browser);
  const haru = await device(browser);
  await mina.page.goto(`#/p/${A}`);
  await haru.page.goto(`#/p/${A}`);
  await pickSelf(mina.page, 'アオ', /ミナ/);
  await pickSelf(haru.page, 'ハル', /ハル/);
  await expect(mina.page.locator('.now-status')).toHaveText('今は出番なし　次の撮影まで 12分');
  await expect(mina.page.locator('.next-card')).toContainText('10:30–10:50　白ホリ');
  await expect(mina.page.locator('.next-card')).toContainText('アオ（ミナ）・レン（ユキ）');
  await expect(haru.page.locator('.now-status')).toContainText('撮影中：ソロ');
  await expect(haru.page.locator('.next-card')).toHaveAttribute('data-next-slot', 'S4');
  await expect(mina.page.locator('[data-slot-id="S1"]')).toBeVisible();
  await expect(haru.page.locator('[data-slot-id="S1"]')).toBeVisible();
  await mina.ctx.close();
  await haru.ctx.close();
});

test('T11/T12 再配信まで旧版、再配信後は2台とも同じURLのまま新しい版に切り替わる', async ({ browser }) => {
  const p1 = await device(browser);
  const p2 = await device(browser);
  for (const d of [p1, p2]) await d.page.goto(`#/p/${A}`);
  await pickSelf(p1.page, 'アオ', /ミナ/);
  await expect(p1.page.getByText('第1版', { exact: true })).toBeVisible();
  await expect(p2.page.getByText('第1版', { exact: true })).toBeVisible();
  // 管理者が公開ファイルを作っただけ（未提出）では配信は変わらない
  await p1.page.clock.runFor(30_000);
  await expect(p1.page.getByText('第1版', { exact: true })).toBeVisible();
  // マージ・再配信が済んだ
  server[A] = bump(v1, (plan) => {
    const s3 = plan.slots.find((s: { slotId: string }) => s.slotId === 'S3');
    s3.startMin += 10;
    s3.endMin += 10;
  });
  const urlBefore = p1.page.url();
  await p1.page.clock.runFor(30_000);
  await p2.page.clock.runFor(30_000);
  await expect(p1.page.getByText('第2版', { exact: true })).toBeVisible();
  await expect(p2.page.getByText('第2版', { exact: true })).toBeVisible();
  await expect(p1.page.getByText('次の撮影が10分遅れます（10:40–11:00）')).toBeVisible();
  expect(p1.page.url()).toBe(urlBefore);
  await p1.ctx.close();
  await p2.ctx.close();
});

test('T15 古い版・壊れたデータでは戻らず、終了版で予定を消す', async ({ browser }) => {
  const d = await device(browser);
  const v2 = bump(v1, () => {});
  server[A] = v2;
  await d.page.goto(`#/p/${A}`);
  await expect(d.page.getByText('第2版', { exact: true })).toBeVisible();
  server[A] = v1;
  await d.page.clock.runFor(30_000);
  await expect(d.page.getByText('第2版', { exact: true })).toBeVisible();
  server[A] = { broken: true };
  await d.page.clock.runFor(30_000);
  await expect(d.page.getByText(/最新版を確認できません/)).toBeVisible();
  await expect(d.page.getByText('第2版', { exact: true })).toBeVisible();
  server[A] = { schemaVersion: 1, eventId: A, revision: 3, baseRevision: 2, updatedAt: '2027-05-16T02:00:00.000Z', status: 'closed' };
  await d.page.clock.runFor(60_000);
  await expect(d.page.getByText('この併せの公開は終了しました')).toBeVisible();
  expect(await d.page.evaluate((id) => localStorage.getItem(`awase:cache:${id}`), A)).toBeNull();
  await d.ctx.close();
});

test('T07 AとBを往復・再読込しても混ざらない', async ({ browser }) => {
  const d = await device(browser);
  await d.page.goto(`#/p/${A}`);
  await pickSelf(d.page, 'アオ', /ミナ/);
  await d.page.goto(`#/p/${B}`);
  await expect(d.page.getByRole('heading', { name: '霞の森併せ' })).toBeVisible();
  await expect(d.page.getByText('ペア撮影')).toHaveCount(0);
  await d.page.reload();
  await expect(d.page.getByRole('heading', { name: '全体の予定' })).toBeVisible();
  await d.page.goto(`#/p/${A}`);
  await expect(d.page.getByRole('heading', { name: '自分の予定 ・ ミナ（アオ役）' })).toBeVisible();
  await d.ctx.close();
});

test('T09 幅320pxで横スクロールがなく、管理用・参加者用URLを直接開いても404にならない', async ({ browser }) => {
  const d = await device(browser, { viewport: { width: 320, height: 640 } });
  for (const hash of [`#/p/${A}`, `#/admin/${A}`, '#/admin']) {
    const res = await d.page.goto(hash);
    expect(res?.status() ?? 200).toBeLessThan(400);
    await d.page.waitForTimeout(100);
    const overflow = await d.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, hash).toBeLessThanOrEqual(0);
  }
  await d.page.reload();
  await expect(d.page.getByRole('heading', { name: /管理/ })).toBeVisible();
  await d.ctx.close();
});

test('T09 タップ領域は44px以上、入力欄の文字は16px以上', async ({ browser }) => {
  const d = await device(browser, { viewport: { width: 375, height: 700 } });
  await d.page.goto(`#/admin/${A}`);
  await d.page.getByRole('button', { name: '参加者', exact: true }).click();
  await d.page.getByRole('button', { name: '参加者を追加' }).click();
  const small = await d.page.evaluate(() =>
    [...document.querySelectorAll('button, a.btn, input, select, textarea')]
      .filter((e) => (e as HTMLElement).offsetParent !== null)
      .map((e) => {
        const r = e.getBoundingClientRect();
        const fs = parseFloat(getComputedStyle(e).fontSize);
        const isBox = e instanceof HTMLInputElement && ['checkbox', 'radio'].includes(e.type);
        return { tag: e.tagName, text: (e.textContent || (e as HTMLInputElement).name || '').slice(0, 20), h: r.height, fs, isBox };
      })
      .filter((x) => (!x.isBox && x.h < 44) || (x.tag !== 'BUTTON' && !x.isBox && x.fs < 16)),
  );
  expect(small).toEqual([]);
  await d.ctx.close();
});

test('T14 配信物にトークンや秘密鍵がない', async ({ request }) => {
  const html = await (await request.get('')).text();
  const js = [...html.matchAll(/src="([^"]+\.js)"/g)].map((m) => m[1]);
  for (const src of js) {
    const body = await (await request.get(src.replace(/^\/cos_time_scheduler\//, ''))).text();
    expect(body).not.toMatch(/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|PRIVATE KEY/);
  }
});

// ───── スプレッドシート版 ─────
const SHEET = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-ab';
const sheetCsv: Record<string, string> = {};
for (const tab of ['基本', '会場', '参加者', '予定']) sheetCsv[tab] = readFileSync(`fixtures/sheet/${tab}.csv`, 'utf8');

async function sheetDevice(browser: import('@playwright/test').Browser) {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  // Googleスプレッドシートの応答を、全端末で共通の sheetCsv から返す
  await ctx.route(/docs\.google\.com\/spreadsheets\/d\/[^/]+\/gviz\/tq/, async (route) => {
    const tab = decodeURIComponent(/sheet=([^&]+)/.exec(route.request().url())![1]);
    return route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', headers: { 'access-control-allow-origin': '*' }, body: sheetCsv[tab] });
  });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date('2027-05-16T10:18:00+09:00') });
  return { ctx, page };
}

test('シート版：2台で同じURLを開き、シートを直すと両方が切り替わる', async ({ browser }) => {
  const original = sheetCsv['予定'];
  const a = await sheetDevice(browser);
  const b = await sheetDevice(browser);
  for (const d of [a, b]) await d.page.goto(`#/s/${SHEET}`);
  await pickSelf(a.page, 'アオ', /ミナ/);
  await expect(a.page.locator('.now-status')).toHaveText('今は出番なし　次の撮影まで 12分');
  await expect(b.page.getByText('第1版', { exact: true })).toBeVisible();
  sheetCsv['予定'] = original.replace('"S03","10:30","10:50"', '"S03","10:40","11:00"');
  await a.page.clock.runFor(30_000);
  await b.page.clock.runFor(30_000);
  await expect(a.page.getByText('次の撮影が10分遅れます（10:40–11:00）')).toBeVisible();
  await expect(b.page.getByText('第2版', { exact: true })).toBeVisible();
  sheetCsv['予定'] = original;
  await a.ctx.close();
  await b.ctx.close();
});

test('シート版：管理者の確認画面が幅320pxで崩れない', async ({ browser }) => {
  const d = await sheetDevice(browser);
  await d.page.setViewportSize({ width: 320, height: 640 });
  await d.page.goto(`#/sheet/${SHEET}`);
  await expect(d.page.getByText('問題は見つかりませんでした。')).toBeVisible();
  const overflow = await d.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await d.ctx.close();
});

// スプレッドシート版：CSVの読み込み、書式の崩れへの強さ、版の数え方
import { describe, expect, it, vi } from 'vitest';
import { parseCsv } from '../src/sheet/csv.ts';
import { parseDateCell, parseSheetTables, parseTimeCell, splitList, type SheetTables } from '../src/sheet/parseSheet.ts';
import { sheetLoader } from '../src/sheet/sheetLoader.ts';
import { extractSheetId, gvizCsvUrl, sheetCopyUrl } from '../src/sheet/url.ts';
import { computeNow, personalSlots } from '../src/model/personal.ts';
import { validatePlan } from '../src/model/validate.ts';
import { at } from './helpers.ts';
import { SHEET_ID, fixtureTables } from './sheet-helpers.ts';

/** 予定タブの1行を書き換える（ID指定） */
function editSlot(t: SheetTables, id: string, col: string, value: string) {
  const ci = t.slots[0].indexOf(col);
  const row = t.slots.find((r) => r[0] === id)!;
  row[ci] = value;
}
const clone = (t: SheetTables): SheetTables => JSON.parse(JSON.stringify(t));
const errors = (r: ReturnType<typeof parseSheetTables>) => r.issues.filter((i) => i.level === 'error');

describe('CSV', () => {
  it('引用符・カンマ・改行を含むセル', () => {
    expect(parseCsv('"a","b,c"\n"改\n行","""引用"""\n')).toEqual([
      ['a', 'b,c'],
      ['改\n行', '"引用"'],
    ]);
    expect(parseCsv('\uFEFFx,y\r\n1,2')).toEqual([
      ['x', 'y'],
      ['1', '2'],
    ]);
  });
});

describe('セルの読み方', () => {
  it('時刻の書き方の揺れ', () => {
    for (const s of ['10:30', '10:30:00', '１０：３０', '10時30分', '10時30', '1030', ' 10:30 ']) expect(parseTimeCell(s), s).toBe(630);
    expect(parseTimeCell('10時')).toBe(600);
    expect(parseTimeCell('午後1:30')).toBe(810);
    expect(parseTimeCell('1:30 PM')).toBe(810);
    for (const s of ['', 'あとで', '25:00', '10:75', '10.5']) expect(parseTimeCell(s), s).toBeNull();
  });
  it('日付の書き方の揺れ', () => {
    for (const s of ['2027/5/16', '2027-05-16', '2027年5月16日', '２０２７/５/１６', '2027/5/16(日)', '2027.5.16']) expect(parseDateCell(s), s).toBe('2027-05-16');
    expect(parseDateCell('2027/2/30')).toBeNull();
    expect(parseDateCell('5/16')).toBeNull();
  });
  it('区切りはかっこの中では切らない', () => {
    expect(splitList('ミナ(アオ、制服)、ユキ,ナギ\nハル')).toEqual(['ミナ(アオ、制服)', 'ユキ', 'ナギ', 'ハル']);
  });
});

describe('テンプレの記入例を読む', () => {
  const r = parseSheetTables(fixtureTables());
  it('問題なく読め、重なりもない', () => {
    expect(r.issues).toEqual([]);
    expect(r.plan).not.toBeNull();
    expect(validatePlan(r.plan!)).toEqual([]);
    expect(r.plan!.slots.map((s) => s.slotId)).toEqual(['S01', 'S02', 'S03', 'S04', 'S05']);
  });
  it('T01 10:18 のミナは次がS03で残り12分、ハルはS02進行中', () => {
    const p = r.plan!;
    const mina = computeNow(p, personalSlots(p, 'P01'), at('10:18'));
    expect(mina.phase.kind === 'idle' && mina.phase.next.slotId).toBe('S03');
    expect(mina.minutesToNext).toBe(12);
    const haru = computeNow(p, personalSlots(p, 'P05'), at('10:18'));
    expect(haru.phase.kind === 'in-slot' && haru.phase.current[0].slotId).toBe('S02');
    expect(personalSlots(p, 'P01').map((s) => s.slotId)).toEqual(['S01', 'S03', 'S05']);
  });
  it('S03 の出演・担当・連絡・場所', () => {
    const s3 = r.plan!.slots.find((s) => s.slotId === 'S03')!;
    expect(s3.performers).toEqual([
      { personId: 'P01', characterId: 'P01-c1' },
      { personId: 'P02', characterId: 'P02-c1' },
    ]);
    expect(s3.cameraIds).toEqual(['P04']);
    expect(s3.note).toBe('10:25までに入口側へ集合');
    expect(r.plan!.booths.find((b) => b.boothId === s3.boothId)!.name).toBe('白ホリ');
    expect(r.plan!.slots[0]).toMatchObject({ forAll: true, placeText: '入口' });
  });
  it('同意のあるSNSだけ表示する', () => {
    expect(r.plan!.people[0].sns).toEqual([{ service: 'x', handle: 'mina_example', publicConsent: true }]);
  });
  it('IDだけの空き行は無視する', () => {
    expect(r.plan!.people.length).toBe(5);
  });
});

describe('書式の崩れ', () => {
  it('読めない行は飛ばし、ほかの予定は表示できる。行番号つきで知らせる', () => {
    const t = clone(fixtureTables());
    editSlot(t, 'S02', '開始', 'あとで');
    editSlot(t, 'S04', '出演', 'ナギ、だれか');
    const r = parseSheetTables(t);
    expect(r.plan!.slots.map((s) => s.slotId)).toEqual(['S01', 'S03', 'S05']);
    expect(errors(r).map((i) => `${i.tab}:${i.row}`)).toEqual(['予定:3', '予定:5']);
    expect(errors(r)[1].message).toContain('「だれか」が参加者タブにいません');
  });
  it('タブ名や見出しが変わっていたら読み込まない（別のタブを読んだ場合も含む）', () => {
    const t = clone(fixtureTables());
    t.slots = t.basic; // 「予定」がなく別のタブが返ってきた
    const r = parseSheetTables(t);
    expect(r.plan).toBeNull();
    expect(errors(r)[0].message).toMatch(/「予定」タブが見つからないか/);
  });
  it('見出しの前後の空白や全角かっこの補足は許す', () => {
    const t = clone(fixtureTables());
    t.slots[0] = t.slots[0].map((h) => (h === '開始' ? ' 開始（必須） ' : h));
    expect(parseSheetTables(t).plan).not.toBeNull();
  });
  it('新しいテンプレの版は読まずに知らせる。版がなければ版1として読む', () => {
    const t = clone(fixtureTables());
    t.basic[1][1] = '2';
    expect(parseSheetTables(t).plan).toBeNull();
    expect(errors(parseSheetTables(t))[0].message).toMatch(/新しいテンプレ（版2）/);
    const t2 = clone(fixtureTables());
    t2.basic.splice(1, 1);
    const r2 = parseSheetTables(t2);
    expect(r2.plan).not.toBeNull();
    expect(r2.issues[0].level).toBe('warning');
  });
  it('基本の開催日・時刻が読めなければ全体を読まない', () => {
    const t = clone(fixtureTables());
    t.basic[3][1] = '来年の5月';
    expect(parseSheetTables(t).plan).toBeNull();
  });
  it('同意のないSNSは出さずに注意を出す', () => {
    const t = clone(fixtureTables());
    t.people[2][5] = '@yuki_example';
    const r = parseSheetTables(t);
    expect(r.plan!.people[1].sns).toEqual([]);
    expect(r.issues.some((i) => i.level === 'warning' && i.message.includes('「SNS公開の同意」がない'))).toBe(true);
  });
  it('同じIDの行はキャラの追加。キャラが2つある人は出演でキャラを指定する', () => {
    const t = clone(fixtureTables());
    const blank = t.people.findIndex((r) => r[0] === 'P06');
    t.people[blank] = ['P01', '', '', 'アオ', '私服', '', '', ''];
    let r = parseSheetTables(t);
    expect(r.plan!.people[0].characters.map((c) => `${c.name}/${c.costume ?? ''}`)).toEqual(['アオ/', 'アオ/私服']);
    expect(errors(r).some((i) => i.message.includes('「ミナ」の「アオ」が複数'))).toBe(true);
    editSlot(t, 'S03', '出演', 'ミナ(アオ・私服)、ユキ(レン)');
    editSlot(t, 'S05', '出演', 'ミナ（アオ・私服）、ユキ、ナギ');
    r = parseSheetTables(t);
    expect(errors(r)).toEqual([]);
    expect(r.plan!.slots.find((s) => s.slotId === 'S03')!.performers[0].characterId).toBe('P01-c2');
  });
  it('同じ活動名の人がいるときはIDで書けば区別できる', () => {
    const t = clone(fixtureTables());
    const blank = t.people.findIndex((r) => r[0] === 'P06');
    t.people[blank] = ['P06', 'ミナ', 'レイヤー', 'アオ', '', '', '', ''];
    let r = parseSheetTables(t);
    expect(errors(r).some((i) => i.message.includes('「ミナ」が2人いる'))).toBe(true);
    editSlot(t, 'S03', '出演', 'P01、ユキ');
    editSlot(t, 'S05', '出演', 'P01、ユキ、ナギ');
    r = parseSheetTables(t);
    expect(errors(r)).toEqual([]);
  });
  it('中止理由があれば中止。種別が分からなければ「その他」', () => {
    const t = clone(fixtureTables());
    editSlot(t, 'S03', '中止理由', '衣装トラブル');
    editSlot(t, 'S01', '種別', 'あつまり');
    const r = parseSheetTables(t);
    expect(r.plan!.slots.find((s) => s.slotId === 'S03')).toMatchObject({ status: 'canceled', cancelReason: '衣装トラブル' });
    expect(r.plan!.slots[0].kind).toBe('other');
  });
  it('公開状態が「終了」なら終了として扱う', () => {
    const t = clone(fixtureTables());
    t.basic[7][1] = '終了';
    expect(parseSheetTables(t)).toMatchObject({ plan: null, closed: true });
  });
  it('名前を変えてもIDが同じなら同じ人', () => {
    const t = clone(fixtureTables());
    t.people[1][1] = 'ミナミ';
    editSlot(t, 'S03', '出演', 'ミナミ(アオ)、ユキ(レン)');
    editSlot(t, 'S05', '出演', 'ミナミ、ユキ、ナギ');
    const r = parseSheetTables(t);
    expect(personalSlots(r.plan!, 'P01').map((s) => s.slotId)).toEqual(['S01', 'S03', 'S05']);
  });
});

describe('URL', () => {
  it('編集画面のURLからIDを取り出す。ウェブに公開のURLやほかのサイトは断る', () => {
    expect(extractSheetId(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit?gid=0#gid=0`)).toEqual({ id: SHEET_ID });
    expect('error' in extractSheetId('https://docs.google.com/spreadsheets/d/e/2PACX-abc/pubhtml')).toBe(true);
    expect('error' in extractSheetId(`https://evil.example/spreadsheets/d/${SHEET_ID}/edit`)).toBe(true);
    expect('error' in extractSheetId('なにか')).toBe(true);
  });
  it('タブ名でCSVを読むURLと、コピー用URL', () => {
    expect(gvizCsvUrl(SHEET_ID, '予定')).toBe(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&headers=1&sheet=%E4%BA%88%E5%AE%9A`);
    expect(sheetCopyUrl(SHEET_ID)).toBe(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/copy`);
  });
});

describe('sheetLoader', () => {
  function serve(tables: () => SheetTables, opts: { html?: boolean; status?: number } = {}) {
    return vi.fn(async (url: string) => {
      if (opts.status) return new Response('', { status: opts.status });
      if (opts.html) return new Response('<!DOCTYPE html><html>ログイン</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      const tab = decodeURIComponent(/sheet=([^&]+)/.exec(url)![1]);
      const t = tables();
      const map: Record<string, string[][]> = { 基本: t.basic, 会場: t.venue, 参加者: t.people, 予定: t.slots };
      const csv = map[tab].map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
      return new Response(csv, { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8' } });
    }) as unknown as typeof fetch;
  }
  const ctx = (fetchImpl: typeof fetch) => ({ signal: new AbortController().signal, fetchImpl, now: Date.parse('2027-05-16T01:00:00Z') });

  it('内容が変わったときだけ版を1つ増やす', async () => {
    let t = fixtureTables();
    const load = sheetLoader(SHEET_ID);
    const f = serve(() => t);
    const a = await load(ctx(f));
    const b = await load(ctx(f));
    t = clone(t);
    editSlot(t, 'S03', '開始', '10:40');
    editSlot(t, 'S03', '終了', '11:00');
    const c = await load(ctx(f));
    expect([a, b, c].map((x) => x.kind === 'ok' && x.file.revision)).toEqual([1, 1, 2]);
    expect((f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0][1]).toMatchObject({ cache: 'no-store', credentials: 'omit' });
  });
  it('前回の内容から版を数え続ける（再読込で版が戻らない）', async () => {
    const first = await sheetLoader(SHEET_ID)(ctx(serve(fixtureTables)));
    if (first.kind !== 'ok') throw new Error();
    const seeded = { ...first.file, revision: 7 };
    const again = await sheetLoader(SHEET_ID, seeded)(ctx(serve(fixtureTables)));
    expect(again.kind === 'ok' && again.file.revision).toBe(7);
  });
  it('共有されていないシート（HTMLが返る）は not-shared、404 は not-found', async () => {
    expect(await sheetLoader(SHEET_ID)(ctx(serve(fixtureTables, { html: true })))).toMatchObject({ kind: 'error', error: 'not-shared' });
    expect(await sheetLoader(SHEET_ID)(ctx(serve(fixtureTables, { status: 404 })))).toMatchObject({ kind: 'error', error: 'not-found' });
  });
  it('書き方の問題で読めないときは invalid と行の情報', async () => {
    const t = clone(fixtureTables());
    t.basic[3][1] = '';
    const r = await sheetLoader(SHEET_ID)(ctx(serve(() => t)));
    expect(r).toMatchObject({ kind: 'error', error: 'invalid' });
    expect(r.issues?.[0]).toMatchObject({ tab: '基本', row: 4 });
  });
  it('不正なシートIDでは作れない', () => {
    expect(() => sheetLoader('../../x')).toThrow();
  });
});

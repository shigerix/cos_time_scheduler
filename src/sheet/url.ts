// GoogleスプレッドシートのURLとIDの扱い。
// 参加者用URLにはシートのIDだけを入れる（予定の中身や認証情報は入れない）。

const SHEET_ID_RE = /^[A-Za-z0-9_-]{20,100}$/;

export function isSheetId(v: unknown): v is string {
  return typeof v === 'string' && SHEET_ID_RE.test(v);
}

/** 貼り付けられたURL（編集画面のURLなど）からシートIDを取り出す。「ウェブに公開」の /d/e/ 形式は使えない */
export function extractSheetId(input: string): { id: string } | { error: string } {
  const text = input.trim();
  if (isSheetId(text)) return { id: text };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { error: 'GoogleスプレッドシートのURLを貼り付けてください' };
  }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') return { error: 'docs.google.com のスプレッドシートのURLではありません' };
  const seg = url.pathname.split('/').filter(Boolean);
  if (seg[0] !== 'spreadsheets' || seg[1] !== 'd') return { error: 'スプレッドシートのURLではありません' };
  if (seg[2] === 'e')
    return { error: '「ウェブに公開」のURLは使えません。シートを開いたときのアドレスバーのURL（/d/〜/edit）を貼り付けてください' };
  if (!isSheetId(seg[2])) return { error: 'URLからシートのIDを読み取れません' };
  return { id: seg[2] };
}

/** タブ名を指定してCSVで読むURL（gviz）。シートが「リンクを知っている全員」に閲覧で共有されている必要がある */
export function gvizCsvUrl(sheetId: string, tab: string): string {
  return `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(tab)}`;
}

export function sheetEditUrl(sheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
}

/** 「コピーを作成」画面を開くURL。押した人のドライブに複製される */
export function sheetCopyUrl(sheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${sheetId}/copy`;
}

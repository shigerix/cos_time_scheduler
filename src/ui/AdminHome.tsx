import { useState } from 'react';
import { navigate } from '../App.tsx';
import { fmtDateJa } from '../model/time.ts';
import { loadRecentSheets, removeRecentSheet } from '../data/storage.ts';
import { BASE_URL, TEMPLATE_SHEET_URL, TEMPLATE_XLSX_PATH } from '../config.ts';
import { extractSheetId, sheetCopyUrl } from '../sheet/url.ts';

export function AdminHome() {
  const [sheetUrl, setSheetUrl] = useState('');
  const [sheetErr, setSheetErr] = useState('');
  const [recentSheets, setRecentSheets] = useState(loadRecentSheets);
  const tpl = TEMPLATE_SHEET_URL ? extractSheetId(TEMPLATE_SHEET_URL) : null;
  const copyUrl = tpl && 'id' in tpl ? sheetCopyUrl(tpl.id) : null;

  const openSheet = (e: { preventDefault(): void }) => {
    e.preventDefault();
    const r = extractSheetId(sheetUrl);
    if ('error' in r) return setSheetErr(r.error);
    setSheetErr('');
    navigate(`/sheet/${r.id}`);
  };

  return (
    <main className="page narrow admin">
      <h1 className="title">併せのタイスケ　管理</h1>
      <p className="hint">この画面は誰でも開けます。予定を直せるのは、スプレッドシートの編集権限を持つ人だけです。</p>
      <section className="panel">
        <h2 className="section-title">スプレッドシートで併せを作る</h2>
        <p className="hint">予定はGoogleスプレッドシートに書きます。GitHubやプログラムの知識は要りません。</p>
        <ol className="steps">
          <li>
            <strong>テンプレをコピーする。</strong>
            {copyUrl ? (
              <>
                {' '}
                <a className="btn primary" href={copyUrl} target="_blank" rel="noopener noreferrer">
                  テンプレをコピー
                </a>
                <span className="hint">「コピーを作成」を押すと、あなたのGoogleドライブに記入例入りのシートができます。</span>
              </>
            ) : (
              <span className="hint"> 下の「Excel形式のテンプレ」をGoogleドライブで開き、「ファイル → Googleスプレッドシートとして保存」を選びます。</span>
            )}{' '}
            <a href={`${BASE_URL}${TEMPLATE_XLSX_PATH}`} download>
              Excel形式のテンプレ
            </a>
          </li>
          <li>
            <strong>記入例を書き換える。</strong>「使い方」タブに書き方があります。タブの名前と1行目の見出しは変えないでください。
          </li>
          <li>
            <strong>共有する。</strong>右上の「共有」で、一般的なアクセスを「リンクを知っている全員」、役割を「閲覧者」にします。共同管理者は「編集者」として招待します。
          </li>
          <li>
            <strong>シートのURLを貼り付けて確認する。</strong>シートを開いたときのアドレスバーのURLです。
          </li>
        </ol>
        <form onSubmit={openSheet}>
          <label>
            スプレッドシートのURL
            <input value={sheetUrl} onChange={(e) => setSheetUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…/edit" inputMode="url" />
          </label>
          {sheetErr ? (
            <p className="errors" role="alert">
              {sheetErr}
            </p>
          ) : null}
          <button className="btn primary" type="submit">
            確認する
          </button>
        </form>
        <p className="warn">
          共有したシートは、URLを知っている人なら誰でも読めます（ほかのタブやコメントも含みます）。本名、電話番号、住所、入館の暗証番号、公開してよいと言われていないSNSは書かないでください。
        </p>
        {recentSheets.length ? (
          <>
            <h3 className="section-sub">この端末で確認したシート</h3>
            <ul className="pick-list">
              {recentSheets.map((r) => (
                <li key={r.sheetId} className="recent">
                  <a className="pick" href={`#/sheet/${r.sheetId}`}>
                    <span className="person-name">{r.name}</span>
                    <span className="chars">{fmtDateJa(r.date)}</span>
                  </a>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      removeRecentSheet(r.sheetId);
                      setRecentSheets(loadRecentSheets());
                    }}
                  >
                    一覧から外す
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </main>
  );
}

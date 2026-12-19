import { useState } from 'react';
import { navigate } from '../App.tsx';
import { isEventId, newEventId } from '../model/ids.ts';
import { fmtDateJa, isValidDate, parseHm } from '../model/time.ts';
import { loadRecent, loadRecentSheets, removeRecent, removeRecentSheet } from '../data/storage.ts';
import { BASE_URL, TEMPLATE_SHEET_URL, TEMPLATE_XLSX_PATH } from '../config.ts';
import { extractSheetId, sheetCopyUrl } from '../sheet/url.ts';
import { setPendingNew } from './pending.ts';

export function AdminHome() {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('17:00');
  const [errors, setErrors] = useState<string[]>([]);
  const [reentry, setReentry] = useState('');
  const [reErr, setReErr] = useState('');
  const [recent, setRecent] = useState(loadRecent);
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

  const create = (e: { preventDefault(): void }) => {
    e.preventDefault();
    const errs: string[] = [];
    const s = parseHm(start);
    const en = parseHm(end);
    if (!name.trim()) errs.push('併せの名前を入力してください');
    if (!isValidDate(date)) errs.push('開催日を入力してください');
    if (s === null || en === null) errs.push('開始・終了時刻を入力してください');
    else if (en <= s) errs.push('終了は開始より後にしてください（日付をまたぐ併せは作れません）');
    setErrors(errs);
    if (errs.length) return;
    const id = newEventId();
    setPendingNew(id, { name: name.trim(), date, startMin: s!, endMin: en!, studios: [], booths: [], people: [], slots: [] });
    navigate(`/admin/${id}`);
  };

  const reenter = (e: { preventDefault(): void }) => {
    e.preventDefault();
    const m = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(reentry.trim().toLowerCase());
    if (!m || !isEventId(m[1])) {
      setReErr('併せIDか、管理用・参加者用のURLを貼り付けてください');
      return;
    }
    navigate(`/admin/${m[1]}`);
  };

  return (
    <main className="page narrow admin">
      <h1 className="title">併せのタイスケ　管理</h1>
      <p className="hint">
        この画面は誰でも開けます。予定を直せるのは、スプレッドシート（またはGitHubリポジトリ）の編集権限を持つ人だけです。
      </p>
      <section className="panel">
        <h2 className="section-title">スプレッドシートで作る（おすすめ）</h2>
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
      <details className="panel">
        <summary>
          <strong>GitHubで管理する（上級者向け）</strong>
        </summary>
        <p className="hint">アプリで編集した内容をGitHubのプルリクエストで確定する方法です。変更の履歴と検査が残る代わりに、反映まで数分かかり、管理者全員にGitHubアカウントが要ります。</p>
      <section className="panel">
        <h2 className="section-title">併せを作成</h2>
        <form onSubmit={create} noValidate>
          <label>
            名前
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例：星灯り併せ" />
          </label>
          <label>
            開催日
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <div className="row2">
            <label>
              開始
              <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label>
              終了
              <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          {errors.length ? (
            <ul className="errors" role="alert">
              {errors.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          ) : null}
          <button className="btn primary" type="submit">
            作成して編集を始める
          </button>
        </form>
      </section>
      <section className="panel">
        <h2 className="section-title">IDから再入場</h2>
        <form onSubmit={reenter}>
          <label>
            併せIDまたはURL
            <input value={reentry} onChange={(e) => setReentry(e.target.value)} />
          </label>
          {reErr ? <p className="errors">{reErr}</p> : null}
          <button className="btn" type="submit">
            開く
          </button>
        </form>
      </section>
      <section className="panel">
        <h2 className="section-title">この端末の最近の併せ</h2>
        {recent.length === 0 ? <p className="empty">まだありません</p> : null}
        <ul className="pick-list">
          {recent.map((r) => (
            <li key={r.eventId} className="recent">
              <a className="pick" href={`#/admin/${r.eventId}`}>
                <span className="person-name">{r.name}</span>
                <span className="chars">{fmtDateJa(r.date)}</span>
              </a>
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  removeRecent(r.eventId);
                  setRecent(loadRecent());
                }}
              >
                一覧から外す
              </button>
            </li>
          ))}
        </ul>
      </section>
      </details>
    </main>
  );
}

// 管理者向け：スプレッドシートを読み込めるか、書き方に問題がないかを確かめ、参加者用URLを配る画面。
import { useEffect, useMemo } from 'react';
import { touchRecentSheet } from '../data/storage.ts';
import { fmtDateJa, fmtIsoTokyo, fmtRange } from '../model/time.ts';
import { validatePlan } from '../model/validate.ts';
import { sheetKey, sheetLoader } from '../sheet/sheetLoader.ts';
import { sheetEditUrl } from '../sheet/url.ts';
import { ParticipantScreen } from './Participant.tsx';
import { SharePanel } from './SharePanel.tsx';
import { useFeed, useMinuteClock } from './useFeed.ts';

export function SheetCheck({ sheetId }: { sheetId: string }) {
  const { state, refresh } = useFeed(sheetKey(sheetId), { useCache: false, makeLoader: () => sheetLoader(sheetId) });
  const nowMs = useMinuteClock();
  const file = state.file;
  const plan = file?.status === 'live' ? file.plan : null;
  const planIssues = useMemo(() => (plan ? validatePlan(plan) : []), [plan]);
  const rowIssues = state.issues;
  const errors = rowIssues.filter((i) => i.level === 'error');
  const warnings = rowIssues.filter((i) => i.level === 'warning');

  useEffect(() => {
    if (plan) touchRecentSheet({ sheetId, name: plan.name, date: plan.date });
  }, [sheetId, plan?.name, plan?.date]); // eslint-disable-line react-hooks/exhaustive-deps

  const slotLabel = (slotId?: string) => {
    const s = plan?.slots.find((x) => x.slotId === slotId);
    return s ? `（予定タブ ID ${s.slotId}・${fmtRange(s.startMin, s.endMin)}）` : '';
  };

  return (
    <div className="app admin">
      <main className="page">
        <header className="plan-header">
          <h1 className="title">{plan ? `${plan.name}　シートの確認` : 'シートの確認'}</h1>
          {plan ? <p className="sub">{fmtDateJa(plan.date)}</p> : null}
        </header>
        <p className="hint">
          予定はこのスプレッドシートで直します。直すと、参加者の画面は表示中なら30秒ごとの確認で切り替わります。この画面を開いたまま直すと、ここでも結果を確かめられます。
        </p>
        <div className="form-actions">
          <a className="btn" href={sheetEditUrl(sheetId)} target="_blank" rel="noopener noreferrer">
            シートを開く
          </a>
          <button type="button" className="btn" onClick={refresh} disabled={state.loading}>
            {state.loading ? '確認中…' : '今すぐ読み込み直す'}
          </button>
        </div>
        <p className="hint">最終確認 {fmtIsoTokyo(state.lastFetchedAt)}</p>

        {state.error ? <LoadError error={state.error} /> : null}
        {file?.status === 'closed' ? <p className="warn">「基本」タブの公開状態が「終了」です。参加者には「この併せの公開は終了しました」と表示されます。</p> : null}

        <h2 className="section-title">書き方のチェック</h2>
        {!file && !state.error ? <p>読み込み中…</p> : null}
        {errors.length === 0 && warnings.length === 0 && planIssues.length === 0 && plan ? (
          <p className="ok">問題は見つかりませんでした。</p>
        ) : null}
        {errors.length ? (
          <div className="warn" role="alert">
            <p>
              <strong>直してほしいところ（{errors.length}件）</strong>：この行は参加者の画面に出ません。
            </p>
            <ul>
              {errors.map((i, k) => (
                <li key={k}>
                  {i.tab}タブ{i.row ? ` ${i.row}行目` : ''}：{i.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {planIssues.length ? (
          <div className="warn" role="alert">
            <p>
              <strong>予定の重なりなど（{planIssues.length}件）</strong>：参加者の画面には出ていますが、当日混乱するおそれがあります。
            </p>
            <ul>
              {planIssues.map((i, k) => (
                <li key={k}>
                  {i.message}
                  {slotLabel(i.slotId)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {warnings.length ? (
          <details>
            <summary>念のため確認してほしいところ（{warnings.length}件）</summary>
            <ul>
              {warnings.map((i, k) => (
                <li key={k}>
                  {i.tab}タブ{i.row ? ` ${i.row}行目` : ''}：{i.message}
                </li>
              ))}
            </ul>
          </details>
        ) : null}

        {plan ? (
          <>
            <h2 className="section-title">参加者からの見え方</h2>
            <div className="preview-frame">
              <ParticipantScreen eventId={`preview:${sheetId}`} plan={plan} previous={null} revision={0} nowMs={nowMs} preview />
            </div>
            <SharePanel
              participantHash={`/s/${sheetId}`}
              adminHash={`/sheet/${sheetId}`}
              adminNote="このURLとシートのURLは、共同管理者にだけ渡してください。共同管理者には、スプレッドシートの「共有」から編集者として招待してください。"
            />
          </>
        ) : null}

        <h2 className="section-title">公開を終えるとき</h2>
        <ol className="steps">
          <li>「基本」タブの「公開状態」を「終了」にします。参加者の画面は「この併せの公開は終了しました」になり、端末に残った予定も消えます。</li>
          <li>しばらくしてから、シートの共有を「制限付き」に戻します。戻したあとは、誰もシートを読めなくなります。</li>
        </ol>
        <p className="hint">共有している間は、URLを知っている人なら誰でもシートそのもの（ほかのタブやコメントを含む）を読めます。名簿以外の個人情報は書かないでください。</p>
      </main>
    </div>
  );
}

function LoadError({ error }: { error: string }) {
  if (error === 'not-shared')
    return (
      <div className="warn" role="alert">
        <p>
          <strong>シートを読めません。共有の設定を確認してください。</strong>
        </p>
        <ol className="steps">
          <li>シートの右上の「共有」を押します。</li>
          <li>「一般的なアクセス」を「リンクを知っている全員」にし、役割を「閲覧者」にします。</li>
          <li>「完了」を押してから、この画面の「今すぐ読み込み直す」を押します。</li>
        </ol>
      </div>
    );
  if (error === 'not-found') return <p className="warn" role="alert">シートが見つかりません。URLが正しいか、シートが削除されていないか確認してください。</p>;
  if (error === 'invalid')
    return (
      <p className="warn" role="alert">
        シートの書き方に問題があり、予定を読み込めません。下の「直してほしいところ」を直してください（タブの名前や1行目の見出しを変えていないかも確認してください）。
      </p>
    );
  return (
    <p className="warn" role="alert">
      シートを読み込めません。通信状態を確認して、もう一度お試しください。何度試しても読めない場合は、ブラウザやGoogle側の制限で読めない可能性があります。
    </p>
  );
}

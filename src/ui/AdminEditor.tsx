import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { setLeaveGuard } from '../App.tsx';
import { appUrl, githubLinks, EVENTS_DIR } from '../config.ts';
import { diffPlans } from '../model/diff.ts';
import { buildClosedFile, buildLiveFile, normalizePlan, stringifyEventFile } from '../model/serialize.ts';
import { fmtDateJa, fmtIsoTokyo, isValidDate, parseHm, toHmInput } from '../model/time.ts';
import type { EventFile, Plan } from '../model/types.ts';
import { validatePlan } from '../model/validate.ts';
import { parseEventFile } from '../model/parse.ts';
import { deleteDraft, loadDraft, loadSubmission, saveDraft, saveSubmission, touchRecent, type Draft, type Submission } from '../data/storage.ts';
import { PeoplePanel, ShiftPanel, SlotsPanel, VenuePanel } from './AdminForms.tsx';
import { ParticipantScreen } from './Participant.tsx';
import { takePendingNew } from './pending.ts';
import { useFeed, useMinuteClock } from './useFeed.ts';

interface Work {
  plan: Plan;
  baseRevision: number;
  basePlan: Plan | null;
}

type Tab = 'basic' | 'venue' | 'people' | 'slots' | 'shift' | 'preview' | 'publish' | 'share';
const TABS: [Tab, string][] = [
  ['basic', '基本'],
  ['venue', '会場'],
  ['people', '参加者'],
  ['slots', '予定'],
  ['shift', '当日変更'],
  ['preview', '参加者として確認'],
  ['publish', '確認・提出'],
  ['share', '共有'],
];

const snap = (p: Plan | null) => (p ? JSON.stringify(normalizePlan(p)) : '');

export function AdminEditor({ eventId }: { eventId: string }) {
  const { state: feed, refresh } = useFeed(eventId, { useCache: false });
  const nowMs = useMinuteClock();
  const [pending] = useState(() => takePendingNew(eventId));
  const [savedDraft, setSavedDraft] = useState<Draft | null>(() => loadDraft(eventId));
  const [work, setWork] = useState<Work | null>(() => (pending ? { plan: pending, baseRevision: 0, basePlan: null } : null));
  const [draftChoice, setDraftChoice] = useState<'ask' | 'done'>(() => (pending || !loadDraft(eventId) ? 'done' : 'ask'));
  const [savedSnap, setSavedSnap] = useState(() => (pending ? '' : snap(loadDraft(eventId)?.plan ?? null)));
  const [tab, setTab] = useState<Tab>(pending ? 'venue' : 'slots');
  const [focusId, setFocusId] = useState<string | null>(null);
  const [sub, setSub] = useState<Submission | null>(() => loadSubmission(eventId));

  const resolved = feed.file !== null || feed.error !== null;
  const published = feed.file;

  // 初期化：配信済みの最新データで作業を始める
  useEffect(() => {
    if (work || !resolved || draftChoice === 'ask') return;
    if (published?.status === 'live') {
      setWork({ plan: published.plan, baseRevision: published.revision, basePlan: published.plan });
      setSavedSnap(snap(published.plan));
    }
  }, [resolved, published, work, draftChoice]);

  const setPlan = (fn: (p: Plan) => Plan) => setWork((w) => (w ? { ...w, plan: fn(w.plan) } : w));

  const dirty = !!work && snap(work.plan) !== savedSnap && snap(work.plan) !== snap(work.basePlan);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    setLeaveGuard(() => !dirtyRef.current || window.confirm('保存していない変更があります。破棄して移動しますか？'));
    const onBefore = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBefore);
    return () => {
      setLeaveGuard(null);
      window.removeEventListener('beforeunload', onBefore);
    };
  }, []);

  useEffect(() => {
    if (work) touchRecent({ eventId, name: work.plan.name, date: work.plan.date });
  }, [eventId, work?.plan.name, work?.plan.date]); // eslint-disable-line react-hooks/exhaustive-deps

  // 提出した版の配信状況
  const subFile = useMemo<EventFile | null>(() => {
    if (!sub) return null;
    try {
      return parseEventFile(JSON.parse(sub.json));
    } catch {
      return null;
    }
  }, [sub]);
  const deployState: 'none' | 'not-submitted' | 'awaiting' | 'deployed' | 'mismatch' = !sub
    ? 'none'
    : published && published.revision === sub.revision
      ? stringifyEventFile(published) === sub.json
        ? 'deployed'
        : 'mismatch'
      : published && published.revision > sub.revision
        ? 'mismatch'
        : sub.submitted
          ? 'awaiting'
          : 'not-submitted';

  // 自分の提出した版が配信されたら、それを新しい基準にする
  useEffect(() => {
    if (deployState !== 'deployed' || !work || !published || published.status !== 'live') return;
    if (work.baseRevision >= published.revision) return;
    const mine = subFile?.status === 'live' && snap(subFile.plan) === snap(work.plan);
    if (mine) {
      setWork({ plan: published.plan, baseRevision: published.revision, basePlan: published.plan });
      setSavedSnap(snap(published.plan));
      if (savedDraft) {
        deleteDraft(eventId);
        setSavedDraft(null);
      }
    }
  }, [deployState, published, work, subFile, savedDraft, eventId]);

  const newer = !!work && !!published && published.revision > work.baseRevision && deployState !== 'deployed';

  // ── 下書き選択 ──
  if (draftChoice === 'ask' && savedDraft) {
    return (
      <main className="page narrow admin">
        <h1 className="title">保存した下書きがあります</h1>
        <p>
          「{savedDraft.plan.name}」の下書き（第{savedDraft.baseRevision}版をもとに {fmtIsoTokyo(savedDraft.savedAt)} に保存、{fmtIsoTokyo(savedDraft.expiresAt)}{' '}
          に自動で消えます）
        </p>
        {published && published.revision > savedDraft.baseRevision ? (
          <p className="warn">この下書きのあとに第{published.revision}版が配信されています。下書きを開くと、公開ファイルを作る前に最新版との差分確認が必要です。</p>
        ) : null}
        {!resolved ? <p>配信済みデータを確認中…</p> : null}
        <div className="form-actions">
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setWork({
                plan: savedDraft.plan,
                baseRevision: savedDraft.baseRevision,
                basePlan: published?.status === 'live' && published.revision === savedDraft.baseRevision ? published.plan : null,
              });
              setSavedSnap(snap(savedDraft.plan));
              setDraftChoice('done');
            }}
          >
            下書きを開く
          </button>
          <button type="button" className="btn" disabled={!resolved} onClick={() => setDraftChoice('done')}>
            配信済みの最新版で始める
          </button>
          <button
            type="button"
            className="btn danger"
            onClick={() => {
              deleteDraft(eventId);
              setSavedDraft(null);
              setDraftChoice('done');
            }}
          >
            下書きを削除
          </button>
        </div>
      </main>
    );
  }

  if (!work) {
    return (
      <main className="page narrow admin">
        <h1 className="title">併せのタイスケ　管理</h1>
        {!resolved ? <p>配信済みデータを読み込み中…</p> : null}
        {published?.status === 'closed' ? <p>この併せは公開を終了しています（第{published.revision}版）。</p> : null}
        {feed.error === 'not-found' ? (
          <>
            <p role="alert">この併せはまだ配信されていないか、IDが違います。</p>
            <p className="hint">作成した端末で下書きを保存していれば、その端末から続けられます。GitHubでの提出・マージが済んでいる場合は、配信が終わるまで数分待って再読込してください。</p>
          </>
        ) : feed.error ? (
          <p role="alert">最新版を確認できません。通信状態を確認してください。</p>
        ) : null}
        <div className="form-actions">
          <button type="button" className="btn" onClick={refresh}>
            もう一度読み込む
          </button>
          <a className="btn" href="#/admin">
            管理トップへ
          </a>
        </div>
      </main>
    );
  }

  const plan = work.plan;
  const jump = (slotId: string) => {
    setTab('slots');
    setFocusId(slotId);
    requestAnimationFrame(() => document.getElementById(`edit-${slotId}`)?.scrollIntoView?.({ block: 'center' }));
  };

  return (
    <div className="app admin">
      <main className="page">
        <header className="plan-header">
          <h1 className="title">{plan.name || '（名前未設定）'}　管理</h1>
          <p className="sub">
            {fmtDateJa(plan.date)}・もとにした版：{work.baseRevision === 0 ? 'なし（新規）' : `第${work.baseRevision}版`}
          </p>
        </header>
        <p className="hint">ここでの編集はこの端末だけの作業です。参加者には、GitHubで確定して配信されるまで見えません。</p>
        {newer ? (
          <ConflictBanner
            latest={published!}
            work={work}
            onReload={() => {
              if (!window.confirm('この端末の変更を破棄して、最新版を読み込みますか？')) return;
              if (published!.status === 'live') {
                setWork({ plan: published!.plan, baseRevision: published!.revision, basePlan: published!.plan });
                setSavedSnap(snap(published!.plan));
              }
            }}
          />
        ) : null}
        <DraftBar
          dirty={dirty}
          savedDraft={savedDraft}
          onSave={() => {
            const d = saveDraft(eventId, work.baseRevision, work.plan);
            setSavedDraft(d);
            setSavedSnap(snap(work.plan));
          }}
          onDelete={() => {
            deleteDraft(eventId);
            setSavedDraft(null);
            setSavedSnap(snap(work.basePlan));
          }}
          isNew={work.baseRevision === 0}
        />
        <nav className="admin-tabs" aria-label="管理メニュー">
          {TABS.map(([t, label]) => (
            <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>
              {label}
            </button>
          ))}
        </nav>
        {tab === 'basic' ? <BasicPanel plan={plan} setPlan={setPlan} /> : null}
        {tab === 'venue' ? <VenuePanel plan={plan} setPlan={setPlan} /> : null}
        {tab === 'people' ? <PeoplePanel plan={plan} setPlan={setPlan} /> : null}
        {tab === 'slots' ? <SlotsPanel plan={plan} setPlan={setPlan} focusId={focusId} /> : null}
        {tab === 'shift' ? <ShiftPanel plan={plan} setPlan={setPlan} onJump={jump} /> : null}
        {tab === 'preview' ? (
          <div className="preview-frame">
            <p className="warn">プレビューです。参加者にはまだ届いていません。</p>
            <ParticipantScreen eventId={eventId} plan={plan} previous={null} revision={0} nowMs={nowMs} preview />
          </div>
        ) : null}
        {tab === 'publish' ? (
          <PublishPanel
            eventId={eventId}
            work={work}
            published={published}
            blocked={newer}
            sub={sub}
            deployState={deployState}
            setSub={(s) => {
              saveSubmission(eventId, s);
              setSub(s);
            }}
            onJump={jump}
            onRefresh={refresh}
            lastFetchedAt={feed.lastFetchedAt}
          />
        ) : null}
        {tab === 'share' ? <SharePanel eventId={eventId} /> : null}
      </main>
    </div>
  );
}

function DraftBar({ dirty, savedDraft, onSave, onDelete, isNew }: { dirty: boolean; savedDraft: Draft | null; onSave: () => void; onDelete: () => void; isNew: boolean }) {
  return (
    <div className="draft-bar">
      <span>
        {dirty ? '保存していない変更があります' : '変更はありません'}
        {savedDraft ? `（この端末に保存済み・${fmtIsoTokyo(savedDraft.expiresAt)}まで）` : ''}
      </span>
      <button type="button" className="btn small" onClick={onSave}>
        この端末に下書き保存（7日間）
      </button>
      {savedDraft ? (
        <button type="button" className="btn small danger" onClick={onDelete}>
          下書きを削除
        </button>
      ) : null}
      {isNew && !savedDraft ? <p className="hint">新規の併せは、配信されるまでこの画面にしかありません。再読込で消えないよう下書き保存をおすすめします。</p> : null}
    </div>
  );
}

function ConflictBanner({ latest, work, onReload }: { latest: EventFile; work: Work; onReload: () => void }) {
  const theirs = diffPlans(work.basePlan, latest.status === 'live' ? latest.plan : null);
  const mine = diffPlans(work.basePlan, work.plan);
  return (
    <div className="warn" role="alert">
      <p>
        <strong>
          作業中に新しい版（第{latest.revision}版）が配信されました。この下書きは第{work.baseRevision}版をもとにしているため、このままでは公開ファイルを作れません。
        </strong>
      </p>
      <details>
        <summary>配信された変更（{theirs.length}件）</summary>
        <ul>
          {theirs.map((d, i) => (
            <li key={i}>{d.text}</li>
          ))}
        </ul>
      </details>
      <details>
        <summary>あなたの変更（{mine.length}件）</summary>
        <ul>
          {mine.map((d, i) => (
            <li key={i}>{d.text}</li>
          ))}
        </ul>
      </details>
      <p className="hint">最新版を読み込み、あなたの変更を見ながら入力し直してください。</p>
      <button type="button" className="btn" onClick={onReload}>
        最新版を読み込んで編集し直す
      </button>
    </div>
  );
}

function BasicPanel({ plan, setPlan }: { plan: Plan; setPlan: (fn: (p: Plan) => Plan) => void }) {
  const [start, setStart] = useState(toHmInput(plan.startMin));
  const [end, setEnd] = useState(toHmInput(plan.endMin));
  return (
    <section>
      <h2 className="section-title">基本情報</h2>
      <label>
        名前
        <input value={plan.name} onChange={(e) => setPlan((p) => ({ ...p, name: e.target.value }))} />
      </label>
      <label>
        開催日
        <input type="date" value={plan.date} onChange={(e) => isValidDate(e.target.value) && setPlan((p) => ({ ...p, date: e.target.value }))} />
      </label>
      <div className="row2">
        <label>
          開始
          <input
            type="time"
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              const m = parseHm(e.target.value);
              if (m !== null) setPlan((p) => ({ ...p, startMin: m }));
            }}
          />
        </label>
        <label>
          終了
          <input
            type="time"
            value={end}
            onChange={(e) => {
              setEnd(e.target.value);
              const m = parseHm(e.target.value);
              if (m !== null) setPlan((p) => ({ ...p, endMin: m }));
            }}
          />
        </label>
      </div>
      <label>
        全体連絡（任意）
        <textarea rows={2} value={plan.notice ?? ''} onChange={(e) => setPlan((p) => ({ ...p, notice: e.target.value }))} />
      </label>
      <p className="hint">非公開の撮影、参加者だけに知らせたい住所や時刻は入力しないでください。公開データは誰でも読めます。</p>
    </section>
  );
}

function download(name: string, text: string) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const DEPLOY_TEXT = {
  none: 'まだ公開ファイルを作っていません',
  'not-submitted': 'まだ提出していません',
  awaiting: '配信確認待ち（GitHubでのマージと配信が終わると自動で確認します）',
  deployed: '配信を確認しました',
  mismatch: '配信された内容が提出したファイルと違います。差分を確認してください',
} as const;

function PublishPanel({
  eventId,
  work,
  published,
  blocked,
  sub,
  deployState,
  setSub,
  onJump,
  onRefresh,
  lastFetchedAt,
}: {
  eventId: string;
  work: Work;
  published: EventFile | null;
  blocked: boolean;
  sub: Submission | null;
  deployState: keyof typeof DEPLOY_TEXT;
  setSub: (s: Submission | null) => void;
  onJump: (id: string) => void;
  onRefresh: () => void;
  lastFetchedAt: number | null;
}) {
  const issues = useMemo(() => validatePlan(work.plan), [work.plan]);
  const diff = useMemo(() => diffPlans(work.basePlan, work.plan), [work]);
  const [copied, setCopied] = useState('');
  const links = githubLinks(eventId);
  const snsCount = work.plan.people.reduce((n, p) => n + p.sns.length, 0);
  const canCreate = !blocked && issues.length === 0 && (diff.length > 0 || work.baseRevision === 0) && (!published || published.revision === work.baseRevision);

  const create = (closed = false) => {
    if (closed && !window.confirm('公開を終了するファイルを作りますか？配信されると参加者の画面から予定と名簿が消えます。')) return;
    const f = closed ? buildClosedFile(eventId, work.baseRevision) : buildLiveFile(eventId, work.plan, work.baseRevision);
    setSub({ revision: f.revision, json: stringifyEventFile(f), createdAt: Date.now(), submitted: false });
    setCopied('');
  };
  const pubMismatch =
    deployState === 'mismatch' && published && sub
      ? (() => {
          try {
            const mine = parseEventFile(JSON.parse(sub.json));
            return diffPlans(mine.status === 'live' ? mine.plan : null, published.status === 'live' ? published.plan : null);
          } catch {
            return [];
          }
        })()
      : [];

  return (
    <section>
      <h2 className="section-title">確認・提出</h2>
      <div className="panel">
        <p>
          状態：<strong>{DEPLOY_TEXT[deployState]}</strong>
        </p>
        <p className="hint">
          配信中の版：{published ? `第${published.revision}版（${published.status === 'closed' ? '公開終了' : '公開中'}）` : 'なし'}・最終確認 {fmtIsoTokyo(lastFetchedAt)}{' '}
          <button type="button" className="btn small" onClick={onRefresh}>
            今すぐ確認
          </button>
        </p>
        {pubMismatch.length ? (
          <ul>
            {pubMismatch.map((d, i) => (
              <li key={i}>{d.text}</li>
            ))}
          </ul>
        ) : null}
      </div>

      <h3 className="section-sub">1. 検査</h3>
      {issues.length === 0 ? (
        <p className="ok">時間・人・場所の整合性に問題はありません。</p>
      ) : (
        <ul className="errors" role="alert">
          {issues.map((i, k) => (
            <li key={k}>
              {i.message}{' '}
              {i.slotId ? (
                <button type="button" className="btn small" onClick={() => onJump(i.slotId!)}>
                  この枠へ
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p>一般公開に同意したSNS：{snsCount}件。同意のないSNSはファイルに含めません。</p>
      <p className="hint">GitHubの公開リポジトリに入れた内容は誰でも読めます。Gitの履歴や過去のコピーは、後から回収できません。</p>
      <p>
        取得元の版：{work.baseRevision === 0 ? 'なし（新規）' : `第${work.baseRevision}版`} → 作成する版：第{work.baseRevision + 1}版
      </p>
      {blocked ? <p className="warn">新しい版が配信されているため作成できません。画面上部の案内から最新版を読み込んでください。</p> : null}

      <h3 className="section-sub">2. 変更前後（{diff.length}件）</h3>
      <ul className="diff">
        {diff.map((d, i) => (
          <li key={i}>{d.text}</li>
        ))}
        {diff.length === 0 ? <li>配信中の版から変更はありません</li> : null}
      </ul>

      <h3 className="section-sub">3. 公開ファイルを作って提出する</h3>
      <button type="button" className="btn primary" disabled={!canCreate} onClick={() => create(false)}>
        公開ファイルを作成
      </button>
      {sub ? (
        <div className="panel">
          <p>
            第{sub.revision}版のファイル（{fmtIsoTokyo(sub.createdAt)} 作成）。ファイル名：<code>{eventId}.json</code>
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              onClick={() =>
                navigator.clipboard?.writeText(sub.json).then(
                  () => setCopied('コピーしました'),
                  () => setCopied('コピーできませんでした。下の欄を長押しして選択してください'),
                )
              }
            >
              JSONをコピー
            </button>
            <button type="button" className="btn" onClick={() => download(`${eventId}.json`, sub.json)}>
              ファイルとして保存
            </button>
            {links ? (
              <a className="btn" href={work.baseRevision === 0 ? links.newFile : links.edit} target="_blank" rel="noopener noreferrer">
                GitHubで対象ファイルを開く
              </a>
            ) : null}
          </div>
          {copied ? <p className="ok">{copied}</p> : null}
          <textarea readOnly rows={6} value={sub.json} aria-label="公開ファイルの内容" />
          <ol className="steps">
            {work.baseRevision === 0 ? (
              <li>
                GitHubで <code>{EVENTS_DIR}/</code> フォルダに、ファイル名 <code>{eventId}.json</code> で新しいファイルを作ります。
              </li>
            ) : (
              <li>
                GitHubで <code>
                  {EVENTS_DIR}/{eventId}.json
                </code>{' '}
                を開き、鉛筆アイコンで編集します。中身をすべて消してから貼り付けます。
              </li>
            )}
            <li>コピーしたJSONを貼り付けるか、保存したファイルをアップロードします。</li>
            <li>「Commit changes」で「Create a new branch」を選び、プルリクエストを作ります。</li>
            <li>検査が成功したことを確認してから、マージ担当者がマージします。</li>
          </ol>
          {!links ? <p className="hint">リポジトリが設定されていないため、GitHubへのリンクは表示していません（READMEの「配信設定」を参照）。</p> : null}
          {!sub.submitted && deployState === 'not-submitted' ? (
            <button type="button" className="btn primary" onClick={() => setSub({ ...sub, submitted: true })}>
              GitHubにプルリクエストを出した
            </button>
          ) : null}
          <button type="button" className="btn small danger" onClick={() => setSub(null)}>
            このファイルを破棄
          </button>
        </div>
      ) : null}

      <h3 className="section-sub">公開を終了する</h3>
      <p className="hint">終了用のファイルには名簿と予定を含めません。配信されると参加者には「この併せの公開は終了しました」と表示されます。配布済みのファイルや履歴の完全な削除はできません。</p>
      <button type="button" className="btn danger" disabled={blocked || !published || published.status !== 'live' || published.revision !== work.baseRevision} onClick={() => create(true)}>
        公開を終了するファイルを作成
      </button>
    </section>
  );
}

function SharePanel({ eventId }: { eventId: string }) {
  const pUrl = appUrl(`/p/${eventId}`);
  const aUrl = appUrl(`/admin/${eventId}`);
  const [qr, setQr] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    // QRコードは端末内で生成する（外部サービスに送らない）
    let alive = true;
    QRCode.toDataURL(pUrl, { margin: 1, width: 240 }).then(
      (d) => alive && setQr(d),
      () => alive && setQr(''),
    );
    return () => {
      alive = false;
    };
  }, [pUrl]);
  const copy = (t: string, label: string) =>
    navigator.clipboard?.writeText(t).then(
      () => setMsg(`${label}をコピーしました`),
      () => setMsg('コピーできませんでした。長押しで選択してください'),
    );
  return (
    <section>
      <h2 className="section-title">共有</h2>
      <div className="panel share-participant">
        <h3 className="section-sub">参加者用（参加者・カメラマンに配る）</h3>
        <p className="hint">予定・名簿・会場を見るだけのURLです。登録やログインは不要です。</p>
        <p className="url">{pUrl}</p>
        <button type="button" className="btn" onClick={() => copy(pUrl, '参加者用URL')}>
          参加者用URLをコピー
        </button>
        {qr ? <img src={qr} alt="参加者用URLのQRコード" width={240} height={240} /> : null}
      </div>
      <div className="panel share-admin">
        <h3 className="section-sub">管理者用（共同管理者だけに渡す）</h3>
        <p className="hint">
          このURLは誰でも開けますが、正式なデータを変えられるのはGitHubリポジトリの権限を持つ人だけです。共同管理者はGitHubで招待してください。
        </p>
        <p className="url">{aUrl}</p>
        <button type="button" className="btn" onClick={() => copy(aUrl, '管理者用URL')}>
          管理者用URLをコピー
        </button>
      </div>
      {msg ? <p className="ok">{msg}</p> : null}
    </section>
  );
}

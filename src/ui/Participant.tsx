import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { diffPlans, personalNotices } from '../model/diff.ts';
import { tokyoNow, fmtIsoTokyo } from '../model/time.ts';
import type { EventFile, Plan } from '../model/types.ts';
import { loadSelection, saveSelection } from '../data/storage.ts';
import type { FeedState } from '../data/poller.ts';
import { sheetKey, sheetLoader } from '../sheet/sheetLoader.ts';
import { AllView, MySchedule, PeopleView, PersonPicker, PlanHeader, VenueView, personLabel } from './PlanViews.tsx';
import { useFeed, useMinuteClock } from './useFeed.ts';

type Tab = 'me' | 'all' | 'people' | 'venue';

export function ParticipantApp({ eventId }: { eventId: string }) {
  const { state, refresh } = useFeed(eventId);
  return <ParticipantFeedView eventId={eventId} state={state} refresh={refresh} mode="json" />;
}

export function SheetParticipantApp({ sheetId }: { sheetId: string }) {
  const key = sheetKey(sheetId);
  const { state, refresh } = useFeed(key, { makeLoader: (cached) => sheetLoader(sheetId, cached) });
  return <ParticipantFeedView eventId={key} state={state} refresh={refresh} mode="sheet" />;
}

export type FeedMode = 'json' | 'sheet';

export function ParticipantFeedView({ eventId, state, refresh, mode }: { eventId: string; state: FeedState; refresh: () => void; mode: FeedMode }) {
  const nowMs = useMinuteClock();
  const file = state.file;

  if (file?.status === 'closed') {
    return (
      <main className="page narrow">
        <h1 className="title">この併せの公開は終了しました</h1>
        <p>この端末に保存していた予定は消去しました。</p>
        <FreshnessBar state={state} onRefresh={refresh} mode={mode} />
      </main>
    );
  }
  if (!file) {
    return (
      <main className="page narrow">
        <h1 className="title">併せのタイスケ</h1>
        {state.error === 'not-found' ? (
          <p role="alert">まだ配信されていないか、URLが違います。主催者から届いたURLをもう一度確認してください。</p>
        ) : state.error === 'not-shared' ? (
          <p role="alert">予定のシートを読めません。主催者に、シートの共有設定（リンクを知っている全員が閲覧可）を確認してもらってください。</p>
        ) : state.error === 'invalid' && mode === 'sheet' ? (
          <p role="alert">予定のシートの書き方に問題があり、読み込めません。主催者に伝えてください。</p>
        ) : state.error ? (
          <p role="alert">最新版を確認できません。通信状態を確認して、もう一度お試しください。</p>
        ) : (
          <p>読み込み中…</p>
        )}
        <button type="button" className="btn" onClick={refresh}>
          今すぐ更新
        </button>
      </main>
    );
  }
  return (
    <ParticipantScreen
      key={file.eventId}
      eventId={eventId}
      plan={file.plan}
      previous={state.previous}
      revision={file.revision}
      nowMs={nowMs}
      footer={
        <>
          <SheetIssueNote state={state} mode={mode} />
          <FreshnessBar state={state} onRefresh={refresh} mode={mode} />
        </>
      }
    />
  );
}

/** シートの一部が読めなかったときの参加者向けの一言（詳細は管理者の確認画面に出す） */
function SheetIssueNote({ state, mode }: { state: FeedState; mode: FeedMode }) {
  if (mode !== 'sheet') return null;
  const n = state.issues.filter((i) => i.level === 'error').length;
  if (n === 0) return null;
  return (
    <p className="warn" role="status">
      シートの一部（{n}か所）を読み込めなかったため、表示していない予定があるかもしれません。主催者に伝えてください。
    </p>
  );
}

export function FreshnessBar({ state, onRefresh, mode = 'json' }: { state: FeedState; onRefresh: () => void; mode?: FeedMode }) {
  const f = state.file;
  const stale = !!state.error || state.fromCache;
  return (
    <div className={`freshness${stale ? ' stale' : ''}`} role="status">
      <dl>
        <div>
          <dt>{mode === 'sheet' ? '内容の版' : '配信版'}</dt>
          <dd>{f ? `第${f.revision}版` : '—'}</dd>
        </div>
        <div>
          <dt>{mode === 'sheet' ? '変更に気づいた時刻' : 'データ更新時刻'}</dt>
          <dd>{f ? fmtIsoTokyo(f.updatedAt) : '—'}</dd>
        </div>
        <div>
          <dt>最終取得時刻</dt>
          <dd>{fmtIsoTokyo(state.lastFetchedAt)}</dd>
        </div>
      </dl>
      {state.error && f ? (
        <p className="warn">
          最新版を確認できません。{fmtIsoTokyo(state.lastFetchedAt)} に確認した内容を参考として表示しています。
        </p>
      ) : null}
      {state.fromCache && !state.error ? <p className="warn">前回確認した内容を表示しています。最新版を確認中です。</p> : null}
      <button type="button" className="btn small" onClick={onRefresh} disabled={state.loading}>
        {state.loading ? '確認中…' : '今すぐ更新'}
      </button>
      <p className="hint">
        {mode === 'sheet'
          ? '表示中は30秒ごとにシートを確認します。主催者がシートを直してから届くまで、少し時間がかかることがあります。'
          : '表示中は30秒ごとに新しい版を確認します。主催者の変更から届くまでには数分かかることがあります。'}
      </p>
    </div>
  );
}

export function ParticipantScreen({
  eventId,
  plan,
  previous,
  revision,
  nowMs,
  footer,
  preview = false,
}: {
  eventId: string;
  plan: Plan;
  previous: EventFile | null;
  revision: number;
  nowMs: number;
  footer?: ReactNode;
  preview?: boolean;
}) {
  const [selId, setSelId] = useState<string | null>(() => (preview ? null : loadSelection(eventId).personId));
  const [tab, setTab] = useState<Tab>(() => (selId ? 'me' : 'all'));
  const [viewPerson, setViewPerson] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [notices, setNotices] = useState<{ revision: number; lines: string[] } | null>(null);
  const shownRevision = useRef(revision);

  const me = selId ? plan.people.find((p) => p.personId === selId) ?? null : null;
  const missingSelf = !!selId && !me;

  const pick = (id: string | null) => {
    setSelId(id);
    if (!preview) saveSelection(eventId, { personId: id });
    setPicking(false);
    setTab(id ? 'me' : 'all');
  };

  // 新しい版を受信したら、自分に関係する変更を優先して案内する（スクロールは動かさない）
  useEffect(() => {
    if (revision === shownRevision.current) return;
    shownRevision.current = revision;
    if (!previous || previous.status !== 'live') return;
    const minute = tokyoNow(nowMs).minute;
    const lines = selId ? personalNotices(previous.plan, plan, selId, minute) : [];
    setNotices({ revision, lines: lines.length ? lines : ['予定が更新されました。変更のあった枠に「変更あり」と表示しています。'] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);

  const changedIds = useMemo(() => {
    if (!previous || previous.status !== 'live') return new Set<string>();
    return new Set(diffPlans(previous.plan, plan).map((d) => d.slotId).filter((x): x is string => !!x));
  }, [previous, plan]);

  const viewed = viewPerson ? plan.people.find((p) => p.personId === viewPerson) : null;

  return (
    <div className="app">
      <main className="page">
        <PlanHeader plan={plan} />
        <div className="self-bar">
          <span>{me ? `表示中の自分：${personLabel(me)}` : '自分を選ぶと、あなたの予定を先に表示します'}</span>
          <button type="button" className="btn small" onClick={() => setPicking(true)}>
            {me ? '変更' : '自分を選ぶ'}
          </button>
        </div>
        {missingSelf ? (
          <p className="warn" role="alert">
            選んでいた人が名簿に見つかりません。名前が変わったか削除された可能性があります。もう一度「自分を選ぶ」から選んでください。
          </p>
        ) : null}
        {notices ? (
          <div className="change-notice" role="status">
            <p>
              <strong>第{notices.revision}版に更新されました</strong>
            </p>
            <ul>
              {notices.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
            <button type="button" className="btn small" onClick={() => setNotices(null)}>
              閉じる
            </button>
          </div>
        ) : null}

        {viewed ? (
          <>
            <button type="button" className="btn small" onClick={() => setViewPerson(null)}>
              ← 戻る
            </button>
            <MySchedule plan={plan} person={viewed} nowMs={nowMs} title={`${viewed.name}さんの予定`} changedIds={changedIds} onShowAll={() => { setViewPerson(null); setTab('all'); }} />
          </>
        ) : tab === 'me' ? (
          me ? (
            <MySchedule plan={plan} person={me} nowMs={nowMs} title="自分の予定" changedIds={changedIds} onShowAll={() => setTab('all')} />
          ) : (
            <section>
              <h2 className="section-title">自分の予定</h2>
              <p className="empty">まだ自分を選んでいません。</p>
              <button type="button" className="btn" onClick={() => setPicking(true)}>
                自分を選ぶ
              </button>
            </section>
          )
        ) : tab === 'all' ? (
          <AllView plan={plan} nowMs={nowMs} highlightPersonId={me?.personId} changedIds={changedIds} onPerson={setViewPerson} />
        ) : tab === 'people' ? (
          <PeopleView plan={plan} onPerson={setViewPerson} />
        ) : (
          <VenueView plan={plan} />
        )}
        {footer}
      </main>
      <nav className="bottom-nav" aria-label="画面切り替え">
        {(
          [
            ['me', '自分の予定'],
            ['all', '全体'],
            ['people', '参加者'],
            ['venue', '会場'],
          ] as const
        ).map(([t, label]) => (
          <button
            key={t}
            type="button"
            aria-current={tab === t && !viewed ? 'page' : undefined}
            onClick={() => {
              setViewPerson(null);
              setTab(t);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {picking ? <PersonPicker plan={plan} currentId={selId} onPick={pick} onClose={() => setPicking(false)} /> : null}
    </div>
  );
}

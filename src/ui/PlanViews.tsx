// 参加者向けの表示部品。管理者の「参加者として確認」でも同じものを使う。
import { useMemo, useState } from 'react';
import { placeLabel } from '../model/diff.ts';
import { computeNow, focusSlotId, personalSlots, relationOf, slotState, sortSlots } from '../model/personal.ts';
import { profileUrl } from '../model/sns.ts';
import { fmtDateJa, fmtMin, fmtRange } from '../model/time.ts';
import { KIND_LABEL, ROLE_LABEL, SNS_LABEL, type Person, type Plan, type Role, type Slot } from '../model/types.ts';

export function personLabel(p: Person): string {
  const chars = p.characters.map((c) => `${c.name}役`).join('・');
  return chars ? `${p.name}（${chars}）` : p.name;
}

function performerEntries(plan: Plan, slot: Slot) {
  return slot.performers.map((pf) => {
    const p = plan.people.find((x) => x.personId === pf.personId);
    const c = p?.characters.find((x) => x.characterId === pf.characterId);
    return {
      personId: pf.personId,
      text: `${c?.name ?? '？'}（${p?.name ?? '？'}）${c?.costume ? `・${c.costume}` : ''}`,
    };
  });
}

function peopleNames(plan: Plan, ids: string[]) {
  return ids.map((id) => plan.people.find((p) => p.personId === id)?.name ?? '？');
}

export function PlanHeader({ plan }: { plan: Plan }) {
  const studio = plan.studios.map((s) => s.name).join('・');
  return (
    <header className="plan-header">
      <h1 className="title">{plan.name}</h1>
      <p className="sub">
        {fmtDateJa(plan.date)}
        {studio ? ` / ${studio}` : ''}
      </p>
      {plan.notice ? <p className="notice">全体連絡：{plan.notice}</p> : null}
    </header>
  );
}

const STATE_TEXT = { canceled: '中止', running: '進行中', done: '終了', upcoming: '' } as const;

export function SlotCard({
  plan,
  slot,
  nowMs,
  highlightPersonId,
  changed,
  onPerson,
}: {
  plan: Plan;
  slot: Slot;
  nowMs: number;
  highlightPersonId?: string | null;
  changed?: boolean;
  onPerson?: (personId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const state = slotState(slot, plan, nowMs);
  let perf = performerEntries(plan, slot);
  if (highlightPersonId) {
    // 選択中の本人は省略しない（先頭に出す）
    perf = [...perf.filter((p) => p.personId === highlightPersonId), ...perf.filter((p) => p.personId !== highlightPersonId)];
  }
  const LIMIT = 3;
  const shown = open ? perf : perf.slice(0, LIMIT);
  const rest = perf.length - shown.length;
  const cams = peopleNames(plan, slot.cameraIds);
  const staff = peopleNames(plan, slot.staffIds);
  const rel = highlightPersonId ? relationOf(slot, highlightPersonId) : [];
  return (
    <article className={`card state-${state}${changed ? ' changed' : ''}`} data-slot-id={slot.slotId} id={`slot-${slot.slotId}`}>
      <div className="card-top">
        <span className="time">{fmtRange(slot.startMin, slot.endMin)}</span>
        <span className="place">{placeLabel(plan, slot)}</span>
      </div>
      <div className="card-title">
        <span className="kind">{KIND_LABEL[slot.kind]}</span> {slot.title}
        {STATE_TEXT[state] ? <span className={`badge badge-${state}`}>{STATE_TEXT[state]}</span> : null}
        {changed ? <span className="badge badge-changed">変更あり</span> : null}
        {rel.includes('performer') ? <span className="badge">出演</span> : null}
        {rel.includes('camera') ? <span className="badge">撮影担当</span> : null}
        {rel.includes('staff') ? <span className="badge">スタッフ</span> : null}
      </div>
      {slot.status === 'canceled' ? <p className="cancel">中止の理由：{slot.cancelReason}</p> : null}
      {slot.forAll ? <p className="who">対象：全員</p> : null}
      {perf.length > 0 ? (
        <p className="who">
          {shown.map((p, i) => (
            <span key={p.personId + i}>
              {i > 0 ? '、' : ''}
              {onPerson ? (
                <button type="button" className={`linklike${p.personId === highlightPersonId ? ' me' : ''}`} onClick={() => onPerson(p.personId)}>
                  {p.text}
                </button>
              ) : (
                <span className={p.personId === highlightPersonId ? 'me' : ''}>{p.text}</span>
              )}
            </span>
          ))}
          {rest > 0 ? (
            <button type="button" className="more" onClick={() => setOpen(true)}>
              ほか{rest}名
            </button>
          ) : null}
          {open && perf.length > LIMIT ? (
            <button type="button" className="more" onClick={() => setOpen(false)}>
              閉じる
            </button>
          ) : null}
        </p>
      ) : null}
      {cams.length > 0 ? <p className="who">カメラマン：{cams.join('、')}</p> : null}
      {staff.length > 0 ? <p className="who">スタッフ：{staff.join('、')}</p> : null}
      {slot.note ? <p className="note">連絡：{slot.note}</p> : null}
    </article>
  );
}

/** 同じ開始時刻の枠を1グループにまとめる */
function groupByStart(slots: Slot[]) {
  const groups: { start: number; slots: Slot[] }[] = [];
  for (const s of sortSlots(slots)) {
    const g = groups[groups.length - 1];
    if (g && g.start === s.startMin) g.slots.push(s);
    else groups.push({ start: s.startMin, slots: [s] });
  }
  return groups;
}

export function Timeline({
  plan,
  slots,
  nowMs,
  highlightPersonId,
  changedIds,
  onPerson,
}: {
  plan: Plan;
  slots: Slot[];
  nowMs: number;
  highlightPersonId?: string | null;
  changedIds?: Set<string>;
  onPerson?: (id: string) => void;
}) {
  return (
    <div className="timeline">
      {groupByStart(slots).map((g) => (
        <section key={g.start} className="time-group" aria-label={`${fmtMin(g.start)}開始`}>
          {g.slots.length > 1 ? <h3 className="group-head">{fmtMin(g.start)} から同時に{g.slots.length}件</h3> : null}
          {g.slots.map((s) => (
            <SlotCard
              key={s.slotId}
              plan={plan}
              slot={s}
              nowMs={nowMs}
              highlightPersonId={highlightPersonId}
              changed={changedIds?.has(s.slotId)}
              onPerson={onPerson}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

export function MySchedule({
  plan,
  person,
  nowMs,
  title,
  changedIds,
  onShowAll,
}: {
  plan: Plan;
  person: Person;
  nowMs: number;
  title: string;
  changedIds?: Set<string>;
  onShowAll: () => void;
}) {
  const slots = personalSlots(plan, person.personId);
  const info = computeNow(plan, slots, nowMs);
  const p = info.phase;
  let status = '';
  let next: Slot | undefined;
  if (slots.length === 0 && plan.slots.length > 0) {
    return (
      <section>
        <h2 className="section-title">
          {title} ・ {personLabel(person)}
        </h2>
        <p className="empty">あなたの予定はまだありません</p>
        <button type="button" className="btn" onClick={onShowAll}>
          全体を見る
        </button>
      </section>
    );
  }
  switch (p.kind) {
    case 'empty':
      status = '予定はまだ登録されていません';
      break;
    case 'before-day':
      status = `開催前です（${fmtDateJa(plan.date)}）`;
      next = sortSlots(slots.filter((s) => s.status === 'normal'))[0];
      break;
    case 'after-day':
      status = 'この併せの開催日は終わりました';
      break;
    case 'before-start':
      status = `開始前　最初の予定まで ${info.minutesToNext}分`;
      next = p.next;
      break;
    case 'in-slot': {
      const cur = p.current[0];
      status = p.onBreak ? `休憩中（${fmtMin(cur.endMin)}まで）` : `${KIND_LABEL[cur.kind]}中：${cur.title}（${fmtMin(cur.endMin)}まで）`;
      next = p.next;
      break;
    }
    case 'idle':
      status = `今は出番なし　次の${p.next.kind === 'shoot' ? '撮影' : '予定'}まで`;
      next = p.next;
      break;
    case 'finished':
      status = '本日の予定はすべて終了しました';
      break;
  }
  const canceled = slots.filter((s) => s.status === 'canceled');
  return (
    <section>
      <h2 className="section-title">
        {title} ・ {personLabel(person)}
      </h2>
      <p className="now-status" aria-live="polite">
        {status}
        {p.kind === 'idle' ? <strong className="big"> {info.minutesToNext}分</strong> : null}
      </p>
      {next ? <NextCard plan={plan} slot={next} personId={person.personId} /> : null}
      {canceled.length > 0 ? <p className="cancel">中止になった予定が{canceled.length}件あります（下の一覧に表示）</p> : null}
      <h3 className="section-sub">予定の一覧</h3>
      <Timeline plan={plan} slots={slots} nowMs={nowMs} highlightPersonId={person.personId} changedIds={changedIds} />
    </section>
  );
}

function NextCard({ plan, slot, personId }: { plan: Plan; slot: Slot; personId: string }) {
  const perf = performerEntries(plan, slot).map((x) => x.text.replace(/・.*$/, ''));
  const cams = peopleNames(plan, slot.cameraIds);
  return (
    <div className="next-card" data-next-slot={slot.slotId}>
      <p className="label">次の{slot.kind === 'shoot' ? '撮影' : '予定'}</p>
      <p className="next-time">
        <strong>
          {fmtRange(slot.startMin, slot.endMin)}　{placeLabel(plan, slot)}
        </strong>
        　{slot.title}
      </p>
      {slot.forAll ? <p>対象：全員</p> : null}
      {perf.length > 0 ? (
        <p>
          <span className="label">一緒に写る人</span> {perf.join('・')}
        </p>
      ) : null}
      {cams.length > 0 ? (
        <p>
          <span className="label">担当</span> カメラマン　{cams.join('、')}
        </p>
      ) : null}
      {relationOf(slot, personId).includes('camera') ? <p>あなたは撮影担当です</p> : null}
      {slot.note ? (
        <p>
          <span className="label">連絡</span> {slot.note}
        </p>
      ) : null}
    </div>
  );
}

export interface Filter {
  boothId?: string;
  cameraId?: string;
  personId?: string;
}

export function AllView({
  plan,
  nowMs,
  highlightPersonId,
  changedIds,
  onPerson,
}: {
  plan: Plan;
  nowMs: number;
  highlightPersonId?: string | null;
  changedIds?: Set<string>;
  onPerson?: (id: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>({});
  const slots = useMemo(
    () =>
      plan.slots.filter((s) => {
        if (filter.boothId && s.boothId !== filter.boothId) return false;
        if (filter.cameraId && !s.cameraIds.includes(filter.cameraId)) return false;
        if (filter.personId && relationOf(s, filter.personId).length === 0) return false;
        return true;
      }),
    [plan, filter],
  );
  const studioName = (id: string) => plan.studios.find((s) => s.studioId === id)?.name ?? '';
  const dupBooth = (name: string) => plan.booths.filter((b) => b.name === name).length > 1;
  const cameras = plan.people.filter((p) => p.roles.includes('camera'));
  const active = Object.values(filter).some(Boolean);
  const desc = [
    filter.boothId ? `ブース：${plan.booths.find((b) => b.boothId === filter.boothId)?.name}` : '',
    filter.cameraId ? `カメラマン：${plan.people.find((p) => p.personId === filter.cameraId)?.name}` : '',
    filter.personId ? `参加者：${plan.people.find((p) => p.personId === filter.personId)?.name}` : '',
  ]
    .filter(Boolean)
    .join('・');
  const goNow = () => {
    const id = focusSlotId({ ...plan, slots }, nowMs);
    if (id) document.getElementById(`slot-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return (
    <section>
      <h2 className="section-title">全体の予定</h2>
      <div className="filters">
        <label>
          ブース
          <select value={filter.boothId ?? ''} onChange={(e) => setFilter({ ...filter, boothId: e.target.value || undefined })}>
            <option value="">すべて</option>
            {plan.booths.map((b) => (
              <option key={b.boothId} value={b.boothId}>
                {dupBooth(b.name) ? `${studioName(b.studioId)}・` : ''}
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          カメラマン
          <select value={filter.cameraId ?? ''} onChange={(e) => setFilter({ ...filter, cameraId: e.target.value || undefined })}>
            <option value="">すべて</option>
            {cameras.map((p) => (
              <option key={p.personId} value={p.personId}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          参加者
          <select value={filter.personId ?? ''} onChange={(e) => setFilter({ ...filter, personId: e.target.value || undefined })}>
            <option value="">すべて</option>
            {plan.people.map((p) => (
              <option key={p.personId} value={p.personId}>
                {personLabel(p)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {active ? (
        <p className="filter-on">
          絞り込み中：{desc}{' '}
          <button type="button" className="btn small" onClick={() => setFilter({})}>
            解除
          </button>
        </p>
      ) : null}
      <button type="button" className="btn" onClick={goNow}>
        現在へ
      </button>
      {slots.length === 0 ? <p className="empty">{plan.slots.length === 0 ? '予定はまだ登録されていません' : '条件に合う予定はありません'}</p> : null}
      <Timeline plan={plan} slots={slots} nowMs={nowMs} highlightPersonId={highlightPersonId} changedIds={changedIds} onPerson={onPerson} />
    </section>
  );
}

const ROLE_ORDER: Role[] = ['layer', 'camera', 'staff'];

export function PeopleView({ plan, onPerson }: { plan: Plan; onPerson: (id: string) => void }) {
  return (
    <section>
      <h2 className="section-title">参加者</h2>
      {ROLE_ORDER.map((role) => {
        const list = plan.people.filter((p) => p.roles.includes(role));
        if (list.length === 0) return null;
        return (
          <div key={role}>
            <h3 className="section-sub">
              {ROLE_LABEL[role]}（{list.length}名）
            </h3>
            <ul className="people">
              {list.map((p) => {
                const perf = plan.slots.filter((s) => s.performers.some((x) => x.personId === p.personId)).length;
                const cam = plan.slots.filter((s) => s.cameraIds.includes(p.personId)).length;
                const st = plan.slots.filter((s) => s.staffIds.includes(p.personId)).length;
                return (
                  <li key={p.personId} className="person">
                    <button type="button" className="person-btn" onClick={() => onPerson(p.personId)}>
                      <span className="person-name">{p.name}</span>
                      {role === 'layer' && p.characters.length > 0 ? (
                        <span className="chars">{p.characters.map((c) => c.name + (c.costume ? `（${c.costume}）` : '')).join('／')}</span>
                      ) : null}
                      <span className="counts">
                        {role === 'layer' ? `出演${perf}枠` : role === 'camera' ? `担当${cam}枠` : `担当${st}枠`}
                      </span>
                    </button>
                    {p.sns.length > 0 ? (
                      <span className="sns">
                        {p.sns.map((s) => {
                          const url = profileUrl(s.service, s.handle);
                          return url ? (
                            <a key={s.service} href={url} target="_blank" rel="noopener noreferrer">
                              {SNS_LABEL[s.service]} @{s.handle}
                            </a>
                          ) : null;
                        })}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {plan.people.length === 0 ? <p className="empty">名簿はまだ登録されていません</p> : null}
    </section>
  );
}

export function VenueView({ plan }: { plan: Plan }) {
  return (
    <section>
      <h2 className="section-title">会場</h2>
      {plan.studios.map((st) => (
        <div key={st.studioId} className="card">
          <p className="card-title">
            <strong>{st.name}</strong>
            {st.floor ? `　${st.floor}` : ''}
          </p>
          {st.guide ? <p>集合案内：{st.guide}</p> : null}
          <p>ブース：{plan.booths.filter((b) => b.studioId === st.studioId).map((b) => b.name).join('、') || 'なし'}</p>
        </div>
      ))}
      {plan.studios.length === 0 ? <p className="empty">会場はまだ登録されていません</p> : null}
    </section>
  );
}

export function PersonPicker({
  plan,
  currentId,
  onPick,
  onClose,
}: {
  plan: Plan;
  currentId: string | null;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const list = plan.people.filter((p) => {
    if (!query) return true;
    const hay = [p.name, ...p.characters.map((c) => `${c.name} ${c.costume ?? ''}`), ...p.roles.map((r) => ROLE_LABEL[r])].join(' ').toLowerCase();
    return hay.includes(query);
  });
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label="自分を選ぶ">
      <div className="sheet-body">
        <h2 className="section-title">自分を選ぶ</h2>
        <p className="hint">この端末の表示だけが変わります。ほかの人の画面には影響しません。本人確認ではありません。</p>
        <input type="search" placeholder="キャラ名・活動名・担当で検索" value={q} onChange={(e) => setQ(e.target.value)} aria-label="検索" />
        <ul className="pick-list">
          {list.map((p) => (
            <li key={p.personId}>
              <button type="button" className={`pick${p.personId === currentId ? ' current' : ''}`} onClick={() => onPick(p.personId)}>
                <span className="person-name">{p.name}</span>
                <span className="chars">
                  {p.roles.map((r) => ROLE_LABEL[r]).join('・')}
                  {p.characters.length ? `　${p.characters.map((c) => c.name).join('／')}` : ''}
                </span>
              </button>
            </li>
          ))}
          {list.length === 0 ? <li className="empty">見つかりません</li> : null}
        </ul>
        <div className="sheet-actions">
          {currentId ? (
            <button type="button" className="btn" onClick={() => onPick(null)}>
              選択を解除
            </button>
          ) : null}
          <button type="button" className="btn" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}

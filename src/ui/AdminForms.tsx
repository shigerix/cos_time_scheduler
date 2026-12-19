// 管理画面の入力フォーム群。スマホでは全画面のフォームで編集する。
import { useMemo, useState, type ReactNode } from 'react';
import { newLocalId } from '../model/ids.ts';
import { placeLabel } from '../model/diff.ts';
import { sortSlots } from '../model/personal.ts';
import { shiftSlots, type ShiftScope } from '../model/shift.ts';
import { normalizeHandle, profileUrl } from '../model/sns.ts';
import { fmtMin, fmtRange, parseHm, toHmInput } from '../model/time.ts';
import { referencingSlots, validatePlan, type Issue } from '../model/validate.ts';
import {
  KIND_LABEL,
  ROLE_LABEL,
  SNS_LABEL,
  type Character,
  type Performer,
  type Person,
  type Plan,
  type Role,
  type Slot,
  type SlotKind,
  type SnsService,
} from '../model/types.ts';

type SetPlan = (fn: (p: Plan) => Plan) => void;

function FullForm({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <div className="fullform" role="dialog" aria-modal="true" aria-label={title}>
      <div className="fullform-head">
        <h2>{title}</h2>
        <button type="button" className="btn small" onClick={onClose}>
          閉じる
        </button>
      </div>
      <div className="fullform-body">{children}</div>
    </div>
  );
}

function RefList({ plan, slots }: { plan: Plan; slots: Slot[] }) {
  return (
    <ul className="errors">
      {slots.map((s) => (
        <li key={s.slotId}>
          {fmtRange(s.startMin, s.endMin)} {s.title}（{placeLabel(plan, s)}）{s.status === 'canceled' ? '［中止］' : ''}
        </li>
      ))}
    </ul>
  );
}

// ───────── 会場 ─────────
export function VenuePanel({ plan, setPlan }: { plan: Plan; setPlan: SetPlan }) {
  const [studioName, setStudioName] = useState('');
  const [boothInput, setBoothInput] = useState<Record<string, string>>({});
  const [blocked, setBlocked] = useState<{ label: string; slots: Slot[] } | null>(null);

  const addStudio = () => {
    const name = studioName.trim();
    if (!name) return;
    setPlan((p) => ({ ...p, studios: [...p.studios, { studioId: newLocalId('st'), name }] }));
    setStudioName('');
  };
  const addBooth = (studioId: string) => {
    const name = (boothInput[studioId] ?? '').trim();
    if (!name) return;
    setPlan((p) => ({ ...p, booths: [...p.booths, { boothId: newLocalId('bo'), studioId, name }] }));
    setBoothInput({ ...boothInput, [studioId]: '' }); // 続けて入力できる
  };
  const removeBooth = (boothId: string, name: string) => {
    const refs = referencingSlots(plan, { boothId });
    if (refs.length) return setBlocked({ label: `ブース「${name}」`, slots: refs });
    setPlan((p) => ({ ...p, booths: p.booths.filter((b) => b.boothId !== boothId) }));
  };
  const removeStudio = (studioId: string, name: string) => {
    const refs = referencingSlots(plan, { studioId });
    if (refs.length) return setBlocked({ label: `スタジオ「${name}」`, slots: refs });
    setPlan((p) => ({ ...p, studios: p.studios.filter((s) => s.studioId !== studioId), booths: p.booths.filter((b) => b.studioId !== studioId) }));
  };
  const updateStudio = (studioId: string, patch: Partial<{ name: string; floor: string; guide: string }>) =>
    setPlan((p) => ({ ...p, studios: p.studios.map((s) => (s.studioId === studioId ? { ...s, ...patch } : s)) }));
  const renameBooth = (boothId: string, name: string) =>
    setPlan((p) => ({ ...p, booths: p.booths.map((b) => (b.boothId === boothId ? { ...b, name } : b)) }));

  return (
    <section>
      <h2 className="section-title">会場</h2>
      <p className="hint">入館暗証番号や更衣室の機密情報は入力しないでください。公開データは誰でも読めます。</p>
      {blocked ? (
        <div className="warn" role="alert">
          <p>{blocked.label}は次の枠で使われているため削除できません。先に枠のブースを差し替えるか、枠を削除してください。</p>
          <RefList plan={plan} slots={blocked.slots} />
          <button type="button" className="btn small" onClick={() => setBlocked(null)}>
            わかった
          </button>
        </div>
      ) : null}
      {plan.studios.map((st) => (
        <div key={st.studioId} className="panel">
          <label>
            スタジオ名
            <input value={st.name} onChange={(e) => updateStudio(st.studioId, { name: e.target.value })} />
          </label>
          <div className="row2">
            <label>
              フロア（任意）
              <input value={st.floor ?? ''} onChange={(e) => updateStudio(st.studioId, { floor: e.target.value })} />
            </label>
            <label>
              集合案内（任意）
              <input value={st.guide ?? ''} onChange={(e) => updateStudio(st.studioId, { guide: e.target.value })} />
            </label>
          </div>
          <p className="label">ブース</p>
          <ul className="chips">
            {plan.booths
              .filter((b) => b.studioId === st.studioId)
              .map((b) => (
                <li key={b.boothId}>
                  <input aria-label="ブース名" value={b.name} onChange={(e) => renameBooth(b.boothId, e.target.value)} />
                  <button type="button" className="btn small" onClick={() => removeBooth(b.boothId, b.name)}>
                    削除
                  </button>
                </li>
              ))}
          </ul>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addBooth(st.studioId);
            }}
            className="inline"
          >
            <input
              aria-label={`${st.name}にブースを追加`}
              placeholder="例：白ホリ（Enterで続けて追加）"
              value={boothInput[st.studioId] ?? ''}
              onChange={(e) => setBoothInput({ ...boothInput, [st.studioId]: e.target.value })}
            />
            <button className="btn small" type="submit">
              ブースを追加
            </button>
          </form>
          <button type="button" className="btn small danger" onClick={() => removeStudio(st.studioId, st.name)}>
            このスタジオを削除
          </button>
        </div>
      ))}
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          addStudio();
        }}
      >
        <input aria-label="スタジオ名" placeholder="スタジオ名" value={studioName} onChange={(e) => setStudioName(e.target.value)} />
        <button className="btn" type="submit">
          スタジオを追加
        </button>
      </form>
    </section>
  );
}

// ───────── 参加者 ─────────
interface SnsDraft {
  service: SnsService;
  input: string;
}
interface PersonDraft {
  personId: string;
  name: string;
  roles: Role[];
  characters: Character[];
  consent: boolean;
  sns: SnsDraft[];
}

function toDraft(p?: Person): PersonDraft {
  if (!p) return { personId: newLocalId('pe'), name: '', roles: ['layer'], characters: [{ characterId: newLocalId('ch'), name: '' }], consent: false, sns: [] };
  return {
    personId: p.personId,
    name: p.name,
    roles: [...p.roles],
    characters: p.characters.map((c) => ({ ...c })),
    consent: p.sns.length > 0,
    sns: p.sns.map((s) => ({ service: s.service, input: s.handle })),
  };
}

function PersonForm({
  plan,
  initial,
  onSave,
  onClose,
}: {
  plan: Plan;
  initial?: Person;
  onSave: (p: Person, next: boolean) => string[] | null;
  onClose: () => void;
}) {
  const [d, setD] = useState<PersonDraft>(() => toDraft(initial));
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState('');
  const isLayer = d.roles.includes('layer');
  const dupName = plan.people.some((p) => p.personId !== d.personId && p.name.trim() === d.name.trim() && d.name.trim() !== '');

  const toggleRole = (r: Role) => setD({ ...d, roles: d.roles.includes(r) ? d.roles.filter((x) => x !== r) : [...d.roles, r] });

  const build = (): Person | string[] => {
    const errs: string[] = [];
    if (!d.name.trim()) errs.push('活動名を入力してください');
    if (d.roles.length === 0) errs.push('役割を1つ以上選んでください');
    const chars = isLayer ? d.characters.filter((c) => c.name.trim() || c.costume?.trim()) : d.characters.filter((c) => c.name.trim());
    if (isLayer && chars.length === 0) errs.push('レイヤーはキャラ名が必要です');
    if (chars.some((c) => !c.name.trim())) errs.push('キャラ名が空の行があります');
    const sns = [] as Person['sns'];
    if (d.consent) {
      for (const s of d.sns) {
        if (!s.input.trim()) continue;
        const h = normalizeHandle(s.service, s.input);
        if (!h) errs.push(`${SNS_LABEL[s.service]}のIDかURLを確認してください`);
        else sns.push({ service: s.service, handle: h, publicConsent: true });
      }
      if (new Set(sns.map((s) => s.service)).size !== sns.length) errs.push('同じSNSは1つまでです');
    }
    if (errs.length) return errs;
    return {
      personId: d.personId,
      name: d.name.trim(),
      roles: (['layer', 'camera', 'staff'] as Role[]).filter((r) => d.roles.includes(r)),
      characters: chars.map((c) => ({ characterId: c.characterId, name: c.name.trim(), ...(c.costume?.trim() ? { costume: c.costume.trim() } : {}) })),
      sns, // 同意がない場合はレコード自体を作らない
    };
  };

  const save = (next: boolean) => {
    const r = build();
    if (Array.isArray(r)) return setErrors(r);
    const refErr = onSave(r, next);
    if (refErr) return setErrors(refErr);
    setErrors([]);
    if (next) {
      setSaved(`「${r.name}」を保存しました。続けて入力できます。`);
      setD({ ...toDraft(), roles: d.roles });
    }
  };

  return (
    <FullForm title={initial ? '参加者を編集' : '参加者を追加'} onClose={onClose}>
      {saved ? <p className="ok">{saved}</p> : null}
      <label>
        活動名
        <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} autoFocus />
      </label>
      {dupName ? <p className="warn">同じ活動名の人がすでにいます。別の人なら、このまま登録できます。</p> : null}
      <fieldset>
        <legend>役割（複数可）</legend>
        {(['layer', 'camera', 'staff'] as Role[]).map((r) => (
          <label key={r} className="check">
            <input type="checkbox" checked={d.roles.includes(r)} onChange={() => toggleRole(r)} /> {ROLE_LABEL[r]}
          </label>
        ))}
      </fieldset>
      {isLayer || d.characters.some((c) => c.name) ? (
        <fieldset>
          <legend>キャラ{isLayer ? '（レイヤーは必須）' : ''}</legend>
          {d.characters.map((c, i) => (
            <div key={c.characterId} className="row2">
              <label>
                キャラ名
                <input
                  value={c.name}
                  onChange={(e) => setD({ ...d, characters: d.characters.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                />
              </label>
              <label>
                衣装（任意）
                <input
                  value={c.costume ?? ''}
                  onChange={(e) => setD({ ...d, characters: d.characters.map((x, j) => (j === i ? { ...x, costume: e.target.value } : x)) })}
                />
              </label>
              {d.characters.length > 1 ? (
                <button type="button" className="btn small" onClick={() => setD({ ...d, characters: d.characters.filter((_, j) => j !== i) })}>
                  この行を削除
                </button>
              ) : null}
            </div>
          ))}
          <button type="button" className="btn small" onClick={() => setD({ ...d, characters: [...d.characters, { characterId: newLocalId('ch'), name: '' }] })}>
            ＋キャラ追加
          </button>
        </fieldset>
      ) : null}
      <fieldset>
        <legend>SNS（任意）</legend>
        <label className="check">
          <input type="checkbox" checked={d.consent} onChange={(e) => setD({ ...d, consent: e.target.checked, sns: e.target.checked ? d.sns : [] })} />{' '}
          本人が、SNSアカウントをインターネットに一般公開してよいと同意している
        </label>
        <p className="hint">公開データは誰でも読めます。GitHubの履歴や配布済みのコピーは、後から取り消せません。</p>
        {d.consent ? (
          <>
            {d.sns.map((s, i) => {
              const h = s.input.trim() ? normalizeHandle(s.service, s.input) : null;
              const url = h ? profileUrl(s.service, h) : null;
              return (
                <div key={i} className="row2">
                  <label>
                    サービス
                    <select value={s.service} onChange={(e) => setD({ ...d, sns: d.sns.map((x, j) => (j === i ? { ...x, service: e.target.value as SnsService } : x)) })}>
                      <option value="x">X</option>
                      <option value="instagram">Instagram</option>
                    </select>
                  </label>
                  <label>
                    ID（@あり・なし）またはプロフィールURL
                    <input value={s.input} onChange={(e) => setD({ ...d, sns: d.sns.map((x, j) => (j === i ? { ...x, input: e.target.value } : x)) })} />
                  </label>
                  {s.input.trim() ? (
                    url ? (
                      <p className="ok">
                        確認用：
                        <a href={url} target="_blank" rel="noopener noreferrer">
                          {url}
                        </a>
                      </p>
                    ) : (
                      <p className="errors">IDかURLの形式が正しくありません</p>
                    )
                  ) : null}
                  <button type="button" className="btn small" onClick={() => setD({ ...d, sns: d.sns.filter((_, j) => j !== i) })}>
                    このSNSを削除
                  </button>
                </div>
              );
            })}
            {d.sns.length < 2 ? (
              <button type="button" className="btn small" onClick={() => setD({ ...d, sns: [...d.sns, { service: d.sns.some((x) => x.service === 'x') ? 'instagram' : 'x', input: '' }] })}>
                ＋SNSを追加
              </button>
            ) : null}
          </>
        ) : null}
      </fieldset>
      {errors.length ? (
        <ul className="errors" role="alert">
          {errors.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : null}
      <div className="form-actions">
        <button type="button" className="btn primary" onClick={() => save(false)}>
          保存
        </button>
        {!initial ? (
          <button type="button" className="btn" onClick={() => save(true)}>
            保存して次へ
          </button>
        ) : null}
      </div>
    </FullForm>
  );
}

export function PeoplePanel({ plan, setPlan }: { plan: Plan; setPlan: SetPlan }) {
  const [editing, setEditing] = useState<Person | 'new' | null>(null);
  const [blocked, setBlocked] = useState<{ person: Person; slots: Slot[] } | null>(null);

  const save = (p: Person): string[] | null => {
    const old = plan.people.find((x) => x.personId === p.personId);
    if (old) {
      // 削除されたキャラや外された役割が枠で使われていないか
      const removedChars = old.characters.filter((c) => !p.characters.some((x) => x.characterId === c.characterId));
      const used = removedChars.flatMap((c) => referencingSlots(plan, { characterId: c.characterId }));
      if (used.length) return [`削除しようとしたキャラが ${used.map((s) => `${fmtMin(s.startMin)}「${s.title}」`).join('、')} で使われています。先に枠の出演者を差し替えてください。`];
    }
    setPlan((pl) => ({ ...pl, people: old ? pl.people.map((x) => (x.personId === p.personId ? p : x)) : [...pl.people, p] }));
    return null;
  };
  const remove = (p: Person) => {
    const refs = referencingSlots(plan, { personId: p.personId });
    if (refs.length) return setBlocked({ person: p, slots: refs });
    if (window.confirm(`「${p.name}」を名簿から削除しますか？`)) setPlan((pl) => ({ ...pl, people: pl.people.filter((x) => x.personId !== p.personId) }));
  };
  const unassign = (personId: string) => {
    setPlan((pl) => ({
      ...pl,
      slots: pl.slots.map((s) => ({
        ...s,
        performers: s.performers.filter((x) => x.personId !== personId),
        cameraIds: s.cameraIds.filter((x) => x !== personId),
        staffIds: s.staffIds.filter((x) => x !== personId),
      })),
    }));
    setBlocked(null);
  };

  return (
    <section>
      <h2 className="section-title">参加者</h2>
      <button type="button" className="btn primary" onClick={() => setEditing('new')}>
        参加者を追加
      </button>
      {blocked ? (
        <div className="warn" role="alert">
          <p>「{blocked.person.name}」は次の枠で使われています。差し替えるか、割り当てを外してから削除してください。</p>
          <RefList plan={plan} slots={blocked.slots} />
          <button type="button" className="btn small" onClick={() => unassign(blocked.person.personId)}>
            すべての枠から割り当てを外す
          </button>{' '}
          <button type="button" className="btn small" onClick={() => setBlocked(null)}>
            やめる
          </button>
        </div>
      ) : null}
      <ul className="people">
        {plan.people.map((p) => (
          <li key={p.personId} className="person">
            <span className="person-name">{p.name}</span>
            <span className="chars">
              {p.roles.map((r) => ROLE_LABEL[r]).join('・')}
              {p.characters.length ? `　${p.characters.map((c) => c.name + (c.costume ? `（${c.costume}）` : '')).join('／')}` : ''}
              {p.sns.length ? `　SNS ${p.sns.map((s) => `${SNS_LABEL[s.service]} @${s.handle}`).join(' ')}` : ''}
            </span>
            <span className="actions">
              <button type="button" className="btn small" onClick={() => setEditing(p)}>
                編集
              </button>
              <button type="button" className="btn small danger" onClick={() => remove(p)}>
                削除
              </button>
            </span>
          </li>
        ))}
      </ul>
      {editing ? (
        <PersonForm
          plan={plan}
          initial={editing === 'new' ? undefined : editing}
          onSave={(p, next) => {
            const r = save(p);
            if (!r && !next) setEditing(null);
            return r;
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}

// ───────── 予定枠 ─────────
function MultiPick<T extends string>({
  label,
  options,
  selected,
  onChange,
  extra,
}: {
  label: string;
  options: { value: T; text: string }[];
  selected: T[];
  onChange: (v: T[]) => void;
  extra?: ReactNode;
}) {
  const [q, setQ] = useState('');
  const list = options.filter((o) => !q.trim() || o.text.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <fieldset>
      <legend>
        {label}（{selected.length}件選択）
      </legend>
      {options.length > 6 ? <input type="search" placeholder="検索" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`${label}を検索`} /> : null}
      {extra}
      <div className="multi">
        {list.map((o) => (
          <label key={o.value} className="check">
            <input
              type="checkbox"
              checked={selected.includes(o.value)}
              onChange={(e) => onChange(e.target.checked ? [...selected, o.value] : selected.filter((x) => x !== o.value))}
            />{' '}
            {o.text}
          </label>
        ))}
        {options.length === 0 ? <p className="empty">先に参加者を登録してください</p> : null}
      </div>
    </fieldset>
  );
}

function emptySlot(plan: Plan): Slot {
  const last = sortSlots(plan.slots).at(-1);
  const start = last ? last.endMin : plan.startMin;
  return {
    slotId: newLocalId('sl'),
    kind: 'shoot',
    title: '',
    startMin: start,
    endMin: Math.min(start + 20, 1440),
    forAll: false,
    performers: [],
    cameraIds: [],
    staffIds: [],
    status: 'normal',
  };
}

function SlotForm({ plan, initial, isNew, onSave, onClose }: { plan: Plan; initial: Slot; isNew: boolean; onSave: (s: Slot) => void; onClose: () => void }) {
  const [s, setS] = useState<Slot>(initial);
  const [start, setStart] = useState(toHmInput(initial.startMin));
  const [end, setEnd] = useState(toHmInput(initial.endMin));
  const [errors, setErrors] = useState<string[]>([]);
  const perfKey = (p: Performer) => `${p.personId}|${p.characterId}`;
  const perfOptions = plan.people
    .filter((p) => p.roles.includes('layer'))
    .flatMap((p) => p.characters.map((c) => ({ value: `${p.personId}|${c.characterId}`, text: `${c.name}${c.costume ? `（${c.costume}）` : ''}：${p.name}` })));
  const camOptions = plan.people.filter((p) => p.roles.includes('camera')).map((p) => ({ value: p.personId, text: p.name }));
  const staffOptions = plan.people.filter((p) => p.roles.includes('staff')).map((p) => ({ value: p.personId, text: p.name }));

  const candidate = (): Slot | null => {
    const st = parseHm(start);
    const en = parseHm(end);
    if (st === null || en === null) {
      setErrors(['開始・終了時刻を入力してください']);
      return null;
    }
    const out: Slot = { ...s, startMin: st, endMin: en };
    if (out.forAll) out.performers = [];
    if (!out.boothId) delete out.boothId;
    if (out.status === 'normal') delete out.cancelReason;
    return out;
  };

  const issuesFor = (slot: Slot): Issue[] => {
    // この枠を入れたことで新たに出る問題だけを示す
    const others = plan.slots.filter((x) => x.slotId !== slot.slotId);
    const baseMsgs = new Set(validatePlan({ ...plan, slots: others }).map((i) => i.message));
    return validatePlan({ ...plan, slots: [...others, slot] }).filter((i) => !baseMsgs.has(i.message));
  };

  const [warnings, setWarnings] = useState<Issue[]>([]);
  const save = (force: boolean) => {
    const c = candidate();
    if (!c) return;
    const errs: string[] = [];
    if (c.endMin <= c.startMin) errs.push('終了は開始より後にしてください');
    if (c.kind === 'shoot' && !c.title.trim()) errs.push('撮影名を入力してください');
    if (errs.length) return setErrors(errs);
    setErrors([]);
    const iss = issuesFor(c);
    if (iss.length && !force) return setWarnings(iss);
    onSave(c);
  };

  return (
    <FullForm title={isNew ? '撮影枠を追加' : '枠を編集'} onClose={onClose}>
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
      <label>
        種別
        <select value={s.kind} onChange={(e) => setS({ ...s, kind: e.target.value as SlotKind, forAll: e.target.value === 'shoot' ? false : s.forAll })}>
          {(Object.keys(KIND_LABEL) as SlotKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {s.kind === 'shoot' ? '撮影名' : 'タイトル'}
        <input value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} placeholder={s.kind === 'shoot' ? '例：ペア撮影' : '例：集合'} />
      </label>
      <label>
        ブース{s.kind === 'shoot' ? '（必須）' : '（任意）'}
        <select value={s.boothId ?? ''} onChange={(e) => setS({ ...s, boothId: e.target.value || undefined })}>
          <option value="">{s.kind === 'shoot' ? '選んでください' : 'ブースなし'}</option>
          {plan.studios.map((st) => (
            <optgroup key={st.studioId} label={st.name}>
              {plan.booths
                .filter((b) => b.studioId === st.studioId)
                .map((b) => (
                  <option key={b.boothId} value={b.boothId}>
                    {b.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      {!s.boothId ? (
        <label>
          場所の説明（ブースがないとき）
          <input value={s.placeText ?? ''} onChange={(e) => setS({ ...s, placeText: e.target.value })} placeholder="例：入口" />
        </label>
      ) : null}
      {s.kind !== 'shoot' ? (
        <label className="check">
          <input type="checkbox" checked={s.forAll} onChange={(e) => setS({ ...s, forAll: e.target.checked })} /> 全員対象（集合・休憩などの共通予定）
        </label>
      ) : null}
      {!s.forAll ? (
        <MultiPick
          label="出演者とキャラ"
          options={perfOptions}
          selected={s.performers.map(perfKey)}
          onChange={(v) =>
            setS({
              ...s,
              performers: v.map((k) => {
                const [personId, characterId] = k.split('|');
                return { personId, characterId };
              }),
            })
          }
          extra={
            <button
              type="button"
              className="btn small"
              onClick={() => {
                const have = new Set(s.performers.map((p) => p.personId));
                const add = plan.people
                  .filter((p) => p.roles.includes('layer') && p.characters.length && !have.has(p.personId))
                  .map((p) => ({ personId: p.personId, characterId: p.characters[0].characterId }));
                setS({ ...s, performers: [...s.performers, ...add] });
              }}
            >
              レイヤー全員選択
            </button>
          }
        />
      ) : null}
      <MultiPick label="カメラマン" options={camOptions} selected={s.cameraIds} onChange={(v) => setS({ ...s, cameraIds: v })} />
      <MultiPick label="補助スタッフ" options={staffOptions} selected={s.staffIds} onChange={(v) => setS({ ...s, staffIds: v })} />
      <label>
        連絡事項（任意）
        <textarea value={s.note ?? ''} onChange={(e) => setS({ ...s, note: e.target.value })} rows={2} />
      </label>
      <fieldset>
        <legend>状態</legend>
        <label className="check">
          <input type="radio" checked={s.status === 'normal'} onChange={() => setS({ ...s, status: 'normal' })} /> 通常
        </label>
        <label className="check">
          <input type="radio" checked={s.status === 'canceled'} onChange={() => setS({ ...s, status: 'canceled', cancelReason: s.cancelReason ?? '' })} /> 中止
        </label>
        {s.status === 'canceled' ? (
          <label>
            中止の理由
            <input value={s.cancelReason ?? ''} onChange={(e) => setS({ ...s, cancelReason: e.target.value })} />
          </label>
        ) : null}
      </fieldset>
      {errors.length ? (
        <ul className="errors" role="alert">
          {errors.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : null}
      {warnings.length ? (
        <div className="warn" role="alert">
          <p>このままでは公開ファイルを作れません：</p>
          <ul>
            {warnings.map((w, i) => (
              <li key={i}>{w.message}</li>
            ))}
          </ul>
          <button type="button" className="btn small" onClick={() => save(true)}>
            下書きとして保存する（あとで直す）
          </button>
        </div>
      ) : null}
      <div className="form-actions">
        <button type="button" className="btn primary" onClick={() => save(false)}>
          保存
        </button>
      </div>
    </FullForm>
  );
}

export function SlotsPanel({ plan, setPlan, focusId }: { plan: Plan; setPlan: SetPlan; focusId?: string | null }) {
  const [editing, setEditing] = useState<{ slot: Slot; isNew: boolean } | null>(null);
  const issues = useMemo(() => validatePlan(plan), [plan]);
  const bad = new Set(issues.map((i) => i.slotId).filter(Boolean));
  const save = (s: Slot) => {
    setPlan((p) => ({ ...p, slots: p.slots.some((x) => x.slotId === s.slotId) ? p.slots.map((x) => (x.slotId === s.slotId ? s : x)) : [...p.slots, s] }));
    setEditing(null);
  };
  const duplicate = (s: Slot) => {
    const len = s.endMin - s.startMin;
    setEditing({ slot: { ...s, slotId: newLocalId('sl'), startMin: s.endMin, endMin: Math.min(s.endMin + len, 1440), status: 'normal', cancelReason: undefined }, isNew: true });
  };
  const remove = (s: Slot) => {
    if (window.confirm(`${fmtRange(s.startMin, s.endMin)}「${s.title}」を削除しますか？参加者に知らせたい場合は「中止」を使ってください。`))
      setPlan((p) => ({ ...p, slots: p.slots.filter((x) => x.slotId !== s.slotId) }));
  };
  return (
    <section>
      <h2 className="section-title">予定枠</h2>
      <button type="button" className="btn primary" onClick={() => setEditing({ slot: emptySlot(plan), isNew: true })}>
        撮影枠を追加
      </button>
      <ul className="slot-list">
        {sortSlots(plan.slots).map((s) => (
          <li key={s.slotId} id={`edit-${s.slotId}`} className={`${bad.has(s.slotId) ? 'has-issue' : ''}${focusId === s.slotId ? ' focused' : ''}`}>
            <div>
              <strong>{fmtRange(s.startMin, s.endMin)}</strong> {KIND_LABEL[s.kind]} {s.title}（{placeLabel(plan, s)}）{s.status === 'canceled' ? ' ［中止］' : ''}
              {bad.has(s.slotId) ? <span className="badge badge-issue">要確認</span> : null}
            </div>
            <div className="actions">
              <button type="button" className="btn small" onClick={() => setEditing({ slot: s, isNew: false })}>
                編集
              </button>
              <button type="button" className="btn small" onClick={() => duplicate(s)}>
                複製
              </button>
              <button type="button" className="btn small danger" onClick={() => remove(s)}>
                削除
              </button>
            </div>
          </li>
        ))}
      </ul>
      {editing ? <SlotForm plan={plan} initial={editing.slot} isNew={editing.isNew} onSave={save} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}

// ───────── 当日の変更（一括ずらし） ─────────
export function ShiftPanel({ plan, setPlan, onJump }: { plan: Plan; setPlan: SetPlan; onJump: (slotId: string) => void }) {
  const active = sortSlots(plan.slots.filter((s) => s.status === 'normal'));
  const [slotId, setSlotId] = useState(active[0]?.slotId ?? '');
  const [scope, setScope] = useState<ShiftScope>('one');
  const [delta, setDelta] = useState(10);
  const [custom, setCustom] = useState('');
  const [done, setDone] = useState('');
  const result = slotId ? shiftSlots(plan, slotId, scope, delta) : null;
  const before = new Map(plan.slots.map((s) => [s.slotId, s]));
  const preview = result ? sortSlots(result.ok ? result.plan.slots.filter((s) => result.targetIds.includes(s.slotId)) : plan.slots.filter((s) => result.targetIds.includes(s.slotId))) : [];

  return (
    <section>
      <h2 className="section-title">当日の変更（まとめてずらす）</h2>
      <label>
        基準にする枠
        <select value={slotId} onChange={(e) => setSlotId(e.target.value)}>
          {active.map((s) => (
            <option key={s.slotId} value={s.slotId}>
              {fmtRange(s.startMin, s.endMin)} {s.title}（{placeLabel(plan, s)}）
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>対象</legend>
        {(
          [
            ['one', 'この枠だけ'],
            ['booth-after', 'このブースの以降の枠'],
            ['all-after', '全ブースの以降の枠'],
          ] as const
        ).map(([v, t]) => (
          <label key={v} className="check">
            <input type="radio" checked={scope === v} onChange={() => setScope(v)} /> {t}
          </label>
        ))}
        <p className="hint">「以降」は基準の枠の変更前の開始時刻と同じか後に始まる枠です。中止した枠は動かしません。</p>
      </fieldset>
      <div className="delta">
        {[-10, -5, 5, 10].map((d) => (
          <button key={d} type="button" className={`btn${delta === d ? ' primary' : ''}`} onClick={() => setDelta(d)}>
            {d > 0 ? `+${d}` : d}分
          </button>
        ))}
        <label>
          任意の分数
          <input
            inputMode="numeric"
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value);
              const n = Number(e.target.value);
              if (Number.isInteger(n) && n !== 0) setDelta(n);
            }}
            placeholder="例：25 または -15"
          />
        </label>
      </div>
      {result ? (
        <div className={result.ok ? 'panel' : 'warn'}>
          <p>
            対象 {result.targetIds.length}件・{delta > 0 ? `${delta}分後ろへ` : `${-delta}分前へ`}
          </p>
          <ul>
            {preview.map((s) => {
              const o = before.get(s.slotId)!;
              return (
                <li key={s.slotId}>
                  {s.title}：{fmtRange(o.startMin, o.endMin)} → {fmtRange(o.startMin + delta, o.endMin + delta)}
                </li>
              );
            })}
          </ul>
          {!result.ok ? (
            <>
              <p role="alert">次の問題があるため、どの枠も変更しません：</p>
              <ul>
                {result.issues.map((i, k) => (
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
            </>
          ) : (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setPlan(() => result.plan);
                setDone(`${result.targetIds.length}件をずらしました（まだ配信されていません。「確認・提出」から公開ファイルを作ってください）`);
              }}
            >
              この内容で下書きに反映
            </button>
          )}
        </div>
      ) : null}
      {done ? <p className="ok">{done}</p> : null}
    </section>
  );
}

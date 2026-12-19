// 予定の整合性チェック（時間・人・ブースの重なり、参照切れなど）。管理者のシートの確認画面で使う。
import { overlaps, fmtRange } from './time.ts';
import type { Plan, Slot } from './types.ts';

export interface Issue {
  /** 該当する予定枠（あれば）。画面からその枠に移動するために使う */
  slotId?: string;
  personId?: string;
  message: string;
}

/** 枠が使う人（全員対象は名簿全員に展開）。役割をまたいで比較する */
export function slotPersonIds(plan: Plan, slot: Slot): Set<string> {
  if (slot.forAll) return new Set(plan.people.map((p) => p.personId));
  const ids = new Set<string>();
  slot.performers.forEach((p) => ids.add(p.personId));
  slot.cameraIds.forEach((id) => ids.add(id));
  slot.staffIds.forEach((id) => ids.add(id));
  return ids;
}

function slotLabel(s: Slot) {
  return `${fmtRange(s.startMin, s.endMin)}「${s.title || '無題'}」`;
}

export function validatePlan(plan: Plan): Issue[] {
  const issues: Issue[] = [];
  const add = (message: string, slotId?: string, personId?: string) => issues.push({ message, slotId, personId });

  if (plan.endMin <= plan.startMin) add('併せの終了時刻は開始時刻より後にしてください');
  if (plan.startMin < 0 || plan.endMin > 1440) add('併せは日本時間の1日の中に収めてください');

  // ID重複
  const seen = new Map<string, string>();
  const checkId = (idv: string, kind: string) => {
    if (seen.has(idv)) add(`ID ${idv} が重複しています（${seen.get(idv)}・${kind}）`);
    else seen.set(idv, kind);
  };
  plan.studios.forEach((s) => checkId(s.studioId, 'スタジオ'));
  plan.booths.forEach((b) => checkId(b.boothId, 'ブース'));
  plan.people.forEach((p) => {
    checkId(p.personId, '参加者');
    p.characters.forEach((c) => checkId(c.characterId, 'キャラ'));
  });
  plan.slots.forEach((s) => checkId(s.slotId, '予定枠'));

  const studioIds = new Set(plan.studios.map((s) => s.studioId));
  const booths = new Map(plan.booths.map((b) => [b.boothId, b]));
  const people = new Map(plan.people.map((p) => [p.personId, p]));

  plan.booths.forEach((b) => {
    if (!studioIds.has(b.studioId)) add(`ブース「${b.name}」の所属スタジオがありません`);
  });
  plan.people.forEach((p) => {
    if (new Set(p.roles).size !== p.roles.length) add(`「${p.name}」の役割が重複しています`, undefined, p.personId);
    if (p.roles.includes('layer') && p.characters.length === 0)
      add(`レイヤー「${p.name}」のキャラ名がありません`, undefined, p.personId);
    const svc = new Set<string>();
    p.sns.forEach((s) => {
      if (s.publicConsent !== true) add(`「${p.name}」のSNSに一般公開の同意がありません`, undefined, p.personId);
      if (svc.has(s.service)) add(`「${p.name}」の同じSNSが重複しています`, undefined, p.personId);
      svc.add(s.service);
    });
  });

  for (const s of plan.slots) {
    const label = slotLabel(s);
    if (s.endMin <= s.startMin) add(`${label} の終了は開始より後にしてください`, s.slotId);
    if (s.startMin < plan.startMin || s.endMin > plan.endMin) add(`${label} が開催時間の外です`, s.slotId);
    if (s.boothId !== undefined && !booths.has(s.boothId)) add(`${label} のブースが存在しません`, s.slotId);
    if (s.status === 'canceled' && !s.cancelReason?.trim()) add(`${label} の中止理由を入力してください`, s.slotId);
    if (s.status === 'normal' && s.cancelReason !== undefined) add(`${label} は中止していないのに中止理由があります`, s.slotId);

    const perfIds = new Set<string>();
    for (const pf of s.performers) {
      const person = people.get(pf.personId);
      if (!person) {
        add(`${label} の出演者が名簿にいません`, s.slotId);
        continue;
      }
      if (!person.roles.includes('layer')) add(`${label} の出演者「${person.name}」はレイヤーではありません`, s.slotId);
      if (!person.characters.some((c) => c.characterId === pf.characterId))
        add(`${label} で「${person.name}」に別の人のキャラか存在しないキャラが指定されています`, s.slotId);
      perfIds.add(pf.personId);
    }
    const pairKeys = s.performers.map((p) => `${p.personId}/${p.characterId}`);
    if (new Set(pairKeys).size !== pairKeys.length) add(`${label} で同じ出演者とキャラが重複しています`, s.slotId);
    for (const cid of s.cameraIds) {
      const person = people.get(cid);
      if (!person) add(`${label} のカメラマンが名簿にいません`, s.slotId);
      else if (!person.roles.includes('camera')) add(`${label} の「${person.name}」はカメラマンではありません`, s.slotId);
      if (perfIds.has(cid)) add(`${label} で「${person?.name ?? cid}」が出演とカメラマンを兼ねています`, s.slotId);
    }
    if (new Set(s.cameraIds).size !== s.cameraIds.length) add(`${label} でカメラマンが重複しています`, s.slotId);
    for (const sid of s.staffIds) {
      const person = people.get(sid);
      if (!person) add(`${label} のスタッフが名簿にいません`, s.slotId);
      else if (!person.roles.includes('staff')) add(`${label} の「${person.name}」はスタッフではありません`, s.slotId);
    }
    if (new Set(s.staffIds).size !== s.staffIds.length) add(`${label} でスタッフが重複しています`, s.slotId);

    if (s.kind === 'shoot') {
      if (s.forAll) add(`${label} は撮影なので、全員対象にせず出演者を指定してください`, s.slotId);
      if (!s.boothId) add(`${label} は撮影なのでブースを指定してください`, s.slotId);
      if (s.performers.length === 0) add(`${label} の出演者を1名以上指定してください`, s.slotId);
      if (s.cameraIds.length === 0) add(`${label} の担当カメラマンを指定してください`, s.slotId);
    }
    if (s.forAll && s.performers.length > 0) add(`${label} は全員対象なので出演者の指定は不要です`, s.slotId);
  }

  // 重複判定（中止枠は除外）
  const active = plan.slots.filter((s) => s.status === 'normal');
  const personSets = new Map(active.map((s) => [s.slotId, slotPersonIds(plan, s)]));
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (!overlaps(a, b)) continue;
      if (a.boothId && a.boothId === b.boothId) {
        const booth = booths.get(a.boothId);
        add(`${slotLabel(a)} と ${slotLabel(b)} が同じブース「${booth?.name ?? ''}」で重なっています`, b.slotId);
      }
      const pa = personSets.get(a.slotId)!;
      const pb = personSets.get(b.slotId)!;
      const shared = [...pa].filter((x) => pb.has(x));
      if (shared.length > 0) {
        const names = shared.map((x) => people.get(x)?.name ?? x).slice(0, 3).join('、');
        add(`${slotLabel(a)} と ${slotLabel(b)} に同じ人（${names}${shared.length > 3 ? ' ほか' : ''}）が入っています`, b.slotId);
      }
    }
  }
  return issues;
}

/** 削除しようとしている人・キャラ・ブースを参照している枠（中止枠も含む） */
export function referencingSlots(
  plan: Plan,
  target: { personId?: string; characterId?: string; boothId?: string; studioId?: string },
): Slot[] {
  const boothIdsOfStudio = target.studioId
    ? new Set(plan.booths.filter((b) => b.studioId === target.studioId).map((b) => b.boothId))
    : null;
  return plan.slots.filter((s) => {
    if (target.personId) {
      if (s.performers.some((p) => p.personId === target.personId)) return true;
      if (s.cameraIds.includes(target.personId) || s.staffIds.includes(target.personId)) return true;
    }
    if (target.characterId && s.performers.some((p) => p.characterId === target.characterId)) return true;
    if (target.boothId && s.boothId === target.boothId) return true;
    if (boothIdsOfStudio && s.boothId && boothIdsOfStudio.has(s.boothId)) return true;
    return false;
  });
}

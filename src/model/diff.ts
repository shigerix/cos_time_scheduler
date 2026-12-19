// 版どうしの差分。管理者の確認画面と、参加者への変更案内に使う。
import { fmtMin, fmtRange } from './time.ts';
import { relationOf } from './personal.ts';
import type { Plan, Slot } from './types.ts';

export interface DiffLine {
  slotId?: string;
  text: string;
}

function boothName(plan: Plan, slot: Slot): string {
  if (slot.boothId) {
    const b = plan.booths.find((x) => x.boothId === slot.boothId);
    if (b) {
      const st = plan.studios.find((s) => s.studioId === b.studioId);
      const dup = plan.booths.filter((x) => x.name === b.name).length > 1;
      return dup && st ? `${st.name}・${b.name}` : b.name;
    }
  }
  return slot.placeText?.trim() || '場所未定';
}

export function placeLabel(plan: Plan, slot: Slot): string {
  return boothName(plan, slot);
}

function names(plan: Plan, ids: string[]) {
  return ids.map((id) => plan.people.find((p) => p.personId === id)?.name ?? '（削除された人）').join('、') || 'なし';
}

function performerText(plan: Plan, s: Slot) {
  if (s.forAll) return '全員';
  return (
    s.performers
      .map((pf) => {
        const p = plan.people.find((x) => x.personId === pf.personId);
        const c = p?.characters.find((x) => x.characterId === pf.characterId);
        return `${p?.name ?? '?'}（${c?.name ?? '?'}）`;
      })
      .join('、') || 'なし'
  );
}

/** 管理者向けの全体差分 */
export function diffPlans(before: Plan | null, after: Plan | null): DiffLine[] {
  const out: DiffLine[] = [];
  if (!before && after) return [{ text: '新しい併せとして作成します' }];
  if (before && !after) return [{ text: '公開を終了します（名簿と予定を含めません）' }];
  if (!before || !after) return out;
  const cmp = (label: string, a: unknown, b: unknown, fmt = (v: unknown) => String(v ?? '（なし）')) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ text: `${label} ${fmt(a)} → ${fmt(b)}` });
  };
  cmp('名称', before.name, after.name);
  cmp('開催日', before.date, after.date);
  cmp('開始', before.startMin, after.startMin, (v) => fmtMin(v as number));
  cmp('終了', before.endMin, after.endMin, (v) => fmtMin(v as number));
  cmp('全体連絡', before.notice, after.notice);

  const listDiff = <T,>(label: string, a: T[], b: T[], key: (x: T) => string, name: (x: T) => string) => {
    const am = new Map(a.map((x) => [key(x), x]));
    const bm = new Map(b.map((x) => [key(x), x]));
    for (const [k, x] of bm) {
      if (!am.has(k)) out.push({ text: `${label}を追加：${name(x)}` });
      else if (JSON.stringify(am.get(k)) !== JSON.stringify(x)) out.push({ text: `${label}を変更：${name(am.get(k)!)} → ${name(x)}` });
    }
    for (const [k, x] of am) if (!bm.has(k)) out.push({ text: `${label}を削除：${name(x)}` });
  };
  listDiff('スタジオ', before.studios, after.studios, (s) => s.studioId, (s) => `${s.name}${s.floor ? `（${s.floor}）` : ''}`);
  listDiff('ブース', before.booths, after.booths, (b) => b.boothId, (b) => b.name);
  listDiff(
    '参加者',
    before.people,
    after.people,
    (p) => p.personId,
    (p) => `${p.name}${p.characters.length ? `（${p.characters.map((c) => c.name + (c.costume ? `・${c.costume}` : '')).join('／')}）` : ''}${p.sns.length ? ` SNS${p.sns.length}件` : ''}`,
  );

  const bs = new Map(before.slots.map((s) => [s.slotId, s]));
  const as = new Map(after.slots.map((s) => [s.slotId, s]));
  for (const s of after.slots) {
    const o = bs.get(s.slotId);
    if (!o) {
      out.push({ slotId: s.slotId, text: `枠を追加：${fmtRange(s.startMin, s.endMin)} ${s.title}（${boothName(after, s)}）` });
      continue;
    }
    const head = `「${o.title}」`;
    if (o.startMin !== s.startMin) out.push({ slotId: s.slotId, text: `${head} 開始 ${fmtMin(o.startMin)} → ${fmtMin(s.startMin)}` });
    if (o.endMin !== s.endMin) out.push({ slotId: s.slotId, text: `${head} 終了 ${fmtMin(o.endMin)} → ${fmtMin(s.endMin)}` });
    if (boothName(before, o) !== boothName(after, s)) out.push({ slotId: s.slotId, text: `${head} ${boothName(before, o)} → ${boothName(after, s)}` });
    if (o.title !== s.title) out.push({ slotId: s.slotId, text: `${head} 名前 → 「${s.title}」` });
    if (o.status !== s.status)
      out.push({ slotId: s.slotId, text: s.status === 'canceled' ? `${head} を中止（${s.cancelReason ?? ''}）` : `${head} の中止を取り消し` });
    if (performerText(before, o) !== performerText(after, s))
      out.push({ slotId: s.slotId, text: `${head} 出演 ${performerText(before, o)} → ${performerText(after, s)}` });
    if (names(before, o.cameraIds) !== names(after, s.cameraIds))
      out.push({ slotId: s.slotId, text: `${head} カメラマン ${names(before, o.cameraIds)} → ${names(after, s.cameraIds)}` });
    if (names(before, o.staffIds) !== names(after, s.staffIds))
      out.push({ slotId: s.slotId, text: `${head} スタッフ ${names(before, o.staffIds)} → ${names(after, s.staffIds)}` });
    if ((o.note ?? '') !== (s.note ?? '')) out.push({ slotId: s.slotId, text: `${head} 連絡事項を変更` });
    if (o.kind !== s.kind) out.push({ slotId: s.slotId, text: `${head} 種別を変更` });
  }
  for (const o of before.slots) if (!as.has(o.slotId)) out.push({ slotId: o.slotId, text: `枠を削除：${fmtRange(o.startMin, o.endMin)} ${o.title}` });
  return out;
}

/**
 * 参加者向けの変更案内。選択中の本人に関係する枠（変更前に関係していた枠を含む）を優先する。
 * 1件目は「次の撮影」に関する文にする。
 */
export function personalNotices(before: Plan, after: Plan, personId: string, nowMinute: number): string[] {
  const mine = (_plan: Plan, s: Slot) => relationOf(s, personId).length > 0;
  const lines: { start: number; text: string }[] = [];
  const as = new Map(after.slots.map((s) => [s.slotId, s]));
  for (const o of before.slots) {
    if (!mine(before, o)) continue;
    if (o.endMin <= nowMinute && o.status === 'normal') continue;
    const s = as.get(o.slotId);
    const label = `${fmtMin(o.startMin)}の「${o.title}」`;
    if (!s) {
      lines.push({ start: o.startMin, text: `${label}は削除されました` });
      continue;
    }
    if (!mine(after, s)) {
      lines.push({ start: o.startMin, text: `${label}の担当から外れました` });
      continue;
    }
    if (o.status === 'normal' && s.status === 'canceled') {
      lines.push({ start: o.startMin, text: `${label}は中止になりました（${s.cancelReason ?? '理由なし'}）` });
      continue;
    }
    const parts: string[] = [];
    const d = s.startMin - o.startMin;
    if (d > 0) parts.push(`${d}分遅れます（${fmtRange(s.startMin, s.endMin)}）`);
    if (d < 0) parts.push(`${-d}分早まります（${fmtRange(s.startMin, s.endMin)}）`);
    if (d === 0 && o.endMin !== s.endMin) parts.push(`終了が${fmtMin(s.endMin)}に変わります`);
    const bp = boothName(before, o);
    const ap = boothName(after, s);
    if (bp !== ap) parts.push(`移動先は${ap}です`);
    if (o.status === 'canceled' && s.status === 'normal') parts.push('中止が取り消されました');
    if ((o.note ?? '') !== (s.note ?? '') && s.note) parts.push(`連絡：${s.note}`);
    if (parts.length) lines.push({ start: o.startMin, text: `${label}が${parts.join('。')}` });
  }
  const bs = new Set(before.slots.map((s) => s.slotId));
  for (const s of after.slots) {
    const o = before.slots.find((x) => x.slotId === s.slotId);
    if (s.status !== 'normal' || !mine(after, s) || s.endMin <= nowMinute) continue;
    if (!bs.has(s.slotId) || (o && !mine(before, o)))
      lines.push({ start: s.startMin, text: `${fmtRange(s.startMin, s.endMin)}の「${s.title}」（${boothName(after, s)}）が追加されました` });
  }
  lines.sort((a, b) => a.start - b.start);
  // 次の撮影についての文を先頭に
  const nextShoot = before.slots
    .filter((s) => mine(before, s) && s.kind === 'shoot' && s.status === 'normal' && s.startMin >= nowMinute)
    .sort((a, b) => a.startMin - b.startMin)[0];
  if (nextShoot) {
    const idx = lines.findIndex((l) => l.start === nextShoot.startMin && l.text.startsWith(`${fmtMin(nextShoot.startMin)}の「${nextShoot.title}」`));
    if (idx >= 0) {
      const [l] = lines.splice(idx, 1);
      lines.unshift({ start: l.start, text: l.text.replace(`${fmtMin(nextShoot.startMin)}の「${nextShoot.title}」が`, '次の撮影が').replace(`${fmtMin(nextShoot.startMin)}の「${nextShoot.title}」は`, '次の撮影は').replace(`${fmtMin(nextShoot.startMin)}の「${nextShoot.title}」の`, '次の撮影の') });
    }
  }
  return lines.map((l) => l.text);
}

// 当日の一括ずらし。
import { validatePlan, type Issue } from './validate.ts';
import type { Plan } from './types.ts';

export type ShiftScope = 'one' | 'booth-after' | 'all-after';

export interface ShiftResult {
  ok: boolean;
  /** 対象になった枠ID */
  targetIds: string[];
  /** ok のときだけ新しい予定。ok でなければ元のまま使うこと */
  plan: Plan;
  issues: Issue[];
}

/**
 * 選択枠の「変更前の開始時刻」以上で始まる枠を、開始・終了とも同じ分数だけずらす。
 * 中止済みの枠は対象外。ブース指定時はブースとそのスタジオの一致を求める。
 * 1件でも不正があれば、どの枠も変更しない。
 */
export function shiftSlots(plan: Plan, slotId: string, scope: ShiftScope, deltaMin: number): ShiftResult {
  const base = plan.slots.find((s) => s.slotId === slotId);
  if (!base) return { ok: false, targetIds: [], plan, issues: [{ message: '選択した枠が見つかりません' }] };
  if (!Number.isInteger(deltaMin) || deltaMin === 0)
    return { ok: false, targetIds: [], plan, issues: [{ message: 'ずらす分数を0以外の整数で入力してください' }] };
  if (base.status === 'canceled')
    return { ok: false, targetIds: [], plan, issues: [{ message: '中止した枠は基準にできません', slotId }] };

  const boothStudio = (boothId?: string) => plan.booths.find((b) => b.boothId === boothId)?.studioId;
  const baseStudio = boothStudio(base.boothId);
  if (scope === 'booth-after' && !base.boothId)
    return { ok: false, targetIds: [], plan, issues: [{ message: 'この枠にはブースがないため「このブースの以降」は選べません', slotId }] };

  const targets = plan.slots.filter((s) => {
    if (s.status === 'canceled') return false;
    if (scope === 'one') return s.slotId === base.slotId;
    if (s.startMin < base.startMin) return false;
    if (scope === 'booth-after') return s.boothId === base.boothId && boothStudio(s.boothId) === baseStudio;
    return true;
  });
  const targetIds = targets.map((s) => s.slotId);
  const set = new Set(targetIds);
  const next: Plan = {
    ...plan,
    slots: plan.slots.map((s) => (set.has(s.slotId) ? { ...s, startMin: s.startMin + deltaMin, endMin: s.endMin + deltaMin } : s)),
  };
  const outOfDay = next.slots.filter((s) => set.has(s.slotId) && (s.startMin < 0 || s.endMin > 1440));
  const issues = [
    ...outOfDay.map((s) => ({ slotId: s.slotId, message: `「${s.title}」が日付をまたぎます` })),
    ...validatePlan(next),
  ];
  if (issues.length > 0) return { ok: false, targetIds, plan, issues };
  return { ok: true, targetIds, plan: next, issues: [] };
}

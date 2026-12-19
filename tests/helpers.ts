import { planA, planB, EVENT_A, EVENT_B } from './plan-fixtures.ts';
import type { Plan } from '../src/model/types.ts';

export { EVENT_A, EVENT_B };
export const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
export const A = (): Plan => clone(planA);
export const B = (): Plan => clone(planB);
/** 2027-05-16 の日本時間 */
export const at = (hm: string, date = '2027-05-16') => Date.parse(`${date}T${hm.padStart(5, '0')}:00+09:00`);
export const slot = (p: Plan, id: string) => p.slots.find((s) => s.slotId === id)!;
/** 枠の開始と終了を同じ分数だけずらした予定を返す（シートで両方の時刻を直したときと同じ） */
export const moveSlot = (p: Plan, id: string, delta: number): Plan => ({
  ...p,
  slots: p.slots.map((s) => (s.slotId === id ? { ...s, startMin: s.startMin + delta, endMin: s.endMin + delta } : s)),
});

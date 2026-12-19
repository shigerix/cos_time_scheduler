// 個人予定と「今」の判定。
import { tokyoNow } from './time.ts';
import type { Plan, Slot } from './types.ts';

export type RelationKind = 'performer' | 'camera' | 'staff' | 'all';

export function relationOf(slot: Slot, personId: string): RelationKind[] {
  const r: RelationKind[] = [];
  if (slot.performers.some((p) => p.personId === personId)) r.push('performer');
  if (slot.cameraIds.includes(personId)) r.push('camera');
  if (slot.staffIds.includes(personId)) r.push('staff');
  if (slot.forAll) r.push('all');
  return r;
}

export function sortSlots(slots: Slot[]): Slot[] {
  return [...slots].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin || a.slotId.localeCompare(b.slotId));
}

/** 出演・担当撮影・スタッフ・全員対象の枠。personId でまとめる（複数キャラでも1人として扱う） */
export function personalSlots(plan: Plan, personId: string): Slot[] {
  return sortSlots(plan.slots.filter((s) => relationOf(s, personId).length > 0));
}

export type DayPhase =
  | { kind: 'empty' } // 全体に枠がない
  | { kind: 'before-day' }
  | { kind: 'after-day' }
  | { kind: 'before-start'; next: Slot }
  | { kind: 'in-slot'; current: Slot[]; next?: Slot; onBreak: boolean }
  | { kind: 'idle'; next: Slot }
  | { kind: 'finished' };

export interface NowInfo {
  phase: DayPhase;
  /** 次の枠までの分（idle / before-start / in-slot で next があるとき） */
  minutesToNext?: number;
}

/**
 * 予定上の進行状況。開始を含み終了を含まない。中止枠は進行中・次から除外する。
 */
export function computeNow(plan: Plan, slots: Slot[], nowMs: number = Date.now()): NowInfo {
  const now = tokyoNow(nowMs);
  const active = sortSlots(slots.filter((s) => s.status === 'normal'));
  if (plan.slots.length === 0) return { phase: { kind: 'empty' } };
  if (now.date < plan.date) return { phase: { kind: 'before-day' } };
  if (now.date > plan.date) return { phase: { kind: 'after-day' } };
  if (active.length === 0) return { phase: { kind: 'finished' } };
  const m = now.minute;
  const current = active.filter((s) => s.startMin <= m && m < s.endMin);
  const next = active.find((s) => s.startMin > m);
  const minutesToNext = next ? next.startMin - m : undefined;
  if (current.length > 0) {
    return { phase: { kind: 'in-slot', current, next, onBreak: current.every((s) => s.kind === 'break') }, minutesToNext };
  }
  if (!next) return { phase: { kind: 'finished' } };
  if (m < active[0].startMin) return { phase: { kind: 'before-start', next }, minutesToNext };
  return { phase: { kind: 'idle', next }, minutesToNext };
}

/** 全体タイムラインの「現在へ」で移動する枠（進行中、なければ次） */
export function focusSlotId(plan: Plan, nowMs: number = Date.now()): string | undefined {
  const info = computeNow(plan, plan.slots, nowMs);
  const p = info.phase;
  if (p.kind === 'in-slot') return p.current[0].slotId;
  if (p.kind === 'idle' || p.kind === 'before-start') return p.next.slotId;
  return undefined;
}

export function slotState(slot: Slot, plan: Plan, nowMs: number = Date.now()): 'canceled' | 'running' | 'done' | 'upcoming' {
  if (slot.status === 'canceled') return 'canceled';
  const now = tokyoNow(nowMs);
  if (now.date < plan.date) return 'upcoming';
  if (now.date > plan.date) return 'done';
  if (slot.startMin <= now.minute && now.minute < slot.endMin) return 'running';
  if (slot.endMin <= now.minute) return 'done';
  return 'upcoming';
}

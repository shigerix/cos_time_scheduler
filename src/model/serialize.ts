// 公開用JSONを安定した順序・キー順で整形する。差分が読みやすくなる。
import { sortSlots } from './personal.ts';
import { SCHEMA_VERSION, type EventFile, type LiveEventFile, type ClosedEventFile, type Plan, type Slot } from './types.ts';

function clean<T extends object>(o: T, order: (keyof T)[]): T {
  const out: Record<string, unknown> = {};
  for (const k of order) {
    const v = o[k];
    if (v === undefined) continue;
    if (typeof v === 'string' && v.trim() === '' && !['title'].includes(k as string)) continue;
    out[k as string] = v;
  }
  return out as T;
}

function normSlot(s: Slot): Slot {
  return clean(
    {
      ...s,
      performers: s.performers.map((p) => ({ personId: p.personId, characterId: p.characterId })),
      cameraIds: [...s.cameraIds],
      staffIds: [...s.staffIds],
      cancelReason: s.status === 'canceled' ? s.cancelReason : undefined,
    },
    ['slotId', 'kind', 'title', 'startMin', 'endMin', 'forAll', 'performers', 'cameraIds', 'staffIds', 'boothId', 'placeText', 'status', 'cancelReason', 'note'],
  );
}

export function normalizePlan(plan: Plan): Plan {
  return clean(
    {
      ...plan,
      studios: plan.studios.map((s) => clean({ ...s }, ['studioId', 'name', 'floor', 'guide'])),
      booths: plan.booths.map((b) => clean({ ...b }, ['boothId', 'studioId', 'name'])),
      people: plan.people.map((p) =>
        clean(
          {
            ...p,
            characters: p.characters.map((c) => clean({ ...c }, ['characterId', 'name', 'costume'])),
            // 同意のないSNSは出力しない
            sns: p.sns.filter((s) => s.publicConsent === true).map((s) => clean({ ...s }, ['service', 'handle', 'publicConsent'])),
          },
          ['personId', 'name', 'roles', 'characters', 'sns'],
        ),
      ),
      slots: sortSlots(plan.slots).map(normSlot),
    },
    ['name', 'date', 'startMin', 'endMin', 'notice', 'studios', 'booths', 'people', 'slots'],
  );
}

export function buildLiveFile(eventId: string, plan: Plan, baseRevision: number, now = new Date()): LiveEventFile {
  return {
    schemaVersion: SCHEMA_VERSION,
    eventId,
    revision: baseRevision + 1,
    baseRevision,
    updatedAt: now.toISOString(),
    status: 'live',
    plan: normalizePlan(plan),
  };
}

export function buildClosedFile(eventId: string, baseRevision: number, now = new Date()): ClosedEventFile {
  return { schemaVersion: SCHEMA_VERSION, eventId, revision: baseRevision + 1, baseRevision, updatedAt: now.toISOString(), status: 'closed' };
}

export function stringifyEventFile(f: EventFile): string {
  return `${JSON.stringify(f, null, 2)}\n`;
}

/** 内容の比較（updatedAt を含む全体） */
export function sameContent(a: EventFile, b: EventFile): boolean {
  return stringifyEventFile(a) === stringifyEventFile(b);
}

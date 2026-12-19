// 受信したJSONの構造チェック（ブラウザ用）。想定外のキーも拒否する。
// CI では同じ内容を schema/event.schema.json（JSON Schema）でも検査する。
import { isEventId, isLocalId } from './ids.ts';
import { isValidDate } from './time.ts';
import { SCHEMA_VERSION, type EventFile } from './types.ts';

export class ParseError extends Error {}

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function keys(o: Obj, required: string[], optional: string[], path: string) {
  for (const k of required) if (!(k in o)) throw new ParseError(`${path}.${k} がありません`);
  const allowed = new Set([...required, ...optional]);
  for (const k of Object.keys(o)) if (!allowed.has(k)) throw new ParseError(`${path} に想定外のキー ${k} があります`);
}

function str(v: unknown, path: string, max = 200, allowEmpty = false): string {
  if (typeof v !== 'string') throw new ParseError(`${path} は文字列にしてください`);
  if (!allowEmpty && v.trim() === '') throw new ParseError(`${path} が空です`);
  if (v.length > max) throw new ParseError(`${path} が長すぎます（${max}文字まで）`);
  return v;
}

function optStr(o: Obj, k: string, path: string, max = 500) {
  if (k in o) str(o[k], `${path}.${k}`, max, true);
}

function int(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new ParseError(`${path} は${min}〜${max}の整数にしてください`);
  return v;
}

function id(v: unknown, path: string): string {
  if (!isLocalId(v)) throw new ParseError(`${path} のIDが不正です`);
  return v as string;
}

function arr(v: unknown, path: string, max = 1000): unknown[] {
  if (!Array.isArray(v)) throw new ParseError(`${path} は配列にしてください`);
  if (v.length > max) throw new ParseError(`${path} の件数が多すぎます`);
  return v;
}

function oneOf<T extends string>(v: unknown, list: readonly T[], path: string): T {
  if (typeof v !== 'string' || !(list as readonly string[]).includes(v)) throw new ParseError(`${path} の値が不正です`);
  return v as T;
}

export function parseEventFile(input: unknown): EventFile {
  if (!isObj(input)) throw new ParseError('JSONの形式が不正です');
  const o = input;
  if (o.status === 'closed') {
    keys(o, ['schemaVersion', 'eventId', 'revision', 'baseRevision', 'updatedAt', 'status'], [], '$');
  } else {
    keys(o, ['schemaVersion', 'eventId', 'revision', 'baseRevision', 'updatedAt', 'status', 'plan'], [], '$');
  }
  if (o.schemaVersion !== SCHEMA_VERSION) throw new ParseError(`未対応のschemaVersionです（${String(o.schemaVersion)}）`);
  if (!isEventId(o.eventId)) throw new ParseError('eventId の形式が不正です');
  const revision = int(o.revision, '$.revision', 1, 1_000_000);
  const baseRevision = int(o.baseRevision, '$.baseRevision', 0, 1_000_000);
  if (baseRevision >= revision) throw new ParseError('baseRevision は revision より小さくしてください');
  str(o.updatedAt, '$.updatedAt', 40);
  if (Number.isNaN(Date.parse(o.updatedAt as string))) throw new ParseError('updatedAt が日時ではありません');
  oneOf(o.status, ['live', 'closed'] as const, '$.status');
  if (o.status === 'live') parsePlan(o.plan);
  return o as unknown as EventFile;
}

function parsePlan(p: unknown) {
  if (!isObj(p)) throw new ParseError('$.plan がありません');
  keys(p, ['name', 'date', 'startMin', 'endMin', 'studios', 'booths', 'people', 'slots'], ['notice'], '$.plan');
  str(p.name, '$.plan.name', 100);
  if (typeof p.date !== 'string' || !isValidDate(p.date)) throw new ParseError('$.plan.date は YYYY-MM-DD にしてください');
  int(p.startMin, '$.plan.startMin', 0, 1440);
  int(p.endMin, '$.plan.endMin', 0, 1440);
  optStr(p, 'notice', '$.plan', 1000);
  arr(p.studios, '$.plan.studios', 50).forEach((s, i) => {
    const path = `$.plan.studios[${i}]`;
    if (!isObj(s)) throw new ParseError(`${path} が不正です`);
    keys(s, ['studioId', 'name'], ['floor', 'guide'], path);
    id(s.studioId, path);
    str(s.name, `${path}.name`, 100);
    optStr(s, 'floor', path, 100);
    optStr(s, 'guide', path, 500);
  });
  arr(p.booths, '$.plan.booths', 200).forEach((b, i) => {
    const path = `$.plan.booths[${i}]`;
    if (!isObj(b)) throw new ParseError(`${path} が不正です`);
    keys(b, ['boothId', 'studioId', 'name'], [], path);
    id(b.boothId, path);
    id(b.studioId, path);
    str(b.name, `${path}.name`, 100);
  });
  arr(p.people, '$.plan.people', 500).forEach((x, i) => {
    const path = `$.plan.people[${i}]`;
    if (!isObj(x)) throw new ParseError(`${path} が不正です`);
    keys(x, ['personId', 'name', 'roles', 'characters', 'sns'], [], path);
    id(x.personId, path);
    str(x.name, `${path}.name`, 100);
    const roles = arr(x.roles, `${path}.roles`, 3);
    if (roles.length === 0) throw new ParseError(`${path}.roles が空です`);
    roles.forEach((r, j) => oneOf(r, ['layer', 'camera', 'staff'] as const, `${path}.roles[${j}]`));
    arr(x.characters, `${path}.characters`, 30).forEach((c, j) => {
      const cp = `${path}.characters[${j}]`;
      if (!isObj(c)) throw new ParseError(`${cp} が不正です`);
      keys(c, ['characterId', 'name'], ['costume'], cp);
      id(c.characterId, cp);
      str(c.name, `${cp}.name`, 100);
      optStr(c, 'costume', cp, 100);
    });
    arr(x.sns, `${path}.sns`, 5).forEach((s, j) => {
      const sp = `${path}.sns[${j}]`;
      if (!isObj(s)) throw new ParseError(`${sp} が不正です`);
      keys(s, ['service', 'handle', 'publicConsent'], [], sp);
      oneOf(s.service, ['x', 'instagram'] as const, `${sp}.service`);
      str(s.handle, `${sp}.handle`, 30);
      if (s.publicConsent !== true) throw new ParseError(`${sp} は一般公開の同意がないため出力できません`);
    });
  });
  arr(p.slots, '$.plan.slots', 500).forEach((s, i) => {
    const path = `$.plan.slots[${i}]`;
    if (!isObj(s)) throw new ParseError(`${path} が不正です`);
    keys(
      s,
      ['slotId', 'kind', 'title', 'startMin', 'endMin', 'forAll', 'performers', 'cameraIds', 'staffIds', 'status'],
      ['boothId', 'placeText', 'cancelReason', 'note'],
      path,
    );
    id(s.slotId, path);
    oneOf(s.kind, ['gather', 'change', 'shoot', 'break', 'move', 'teardown', 'other'] as const, `${path}.kind`);
    str(s.title, `${path}.title`, 100, true);
    int(s.startMin, `${path}.startMin`, 0, 1440);
    int(s.endMin, `${path}.endMin`, 0, 1440);
    if (typeof s.forAll !== 'boolean') throw new ParseError(`${path}.forAll は true/false にしてください`);
    arr(s.performers, `${path}.performers`, 100).forEach((pf, j) => {
      const pp = `${path}.performers[${j}]`;
      if (!isObj(pf)) throw new ParseError(`${pp} が不正です`);
      keys(pf, ['personId', 'characterId'], [], pp);
      id(pf.personId, pp);
      id(pf.characterId, pp);
    });
    arr(s.cameraIds, `${path}.cameraIds`, 20).forEach((c, j) => id(c, `${path}.cameraIds[${j}]`));
    arr(s.staffIds, `${path}.staffIds`, 20).forEach((c, j) => id(c, `${path}.staffIds[${j}]`));
    if ('boothId' in s) id(s.boothId, `${path}.boothId`);
    optStr(s, 'placeText', path, 100);
    oneOf(s.status, ['normal', 'canceled'] as const, `${path}.status`);
    optStr(s, 'cancelReason', path, 200);
    optStr(s, 'note', path, 500);
  });
}

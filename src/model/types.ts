// 公開用JSON（public/events/<eventId>.json）の型定義。
// schema/event.schema.json と同じ構造を保つこと。

export const SCHEMA_VERSION = 1 as const;

export type Role = 'layer' | 'camera' | 'staff';
export type SlotKind = 'gather' | 'change' | 'shoot' | 'break' | 'move' | 'teardown' | 'other';
export type SlotStatus = 'normal' | 'canceled';
export type SnsService = 'x' | 'instagram';
export type EventStatus = 'live' | 'closed';

export interface Studio {
  studioId: string;
  name: string;
  floor?: string;
  guide?: string;
}

export interface Booth {
  boothId: string;
  studioId: string;
  name: string;
}

export interface Character {
  characterId: string;
  name: string;
  costume?: string;
}

export interface SnsAccount {
  service: SnsService;
  /** 正規化済みID（@なし） */
  handle: string;
  /** 一般公開への同意。true のものだけを出力する */
  publicConsent: true;
}

export interface Person {
  personId: string;
  name: string;
  roles: Role[];
  characters: Character[];
  sns: SnsAccount[];
}

export interface Performer {
  personId: string;
  characterId: string;
}

export interface Slot {
  slotId: string;
  kind: SlotKind;
  title: string;
  startMin: number;
  endMin: number;
  forAll: boolean;
  performers: Performer[];
  cameraIds: string[];
  staffIds: string[];
  boothId?: string;
  placeText?: string;
  status: SlotStatus;
  cancelReason?: string;
  note?: string;
}

export interface Plan {
  name: string;
  /** YYYY-MM-DD（日本時間） */
  date: string;
  startMin: number;
  endMin: number;
  notice?: string;
  studios: Studio[];
  booths: Booth[];
  people: Person[];
  slots: Slot[];
}

export interface LiveEventFile {
  schemaVersion: typeof SCHEMA_VERSION;
  eventId: string;
  revision: number;
  baseRevision: number;
  updatedAt: string;
  status: 'live';
  plan: Plan;
}

export interface ClosedEventFile {
  schemaVersion: typeof SCHEMA_VERSION;
  eventId: string;
  revision: number;
  baseRevision: number;
  updatedAt: string;
  status: 'closed';
}

export type EventFile = LiveEventFile | ClosedEventFile;

export const ROLE_LABEL: Record<Role, string> = {
  layer: 'レイヤー',
  camera: 'カメラマン',
  staff: 'スタッフ',
};

export const KIND_LABEL: Record<SlotKind, string> = {
  gather: '集合',
  change: '着替え',
  shoot: '撮影',
  break: '休憩',
  move: '移動',
  teardown: '撤収',
  other: 'その他',
};

export const SNS_LABEL: Record<SnsService, string> = {
  x: 'X',
  instagram: 'Instagram',
};

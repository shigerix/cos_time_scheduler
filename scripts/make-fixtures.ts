// 検証用の架空データ（イベントA・B）を作る。本番の public/events には入れない。
// 実行：node --experimental-strip-types scripts/make-fixtures.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { buildLiveFile, stringifyEventFile } from '../src/model/serialize.ts';
import type { Plan } from '../src/model/types.ts';

export const EVENT_A = '11111111-1111-4111-8111-111111111111';
export const EVENT_B = '22222222-2222-4222-8222-222222222222';

const hm = (h: number, m: number) => h * 60 + m;

export const planA: Plan = {
  name: '星灯り併せ',
  date: '2027-05-16',
  startMin: hm(10, 0),
  endMin: hm(16, 0),
  studios: [{ studioId: 'st-tsukiniwa', name: 'スタジオ月庭', floor: '2F', guide: '入口の受付前に集合' }],
  booths: [
    { boothId: 'bo-shirohori', studioId: 'st-tsukiniwa', name: '白ホリ' },
    { boothId: 'bo-haikyo', studioId: 'st-tsukiniwa', name: '廃墟' },
    { boothId: 'bo-kurohori', studioId: 'st-tsukiniwa', name: '黒ホリ' },
  ],
  people: [
    { personId: 'pe-mina', name: 'ミナ', roles: ['layer'], characters: [{ characterId: 'ch-ao', name: 'アオ' }], sns: [{ service: 'x', handle: 'mina_example', publicConsent: true }] },
    { personId: 'pe-yuki', name: 'ユキ', roles: ['layer'], characters: [{ characterId: 'ch-ren', name: 'レン' }], sns: [] },
    { personId: 'pe-nagi', name: 'ナギ', roles: ['layer'], characters: [{ characterId: 'ch-sora', name: 'ソラ' }], sns: [] },
    { personId: 'pe-sato', name: 'サト', roles: ['camera'], characters: [], sns: [] },
    { personId: 'pe-haru', name: 'ハル', roles: ['camera'], characters: [], sns: [] },
  ],
  slots: [
    { slotId: 'S1', kind: 'gather', title: '集合', startMin: hm(10, 0), endMin: hm(10, 15), forAll: true, performers: [], cameraIds: [], staffIds: [], placeText: '入口', status: 'normal' },
    { slotId: 'S2', kind: 'shoot', title: 'ソロ', startMin: hm(10, 15), endMin: hm(10, 30), forAll: false, performers: [{ personId: 'pe-nagi', characterId: 'ch-sora' }], cameraIds: ['pe-haru'], staffIds: [], boothId: 'bo-haikyo', status: 'normal' },
    {
      slotId: 'S3', kind: 'shoot', title: 'ペア撮影', startMin: hm(10, 30), endMin: hm(10, 50), forAll: false,
      performers: [{ personId: 'pe-mina', characterId: 'ch-ao' }, { personId: 'pe-yuki', characterId: 'ch-ren' }],
      cameraIds: ['pe-sato'], staffIds: [], boothId: 'bo-shirohori', status: 'normal', note: '10:25までに入口側へ集合',
    },
    { slotId: 'S4', kind: 'shoot', title: 'ソロ', startMin: hm(10, 30), endMin: hm(10, 50), forAll: false, performers: [{ personId: 'pe-nagi', characterId: 'ch-sora' }], cameraIds: ['pe-haru'], staffIds: [], boothId: 'bo-haikyo', status: 'normal' },
    {
      slotId: 'S5', kind: 'shoot', title: '集合撮影', startMin: hm(11, 10), endMin: hm(11, 30), forAll: false,
      performers: [{ personId: 'pe-mina', characterId: 'ch-ao' }, { personId: 'pe-yuki', characterId: 'ch-ren' }, { personId: 'pe-nagi', characterId: 'ch-sora' }],
      cameraIds: ['pe-sato', 'pe-haru'], staffIds: [], boothId: 'bo-shirohori', status: 'normal',
    },
  ],
};

export const planB: Plan = {
  name: '霞の森併せ',
  date: '2027-05-16',
  startMin: hm(12, 0),
  endMin: hm(15, 0),
  studios: [{ studioId: 'st-kasumi', name: 'スタジオ霞' }],
  booths: [{ boothId: 'bo-mori', studioId: 'st-kasumi', name: '森' }],
  people: [
    { personId: 'pe-b-mina', name: 'ミナ', roles: ['layer'], characters: [{ characterId: 'ch-b-hoshi', name: 'ホシ' }], sns: [] },
    { personId: 'pe-b-kai', name: 'カイ', roles: ['camera'], characters: [], sns: [] },
  ],
  slots: [
    { slotId: 'B1', kind: 'shoot', title: '森ソロ', startMin: hm(13, 0), endMin: hm(13, 30), forAll: false, performers: [{ personId: 'pe-b-mina', characterId: 'ch-b-hoshi' }], cameraIds: ['pe-b-kai'], staffIds: [], boothId: 'bo-mori', status: 'normal' },
  ],
};

const FIXED = new Date('2027-05-01T09:00:00+09:00');

if (process.argv[1]?.endsWith('make-fixtures.ts')) {
  mkdirSync('fixtures/events', { recursive: true });
  writeFileSync(`fixtures/events/${EVENT_A}.json`, stringifyEventFile(buildLiveFile(EVENT_A, planA, 0, FIXED)));
  writeFileSync(`fixtures/events/${EVENT_B}.json`, stringifyEventFile(buildLiveFile(EVENT_B, planB, 0, FIXED)));
  console.log('fixtures/events に2件書き出しました');
}

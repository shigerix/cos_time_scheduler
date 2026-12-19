import { describe, expect, it } from 'vitest';
import { computeNow, focusSlotId, personalSlots, slotState } from '../src/model/personal.ts';
import { validatePlan, referencingSlots } from '../src/model/validate.ts';
import { shiftSlots } from '../src/model/shift.ts';
import { personalNotices, diffPlans } from '../src/model/diff.ts';
import { normalizeHandle, profileUrl } from '../src/model/sns.ts';
import { fmtRange, overlaps, parseHm, tokyoNow } from '../src/model/time.ts';
import { eventJsonPath, isEventId } from '../src/model/ids.ts';
import { buildLiveFile, buildClosedFile, normalizePlan } from '../src/model/serialize.ts';
import { parseEventFile } from '../src/model/parse.ts';
import { A, B, at, slot, EVENT_A } from './helpers.ts';
import type { Plan } from '../src/model/types.ts';

const ids = (p: Plan, personId: string) => personalSlots(p, personId).map((s) => s.slotId);

describe('時刻', () => {
  it('開始を含み終了を含まない。10:30–10:50 と 10:50–11:10 は重ならない', () => {
    expect(overlaps({ startMin: 630, endMin: 650 }, { startMin: 650, endMin: 670 })).toBe(false);
    expect(overlaps({ startMin: 630, endMin: 650 }, { startMin: 649, endMin: 670 })).toBe(true);
  });
  it('日本時間で判定する（端末のタイムゾーンに依存しない）', () => {
    expect(tokyoNow(Date.parse('2027-05-16T01:18:00Z'))).toEqual({ date: '2027-05-16', minute: 10 * 60 + 18 });
    expect(tokyoNow(Date.parse('2027-05-15T15:00:00Z'))).toEqual({ date: '2027-05-16', minute: 0 });
  });
  it('時刻の入力', () => {
    expect(parseHm('10:30')).toBe(630);
    expect(parseHm('25:00')).toBeNull();
    expect(fmtRange(630, 650)).toBe('10:30–10:50');
  });
});

describe('ID', () => {
  it('eventIdはUUID形式だけを受け付け、別のファイルを指定させない', () => {
    expect(isEventId(EVENT_A)).toBe(true);
    expect(isEventId('../secret')).toBe(false);
    expect(isEventId('11111111-1111-4111-8111-111111111111.json')).toBe(false);
    expect(eventJsonPath('/repo/', '../x')).toBeNull();
    expect(eventJsonPath('/repo/', EVENT_A)).toBe(`/repo/events/${EVENT_A}.json`);
  });
});

describe('T01 自分を選ぶ（10:18）', () => {
  const p = A();
  it('ミナは次がS3で残り12分。S1も一覧にある', () => {
    const info = computeNow(p, personalSlots(p, 'pe-mina'), at('10:18'));
    expect(info.phase.kind).toBe('idle');
    if (info.phase.kind === 'idle') expect(info.phase.next.slotId).toBe('S3');
    expect(info.minutesToNext).toBe(12);
    expect(ids(p, 'pe-mina')).toEqual(['S1', 'S3', 'S5']);
  });
  it('ハルはS2進行中で次がS4。S1も一覧にある', () => {
    const info = computeNow(p, personalSlots(p, 'pe-haru'), at('10:18'));
    expect(info.phase.kind).toBe('in-slot');
    if (info.phase.kind === 'in-slot') {
      expect(info.phase.current.map((s) => s.slotId)).toEqual(['S2']);
      expect(info.phase.next?.slotId).toBe('S4');
    }
    expect(ids(p, 'pe-haru')).toEqual(['S1', 'S2', 'S4', 'S5']);
  });
});

describe('T02 時計を進める', () => {
  const p = A();
  it('10:30 にS3とS4が同時に始まり、S2は終了', () => {
    expect(slotState(slot(p, 'S3'), p, at('10:30'))).toBe('running');
    expect(slotState(slot(p, 'S4'), p, at('10:30'))).toBe('running');
    expect(slotState(slot(p, 'S2'), p, at('10:30'))).toBe('done');
  });
  it('10:50 にS3とS4は終了', () => {
    expect(slotState(slot(p, 'S3'), p, at('10:50'))).toBe('done');
    expect(slotState(slot(p, 'S4'), p, at('10:50'))).toBe('done');
  });
  it('11:30 には全枠終了', () => {
    expect(computeNow(p, p.slots, at('11:30')).phase.kind).toBe('finished');
    expect(p.slots.every((s) => slotState(s, p, at('11:30')) === 'done')).toBe(true);
  });
  it('開催前・開始前・休憩中・中止・枠なしを区別する', () => {
    expect(computeNow(p, p.slots, at('10:00', '2027-05-15')).phase.kind).toBe('before-day');
    expect(computeNow(p, p.slots, at('09:30')).phase.kind).toBe('before-start');
    expect(computeNow(p, p.slots, at('10:00', '2027-05-17')).phase.kind).toBe('after-day');
    expect(computeNow({ ...p, slots: [] }, [], at('10:00')).phase.kind).toBe('empty');
    const br = A();
    br.slots.push({ slotId: 'BR', kind: 'break', title: '休憩', startMin: 700, endMin: 720, forAll: true, performers: [], cameraIds: [], staffIds: [], status: 'normal' });
    const info = computeNow(br, br.slots, at('11:45'));
    expect(info.phase.kind === 'in-slot' && info.phase.onBreak).toBe(true);
  });
  it('「現在へ」は進行中、なければ次の枠', () => {
    expect(focusSlotId(p, at('10:18'))).toBe('S2');
    expect(focusSlotId(p, at('10:55'))).toBe('S5');
  });
});

describe('T03 重複検出', () => {
  it('元データは問題なし', () => expect(validatePlan(A())).toEqual([]));
  it('S4のカメラマンをサトにすると重複', () => {
    const p = A();
    slot(p, 'S4').cameraIds = ['pe-sato'];
    expect(validatePlan(p).some((i) => i.message.includes('同じ人'))).toBe(true);
  });
  it('S4のブースを白ホリにすると重複', () => {
    const p = A();
    slot(p, 'S4').boothId = 'bo-shirohori';
    expect(validatePlan(p).some((i) => i.message.includes('同じブース'))).toBe(true);
  });
  it('ナギをS3にも入れると重複', () => {
    const p = A();
    slot(p, 'S3').performers.push({ personId: 'pe-nagi', characterId: 'ch-sora' });
    expect(validatePlan(p).some((i) => i.message.includes('ナギ'))).toBe(true);
  });
  it('全員対象は名簿全員に展開して比較する', () => {
    const p = A();
    slot(p, 'S1').endMin = 10 * 60 + 20; // S2 と重なる
    expect(validatePlan(p).some((i) => i.message.includes('同じ人'))).toBe(true);
  });
  it('同じ枠で出演とカメラマンの兼任は不可', () => {
    const p = A();
    p.people.find((x) => x.personId === 'pe-sato')!.roles.push('layer');
    p.people.find((x) => x.personId === 'pe-sato')!.characters.push({ characterId: 'ch-sato', name: 'サトキャラ' });
    slot(p, 'S3').performers.push({ personId: 'pe-sato', characterId: 'ch-sato' });
    expect(validatePlan(p).some((i) => i.message.includes('兼ねて'))).toBe(true);
  });
  it('別の人・別ブースなら同時刻に撮影できる（S3とS4）', () => {
    expect(validatePlan(A()).length).toBe(0);
  });
  it('不正な参照・時間外・終了≦開始・別人のキャラを拒否する', () => {
    const p = A();
    slot(p, 'S2').endMin = slot(p, 'S2').startMin;
    slot(p, 'S5').endMin = 16 * 60 + 30;
    slot(p, 'S3').performers[0].characterId = 'ch-ren'; // ユキのキャラをミナに
    slot(p, 'S4').boothId = 'bo-none';
    slot(p, 'S4').cameraIds = ['pe-ghost'];
    const msgs = validatePlan(p).map((i) => i.message).join('\n');
    expect(msgs).toMatch(/終了は開始より後/);
    expect(msgs).toMatch(/開催時間の外/);
    expect(msgs).toMatch(/別の人のキャラ/);
    expect(msgs).toMatch(/ブースが存在しません/);
    expect(msgs).toMatch(/カメラマンが名簿にいません/);
  });
  it('撮影はブース・出演者・カメラマンが必須。撮影以外はなくてもよい', () => {
    const p = A();
    p.slots.push({ slotId: 'X', kind: 'shoot', title: '空', startMin: 900, endMin: 910, forAll: false, performers: [], cameraIds: [], staffIds: [], status: 'normal' });
    p.slots.push({ slotId: 'Y', kind: 'move', title: '移動', startMin: 920, endMin: 930, forAll: false, performers: [], cameraIds: [], staffIds: [], placeText: '廊下', status: 'normal' });
    const iss = validatePlan(p);
    expect(iss.filter((i) => i.slotId === 'X').length).toBe(3);
    expect(iss.filter((i) => i.slotId === 'Y').length).toBe(0);
  });
  it('使用中の人・ブースは参照枠を列挙する（中止枠も含む）', () => {
    const p = A();
    slot(p, 'S5').status = 'canceled';
    slot(p, 'S5').cancelReason = '雨';
    expect(referencingSlots(p, { personId: 'pe-yuki' }).map((s) => s.slotId)).toEqual(['S3', 'S5']);
    expect(referencingSlots(p, { boothId: 'bo-haikyo' }).map((s) => s.slotId)).toEqual(['S2', 'S4']);
    expect(referencingSlots(p, { studioId: 'st-tsukiniwa' }).length).toBe(4);
  });
});

describe('T04/T05 一括ずらし', () => {
  it('T04 S3だけ10分後ろ。S4とS5は変わらない', () => {
    const r = shiftSlots(A(), 'S3', 'one', 10);
    expect(r.ok).toBe(true);
    expect(fmtRange(slot(r.plan, 'S3').startMin, slot(r.plan, 'S3').endMin)).toBe('10:40–11:00');
    expect(slot(r.plan, 'S4').startMin).toBe(630);
    expect(slot(r.plan, 'S5').startMin).toBe(670);
  });
  it('T05 S3だけ25分後ろはS5と重複し、全件変更前のまま', () => {
    const before = A();
    const r = shiftSlots(before, 'S3', 'one', 25);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.slotId === 'S5' || i.slotId === 'S3')).toBe(true);
    expect(r.plan).toBe(before);
    expect(slot(before, 'S3').startMin).toBe(630);
  });
  it('T05 S3以降の全ブースを10分ずらすとS3・S4・S5だけ動く', () => {
    const r = shiftSlots(A(), 'S3', 'all-after', 10);
    expect(r.ok).toBe(true);
    expect(r.targetIds.sort()).toEqual(['S3', 'S4', 'S5']);
    expect(slot(r.plan, 'S1').startMin).toBe(600);
    expect(slot(r.plan, 'S2').startMin).toBe(615);
  });
  it('このブースの以降：S3（白ホリ）を基準にするとS3とS5', () => {
    const r = shiftSlots(A(), 'S3', 'booth-after', 5);
    expect(r.targetIds.sort()).toEqual(['S3', 'S5']);
  });
  it('中止枠は対象外', () => {
    const p = A();
    slot(p, 'S5').status = 'canceled';
    slot(p, 'S5').cancelReason = '時間切れ';
    const r = shiftSlots(p, 'S3', 'all-after', 10);
    expect(r.targetIds.sort()).toEqual(['S3', 'S4']);
    expect(slot(r.plan, 'S5').startMin).toBe(670);
  });
  it('開催時間外へ出るずらしは止める', () => {
    expect(shiftSlots(A(), 'S1', 'one', -10).ok).toBe(false);
  });
});

describe('T06 中止と名前変更', () => {
  it('S3を中止するとミナの次はS5。理由が残る', () => {
    const p = A();
    slot(p, 'S3').status = 'canceled';
    slot(p, 'S3').cancelReason = '衣装トラブル';
    expect(validatePlan(p)).toEqual([]);
    const info = computeNow(p, personalSlots(p, 'pe-mina'), at('10:18'));
    expect(info.phase.kind === 'idle' && info.phase.next.slotId).toBe('S5');
    const n = personalNotices(A(), p, 'pe-mina', 618);
    expect(n[0]).toBe('次の撮影は中止になりました（衣装トラブル）');
  });
  it('活動名を変えても personId で予定がつながる', () => {
    const p = A();
    p.people.find((x) => x.personId === 'pe-mina')!.name = 'ミナミ';
    expect(ids(p, 'pe-mina')).toEqual(['S1', 'S3', 'S5']);
  });
});

describe('変更案内', () => {
  it('次の撮影が10分遅れ、移動先が変わる', () => {
    const after = shiftSlots(A(), 'S3', 'one', 10).plan;
    slot(after, 'S3').boothId = 'bo-kurohori';
    expect(personalNotices(A(), after, 'pe-mina', 618)[0]).toBe('次の撮影が10分遅れます（10:40–11:00）。移動先は黒ホリです');
  });
  it('担当外になった・削除された場合も変更前の対象者に伝える', () => {
    const after = A();
    slot(after, 'S3').performers = slot(after, 'S3').performers.filter((p) => p.personId !== 'pe-mina');
    after.slots = after.slots.filter((s) => s.slotId !== 'S5');
    const n = personalNotices(A(), after, 'pe-mina', 618);
    expect(n).toContain('次の撮影の担当から外れました');
    expect(n).toContain('11:10の「集合撮影」は削除されました');
  });
  it('管理者向け差分は「開始 10:30 → 10:40」「白ホリ → 黒ホリ」の形', () => {
    const after = shiftSlots(A(), 'S3', 'one', 10).plan;
    slot(after, 'S3').boothId = 'bo-kurohori';
    const t = diffPlans(A(), after).map((d) => d.text);
    expect(t).toContain('「ペア撮影」 開始 10:30 → 10:40');
    expect(t).toContain('「ペア撮影」 白ホリ → 黒ホリ');
  });
});

describe('T07 併せA・Bは混ざらない', () => {
  it('同名のミナでも personId と eventId が違えば別人', () => {
    const a = A();
    const b = B();
    expect(a.people.find((p) => p.name === 'ミナ')!.personId).not.toBe(b.people.find((p) => p.name === 'ミナ')!.personId);
    expect(personalSlots(b, 'pe-mina')).toEqual([]);
    expect(validatePlan(b)).toEqual([]);
  });
});

describe('T08 名簿の登録パターン', () => {
  it('同じキャラの2人、1人2衣装、SNSなし、長い名前', () => {
    const p = A();
    p.people.push(
      { personId: 'pe-ao2', name: 'ミナ', roles: ['layer'], characters: [{ characterId: 'ch-ao2', name: 'アオ' }], sns: [] },
      {
        personId: 'pe-long',
        name: 'とてもとても長い活動名のレイヤーさんとてもとても長い活動名のレイヤーさん',
        roles: ['layer', 'staff'],
        characters: [
          { characterId: 'ch-l1', name: '長い名前のキャラクター・フルネーム表記版', costume: '制服' },
          { characterId: 'ch-l2', name: '長い名前のキャラクター・フルネーム表記版', costume: '私服' },
        ],
        sns: [],
      },
    );
    p.slots.push({ slotId: 'S6', kind: 'shoot', title: '衣装違い', startMin: 720, endMin: 740, forAll: false, performers: [{ personId: 'pe-ao2', characterId: 'ch-ao2' }, { personId: 'pe-long', characterId: 'ch-l2' }], cameraIds: ['pe-sato'], staffIds: [], boothId: 'bo-kurohori', status: 'normal' });
    expect(validatePlan(p)).toEqual([]);
    expect(ids(p, 'pe-mina')).not.toContain('S6');
    expect(ids(p, 'pe-ao2')).toContain('S6');
  });
  it('同意のないSNSは出力しない', () => {
    const p = A();
    // 画面で同意をオフにしたまま入れた想定（型を無視して混入させる）
    (p.people[1].sns as unknown[]).push({ service: 'instagram', handle: 'yuki_example', publicConsent: false });
    const out = normalizePlan(p);
    expect(out.people[1].sns).toEqual([]);
    expect(JSON.stringify(buildLiveFile(EVENT_A, p, 1))).not.toContain('yuki_example');
  });
  it('SNSのIDとURLを正規化し、固定ホストのリンクを作る', () => {
    expect(normalizeHandle('x', '@mina_example')).toBe('mina_example');
    expect(normalizeHandle('x', 'https://x.com/mina_example?s=20')).toBe('mina_example');
    expect(normalizeHandle('x', 'https://twitter.com/mina_example/status/1')).toBe('mina_example');
    expect(normalizeHandle('x', 'https://evil.example/mina')).toBeNull();
    expect(normalizeHandle('instagram', 'instagram.com/mina.example/')).toBe('mina.example');
    expect(normalizeHandle('instagram', 'https://www.instagram.com/p/abc')).toBeNull();
    expect(normalizeHandle('x', 'javascript:alert(1)')).toBeNull();
    expect(profileUrl('x', 'mina_example')).toBe('https://x.com/mina_example');
    expect(profileUrl('x', 'a b')).toBeNull();
  });
});

describe('公開ファイル', () => {
  it('新規は revision=1・baseRevision=0、更新は+1', () => {
    expect(buildLiveFile(EVENT_A, A(), 0)).toMatchObject({ revision: 1, baseRevision: 0, status: 'live' });
    expect(buildLiveFile(EVENT_A, A(), 3)).toMatchObject({ revision: 4, baseRevision: 3 });
  });
  it('終了版は名簿と予定を含めない', () => {
    const f = buildClosedFile(EVENT_A, 2);
    expect(Object.keys(f).sort()).toEqual(['baseRevision', 'eventId', 'revision', 'schemaVersion', 'status', 'updatedAt']);
    expect(parseEventFile(JSON.parse(JSON.stringify(f))).status).toBe('closed');
  });
  it('想定外のキー・ID不正・plan付きのclosedを拒否する', () => {
    const f = JSON.parse(JSON.stringify(buildLiveFile(EVENT_A, A(), 0)));
    expect(() => parseEventFile({ ...f, extra: 1 })).toThrow(/想定外/);
    expect(() => parseEventFile({ ...f, eventId: 'abc' })).toThrow();
    expect(() => parseEventFile({ ...f, status: 'closed' })).toThrow(/想定外/);
    f.plan.slots[0].secret = 'x';
    expect(() => parseEventFile(f)).toThrow(/想定外/);
  });
  it('枠は開始時刻順に整形される（安定した並び）', () => {
    const p = A();
    p.slots.reverse();
    expect(normalizePlan(p).slots.map((s) => s.slotId)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5']);
  });
});

// @vitest-environment node
// PR検査（scripts/validate-events.ts）の版番号・スキーマの規則。T13・T15
import { describe, expect, it } from 'vitest';
import { checkFile } from '../scripts/validate-events.ts';
import { buildClosedFile, buildLiveFile, stringifyEventFile } from '../src/model/serialize.ts';
import { shiftSlots } from '../src/model/shift.ts';
import { A, EVENT_A } from './helpers.ts';

const name = `${EVENT_A}.json`;
const v1 = stringifyEventFile(buildLiveFile(EVENT_A, A(), 0));
const v2 = stringifyEventFile(buildLiveFile(EVENT_A, shiftSlots(A(), 'S3', 'one', 10).plan, 1));

describe('PR検査', () => {
  it('新規：revision=1・baseRevision=0 なら通る', () => {
    expect(checkFile(name, v1, null).errors).toEqual([]);
  });
  it('新規なのに revision が1でなければ拒否', () => {
    expect(checkFile(name, v2, null).errors.join()).toMatch(/新規/);
  });
  it('更新：baseRevision==現行 かつ revision==現行+1 なら通る', () => {
    expect(checkFile(name, v2, v1).errors).toEqual([]);
  });
  it('T13 同じ版から作った2つ目の更新は、先の更新の採用後に止まる', () => {
    const other = stringifyEventFile(buildLiveFile(EVENT_A, shiftSlots(A(), 'S4', 'one', 5).plan, 1));
    // 先に v2（第2版）が main に入った。other も第1版がもと
    const errs = checkFile(name, other, v2).errors.join('\n');
    expect(errs).toMatch(/取得元の版が古い/);
    expect(errs).toMatch(/revision は 3/);
  });
  it('ファイル名とIDの不一致を拒否', () => {
    expect(checkFile('22222222-2222-4222-8222-222222222222.json', v1, null).errors.join()).toMatch(/一致しません/);
    expect(checkFile('evil.json', v1, null).errors.length).toBeGreaterThan(0);
  });
  it('T15 壊れたJSON・想定外のキー・未同意のSNS・重複を拒否', () => {
    expect(checkFile(name, '{"broken', null).errors.join()).toMatch(/JSONとして読めません/);
    const extra = JSON.parse(v1);
    extra.plan.people[0].email = 'x@example.com';
    expect(checkFile(name, JSON.stringify(extra), null).errors.join()).toMatch(/email|想定外/);
    const sns = JSON.parse(v1);
    sns.plan.people[1].sns = [{ service: 'x', handle: 'yuki', publicConsent: false }];
    expect(checkFile(name, JSON.stringify(sns), null).errors.length).toBeGreaterThan(0);
    const dup = JSON.parse(v1);
    dup.plan.slots[3].boothId = 'bo-shirohori';
    expect(checkFile(name, JSON.stringify(dup), null).errors.join()).toMatch(/同じブース/);
  });
  it('終了版：名簿と予定を含まないこと。終了後の更新は拒否', () => {
    const closed = stringifyEventFile(buildClosedFile(EVENT_A, 2));
    expect(checkFile(name, closed, v2).errors).toEqual([]);
    const withPlan = { ...JSON.parse(closed), plan: A() };
    expect(checkFile(name, JSON.stringify(withPlan), v2).errors.length).toBeGreaterThan(0);
    const reopen = stringifyEventFile(buildLiveFile(EVENT_A, A(), 3));
    expect(checkFile(name, reopen, closed).errors.join()).toMatch(/公開を終了/);
  });
  it('整形が違うだけなら注意にとどめる', () => {
    const r = checkFile(name, JSON.stringify(JSON.parse(v1)), null);
    expect(r.errors).toEqual([]);
    expect(r.warnings.length).toBe(1);
  });
});

// 「併せを作成」直後の、まだ配信されていない新規データを編集画面へ渡すための一時置き場。
// 再読込すると消えるため、編集画面で下書き保存を促す。
import type { Plan } from '../model/types.ts';

const pending = new Map<string, Plan>();
export function setPendingNew(eventId: string, plan: Plan) {
  pending.set(eventId, plan);
}
export function takePendingNew(eventId: string): Plan | null {
  const p = pending.get(eventId) ?? null;
  pending.delete(eventId);
  return p;
}

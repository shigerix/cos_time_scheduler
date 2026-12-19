// ID の発行と形式チェック。IDは名前や配列の順序に依存しない。

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 予定枠・人物などの内部ID。英数字とハイフン・アンダースコア、1〜64文字 */
const LOCAL_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function newEventId(): string {
  return crypto.randomUUID();
}

export function newLocalId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

/** eventId は crypto.randomUUID() 形式（小文字）のみ許可する。パス組み立て前に必ず通す。 */
export function isEventId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function isLocalId(value: unknown): value is string {
  return typeof value === 'string' && LOCAL_ID_RE.test(value);
}

/** 公開用JSONのURL。eventId が不正な場合は null を返し、別ファイルを指定させない。 */
export function eventJsonPath(baseUrl: string, eventId: string): string | null {
  if (!isEventId(eventId)) return null;
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${base}events/${eventId}.json`;
}

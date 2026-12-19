// スプレッドシートの4つのタブ（基本・会場・参加者・予定）を読み、予定データ（Plan）にする。
// 書式の崩れがあっても画面を壊さないよう、読めない行は飛ばして理由を issues に残す。
import { normalizeHandle } from '../model/sns.ts';
import { isValidDate } from '../model/time.ts';
import type { Booth, Character, Performer, Person, Plan, Role, Slot, SlotKind, SnsAccount, Studio } from '../model/types.ts';
import { BASIC_KEYS, COLUMNS, SUPPORTED_VERSIONS, TABS, TEMPLATE_VERSION, type TabKey } from './template.ts';

export interface SheetIssue {
  level: 'error' | 'warning';
  tab: string;
  /** シート上の行番号（見出しが1行目） */
  row?: number;
  message: string;
}

export type SheetTables = Record<TabKey, string[][]>;

export interface SheetResult {
  /** 読めなかったときは null（致命的な問題） */
  plan: Plan | null;
  closed: boolean;
  templateVersion: number;
  issues: SheetIssue[];
}

// ───── 値の読み方 ─────

/** 全角英数字・記号を半角に */
export function toHalfWidth(s: string): string {
  return s.replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ');
}

function clean(s: string | undefined): string {
  return (s ?? '').replace(/\u00a0/g, ' ').trim();
}

/** "10:30" "10:30:00" "１０：３０" "10時30分" "10時" "午後1:30" "1030" を分に。読めなければ null */
export function parseTimeCell(raw: string): number | null {
  let s = toHalfWidth(clean(raw)).replace(/\s+/g, '');
  if (!s) return null;
  let pm = false;
  let am = false;
  if (/^(午後|PM)/i.test(s)) {
    pm = true;
    s = s.replace(/^(午後|PM)/i, '');
  } else if (/^(午前|AM)/i.test(s)) {
    am = true;
    s = s.replace(/^(午前|AM)/i, '');
  }
  if (/(PM)$/i.test(s)) {
    pm = true;
    s = s.replace(/PM$/i, '');
  } else if (/(AM)$/i.test(s)) {
    am = true;
    s = s.replace(/AM$/i, '');
  }
  let h: number;
  let m: number;
  let mm: RegExpExecArray | null;
  if ((mm = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s))) {
    h = Number(mm[1]);
    m = Number(mm[2]);
  } else if ((mm = /^(\d{1,2})時(?:(\d{1,2})分?)?$/.exec(s))) {
    h = Number(mm[1]);
    m = mm[2] ? Number(mm[2]) : 0;
  } else if ((mm = /^(\d{1,2})(\d{2})$/.exec(s))) {
    h = Number(mm[1]);
    m = Number(mm[2]);
  } else return null;
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (h > 24 || m > 59 || (h === 24 && m !== 0)) return null;
  return h * 60 + m;
}

/** "2027-05-16" "2027/5/16" "2027年5月16日" "2027.5.16" を YYYY-MM-DD に */
export function parseDateCell(raw: string): string | null {
  const s = toHalfWidth(clean(raw)).replace(/\s+/g, '').replace(/[（(].*$/, '');
  const m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(s);
  if (!m) return null;
  const date = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return isValidDate(date) ? date : null;
}

const TRUTHY = new Set(['はい', 'yes', 'y', 'true', '1', '○', '◯', 'o', '〇', '✓', '✔', 'ok', '同意', '同意済み', 'あり', '全員']);
export function isTruthy(raw: string): boolean {
  return TRUTHY.has(toHalfWidth(clean(raw)).toLowerCase());
}

/** 「、」「,」「/」「改行」で区切る（かっこの中は区切らない） */
export function splitList(raw: string): string[] {
  const s = clean(raw);
  if (!s) return [];
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const c of s) {
    if (c === '(' || c === '（') depth++;
    if (c === ')' || c === '）') depth = Math.max(0, depth - 1);
    if (depth === 0 && /[、,，/／\n;；]/.test(c)) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const ROLE_WORDS: [RegExp, Role][] = [
  [/^(レイヤー|コスプレイヤー|layer|cosplayer|演者|出演)$/i, 'layer'],
  [/^(カメラマン|カメラ|撮影|camera|photographer|カメコ)$/i, 'camera'],
  [/^(スタッフ|補助|アシスタント|staff|手伝い|サポート)$/i, 'staff'],
];
const KIND_WORDS: [RegExp, SlotKind][] = [
  [/^(集合)$/, 'gather'],
  [/^(着替え|着替|更衣|メイク)$/, 'change'],
  [/^(撮影|撮影枠)$/, 'shoot'],
  [/^(休憩|昼休憩|昼食)$/, 'break'],
  [/^(移動)$/, 'move'],
  [/^(撤収|片付け|片づけ)$/, 'teardown'],
  [/^(その他|ほか)$/, 'other'],
];

/** 名前から安定したIDを作る（同じ名前なら毎回同じID） */
export function stableId(prefix: string, text: string): string {
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${prefix}-${h.toString(36)}`;
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

// ───── 表の読み方 ─────

interface Table {
  tab: string;
  header: string[];
  rows: { row: number; get: (col: string) => string; empty: boolean }[];
}

function toTable(key: TabKey, data: string[][], issues: SheetIssue[]): Table | null {
  const tab = TABS[key];
  const header = (data[0] ?? []).map((h) => toHalfWidth(clean(h)).replace(/\s/g, '').replace(/[（(].*$/, ''));
  const missing = COLUMNS[key].required.filter((c) => !header.includes(c));
  if (missing.length) {
    issues.push({
      level: 'error',
      tab,
      row: 1,
      message: `「${tab}」タブが見つからないか、1行目の見出しが変わっています（${missing.join('・')}がありません）。テンプレの見出しのままにしてください`,
    });
    return null;
  }
  const index = new Map(header.map((h, i) => [h, i]));
  const rows = data.slice(1).map((cells, i) => {
    const get = (col: string) => {
      const k = index.get(col);
      return k === undefined ? '' : clean(cells[k]);
    };
    // テンプレではIDだけ先に入れてある行があるので、ID以外が空の行は空行として扱う
    const idCol = index.get('ID');
    return { row: i + 2, get, empty: cells.every((c, k) => k === idCol || clean(c) === '') };
  });
  return { tab, header, rows: rows.filter((r) => !r.empty) };
}

export function parseSheetTables(tables: SheetTables): SheetResult {
  const issues: SheetIssue[] = [];
  const err = (tab: string, row: number | undefined, message: string) => issues.push({ level: 'error', tab, row, message });
  const warn = (tab: string, row: number | undefined, message: string) => issues.push({ level: 'warning', tab, row, message });

  const basic = toTable('basic', tables.basic, issues);
  const venue = toTable('venue', tables.venue, issues);
  const peopleT = toTable('people', tables.people, issues);
  const slotsT = toTable('slots', tables.slots, issues);

  // 基本
  const kv = new Map<string, { value: string; row: number }>();
  basic?.rows.forEach((r) => {
    const k = toHalfWidth(r.get('項目')).replace(/\s/g, '');
    if (k) kv.set(k, { value: r.get('内容'), row: r.row });
  });
  const B = TABS.basic;
  let templateVersion = TEMPLATE_VERSION;
  const vRaw = kv.get(BASIC_KEYS.version);
  if (!vRaw || !vRaw.value) {
    if (basic) warn(B, undefined, `「${BASIC_KEYS.version}」がありません。版${TEMPLATE_VERSION}として読みます`);
  } else {
    const v = Number(toHalfWidth(vRaw.value));
    if (!Number.isInteger(v)) err(B, vRaw.row, `「${BASIC_KEYS.version}」が数字ではありません`);
    else if (!SUPPORTED_VERSIONS.includes(v)) {
      err(B, vRaw.row, v > TEMPLATE_VERSION ? `このシートは新しいテンプレ（版${v}）です。アプリの更新が必要です` : `テンプレの版${v}には対応していません`);
    } else templateVersion = v;
  }
  const statusRaw = kv.get(BASIC_KEYS.status)?.value ?? '';
  const closed = /^(終了|公開終了|停止|closed)$/i.test(statusRaw.trim());

  const name = kv.get(BASIC_KEYS.name)?.value ?? '';
  const date = parseDateCell(kv.get(BASIC_KEYS.date)?.value ?? '');
  const startMin = parseTimeCell(kv.get(BASIC_KEYS.start)?.value ?? '');
  const endMin = parseTimeCell(kv.get(BASIC_KEYS.end)?.value ?? '');
  if (basic) {
    if (!name) err(B, kv.get(BASIC_KEYS.name)?.row, `「${BASIC_KEYS.name}」を入れてください`);
    if (!date) err(B, kv.get(BASIC_KEYS.date)?.row, `「${BASIC_KEYS.date}」が読めません（例：2027/5/16）`);
    if (startMin === null) err(B, kv.get(BASIC_KEYS.start)?.row, `「${BASIC_KEYS.start}」が読めません（例：10:00）`);
    if (endMin === null) err(B, kv.get(BASIC_KEYS.end)?.row, `「${BASIC_KEYS.end}」が読めません（例：17:00）`);
    if (startMin !== null && endMin !== null && endMin <= startMin) err(B, kv.get(BASIC_KEYS.end)?.row, '終了は開始より後にしてください（日付をまたぐ併せは作れません）');
  }
  const fatal = issues.some((i) => i.level === 'error');
  if (closed && !fatal) return { plan: null, closed: true, templateVersion, issues };
  if (fatal || !basic || !venue || !peopleT || !slotsT || !date || startMin === null || endMin === null) {
    return { plan: null, closed: false, templateVersion, issues };
  }

  // 会場
  const V = venue.tab;
  const studios: Studio[] = [];
  const booths: Booth[] = [];
  for (const r of venue.rows) {
    const sName = r.get('スタジオ');
    const bName = r.get('ブース');
    if (!sName) {
      err(V, r.row, 'スタジオ名がありません');
      continue;
    }
    let st = studios.find((s) => s.name === sName);
    if (!st) {
      st = { studioId: stableId('st', sName), name: sName };
      studios.push(st);
    }
    const floor = r.get('フロア');
    const guide = r.get('集合案内');
    if (floor && !st.floor) st.floor = floor;
    if (guide && !st.guide) st.guide = guide;
    if (!bName) continue;
    if (booths.some((b) => b.studioId === st!.studioId && b.name === bName)) {
      warn(V, r.row, `「${sName}」の「${bName}」が2回書かれています`);
      continue;
    }
    booths.push({ boothId: stableId('bo', `${sName}\u0000${bName}`), studioId: st.studioId, name: bName });
  }

  // 参加者（同じIDの行はキャラの追加として扱う）
  const P = peopleT.tab;
  const people: Person[] = [];
  const byId = new Map<string, Person>();
  for (const r of peopleT.rows) {
    const rawId = toHalfWidth(r.get('ID'));
    const pName = r.get('活動名');
    let pid: string;
    if (rawId) {
      if (!ID_RE.test(rawId)) {
        err(P, r.row, `IDは英数字とハイフンだけにしてください（${rawId}）`);
        continue;
      }
      pid = rawId;
    } else {
      if (!pName) {
        err(P, r.row, '活動名がありません');
        continue;
      }
      pid = stableId('pe', pName);
    }
    let person = byId.get(pid);
    if (!person) {
      if (!pName) {
        err(P, r.row, '活動名がありません');
        continue;
      }
      person = { personId: pid, name: pName, roles: [], characters: [], sns: [] };
      byId.set(pid, person);
      people.push(person);
    } else if (pName && pName !== person.name) {
      err(P, r.row, `ID ${pid} は「${person.name}」と「${pName}」の2人に使われています`);
      continue;
    }
    for (const w of splitList(toHalfWidth(r.get('役割')).replace(/[・\s]+/g, '、'))) {
      const role = ROLE_WORDS.find(([re]) => re.test(w))?.[1];
      if (!role) warn(P, r.row, `役割「${w}」が分かりません（レイヤー・カメラマン・スタッフ）`);
      else if (!person.roles.includes(role)) person.roles.push(role);
    }
    const cName = r.get('キャラ');
    if (cName) {
      const costume = r.get('衣装');
      const ch: Character = { characterId: `${pid}-c${person.characters.length + 1}`, name: cName, ...(costume ? { costume } : {}) };
      person.characters.push(ch);
    }
    const consent = isTruthy(r.get('SNS公開の同意'));
    for (const [col, svc] of [['X', 'x'], ['Instagram', 'instagram']] as const) {
      const v = r.get(col);
      if (!v) continue;
      if (!consent) {
        warn(P, r.row, `「${person.name}」の${col}は「SNS公開の同意」がないため表示しません`);
        continue;
      }
      const h = normalizeHandle(svc, v);
      if (!h) warn(P, r.row, `「${person.name}」の${col}のIDかURLが読めません`);
      else if (!person.sns.some((s) => s.service === svc)) person.sns.push({ service: svc, handle: h, publicConsent: true } satisfies SnsAccount);
    }
  }
  for (const p of people) {
    if (p.roles.length === 0) {
      warn(P, undefined, `「${p.name}」の役割がないため、レイヤーとして扱います`);
      p.roles.push('layer');
    }
    p.roles = (['layer', 'camera', 'staff'] as Role[]).filter((r) => p.roles.includes(r));
    if (p.roles.includes('layer') && p.characters.length === 0) warn(P, undefined, `レイヤー「${p.name}」のキャラがありません`);
  }
  const nameCount = new Map<string, number>();
  people.forEach((p) => nameCount.set(p.name, (nameCount.get(p.name) ?? 0) + 1));
  for (const [n, c] of nameCount) if (c > 1) warn(P, undefined, `活動名「${n}」が${c}人います。予定ではIDで書いてください`);

  const findPerson = (token: string): Person | string => {
    const t = toHalfWidth(token).trim();
    const id = byId.get(t);
    if (id) return id;
    const same = people.filter((p) => p.name === token.trim() || toHalfWidth(p.name) === t);
    if (same.length === 1) return same[0];
    if (same.length > 1) return `「${token}」が${same.length}人いるため、IDで書いてください`;
    return `「${token}」が参加者タブにいません`;
  };

  // 予定
  const S = slotsT.tab;
  const slots: Slot[] = [];
  const slotIds = new Set<string>();
  for (const r of slotsT.rows) {
    const rawId = toHalfWidth(r.get('ID'));
    let slotId = rawId;
    if (rawId && !ID_RE.test(rawId)) {
      err(S, r.row, `IDは英数字とハイフンだけにしてください（${rawId}）`);
      continue;
    }
    if (!slotId) {
      slotId = `row${r.row}`;
      warn(S, r.row, 'IDが空です。行を増やしたり並べ替えたりすると変更の案内がずれるので、IDを入れてください');
    }
    if (slotIds.has(slotId)) {
      err(S, r.row, `ID ${slotId} が重複しています`);
      continue;
    }
    const start = parseTimeCell(r.get('開始'));
    const end = parseTimeCell(r.get('終了'));
    if (start === null || end === null) {
      err(S, r.row, `${start === null ? '開始' : '終了'}時刻が読めません（例：10:30）`);
      continue;
    }
    const kindWord = toHalfWidth(r.get('種別')).replace(/\s/g, '');
    let kind = KIND_WORDS.find(([re]) => re.test(kindWord))?.[1];
    if (!kind) {
      warn(S, r.row, `種別「${kindWord || '空欄'}」が分からないため「その他」として扱います`);
      kind = 'other';
    }
    const title = r.get('タイトル');
    const sName = r.get('スタジオ');
    const bName = r.get('ブース');
    let boothId: string | undefined;
    let bad = false;
    if (bName) {
      const cands = booths.filter((b) => b.name === bName && (!sName || studios.find((s) => s.studioId === b.studioId)?.name === sName));
      if (cands.length === 1) boothId = cands[0].boothId;
      else if (cands.length > 1) {
        err(S, r.row, `ブース「${bName}」が複数のスタジオにあります。スタジオ名も入れてください`);
        bad = true;
      } else {
        err(S, r.row, `ブース「${sName ? `${sName}の` : ''}${bName}」が会場タブにありません`);
        bad = true;
      }
    }
    const forAll = isTruthy(r.get('全員'));
    const performers: Performer[] = [];
    for (const tok of splitList(r.get('出演'))) {
      const m = /^(.+?)\s*[（(](.+)[）)]\s*$/.exec(tok);
      const who = m ? m[1].trim() : tok;
      const inner = m ? m[2].trim() : '';
      const p = findPerson(who);
      if (typeof p === 'string') {
        err(S, r.row, p);
        bad = true;
        continue;
      }
      let ch: Character | undefined;
      if (!inner) {
        if (p.characters.length === 1) ch = p.characters[0];
        else if (p.characters.length === 0) {
          err(S, r.row, `「${p.name}」にキャラが登録されていません`);
          bad = true;
          continue;
        } else {
          err(S, r.row, `「${p.name}」はキャラが${p.characters.length}つあるので「${p.name}(キャラ名)」と書いてください`);
          bad = true;
          continue;
        }
      } else {
        const [cn, cos] = inner.split(/[・/／]/).map((x) => x.trim());
        const list = p.characters.filter((c) => c.name === cn && (!cos || c.costume === cos));
        if (list.length === 1) ch = list[0];
        else if (list.length > 1) {
          err(S, r.row, `「${p.name}」の「${cn}」が複数あります。「${p.name}(${cn}・衣装名)」と書いてください`);
          bad = true;
          continue;
        } else {
          err(S, r.row, `「${p.name}」のキャラ「${inner}」が参加者タブにありません`);
          bad = true;
          continue;
        }
      }
      performers.push({ personId: p.personId, characterId: ch.characterId });
    }
    const pick = (col: string) => {
      const ids: string[] = [];
      for (const tok of splitList(r.get(col))) {
        const p = findPerson(tok);
        if (typeof p === 'string') {
          err(S, r.row, `${col}：${p}`);
          bad = true;
        } else if (!ids.includes(p.personId)) ids.push(p.personId);
      }
      return ids;
    };
    const cameraIds = pick('カメラマン');
    const staffIds = pick('スタッフ');
    if (bad) continue;
    const cancelReason = r.get('中止理由');
    const place = r.get('場所メモ');
    const note = r.get('連絡');
    slotIds.add(slotId);
    slots.push({
      slotId,
      kind,
      title: title || '',
      startMin: start,
      endMin: end,
      forAll,
      performers: forAll ? [] : performers,
      cameraIds,
      staffIds,
      ...(boothId ? { boothId } : {}),
      ...(place ? { placeText: place } : {}),
      status: cancelReason ? 'canceled' : 'normal',
      ...(cancelReason ? { cancelReason } : {}),
      ...(note ? { note } : {}),
    });
  }

  const plan: Plan = {
    name,
    date,
    startMin,
    endMin,
    ...(kv.get(BASIC_KEYS.notice)?.value ? { notice: kv.get(BASIC_KEYS.notice)!.value } : {}),
    studios,
    booths,
    people,
    slots,
  };
  return { plan, closed: false, templateVersion, issues };
}

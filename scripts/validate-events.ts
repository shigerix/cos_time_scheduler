// 公開用JSONの検査。プルリクエストとmainへの反映時にGitHub Actionsで実行する。
//
//   node --experimental-strip-types scripts/validate-events.ts [--dir public/events] [--base-ref origin/main]
//
// --base-ref を付けると、ベースブランチの同じファイルと比べて版番号の規則を確かめる。
//   新規：ベースに同じIDがないこと、revision=1・baseRevision=0
//   更新：baseRevision == 現行revision かつ revision == 現行revision + 1
//   削除：拒否（公開終了は closed 版で行う）
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { parseEventFile } from '../src/model/parse.ts';
import { validatePlan } from '../src/model/validate.ts';
import { stringifyEventFile } from '../src/model/serialize.ts';
import { isEventId } from '../src/model/ids.ts';
import type { EventFile } from '../src/model/types.ts';

export interface FileResult {
  file: string;
  errors: string[];
  warnings: string[];
}

const schema = JSON.parse(readFileSync(new URL('../schema/event.schema.json', import.meta.url), 'utf8'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const AjvCtor = ((Ajv2020 as any).default ?? Ajv2020) as typeof Ajv2020;
const ajv = new AjvCtor({ allErrors: true, strict: true, strictRequired: false, validateFormats: false });
const validateSchema = ajv.compile(schema);

/** 1ファイル分の検査（ベースとの比較を含む） */
/** baseText: ベースの内容。null はベースに存在しない（新規）、undefined は比較しない */
export function checkFile(name: string, text: string, baseText: string | null | undefined): FileResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const res = { file: name, errors, warnings };
  if (!/^[0-9a-f-]+\.json$/.test(name)) {
    errors.push('ファイル名は <eventId>.json にしてください');
    return res;
  }
  const idFromName = name.replace(/\.json$/, '');
  if (!isEventId(idFromName)) errors.push('ファイル名のIDが crypto.randomUUID() の形式ではありません');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    errors.push(`JSONとして読めません：${(e as Error).message}`);
    return res;
  }
  if (!validateSchema(json)) {
    for (const e of validateSchema.errors ?? []) errors.push(`スキーマ違反 ${e.instancePath || '$'}: ${e.message}${e.params && 'additionalProperty' in e.params ? `（${(e.params as { additionalProperty: string }).additionalProperty}）` : ''}`);
  }
  let file: EventFile;
  try {
    file = parseEventFile(json);
  } catch (e) {
    errors.push((e as Error).message);
    return res;
  }
  if (file.eventId !== idFromName) errors.push(`ファイル名とeventIdが一致しません（${file.eventId}）`);
  if (file.status === 'live') for (const i of validatePlan(file.plan)) errors.push(i.message);
  if (stringifyEventFile(file) !== text.replace(/\r\n/g, '\n')) warnings.push('アプリが出力する整形と異なります（差分が読みにくくなります）');

  if (baseText === null) {
    if (file.revision !== 1 || file.baseRevision !== 0) errors.push(`新規の併せは revision=1・baseRevision=0 にしてください（今は ${file.revision}・${file.baseRevision}）`);
  } else if (typeof baseText === 'string') {
    let base: EventFile | null = null;
    try {
      base = JSON.parse(baseText) as EventFile;
    } catch {
      warnings.push('ベースブランチのファイルが読めないため、版の比較を省きました');
    }
    if (base) {
      const changed = baseText !== text;
      if (changed) {
        if (file.baseRevision !== base.revision)
          errors.push(`取得元の版が古いか違います：baseRevision=${file.baseRevision}、現行revision=${base.revision}。最新版を読み込んで作り直してください`);
        if (file.revision !== base.revision + 1) errors.push(`revision は ${base.revision + 1} にしてください（今は ${file.revision}）`);
        if (base.status === 'closed') errors.push('公開を終了した併せは更新できません。新しい併せとして作成してください');
      }
    }
  }
  return res;
}

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
}

function listBase(ref: string, dir: string): Map<string, string> {
  const out = new Map<string, string>();
  let names: string[] = [];
  try {
    names = git(['ls-tree', '--name-only', `${ref}:${dir}`]).split('\n').filter(Boolean);
  } catch {
    return out; // ベースにフォルダがない
  }
  for (const n of names) if (n.endsWith('.json')) out.set(n, git(['show', `${ref}:${dir}/${n}`]));
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const opt = (k: string) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const dir = opt('--dir') ?? 'public/events';
  const baseRef = opt('--base-ref');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  const others = existsSync(dir) ? readdirSync(dir).filter((f) => !f.endsWith('.json') && f !== '.gitkeep' && f !== 'README.md') : [];
  const base = baseRef ? listBase(baseRef, dir) : null;
  let failed = false;
  for (const o of others) {
    console.error(`✗ ${dir}/${o}: このフォルダには <eventId>.json 以外を置かないでください`);
    failed = true;
  }
  for (const f of files) {
    const text = readFileSync(join(dir, f), 'utf8');
    const baseText = base ? (base.get(f) ?? null) : undefined;
    const r = checkFile(basename(f), text, baseText);
    if (r.errors.length) {
      failed = true;
      console.error(`✗ ${dir}/${f}`);
      for (const e of r.errors) console.error(`    - ${e}`);
    } else {
      console.log(`✓ ${dir}/${f}`);
    }
    for (const w of r.warnings) console.log(`    注意：${w}`);
  }
  if (base) {
    for (const n of base.keys()) {
      if (!files.includes(n)) {
        failed = true;
        console.error(`✗ ${dir}/${n}: 公開済みファイルの削除はできません。公開終了は closed 版を配信してください`);
      }
    }
  }
  console.log(`${files.length}件を検査しました${base ? `（${baseRef} と比較）` : ''}`);
  if (failed) process.exit(1);
}

if (process.argv[1]?.endsWith('validate-events.ts')) main();

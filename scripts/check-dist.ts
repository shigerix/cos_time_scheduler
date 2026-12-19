// 配信物（dist/）の検査。ビルドのあと、Pagesへ載せる前に実行する。
//  - 書き込み用トークンや秘密鍵らしき文字列がないこと
//  - テンプレ（Excel形式）が含まれていること
//  - 予定データ（JSON）を配信物に入れていないこと（予定は各管理者のスプレッドシートに置く）
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.argv[2] ?? 'dist';
let failed = false;
const fail = (m: string) => {
  console.error(`✗ ${m}`);
  failed = true;
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

if (!existsSync(dist)) {
  fail(`${dist} がありません。先に npm run build を実行してください`);
  process.exit(1);
}
if (!existsSync(join(dist, 'template', 'awase-template.xlsx'))) fail('template/awase-template.xlsx がありません');
if (existsSync(join(dist, 'events'))) fail('events/ が配信物に含まれています。予定データはスプレッドシートに置いてください');

const SECRET = [
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAuthorization\s*:\s*(Bearer|token)\b/i,
  /AKIA[0-9A-Z]{16}/,
  /AIza[0-9A-Za-z_-]{35}/,
];
const files = walk(dist);
for (const file of files) {
  if (!/\.(js|html|json|css|txt|map)$/.test(file)) continue;
  const text = readFileSync(file, 'utf8');
  for (const re of SECRET) if (re.test(text)) fail(`${file} に秘密情報らしき文字列があります（${re}）`);
}
if (failed) process.exit(1);
console.log(`✓ 配信物を検査しました（${files.length}ファイル）`);

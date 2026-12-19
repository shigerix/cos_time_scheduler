// 配信物（dist/）の検査。ビルドのあと、Pagesへ載せる前に実行する。T14・T15
//  - 配信される events/*.json が public/events と完全に一致すること（検証用の架空データが混ざらない）
//  - 同意のないSNSが含まれないこと
//  - 書き込み用トークンや秘密鍵らしき文字列がないこと
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.argv[2] ?? 'dist';
const src = 'public/events';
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
const srcFiles = existsSync(src) ? readdirSync(src).filter((f) => f.endsWith('.json')).sort() : [];
const distEvents = existsSync(join(dist, 'events')) ? readdirSync(join(dist, 'events')).filter((f) => f.endsWith('.json')).sort() : [];
if (JSON.stringify(srcFiles) !== JSON.stringify(distEvents)) fail(`配信される events が public/events と一致しません（${distEvents.join(', ')}）`);
for (const f of distEvents) {
  const a = readFileSync(join(dist, 'events', f), 'utf8');
  const b = existsSync(join(src, f)) ? readFileSync(join(src, f), 'utf8') : '';
  if (a !== b) fail(`events/${f} が public/events と内容が違います`);
  if (/"publicConsent"\s*:\s*false/.test(a)) fail(`events/${f} に一般公開の同意がないSNSがあります`);
}

const SECRET = [
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAuthorization\s*:\s*(Bearer|token)\b/i,
  /AKIA[0-9A-Z]{16}/,
];
for (const file of walk(dist)) {
  if (!/\.(js|html|json|css|txt|map)$/.test(file)) continue;
  const text = readFileSync(file, 'utf8');
  for (const re of SECRET) if (re.test(text)) fail(`${file} に秘密情報らしき文字列があります（${re}）`);
}
if (failed) process.exit(1);
console.log(`✓ 配信物を検査しました（events ${distEvents.length}件）`);

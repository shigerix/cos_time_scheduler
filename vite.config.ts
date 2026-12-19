import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// プロジェクト型Pagesでは base を /<repo>/ にする。ルート配信（<user>.github.io）なら '/'。
// GitHub Actions では GITHUB_REPOSITORY（owner/repo）から自動で決める。BASE_PATH で上書きできる。
function resolveBase(): string {
  if (process.env.BASE_PATH) return process.env.BASE_PATH;
  const repo = process.env.GITHUB_REPOSITORY?.split('/')[1];
  if (!repo) return '/';
  return repo.endsWith('.github.io') ? '/' : `/${repo}/`;
}

export default defineConfig({
  base: resolveBase(),
  // GitHub Pagesと同じく、存在しないファイルは index.html ではなく404を返す
  appType: 'mpa',
  plugins: [react()],
  build: { sourcemap: false },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});

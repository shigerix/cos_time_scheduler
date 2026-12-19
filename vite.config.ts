import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));

// プロジェクト型Pagesでは base を /<repo>/ にする。ルート配信（<user>.github.io）なら '/'。
// GitHub Actions では GITHUB_REPOSITORY（owner/repo）から自動で決める。BASE_PATH で上書きできる。
function resolveBase(): string {
  if (process.env.BASE_PATH) return process.env.BASE_PATH;
  const repo = process.env.GITHUB_REPOSITORY?.split('/')[1];
  if (!repo) return '/';
  return repo.endsWith('.github.io') ? '/' : `/${repo}/`;
}

/** 検証用の架空データを dist/events/ に入れる（--mode fixtures のときだけ。本番では使わない） */
function fixtures(): Plugin {
  return {
    name: 'awase-fixtures',
    apply: 'build',
    closeBundle() {
      const src = resolve(root, 'fixtures/events');
      const dest = resolve(root, 'dist/events');
      if (!existsSync(src)) return;
      mkdirSync(dest, { recursive: true });
      cpSync(src, dest, { recursive: true });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: resolveBase(),
  // GitHub Pagesと同じく、存在しないファイルは index.html ではなく404を返す
  appType: 'mpa',
  plugins: [react(), ...(mode === 'fixtures' ? [fixtures()] : [])],
  define: {
    'import.meta.env.VITE_GITHUB_REPO': JSON.stringify(process.env.VITE_GITHUB_REPO ?? process.env.GITHUB_REPOSITORY ?? ''),
  },
  build: { sourcemap: false },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
}));

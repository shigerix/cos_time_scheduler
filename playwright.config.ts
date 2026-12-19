import { defineConfig, devices } from '@playwright/test';

// プロジェクト型Pagesと同じベースパスでビルド・配信して確かめる。シートの応答は各テストで模擬する。
const BASE = '/cos_time_scheduler/';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://127.0.0.1:4173${BASE}`, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' },
  webServer: {
    command: `npx vite build && npx vite preview --port 4173 --strictPort --host 127.0.0.1`,
    env: { BASE_PATH: BASE },
    url: `http://127.0.0.1:4173${BASE}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    { name: 'iPhone Safari相当', use: { ...devices['iPhone 13'] } },
    { name: 'Android Chrome相当', use: { ...devices['Pixel 7'] } },
  ],
});

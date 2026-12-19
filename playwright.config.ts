import { defineConfig, devices } from '@playwright/test';

// 架空データ入りでビルドし、プロジェクト型Pagesと同じベースパスで配信して確かめる。
const BASE = '/cos_time_scheduler/';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://127.0.0.1:4173${BASE}`, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' },
  webServer: {
    command: `npx vite build --mode fixtures && npx vite preview --port 4173 --strictPort --host 127.0.0.1`,
    env: { BASE_PATH: BASE, VITE_GITHUB_REPO: 'shigerix/cos_time_scheduler' },
    url: `http://127.0.0.1:4173${BASE}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    { name: 'iPhone Safari相当', use: { ...devices['iPhone 13'] } },
    { name: 'Android Chrome相当', use: { ...devices['Pixel 7'] } },
  ],
});

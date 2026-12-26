import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env['PW_PORT'] ?? 8899);

/** Needs `npm run build` first. Set PW_CHANNEL=chrome or msedge to use an installed browser. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 3,
  timeout: 60_000,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: process.env['PW_CHANNEL'],
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: process.env['PW_CHANNEL'] } },
    { name: 'phone', use: { ...devices['Pixel 7'], channel: process.env['PW_CHANNEL'] } },
  ],
  webServer: {
    command: 'node dist/server/server/index.js',
    url: `http://127.0.0.1:${port}/healthz`,
    env: {
      AI_PROVIDER: 'mock',
      // Set even when empty, so a class code in a developer's .env is not picked up.
      ACCESS_CODE: '',
      PORT: String(port),
      TRAINER_NAME: 'Priya Example',
      TRAINER_CONTACT: 'Training room 4',
    },
  },
});

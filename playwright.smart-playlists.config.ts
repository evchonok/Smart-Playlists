import { defineConfig, devices } from '@playwright/test';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

loadEnvFile(
  fileURLToPath(new URL('./.env.smart-playlists-e2e', import.meta.url)),
);

const baseURL = 'http://127.0.0.1:3011';

export default defineConfig({
  forbidOnly: Boolean(process.env.CI),
  testDir: './test/e2e',
  testMatch: '**/*.e2e.ts',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    channel: process.platform === 'win32' ? 'msedge' : undefined,
  },
  webServer: {
    command: 'node .output/server/index.mjs',
    env: { HOST: '127.0.0.1', PORT: '3011' },
    url: baseURL,
  },
  workers: 1,
});

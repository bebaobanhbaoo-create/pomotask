import { defineConfig } from '@playwright/test';

// UI tests in the Microsoft Edge already installed on Windows (no browser download).
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false,
  use: { channel: 'msedge', baseURL: 'http://localhost:5173', locale: 'vi-VN', viewport: { width: 1216, height: 759 } },
  webServer: { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: true, timeout: 60_000 },
});

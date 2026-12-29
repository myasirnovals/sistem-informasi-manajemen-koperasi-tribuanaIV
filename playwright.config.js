import { defineConfig, devices } from '@playwright/test';

const remoteBaseUrl = process.env.PLAYWRIGHT_BASE_URL;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 45000,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    baseURL: remoteBaseUrl || 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: remoteBaseUrl
    ? undefined
    : [
        {
          command: 'node src/index.js',
          cwd: './backend',
          url: 'http://127.0.0.1:3000',
          reuseExistingServer: true,
          timeout: 30000,
        },
        {
          command: 'npm run dev',
          cwd: './frontend',
          url: 'http://localhost:5173',
          reuseExistingServer: true,
          timeout: 30000,
        },
      ],
});

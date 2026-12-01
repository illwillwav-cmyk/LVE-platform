import { defineConfig, devices } from '@playwright/test'

// The office login comes from .env.local, the same file the app and scripts/create-office-user.mjs read.
try {
  process.loadEnvFile('.env.local')
} catch {}

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  workers: 1,
  timeout: 90_000,
  // Wide enough that AG Grid draws every column (it skips off-screen ones).
  use: { baseURL: 'http://localhost:3000' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 2400, height: 1000 } } }],
  webServer: {
    command: 'npm run build && npm run start',
    url: 'http://localhost:3000/login',
    env: { JOBBER_FAKE: '1' },
    reuseExistingServer: false,
    timeout: 300_000,
  },
})

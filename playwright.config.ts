import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// The office login comes from .env.local, the same file the app and scripts/create-office-user.mjs read.
try {
  process.loadEnvFile('.env.local')
} catch {}
// Proposal emails go to this folder, never to Resend. Email counts as set up only while the folder exists, so every
// spec but office-flow-email sees it off (that spec makes and removes the folder).
process.env.LVE_EMAIL_FAKE_INBOX = join(tmpdir(), 'lve-e2e-inbox')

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
    // A throwaway vault key made for this run only (never printed, never saved): the test server encrypts with it.
    env: { JOBBER_FAKE: '1', LVE_VAULT_KEY: randomBytes(32).toString('base64'), LVE_VAULT_KEY_ID: 'e2e', LVE_VAULT_MAC_KEY: randomBytes(32).toString('base64'), LVE_EMAIL_FAKE_INBOX: process.env.LVE_EMAIL_FAKE_INBOX },
    reuseExistingServer: false,
    timeout: 300_000,
  },
})

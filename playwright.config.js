import { defineConfig } from '@playwright/test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const baseURL = 'http://127.0.0.1:4287'
export default defineConfig({
  testDir: './e2e',
  use: { baseURL, reducedMotion: 'reduce' },
  projects: ['chromium', 'firefox', 'webkit'].map((browserName) => ({ name: browserName, use: { browserName } })),
  webServer: {
    command: 'node server.js',
    env: {
      PORT: '4287', HOST: '127.0.0.1', COINGECKO_PRO_API_KEY: '', TIDECHECK_DAILY_CALLS: '0',
      TIDECHECK_CACHE_DIR: join(tmpdir(), 'tidecheck-browser-test'),
    },
    url: baseURL + '/healthz',
    timeout: 15000,
  },
})

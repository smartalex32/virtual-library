import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:43179'

export default defineConfig({
  testDir: 'e2e',
  // Concurrent WebGL rooms compete for software rendering on hosted runners.
  workers: process.env.CI ? 1 : undefined,
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 43179 --strictPort',
    url: baseURL,
  },
})

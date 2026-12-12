import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defineConfig } from '@playwright/test'

function findCachedChromium(): string | undefined {
  const fromEnv = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv

  const cacheDir = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
  if (!fs.existsSync(cacheDir)) return undefined
  const dirs = fs.readdirSync(cacheDir).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse()
  for (const d of dirs) {
    for (const rel of [
      path.join('chrome-headless-shell-mac-arm64', 'chrome-headless-shell'),
      path.join('chrome-headless-shell-mac-x64', 'chrome-headless-shell'),
    ]) {
      const candidate = path.join(cacheDir, d, rel)
      if (fs.existsSync(candidate)) return candidate
    }
  }
  return undefined
}

const rawBase = process.env.BASE_URL ?? 'http://127.0.0.1:4173/'
const baseURL = rawBase.endsWith('/') ? rawBase : `${rawBase}/`
const executablePath = findCachedChromium()

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL,
    headless: true,
    viewport: { width: 1280, height: 720 },
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  ...(process.env.BASE_URL
    ? {}
    : {
        webServer: {
          command: 'pnpm build && pnpm preview --host 127.0.0.1 --port 4173 --strictPort',
          url: 'http://127.0.0.1:4173',
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
        },
      }),
})

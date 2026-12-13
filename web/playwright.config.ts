import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium, defineConfig } from '@playwright/test'

function findFallbackChromium(): string | undefined {
  const fromEnv = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv

  // Use Playwright's own pinned browser when installed (e.g. GitHub Actions CI).
  const pinned = chromium.executablePath()
  if (pinned && fs.existsSync(pinned)) return undefined

  const cacheDir = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
  if (!fs.existsSync(cacheDir)) return undefined
  const dirs = fs
    .readdirSync(cacheDir)
    .filter((d) => d.startsWith('chromium_headless_shell-'))
    .sort((a, b) => Number(b.split('-').pop() ?? 0) - Number(a.split('-').pop() ?? 0))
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

const defaultPath = process.env.GITHUB_ACTIONS ? '/pipe-er/' : '/'
const rawBase = process.env.BASE_URL ?? `http://127.0.0.1:4173${defaultPath}`
const baseURL = rawBase.endsWith('/') ? rawBase : `${rawBase}/`
const executablePath = findFallbackChromium()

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
          command: process.env.CI
            ? 'pnpm preview --host 127.0.0.1 --port 4173 --strictPort'
            : 'pnpm build && pnpm preview --host 127.0.0.1 --port 4173 --strictPort',
          url: `http://127.0.0.1:4173${defaultPath}`,
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
        },
      }),
})

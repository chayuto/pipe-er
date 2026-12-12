import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Minimal typing so we don't need @types/node.
declare const process: { env: Record<string, string | undefined> }

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/pipe-er/' : '/',
  plugins: [react()],
})

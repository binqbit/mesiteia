import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const proxy = { '/api': 'http://127.0.0.1:3180' }

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
  // Keep small fonts on the same origin under the app's content security policy.
  build: { outDir: 'dist', target: 'es2022', assetsInlineLimit: 0 },
})

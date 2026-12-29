import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Discover worker-only imports up front so the first export cannot trigger a dev reload.
  optimizeDeps: {
    include: ['unified', 'remark-parse', 'remark-gfm', 'remark-stringify',
      'pdfmake/build/pdfmake.js', 'pdfmake/build/vfs_fonts.js'],
  },
  // Keep shared icon glyphs together instead of requesting tiny files per route.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/, minShareCount: 2 }] },
      },
    },
  },
  worker: { format: 'es' },
  // The browser entry uses document.createElement, unavailable inside workers.
  resolve: {
    alias: {
      'decode-named-character-reference': fileURLToPath(import.meta.resolve('decode-named-character-reference')),
    },
  },
})

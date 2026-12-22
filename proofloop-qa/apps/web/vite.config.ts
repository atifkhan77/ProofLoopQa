import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
const e2eSlot = process.env.E2E_SLOT

export default defineConfig({
  // Parallel test stacks must not share the dependency cache.
  cacheDir: e2eSlot ? `node_modules/.vite-e2e-${e2eSlot}` : undefined,
  plugins: [react(), tailwindcss()],
  // Read .env from the monorepo root (only VITE_* vars are exposed to the client).
  envDir: path.resolve(__dirname, '../..'),
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    ...(e2eSlot ? { hmr: false as const, watch: null } : {}),
    proxy: {
      // Regex, not the '/api' prefix: a plain prefix also matched client routes such as
      // /api-collections/:id, so a direct visit or refresh returned Express "Cannot GET".
      '^/api(/|$)': `http://localhost:${process.env.E2E_API_PORT || 4000}`,
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            // Named, or Rollup puts React into vendor-charts and every page then loads the chart library.
            if (/node_modules[\\/](react|react-dom|react-is|scheduler|clsx|use-sync-external-store)[\\/]/.test(id)) {
              return 'vendor-react';
            }
            if (id.includes('recharts') || id.includes('d3-')) {
              return 'vendor-charts';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
          }
        },
      },
    },
  },
})

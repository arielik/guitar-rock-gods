import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const backend = 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@shared': here('../shared'),
      // shared/scripts/validate.mjs sits outside this package, so point it at our copy of ajv.
      'ajv/dist/2020.js': here('./node_modules/ajv/dist/2020.js'),
    },
  },
  worker: { format: 'es' },
  server: {
    fs: { allow: ['..'] },
    proxy: { '/api': { target: backend, ws: true }, '/vendor': backend, '/samples': backend },
  },
  // The built page is committed in web/, so that a Mac without Node can run the game.
  build: { outDir: here('../web'), emptyOutDir: true, chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], testTimeout: 60000 },
});

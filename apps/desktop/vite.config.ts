import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Compatibility notes (do not change without coordinating with the Tauri workstream):
//  - src-tauri/tauri.conf.json expects the dev server at http://localhost:1420
//  - frontendDist is "../dist", i.e. apps/desktop/dist
//  - beforeDevCommand / beforeBuildCommand run `npm run dev|build --prefix ..`
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { outDir: 'dist', target: 'es2021', sourcemap: false },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});

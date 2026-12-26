import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

/**
 * Renderer build for the standalone Brave Desktop EXE.
 * Emits a self-contained static app into desktop/app (loaded with file://).
 */
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {'@': rootDir},
  },
  server: {
    port: 3100,
    host: '0.0.0.0',
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    outDir: 'desktop/app',
    emptyOutDir: true,
    target: 'chrome128',
    rollupOptions: {
      input: path.resolve(rootDir, 'desktop.html'),
    },
  },
});

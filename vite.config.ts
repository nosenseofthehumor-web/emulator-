import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';
import {runCodespaceLifecycle} from './api/codespace.js';
import mediaHandler from './api/media.js';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'vercel-api-dev-middleware',
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            if (!req.url || !req.url.startsWith('/api/')) return next();
            const parsed = new URL(req.url, 'http://localhost');
            const pathname = parsed.pathname;
            if (pathname === '/api/media') {
              const chunks: Buffer[] = [];
              req.on('data', (chunk: Buffer) => chunks.push(chunk));
              req.on('end', async () => {
                const shimMediaReq = Object.assign(req, {
                  body: chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined,
                });
                const shimMediaRes = {
                  statusCode: 200,
                  setHeader: (k: string, v: string) => res.setHeader(k, v),
                  status: (code: number) => {
                    res.statusCode = code;
                    return shimMediaRes;
                  },
                  end: (body?: string) => {
                    res.statusCode = shimMediaRes.statusCode;
                    res.end(body);
                  },
                };
                await mediaHandler(shimMediaReq as never, shimMediaRes as never);
              });
              return;
            }
            if (
              pathname !== '/api/codespace' &&
              pathname !== '/api/wake' &&
              pathname !== '/api/stop'
            ) {
              return next();
            }
            const forced =
              pathname === '/api/wake'
                ? 'start'
                : pathname === '/api/stop'
                  ? 'stop'
                  : undefined;
            const query = Object.fromEntries(parsed.searchParams.entries());
            const shimReq = Object.assign(req, {query});
            const shimRes = {
              setHeader: (k: string, v: string) => res.setHeader(k, v),
              status: (code: number) => {
                res.statusCode = code;
                return {
                  send: (body: string) => res.end(body),
                  end: () => res.end(),
                };
              },
            };
            await runCodespaceLifecycle(shimReq, shimRes, forced);
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': rootDir,
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

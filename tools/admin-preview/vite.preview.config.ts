/**
 * Dev-only vite config that serves preview.html at / to preview the admin panel.
 * Usage: npx vite --config tools/admin-preview/vite.preview.config.ts
 */
import { defineConfig, mergeConfig, type Plugin } from 'vite';
import baseConfig from '../../vite.config';

const servePreviewEntry = (): Plugin => ({
  name: 'admin-preview-entry',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url === '/' || req.url === '/index.html') {
        req.url = '/preview.html';
      }
      next();
    });
  },
});

export default mergeConfig(baseConfig, defineConfig({ plugins: [servePreviewEntry()] }));

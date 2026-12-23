import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));

/**
 * Serves the whiteboard's fonts from the app itself, as excalidraw/fonts/. Left out: Xiaolai, a 12 MB
 * font for handwritten Chinese (those characters use the device's own font).
 */
function whiteboardFonts(): Plugin {
  const root = new URL('./node_modules/@excalidraw/excalidraw/dist/prod/fonts/', import.meta.url);
  const files = () =>
    readdirSync(root)
      .filter((family) => family !== 'Xiaolai')
      .flatMap((family) => readdirSync(new URL(`${family}/`, root)).map((name) => `${family}/${name}`));
  return {
    name: 'whiteboard-fonts',
    generateBundle() {
      for (const file of files()) {
        this.emitFile({ type: 'asset', fileName: `excalidraw/fonts/${file}`, source: readFileSync(new URL(file, root)) });
      }
    },
    configureServer(server) {
      server.middlewares.use('/excalidraw/fonts/', (req, res, next) => {
        const file = files().find((f) => `/${f}` === req.url?.split('?')[0]);
        if (!file) return next();
        res.setHeader('Content-Type', 'font/woff2');
        res.end(readFileSync(new URL(file, root)));
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  // Use root '/' when deployed on Vercel or web so subpaths like /s/<slug> resolve assets correctly.
  // Use relative './' for Electron and Capacitor file:// environments.
  base: process.env.VERCEL || process.env.VITE_BASE ? '/' : './',
  plugins: [react(), whiteboardFonts()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
});

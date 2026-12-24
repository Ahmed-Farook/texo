import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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

/**
 * What the built app may load, on the website and in the apps. Pictures only ever come from the note
 * itself: one on another site would tell that site who opened the note, and when.
 */
const CONTENT_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "connect-src 'self' data: blob: https: wss:",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function contentPolicy(): Plugin {
  return {
    name: 'content-policy',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_POLICY }, injectTo: 'head-prepend' },
    ],
  };
}

/** Writes sw.js, which keeps the website's own files in the browser so it opens without a connection. */
function offlineWebsite(): Plugin {
  return {
    name: 'offline-website',
    apply: 'build',
    writeBundle(options, bundle) {
      const dir = options.dir!;
      const files = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => '/' + path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
        .filter((file) => !/^\/(sw\.js|verified\.html|vite\.svg)$|\.(map|ttf|woff)$|\/\./.test(file))
        .sort();
      // The first screen: the page, the main script and everything that always loads
      const core = new Set(['/index.html']);
      const add = (name: string) => {
        if (core.has('/' + name)) return;
        core.add('/' + name);
        const chunk = bundle[name];
        if (chunk?.type !== 'chunk') return;
        chunk.imports.forEach(add);
        chunk.viteMetadata?.importedCss.forEach(add);
        chunk.viteMetadata?.importedAssets.forEach((asset) => /\.(png|svg)$/.test(asset) && add(asset));
      };
      Object.values(bundle).forEach((chunk) => chunk.type === 'chunk' && chunk.isEntry && add(chunk.fileName));
      const hash = createHash('sha256');
      files.forEach((file) => hash.update(file).update(readFileSync(path.join(dir, file))));
      const values: Record<string, unknown> = {
        __VERSION__: `${pkg.version}-${hash.digest('hex').slice(0, 12)}`,
        __CORE__: files.filter((file) => core.has(file)),
        __REST__: files.filter((file) => !core.has(file)),
      };
      const source = readFileSync(new URL('./src/sw/sw.js', import.meta.url), 'utf8');
      writeFileSync(path.join(dir, 'sw.js'), source.replace(/__(VERSION|CORE|REST)__/g, (name) => JSON.stringify(values[name])));
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  // Use root '/' when deployed on Vercel or web so subpaths like /s/<slug> resolve assets correctly.
  // Use relative './' for Electron and Capacitor file:// environments.
  base: process.env.VERCEL || process.env.VITE_BASE ? '/' : './',
  plugins: [react(), whiteboardFonts(), contentPolicy(), offlineWebsite()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
});

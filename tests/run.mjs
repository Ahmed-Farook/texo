// `npm test`: runs every test against the built app (dist), a few at a time. Fails if any of them does.
// The first time, get the browser with: npx playwright install chromium-headless-shell
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

const root = new URL('..', import.meta.url);
const groups = (file) =>
  [...new Set([...fs.readFileSync(new URL(file, root), 'utf8').matchAll(/^await run\('([\w-]+)'/gm)].map((m) => m[1]))].map((g) => [file, g]);
const PORT = 5173;
const tests = [
  ['tests/note-keys.mjs'],
  ['tests/wait-for-tests.mjs'],
  ['tests/desktop-links.mjs'],
  ['tests/math-input.mjs'],
  ['tests/pdf-export.mjs'],
  ...fs.readdirSync(new URL('tests/app', root)).filter((f) => f !== 'harness.mjs').flatMap((f) => groups(`tests/app/${f}`)),
].filter((t) => !process.argv[2] || t.join(' ').includes(process.argv[2]));

// The formula and PDF tests load source files from Vite; the others serve the built app themselves
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
let isServerGone = false;
server.on('exit', () => (isServerGone = true));
for (let i = 0; i < 50 && !isServerGone; i++) {
  if (await fetch(`http://127.0.0.1:${PORT}`).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 200));
}
if (isServerGone) {
  console.error(`Port ${PORT} is in use, so the tests could check the wrong app. Stop what's running there and try again.`);
  process.exit(1);
}

const LIMIT_MS = 4 * 60 * 1000;
const attempt = (args) =>
  new Promise((resolve) => {
    let output = '';
    const child = spawn(process.execPath, args, { cwd: root });
    const timer = setTimeout(() => child.kill('SIGKILL'), LIMIT_MS);
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ passed: code === 0, output });
    });
  });

const failed = [];
const queue = [...tests];
await Promise.all(
  Array.from({ length: Math.min(3, Math.max(1, os.cpus().length - 1)) }, async () => {
    while (queue.length) {
      const test = queue.shift();
      const started = Date.now();
      let result = await attempt(test);
      const note = result.passed ? '' : ' (second try)';
      // A slow machine can miss a moment in a browser test; a real fault fails twice
      if (!result.passed) {
        console.log(`retry ${test.join(' ')}\n${result.output}`);
        result = await attempt(test);
      }
      console.log(`${result.passed ? 'pass' : 'FAIL'} ${test.join(' ')} ${Math.round((Date.now() - started) / 1000)}s${note}`);
      if (!result.passed) {
        failed.push(test.join(' '));
        console.log(result.output);
      }
    }
  })
);
server.kill();
console.log(failed.length ? `\n${failed.length} of ${tests.length} failed: ${failed.join(', ')}` : `\nAll ${tests.length} passed`);
process.exit(failed.length || !tests.length ? 1 : 0);

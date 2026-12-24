// The website's build may only succeed for a commit whose tests passed
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
let refs = () => '';
const server = http.createServer((q, r) => {
  const body = refs();
  r.statusCode = body === null ? 500 : 200;
  r.end(`003e${B} refs/heads/main\n${body ?? ''}`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const run = (env = {}) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [new URL('../scripts/wait-for-tests.mjs', import.meta.url).pathname], {
      env: { ...process.env, VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: A, TEXO_REPO_URL: `http://127.0.0.1:${server.address().port}/x.git`, TEXO_WAIT_MS: '1500', TEXO_POLL_MS: '100', ...env },
    });
    child.on('exit', resolve);
  });

refs = () => `003d${A} refs/tested/passed\n`;
assert.equal(await run(), 0, 'passed');
refs = () => `003d${A} refs/tested/failed\n`;
assert.equal(await run(), 1, 'failed');
refs = () => `003d${B} refs/tested/passed\n`;
assert.equal(await run(), 1, 'only another commit passed');
let polls = 0;
refs = () => (++polls < 3 ? null : polls < 5 ? '' : `003d${A} refs/tested/passed\n`);
assert.equal(await run(), 0, 'waits, also through errors');
refs = () => '';
assert.equal(await run({ VERCEL_ENV: 'preview' }), 0, 'previews do not wait');
server.close();
console.log('ok');

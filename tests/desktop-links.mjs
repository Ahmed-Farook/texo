// The Mac and Windows apps: only web, email and phone links leave texō, and its windows never show another page.
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const opened = [];
const listeners = {};
const electron = {
  app: { isPackaged: true, on: (name, fn) => (listeners[name] = fn) },
  shell: { openExternal: async (url) => void opened.push(url) },
};
const Module = require('node:module');
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? electron : load(name, ...rest));
const { guardWindows, loadPicture } = require('../electron/links.cjs');

guardWindows();
const handlers = {};
let openHandler;
listeners['web-contents-created'](null, { setWindowOpenHandler: (fn) => (openHandler = fn), on: (name, fn) => (handlers[name] = fn) });

const allowed = ['https://a.test/x', 'http://a.test/', 'mailto:me@a.test', 'tel:+123'];
const refused = ['file:///Applications/Calculator.app', 'javascript:alert(1)', 'data:text/html,x', 'smb://a.test/share', 'x-apple.systempreferences:x', 'ms-msdt:/id', 'about:blank', 'not a link'];
for (const url of [...allowed, ...refused]) assert.deepEqual(openHandler({ url }), { action: 'deny' });
assert.deepEqual(opened, allowed);

const goes = (name, url, extra) => {
  let isStopped = false;
  handlers[name]({ url, preventDefault: () => (isStopped = true), ...extra });
  return !isStopped;
};
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const own = pathToFileURL(path.join(root, 'dist/index.html')).href;
opened.length = 0;
assert(goes('will-navigate', own + '#x'), 'its own page');
assert(!goes('will-navigate', 'file:///etc/hosts'), "the computer's files");
assert(!goes('will-navigate', pathToFileURL(root).href + '/dist/../../secret.html'), 'a way around the folder');
assert(!goes('will-navigate', 'http://127.0.0.1:5173/'), 'the development server, in the released app');
assert(!goes('will-redirect', 'https://a.test/'), 'a website');
assert.deepEqual(opened, ['http://127.0.0.1:5173/', 'https://a.test/']);

const net = (type, length) => ({
  fetch: async () => new Response(new Uint8Array(length), { headers: { 'content-type': type } }),
});
assert.equal((await loadPicture(net('image/png; x=1', 10), 'https://a.test/p')).type, 'image/png');
assert.equal(await loadPicture(net('text/html', 10), 'https://a.test/p'), null);
assert.equal(await loadPicture(net('image/png', 26 * 1024 * 1024), 'https://a.test/p'), null);
assert.equal(await loadPicture(net('image/png', 10), 'file:///etc/passwd'), null);
console.log('ok');

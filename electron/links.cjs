const { app, shell } = require('electron');
const { fileURLToPath, pathToFileURL } = require('url');
const path = require('path');

const APP_DIR = pathToFileURL(path.join(__dirname, '..') + path.sep).href;
const DEV_SERVER = 'http://127.0.0.1:5173/';

/** Notes can come from other people, so only web, email and phone links are ever handed to the computer. */
function isSafeLink(url) {
  try {
    return ['https:', 'http:', 'mailto:', 'tel:'].includes(new URL(url).protocol);
  } catch (_) {
    return false;
  }
}

function openLink(url) {
  if (isSafeLink(url)) shell.openExternal(url).catch((err) => console.error('Opening a link failed:', err.message));
}

function isOwnPage(url) {
  if (!app.isPackaged && url.startsWith(DEV_SERVER)) return true;
  try {
    return new URL(url).protocol === 'file:' && pathToFileURL(fileURLToPath(url)).href.startsWith(APP_DIR);
  } catch (_) {
    return false;
  }
}

/** Every window only ever shows texō's own pages. Anything else opens in the browser. */
function guardWindows() {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      openLink(url);
      return { action: 'deny' };
    });
    const stayHere = (event) => {
      if (event.isMainFrame === false || isOwnPage(event.url)) return;
      event.preventDefault();
      openLink(event.url);
    };
    contents.on('will-navigate', stayHere);
    contents.on('will-redirect', stayHere);
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}

const MAX_PICTURE = 25 * 1024 * 1024;

/** Fetches a picture from a website after the reader asked for it, so it can be saved in the note. */
async function loadPicture(net, url) {
  if (!/^https?:\/\//i.test(String(url))) return null;
  const response = await net.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20000) });
  const type = (response.headers.get('content-type') || '').split(';')[0].trim();
  if (!response.ok || !type.startsWith('image/') || Number(response.headers.get('content-length')) > MAX_PICTURE) return null;
  const parts = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    if (size > MAX_PICTURE) return null;
    parts.push(part);
  }
  return { type, data: Buffer.concat(parts).toString('base64') };
}

module.exports = { guardWindows, isSafeLink, loadPicture, openLink };

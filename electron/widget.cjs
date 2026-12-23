// macOS widget support. The widget (mac-widget/) is a separate sandboxed process, so it and texō share a
// folder: texō writes state.json, the widget drops one file per change into ops/. See Store.swift.
const { app, BrowserWindow, ipcMain, shell, systemPreferences } = require('electron');
const { execFile } = require('child_process');
const { randomUUID } = require('crypto');
const fs = require('fs');
const path = require('path');

const FOLDER = path.join(app.getPath('appData'), 'texo-widget');
const OPS = path.join(FOLDER, 'ops');
const STATE = path.join(FOLDER, 'state.json');
const RELOAD_HELPER = path.join(path.dirname(process.execPath), 'texo-widget-reload');

let state = { checklists: [] };
let pendingLaunch = null;
let reloadTimer = null;
let taskWindow = null;
let getMainWindow = () => null;
let showMainWindow = () => {};

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
}

/** Writes under a temporary name first, so the other process never reads half a file. */
function writeJson(file, data) {
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(temp, file);
}

function reloadWidget() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    if (fs.existsSync(RELOAD_HELPER)) execFile(RELOAD_HELPER, { timeout: 10000 }, () => {});
  }, 30);
}

function saveState(changes) {
  const next = { ...state, ...changes };
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  writeJson(STATE, state);
  reloadWidget();
}

/** Same rules as Store.apply in Store.swift and WidgetTaskOps.java */
function applyOp(items, op) {
  const list = items.map((item) => ({ ...item }));
  if (op.op === 'add') {
    if (op.text && !list.some((t) => t.id === op.itemId)) {
      list.unshift({ id: op.itemId, text: op.text, checked: false });
    }
    return list;
  }
  const index = list.findIndex((t) => t.id === op.itemId);
  if (index < 0) return list;
  if (op.op === 'toggle' && list[index].checked !== op.checked) {
    const [task] = list.splice(index, 1);
    task.checked = op.checked;
    const firstDone = list.findIndex((t) => t.checked);
    list.splice(firstDone < 0 ? list.length : firstDone, 0, task);
  } else if (op.op === 'delete') {
    list.splice(index, 1);
  } else if (op.op === 'edit' && op.text) {
    list[index].text = op.text;
  }
  return list;
}

function applyOps(checklists, ops) {
  return checklists.map((list) =>
    ops.filter((op) => op.noteId === list.id).reduce((l, op) => ({ ...l, items: applyOp(l.items, op) }), list)
  );
}

function readOps() {
  return fs
    .readdirSync(OPS)
    .filter((name) => name.endsWith('.json'))
    .map((name) => ({ file: path.join(OPS, name), op: readJson(path.join(OPS, name)) }))
    .sort((a, b) => (a.op?.timestamp || 0) - (b.op?.timestamp || 0));
}

/** Hands waiting changes to the app. They go into state.json before their files are deleted. */
function takeOps() {
  const entries = readOps();
  const ops = entries.map((e) => e.op).filter(Boolean);
  if (ops.length) saveState({ checklists: applyOps(state.checklists, ops) });
  entries.forEach(({ file }) => fs.rmSync(file, { force: true }));
  return ops;
}

function recordOp(op) {
  const full = { opId: randomUUID(), timestamp: Date.now(), ...op };
  writeJson(path.join(OPS, `${full.opId}.json`), full);
  reloadWidget();
}

/** Tells the page to pull from the cloud and pick up waiting changes. */
function wake() {
  getMainWindow()?.webContents.send('widget:wake');
}

/** Small sheet for typing a task, since macOS widgets can't take text input. */
function openTaskWindow(noteId, itemId) {
  const list = applyOps(state.checklists, readOps().map((e) => e.op).filter(Boolean)).find((c) => c.id === noteId);
  const index = list && itemId ? list.items.findIndex((t) => t.id === itemId) : -1;
  if (!list || (itemId && index < 0)) return showMainWindow();
  const item = itemId ? list.items[index] : null;

  taskWindow?.destroy();
  const win = new BrowserWindow({
    width: 420,
    height: 148,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    show: false,
    title: item ? 'Edit task' : 'Add task',
    webPreferences: { preload: path.join(__dirname, 'widget-task-preload.cjs'), contextIsolation: true, nodeIntegration: false },
  });
  taskWindow = win;
  win.taskContext = { list, item, index };
  win.on('closed', () => {
    if (taskWindow === win) taskWindow = null;
  });
  win.once('ready-to-show', () => {
    win.show();
    win.focus();
    win.on('blur', () => win.close());
  });
  const dark = (state.color || (state.theme === 'light' ? 'parchment' : 'indigo')) !== 'parchment';
  win.loadFile(path.join(__dirname, 'widget-task.html'), {
    query: { title: list.title, text: item?.text || '', edit: item ? '1' : '', dark: dark ? '1' : '' },
  });
}

ipcMain.on('widget-task:submit', (event, value) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win !== taskWindow) return;
  const text = String(value || '').replace(/[\r\n]+/g, ' ').trim();
  const { list, item, index } = win.taskContext;
  if (text && text !== item?.text) {
    recordOp(
      item
        ? { op: 'edit', noteId: list.id, itemId: item.id, itemText: item.text, itemIndex: index, text }
        : { op: 'add', noteId: list.id, itemId: randomUUID(), text }
    );
  }
  win.close();
});
ipcMain.on('widget-task:cancel', (event) => {
  if (taskWindow && event.sender === taskWindow.webContents) taskWindow.close();
});

/** Handles texo://open, texo://add and texo://edit. Returns true if the main window should be shown. */
function handleUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch (_) {
    return true;
  }
  const noteId = url.searchParams.get('note');
  if (url.hostname === 'add' || url.hostname === 'edit') {
    openTaskWindow(noteId, url.hostname === 'edit' ? url.searchParams.get('item') : null);
    return false;
  }
  if (noteId && state.checklists.some((c) => c.id === noteId)) {
    pendingLaunch = { action: 'open_note', noteId };
    getMainWindow()?.webContents.send('widget:launch');
  }
  return true;
}

// Same method names as the Android NotesWidget plugin, so src/utils/widgetSync.ts can use either one
const methods = {
  updateWidgetData: () => ({}),
  syncAllChecklists: ({ checklists }) => {
    // Waiting changes stay on top: they haven't reached the app's notes yet
    saveState({
      checklists: checklists.map(({ id, title, items, isPinned }) => ({ id, title, items, isPinned })),
    });
    return { success: true };
  },
  getPendingWidgetOps: () => ({ ops: takeOps() }),
  consumePendingLaunch: () => {
    const launch = pendingLaunch;
    pendingLaunch = null;
    return launch || {};
  },
  setWidgetTheme: ({ theme }) => saveState({ theme }),
  getWidgetAppearance: () => ({
    color: state.color || (state.theme === 'light' ? 'parchment' : 'indigo'),
    opacity: state.opacity ?? 100,
  }),
  setWidgetAppearance: ({ color, opacity }) => saveState({ color, opacity }),
  // With the Clear or Tinted icon and widget style, macOS leaves out every widget's own colors
  getSystemStyle: () => ({
    hidesColors: /^(clear|tinted)/i.test(systemPreferences.getUserDefault('AppleIconAppearanceTheme', 'string') || ''),
  }),
  openAppearanceSettings: () => {
    shell.openExternal('x-apple.systempreferences:com.apple.Appearance-Settings.extension');
    return {};
  },
  getOpenAtLogin: () => ({ enabled: app.getLoginItemSettings().openAtLogin }),
  setOpenAtLogin: ({ enabled }) => {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    return { enabled: app.getLoginItemSettings().openAtLogin };
  },
};

function setup(options) {
  getMainWindow = options.getMainWindow;
  showMainWindow = options.showMainWindow;
  fs.mkdirSync(OPS, { recursive: true, mode: 0o700 });
  state = { checklists: [], ...readJson(STATE) };

  ipcMain.handle('widget:call', (event, method, payload) => {
    if (event.sender !== getMainWindow()?.webContents || !Object.hasOwn(methods, method)) {
      throw new Error('Not allowed');
    }
    return methods[method](payload || {});
  });

  let wakeTimer = null;
  fs.watch(OPS, (_type, name) => {
    if (name && !name.endsWith('.json')) return;
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(() => {
      if (readOps().length) wake();
    }, 400);
  });

  // With its window closed the page stops its own regular sync, so keep the widget fresh from here
  setInterval(() => {
    const win = getMainWindow();
    if (win && !win.isVisible()) wake();
  }, 5 * 60 * 1000);
}

module.exports = { setup, handleUrl };

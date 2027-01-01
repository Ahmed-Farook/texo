const electron = require('electron');

// When spawned from environments (like VS Code, IDE terminals, etc.) where ELECTRON_RUN_AS_NODE=1 is inherited,
// Electron runs in pure Node CLI mode where require('electron') returns a string path to the Electron binary
// instead of the Electron API object. Detect this and re-spawn Electron cleanly with ELECTRON_RUN_AS_NODE unset.
if (typeof electron === 'string') {
  const { spawn } = require('child_process');
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;

  const child = spawn(electron, [__filename, ...process.argv.slice(2)], {
    env: cleanEnv,
    stdio: 'inherit',
  });
  child.on('exit', (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
    } else {
      process.exit(code || 0);
    }
  });
  return;
}

const { app, BrowserWindow, Menu, ipcMain, net, safeStorage, systemPreferences } = electron;
const path = require('path');
const os = require('os');
const fs = require('fs');
const https = require('https');
const { execFile, execSync, spawn } = require('child_process');
const { createNoteKeys } = require('./noteKeys.cjs');
const { guardWindows, loadPicture } = require('./links.cjs');
const { NOT_GENUINE, parseUpdateUrl, updateFileName, updateUrl, verifyUpdate } = require('./updateCheck.cjs');

// Set application display name
app.setName('texō');

let mainWindow = null;
let isQuitting = false;
let startHidden = false;
const pendingUrls = [];
const widget = process.platform === 'darwin' ? require('./widget.cjs') : null;
const isDev = !app.isPackaged && process.env.VITE_DEV_SERVER === 'true';

function createWindow() {
  const isMac = process.platform === 'darwin';

  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    title: 'texō',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 12, y: 17 } : undefined,
    vibrancy: isMac ? 'under-window' : undefined,
    visualEffectState: isMac ? 'active' : undefined,
    backgroundColor: isMac ? '#00000000' : '#1e1e1e',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: true,
    },
    show: false,
  });

  // Keep the short window title: the page's own title is written for search results
  mainWindow.on('page-title-updated', (event) => event.preventDefault());

  mainWindow.once('ready-to-show', () => {
    if (!startHidden) mainWindow.show();
  });

  // On Mac, closing the window only hides it: the page keeps running so the widget stays in sync
  mainWindow.on('close', (event) => {
    if (!isMac || isQuitting) return;
    event.preventDefault();
    mainWindow.webContents.send('window:hidden');
    if (mainWindow.isFullScreen()) {
      mainWindow.once('leave-full-screen', () => mainWindow?.hide());
      mainWindow.setFullScreen(false);
    } else {
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // The window may be hidden, so nobody would notice a crashed page (and a widget that stopped syncing)
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit' && !isQuitting) mainWindow?.webContents.reload();
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    console.error('Window failed to load:', errorCode, errorDescription);
  });

  if (isDev) {
    mainWindow.loadURL('http://127.0.0.1:5173').catch(() => {
      mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  buildMenu();
}

function buildMenu() {
  const isMac = process.platform === 'darwin';

  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              {
                label: 'Check for Updates...',
                click: () => {
                  mainWindow?.webContents.send('action:check-updates');
                },
              },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Note',
          accelerator: 'CmdOrCtrl+N',
          click: () => {
            mainWindow?.webContents.send('action:new-note');
          },
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        {
          label: 'Find in Notes',
          accelerator: 'CmdOrCtrl+F',
          click: () => {
            mainWindow?.webContents.send('action:search');
          },
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front' }, { type: 'separator' }, { role: 'window' }]
          : [{ role: 'close' }]),
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// Helper to execute a single download attempt with redirect support and stream error handling
function singleDownloadAttempt(url, destPath, onProgress, redirectCount = 0) {
  if (redirectCount > 5) {
    return Promise.reject(new Error('Too many redirects'));
  }
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (e) {
      return reject(new Error(`Invalid URL: ${url}`));
    }
    if (parsed.protocol !== 'https:') {
      return reject(new Error('Updates are only downloaded over a secure connection'));
    }
    const file = fs.createWriteStream(destPath);

    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': '*/*',
        },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          file.close();
          try { fs.unlinkSync(destPath); } catch (_) {}
          let nextUrl = res.headers.location;
          if (nextUrl.startsWith('/')) {
            nextUrl = `${parsed.protocol}//${parsed.host}${nextUrl}`;
          }
          return singleDownloadAttempt(nextUrl, destPath, onProgress, redirectCount + 1)
            .then(resolve)
            .catch(reject);
        }

        if (res.statusCode !== 200) {
          file.close();
          try { fs.unlinkSync(destPath); } catch (_) {}
          return reject(new Error(`Download failed with HTTP ${res.statusCode}`));
        }

        const total = parseInt(res.headers['content-length'] || '0', 10);
        let received = 0;

        res.on('data', (chunk) => {
          received += chunk.length;
          if (total > 0 && onProgress) {
            const percent = Math.min(100, Math.round((received / total) * 100));
            onProgress(percent);
          }
        });

        res.on('error', (err) => {
          file.close();
          try { fs.unlinkSync(destPath); } catch (_) {}
          reject(err);
        });

        file.on('error', (err) => {
          file.close();
          try { fs.unlinkSync(destPath); } catch (_) {}
          reject(err);
        });

        res.pipe(file);

        file.on('finish', () => {
          file.close(() => {
            try {
              const stats = fs.statSync(destPath);
              if (stats.size < 500000) {
                try { fs.unlinkSync(destPath); } catch (_) {}
                return reject(new Error(`Downloaded file is unexpectedly small (${stats.size} bytes)`));
              }
              resolve();
            } catch (err) {
              reject(err);
            }
          });
        });
      }
    );

    req.on('error', (err) => {
      file.close();
      try { fs.unlinkSync(destPath); } catch (_) {}
      reject(err);
    });

    req.setTimeout(45000, () => {
      req.destroy(new Error('Connection timed out'));
    });
  });
}

// Native macOS curl download helper with auto-resume, retry, and connection-reset resistance
function downloadWithCurl(url, destPath, onProgress) {
  return new Promise((resolve, reject) => {
    // -L follow redirects
    // -f fail on HTTP errors (4xx/5xx)
    // -C - automatically resume if broken
    // --retry 5 --retry-connrefused --retry-delay 2
    // --connect-timeout 25
    const args = [
      '-L',
      '--proto', '=https',
      '-f',
      '-C', '-',
      '--retry', '5',
      '--retry-connrefused',
      '--retry-delay', '2',
      '--connect-timeout', '25',
      '-o', destPath,
      url,
    ];

    const proc = spawn('/usr/bin/curl', args);

    let progressTimer = setInterval(() => {
      try {
        if (fs.existsSync(destPath)) {
          const stats = fs.statSync(destPath);
          const estimatedSize = 130 * 1024 * 1024; // ~130MB DMG
          const pct = Math.min(99, Math.round((stats.size / estimatedSize) * 100));
          if (onProgress) onProgress(pct);
        }
      } catch (_) {}
    }, 400);

    proc.on('close', (code) => {
      clearInterval(progressTimer);
      if (code === 0) {
        if (onProgress) onProgress(100);
        resolve();
      } else {
        reject(new Error(`curl exited with code ${code}`));
      }
    });

    proc.on('error', (err) => {
      clearInterval(progressTimer);
      reject(err);
    });
  });
}

// Downloads straight from GitHub: curl first on macOS, since it can resume, then Node
async function downloadFileWithProgress(url, destPath, onProgress) {
  if (process.platform === 'darwin' && fs.existsSync('/usr/bin/curl')) {
    try {
      await downloadWithCurl(url, destPath, onProgress);
      if (fs.existsSync(destPath) && fs.statSync(destPath).size > 500000) return;
    } catch (err) {
      console.warn('[Updater] curl failed:', err.message);
    }
    try { fs.unlinkSync(destPath); } catch (_) {}
  }
  await singleDownloadAttempt(url, destPath, onProgress);
}

function fetchText(url, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 5 || !url.startsWith('https://')) return reject(new Error('Bad redirect'));
    const req = https.get(url, { headers: { 'User-Agent': 'texo' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return fetchText(new URL(res.headers.location, url).href, redirectCount + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(Object.assign(new Error(`HTTP ${res.statusCode}`), { statusCode: res.statusCode }));
      }
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (text += chunk));
      res.on('error', reject);
      res.on('end', () => resolve(text));
    });
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error('Connection timed out')));
  });
}

// Downloads an update into a private folder and returns its path only if it's a genuine texō release
async function downloadUpdate(url) {
  const { version, file } = parseUpdateUrl(url, process.platform, app.getVersion());
  const signatureText = await fetchText(`${url}.sig`).catch((err) => {
    throw new Error(err.statusCode === 404 ? NOT_GENUINE : `The download didn't finish (${err.message}). Try again.`);
  });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'texo-update-'));
  const filePath = path.join(folder, file);
  try {
    await downloadFileWithProgress(url, filePath, (percent) => {
      mainWindow?.webContents.send('updater:progress', percent);
    });
    await verifyUpdate({ filePath, file, version, signatureText });
  } catch (err) {
    try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 }); } catch (_) {}
    throw err;
  }
  mainWindow?.webContents.send('updater:progress', 100);
  return { folder, filePath };
}

// Helper to fetch JSON from API or CDN with redirect support and custom User-Agent
function fetchJson(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = https.get(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        path: parsed.pathname + parsed.search,
        headers: {
          'User-Agent': 'Apple-Notes-App',
          ...headers,
        },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return fetchJson(res.headers.location, headers).then(resolve).catch(reject);
        }
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`HTTP ${res.statusCode}: ${data}`));
          }
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(new Error(`Failed to parse JSON: ${e.message}`));
          }
        });
      }
    );
    req.on('error', reject);
  });
}

// Check for updates via Node.js main process (bypasses browser CORS & Rate Limits)
ipcMain.handle('updater:check', async (_event, token) => {
  const repo = 'Ahmed-Farook/texo';
  const platform = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : 'web';

  const headers = {
    Accept: 'application/vnd.github.v3+json',
  };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  // 1. Try GitHub Releases API first
  try {
    const releaseData = await fetchJson(`https://api.github.com/repos/${repo}/releases/latest`, headers);
    const rawTag = releaseData.tag_name || '0.0.0';
    const latestVersion = rawTag.replace(/^v/i, '');

    let downloadUrl = releaseData.html_url;
    let assetName = undefined;

    if (Array.isArray(releaseData.assets)) {
      if (platform === 'mac') {
        const dmgAsset = releaseData.assets.find((a) => a.name.endsWith('.dmg'));
        if (dmgAsset) {
          downloadUrl = dmgAsset.browser_download_url;
          assetName = dmgAsset.name;
        }
      } else if (platform === 'windows') {
        const exeAsset = releaseData.assets.find((a) => a.name.endsWith('.exe'));
        if (exeAsset) {
          downloadUrl = exeAsset.browser_download_url;
          assetName = exeAsset.name;
        }
      }
    }

    return {
      latestVersion,
      name: releaseData.name || `Version ${latestVersion}`,
      body: releaseData.body || '',
      publishedAt: releaseData.published_at || new Date().toISOString(),
      releaseUrl: releaseData.html_url,
      downloadUrl,
      assetName,
      platform,
    };
  } catch (apiErr) {
    // 2. If GitHub API is rate-limited (HTTP 403) or unreachable, fall back to Fastly raw CDN (NO RATE LIMIT)
    try {
      const pkg = await fetchJson(`https://raw.githubusercontent.com/${repo}/main/package.json?t=${Date.now()}`);
      const latestVersion = (pkg.version || '0.0.0').replace(/^v/i, '');
      let downloadUrl = `https://github.com/${repo}/releases/tag/v${latestVersion}`;
      let assetName = undefined;

      if (platform !== 'web') {
        assetName = updateFileName(latestVersion, process.platform);
        downloadUrl = updateUrl(latestVersion, process.platform);
      }

      return {
        latestVersion,
        name: `texō v${latestVersion}`,
        body: '',
        publishedAt: new Date().toISOString(),
        releaseUrl: `https://github.com/${repo}/releases/tag/v${latestVersion}`,
        downloadUrl,
        assetName,
        platform,
      };
    } catch (fallbackErr) {
      throw new Error(`Unable to reach update servers: ${fallbackErr.message}`);
    }
  }
});

// Keys of locked notes, opened with Touch ID on the Mac
const noteKeys = createNoteKeys({ safeStorage, systemPreferences, dir: () => app.getPath('userData') });
ipcMain.handle('note-keys:has', (_event, id) => noteKeys.has(id));
ipcMain.handle('note-keys:save', (_event, id, key) => noteKeys.save(id, key));
ipcMain.handle('note-keys:read', (_event, id, reason) => noteKeys.read(id, reason));
ipcMain.handle('note-keys:remove', (_event, id) => noteKeys.remove(id));

ipcMain.handle('picture:load', (_event, url) => loadPicture(net, url).catch(() => null));

/** Asks for Touch ID or the Mac's password. Only a Swift helper can offer both. */
const OWNER_CHECK = path.join(process.execPath, '..', '..', 'Helpers', 'texo-owner-check');
const runOwnerCheck = (...args) =>
  new Promise((resolve) => {
    if (process.platform !== 'darwin' || !fs.existsSync(OWNER_CHECK)) return resolve(false);
    execFile(OWNER_CHECK, args, { timeout: 5 * 60 * 1000 }, (err) => resolve(!err));
  });
let ownerCheck = null;
ipcMain.handle('app-lock:available', () => runOwnerCheck('--available'));
ipcMain.handle('app-lock:confirm', (_event, reason) => {
  // One prompt at a time
  ownerCheck ??= runOwnerCheck(String(reason || 'open your notes').slice(0, 100)).finally(() => (ownerCheck = null));
  return ownerCheck;
});

// In-app seamless auto-updater for macOS and Windows
ipcMain.handle('updater:install-update', async (_event, downloadUrl) => {
  if (!downloadUrl) throw new Error('No download URL provided');

  if (process.platform === 'win32') {
    try {
      const { filePath: tempExePath } = await downloadUpdate(downloadUrl);

      const installer = spawn(tempExePath, [], {
        detached: true,
        stdio: 'ignore',
      });
      installer.unref();

      setTimeout(() => {
        app.quit();
      }, 400);
      return { success: true };
    } catch (err) {
      console.error('[Updater] Windows update failed:', err);
      throw err;
    }
  }

  if (process.platform !== 'darwin') {
    throw new Error('Auto-update is currently supported on macOS and Windows');
  }

  try {
    // 1. Download the DMG and check that it's genuine
    const { folder, filePath: tempDmgPath } = await downloadUpdate(downloadUrl);
    const scriptPath = path.join(folder, 'install.sh');

    // 2. Mount DMG silently without opening a Finder window
    let mountPoint = null;
    try {
      const attachOutput = execSync(`hdiutil attach -nobrowse -readonly "${tempDmgPath}"`).toString();
      const mountMatch = attachOutput.match(/\/Volumes\/[^\n\r]+/);
      if (mountMatch) {
        mountPoint = mountMatch[0].trim();
      }
    } catch (mountErr) {
      console.warn('[Updater] Silent hdiutil attach failed:', mountErr.message);
    }

    // If mounting silently failed or no mount volume was found, fall back to opening DMG in Finder
    if (!mountPoint) {
      execSync(`open "${tempDmgPath}"`);
      return { success: true, openedFinder: true };
    }

    // 3. Locate the new .app inside the mounted DMG
    const files = fs.readdirSync(mountPoint);
    const appName = files.find((f) => f.endsWith('.app'));
    if (!appName) {
      try { execSync(`hdiutil detach "${mountPoint}" -force`); } catch (_) {}
      execSync(`open "${tempDmgPath}"`);
      return { success: true, openedFinder: true };
    }
    const sourceApp = path.join(mountPoint, appName);

    // 4. Determine current installed app path (or default to /Applications)
    let targetApp = process.execPath.replace(/\/Contents\/MacOS\/.*$/, '');
    if (!targetApp.endsWith('.app') || !fs.existsSync(targetApp) || targetApp.startsWith('/Volumes/')) {
      if (fs.existsSync('/Applications/texo.app')) {
        targetApp = '/Applications/texo.app';
      } else if (fs.existsSync('/Applications/texō.app')) {
        targetApp = '/Applications/texō.app';
      } else if (fs.existsSync('/Applications/Apple Notes.app')) {
        targetApp = '/Applications/Apple Notes.app';
      } else {
        targetApp = '/Applications/texo.app';
      }
    }

    // 5. Generate bash script to swap the app and restart after current PID exits
    const scriptContent = `#!/bin/bash
OLD_PID=${process.pid}
SOURCE_APP="${sourceApp}"
TARGET_APP="${targetApp}"
MOUNT_POINT="${mountPoint}"
DMG_PATH="${tempDmgPath}"

# Wait for old Electron app process to fully exit
while kill -0 "$OLD_PID" 2>/dev/null; do
  sleep 0.2
done

# Try replacing installed application bundle
if rm -rf "$TARGET_APP" 2>/dev/null && cp -a "$SOURCE_APP" "$TARGET_APP" 2>/dev/null; then
  # Remove quarantine attribute so Gatekeeper allows immediate launch
  xattr -rd com.apple.quarantine "$TARGET_APP" >/dev/null 2>&1 || true
  # Detach DMG and cleanup
  hdiutil detach "$MOUNT_POINT" -force >/dev/null 2>&1
  rm -rf "$(dirname "$DMG_PATH")"
  open -n -a "$TARGET_APP"
else
  # If in-place replacement cannot be done without elevated permissions, open DMG in Finder
  hdiutil detach "$MOUNT_POINT" -force >/dev/null 2>&1
  open "$DMG_PATH"
  rm -f "$0"
fi
`;

    fs.writeFileSync(scriptPath, scriptContent, { mode: 0o755 });

    // 6. Spawn update script detached and quit current app
    const updateProcess = spawn('/bin/bash', [scriptPath], {
      detached: true,
      stdio: 'ignore',
    });
    updateProcess.unref();

    setTimeout(() => {
      app.quit();
    }, 300);

    return { success: true };
  } catch (err) {
    console.error('[Updater] macOS update failed:', err);
    throw err;
  }
});

function showMainWindow() {
  startHidden = false;
  if (!mainWindow) return createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
}

function openUrl(url) {
  if (widget?.handleUrl(url)) showMainWindow();
}

app.on('before-quit', () => {
  isQuitting = true;
});

// Clicks on the Mac widget arrive as texo:// links
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (app.isReady() && mainWindow) openUrl(url);
  else pendingUrls.push(url);
});

// A second copy would overwrite the first one's notes and widget data
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showMainWindow);

  guardWindows();
  app.whenReady().then(() => {
    // Opened at login or by a click on the widget's + : work in the background, without the main window
    startHidden = Boolean(widget) && (app.getLoginItemSettings().wasOpenedAtLogin || pendingUrls.length > 0);
    widget?.setup({ getMainWindow: () => mainWindow, showMainWindow });
    createWindow();
    pendingUrls.splice(0).forEach(openUrl);

    app.on('activate', showMainWindow);
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

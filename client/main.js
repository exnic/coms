// Coms – Electron main process
'use strict';

const { app, BrowserWindow, ipcMain, desktopCapturer, session, shell, Menu, nativeImage, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

// Calls must keep working when a game (full screen) covers the window or it is minimized:
// Chromium would otherwise treat the hidden window as "in the background" and slow it down.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

if (process.platform === 'linux') {
  // Screen sharing on Wayland (PipeWire)
  app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer');
  // Ubuntu 23.10+ blocks Chromium's sandbox for AppImages (AppArmor),
  // which stops the app from starting at all. The .deb package does not need this.
  if (process.env.APPIMAGE) app.commandLine.appendSwitch('no-sandbox');
}

// On the first start of the AppImage: it adds itself to the applications menu
// (shortcut + icon), so it can be started like any installed program.
// The shortcut has its own file name (coms-appimage.desktop): versions up to 1.1.1 used
// coms.desktop, which in the user folder hides the .deb package's shortcut of the same name.
const LEGACY_DESKTOP = 'coms.desktop';
const APPIMAGE_DESKTOP = 'coms-appimage.desktop';
function userAppsDir() {
  const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(dataHome, 'applications');
}
/** The AppImage path a shortcut of ours starts, or null if it is not an AppImage shortcut */
function appImageOf(desktopFile) {
  try {
    const m = fs.readFileSync(desktopFile, 'utf8').match(/^Exec="?([^"\n]+?\.AppImage)"?(\s|$)/im);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}
/**
 * Removes shortcuts of ours from the user folder that would get in the way:
 * the old coms.desktop (always, when it starts an AppImage) and shortcuts to AppImages that no longer exist.
 */
function cleanUpShortcuts() {
  const dir = userAppsDir();
  for (const name of [LEGACY_DESKTOP, APPIMAGE_DESKTOP]) {
    const file = path.join(dir, name);
    const target = appImageOf(file);
    if (!target) continue; // not ours (or does not exist): leave it alone
    // The old name always goes (the AppImage recreates its own shortcut under the new name);
    // the new one only if its AppImage no longer exists.
    if (name === LEGACY_DESKTOP || !fs.existsSync(target)) {
      try {
        fs.unlinkSync(file);
        console.log('removed old shortcut', file);
      } catch {}
      // The old shortcut's icon (coms.png in the user folder) also hides the .deb package's icon
      if (name === LEGACY_DESKTOP) {
        try {
          fs.unlinkSync(path.join(path.dirname(dir), 'icons', 'hicolor', '512x512', 'apps', 'coms.png'));
        } catch {}
      }
    }
  }
}

function integrateAppImage() {
  const appImage = process.env.APPIMAGE;
  if (process.platform !== 'linux') return;
  // .deb / run from source: just clean up old AppImage shortcuts that hide this version
  try {
    cleanUpShortcuts();
  } catch {}
  if (!appImage) return;
  try {
    const appsDir = userAppsDir();
    const dataHome = path.dirname(appsDir);
    const iconDir = path.join(dataHome, 'icons', 'hicolor', '512x512', 'apps');
    fs.mkdirSync(appsDir, { recursive: true });
    fs.mkdirSync(iconDir, { recursive: true });
    const iconPath = path.join(iconDir, 'coms-appimage.png');
    fs.copyFileSync(path.join(__dirname, 'build', 'icon.png'), iconPath);
    // If the .deb package is installed too, the two menu entries must be told apart
    const debInstalled = fs.existsSync('/opt/Coms/coms');
    const desktop = [
      '[Desktop Entry]',
      'Type=Application',
      `Name=${debInstalled ? 'Coms (AppImage)' : 'Coms'}`,
      'Comment=Chat, calls and screen sharing',
      `Exec="${appImage}" %U`,
      `Icon=${iconPath}`,
      'Terminal=false',
      'Categories=Network;Chat;InstantMessaging;',
      'StartupWMClass=coms',
      ''
    ].join('\n');
    const desktopFile = path.join(appsDir, APPIMAGE_DESKTOP);
    if (!fs.existsSync(desktopFile) || fs.readFileSync(desktopFile, 'utf8') !== desktop) {
      fs.writeFileSync(desktopFile, desktop, { mode: 0o755 });
    }
  } catch (e) {
    console.warn('AppImage integration failed:', e.message);
  }
}

let win = null;
let shareRequest = { id: null, audio: false };

// ---------- Automatic updates (from GitHub releases) ----------
// Works in the installed Windows version (not the portable one), the AppImage and the .deb package.
// The .deb is installed with the system's password dialog (pkexec), only when the user presses
// "Restart now". Flatpak is updated by Discover / GNOME Software.
let updater = null;
let updateReady = null;
let updateBusy = false;
let lastCheck = 0;
let installing = false;
/** The .deb package leaves the file resources/package-type with the text "deb" */
function isDebInstall() {
  if (process.platform !== 'linux' || !app.isPackaged || process.env.APPIMAGE || process.env.FLATPAK_ID) return false;
  try {
    return fs.readFileSync(path.join(process.resourcesPath, 'package-type'), 'utf8').trim() === 'deb';
  } catch {
    return false;
  }
}
const IS_DEB = isDebInstall();
function updatesSupported() {
  if (!app.isPackaged) return false;
  if (process.platform === 'win32') return !process.env.PORTABLE_EXECUTABLE_DIR;
  if (process.platform === 'linux') return !!process.env.APPIMAGE || IS_DEB;
  return false;
}
function getUpdater() {
  if (updater || !updatesSupported()) return updater;
  try {
    ({ autoUpdater: updater } = require('electron-updater'));
  } catch (e) {
    console.warn('electron-updater is missing:', e.message);
    return null;
  }
  updater.autoDownload = true;
  // The .deb needs the password: it installs only when the user asks (no dialog when closing the app)
  updater.autoInstallOnAppQuit = !IS_DEB;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  // Only for local tests: an update source other than GitHub
  if (process.env.COMS_UPDATE_URL) updater.setFeedURL({ provider: 'generic', url: process.env.COMS_UPDATE_URL });
  const tell = (msg) => win && !win.isDestroyed() && win.webContents.send('update-status', msg);
  updater.on('checking-for-update', () => console.log('[update] checking'));
  updater.on('update-not-available', (i) => console.log('[update] up to date', i?.version));
  updater.on('update-available', (i) => {
    console.log('[update] available', i.version);
    tell({ state: 'downloading', version: i.version });
  });
  updater.on('download-progress', (p) => tell({ state: 'progress', percent: Math.round(p.percent) }));
  updater.on('update-downloaded', (i) => {
    console.log('[update] downloaded', i.version);
    updateReady = i.version;
    tell({ state: 'ready', version: i.version, needsPassword: IS_DEB });
  });
  updater.on('error', (err) => {
    console.warn('update:', err?.message);
    // The error only matters if a download or an installation was in progress
    if (installing) {
      installing = false;
      tell({ state: 'error' });
    } else if (updateBusy || !updateReady) tell({ state: 'error' });
  });
  return updater;
}
async function checkForUpdate(manual = false) {
  const base = { supported: updatesSupported(), current: app.getVersion(), needsPassword: IS_DEB };
  const u = getUpdater();
  if (!u) return base;
  if (updateReady) return { ...base, ready: updateReady };
  if (updateBusy || (!manual && Date.now() - lastCheck < 10 * 60 * 1000)) return base;
  updateBusy = true;
  lastCheck = Date.now();
  try {
    const r = await u.checkForUpdates();
    const latest = r?.updateInfo?.version;
    return { ...base, latest, available: !!r?.isUpdateAvailable };
  } catch (e) {
    console.warn('update check:', e.message);
    // The latest GitHub release has no update file (e.g. versions
    // published before this feature): there is nothing new to install.
    if (['ERR_UPDATER_CHANNEL_FILE_NOT_FOUND', 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND', 'ERR_UPDATER_NO_PUBLISHED_VERSIONS'].includes(e.code)) {
      return { ...base, available: false };
    }
    return { ...base, error: true };
  } finally {
    updateBusy = false;
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 940,
    minHeight: 560,
    backgroundColor: '#1e2630',
    title: 'Coms',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  Menu.setApplicationMenu(null);

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Links in the chat open in the default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) {
      e.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });
  win.on('focus', () => win.flashFrame(false));

  // F12 / Ctrl+Shift+I for DevTools (debugging)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) {
      win.webContents.toggleDevTools();
    }
  });
}

// On Windows, notifications only show if the app has an ID (the same as in the installer)
if (process.platform === 'win32') app.setAppUserModelId('com.coms.app');

app.whenReady().then(() => {
  integrateAppImage();
  const ses = session.defaultSession;

  // Allow microphone / camera / screen / notifications
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(['media', 'display-capture', 'notifications', 'fullscreen', 'speaker-selection'].includes(permission));
  });
  ses.setPermissionCheckHandler((_wc, permission) =>
    ['media', 'display-capture', 'notifications', 'fullscreen', 'speaker-selection'].includes(permission)
  );

  // getDisplayMedia() from the renderer -> use the source picked in our picker
  ses.setDisplayMediaRequestHandler(
    async (request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
        const source = sources.find((s) => s.id === shareRequest.id) || sources[0];
        if (!source) return callback({});
        const result = { video: source };
        if (shareRequest.audio && request.audioRequested && process.platform === 'win32') {
          result.audio = 'loopback';
        }
        callback(result);
      } catch (e) {
        console.error('display media error', e);
        callback({});
      }
    },
    { useSystemPicker: false }
  );

  ipcMain.handle('get-sources', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: false
    });
    return sources
      .filter((s) => !s.thumbnail.isEmpty() || s.id.startsWith('screen'))
      .map((s) => ({
        id: s.id,
        name: s.name,
        type: s.id.startsWith('screen') ? 'screen' : 'window',
        thumb: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL()
      }));
  });

  ipcMain.handle('set-share-source', (_e, req) => {
    shareRequest = { id: req && req.id ? String(req.id) : null, audio: !!(req && req.audio) };
    return true;
  });

  ipcMain.on('attention', () => {
    if (win && !win.isFocused()) win.flashFrame(true);
  });

  // Unread count on the icon (Windows: a badge over the taskbar icon)
  ipcMain.on('set-badge', (_e, req) => {
    const count = Math.max(0, Math.floor(Number(req?.count) || 0));
    try {
      app.setBadgeCount(count);
    } catch {}
    if (process.platform === 'win32' && win && !win.isDestroyed()) {
      const img = count && /^data:image\/png;base64,/.test(String(req?.image)) ? nativeImage.createFromDataURL(req.image) : null;
      win.setOverlayIcon(img, count ? `${count} unread messages` : '');
    }
  });
  // How long (seconds) the computer has been idle: for the automatic "Away" status
  ipcMain.handle('idle-seconds', () => powerMonitor.getSystemIdleTime());
  ipcMain.on('focus-window', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  ipcMain.handle('check-update', (_e, manual) => checkForUpdate(!!manual));
  ipcMain.handle('install-update', () => {
    if (!updateReady) return false;
    installing = true;
    setImmediate(() => getUpdater()?.quitAndInstall(false, true));
    return true;
  });

  createWindow();

  // Check for updates at startup and then every 4 hours
  setTimeout(() => checkForUpdate(), 15 * 1000);
  setInterval(() => checkForUpdate(), 4 * 60 * 60 * 1000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

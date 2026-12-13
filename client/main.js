// Coms – procesul principal Electron
'use strict';

const { app, BrowserWindow, ipcMain, desktopCapturer, session, shell, Menu, nativeImage, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

if (process.platform === 'linux') {
  // Screen share pe Wayland (PipeWire)
  app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer');
  // Ubuntu 23.10+ blocheaza sandbox-ul Chromium pentru AppImage-uri (AppArmor),
  // ceea ce face aplicatia sa nu porneasca deloc. Pachetul .deb nu are nevoie de asta.
  if (process.env.APPIMAGE) app.commandLine.appendSwitch('no-sandbox');
}

// La prima pornire a AppImage-ului: se adauga singur in meniul de aplicatii
// (scurtatura + iconita), ca sa poata fi pornit ca orice program instalat.
function integrateAppImage() {
  const appImage = process.env.APPIMAGE;
  if (process.platform !== 'linux' || !appImage) return;
  try {
    const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
    const appsDir = path.join(dataHome, 'applications');
    const iconDir = path.join(dataHome, 'icons', 'hicolor', '512x512', 'apps');
    fs.mkdirSync(appsDir, { recursive: true });
    fs.mkdirSync(iconDir, { recursive: true });
    const iconPath = path.join(iconDir, 'coms.png');
    fs.copyFileSync(path.join(__dirname, 'build', 'icon.png'), iconPath);
    const desktop = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Coms',
      'Comment=Chat, apeluri si screen share',
      `Exec="${appImage}" %U`,
      `Icon=${iconPath}`,
      'Terminal=false',
      'Categories=Network;Chat;InstantMessaging;',
      'StartupWMClass=coms',
      ''
    ].join('\n');
    const desktopFile = path.join(appsDir, 'coms.desktop');
    if (!fs.existsSync(desktopFile) || fs.readFileSync(desktopFile, 'utf8') !== desktop) {
      fs.writeFileSync(desktopFile, desktop, { mode: 0o755 });
    }
  } catch (e) {
    console.warn('AppImage integration failed:', e.message);
  }
}

let win = null;
let shareRequest = { id: null, audio: false };

// ---------- Actualizari automate (din release-urile GitHub) ----------
// Merge doar in varianta instalata pe Windows (nu in cea portabila) si in AppImage.
// Pachetele .deb / Flatpak se actualizeaza manual (sau prin managerul de pachete).
let updater = null;
let updateReady = null;
let updateBusy = false;
let lastCheck = 0;
function updatesSupported() {
  if (!app.isPackaged) return false;
  if (process.platform === 'win32') return !process.env.PORTABLE_EXECUTABLE_DIR;
  if (process.platform === 'linux') return !!process.env.APPIMAGE;
  return false;
}
function getUpdater() {
  if (updater || !updatesSupported()) return updater;
  try {
    ({ autoUpdater: updater } = require('electron-updater'));
  } catch (e) {
    console.warn('electron-updater lipseste:', e.message);
    return null;
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  // Doar pentru teste locale: alta sursa de actualizari decat GitHub
  if (process.env.COMS_UPDATE_URL) updater.setFeedURL({ provider: 'generic', url: process.env.COMS_UPDATE_URL });
  const tell = (msg) => win && !win.isDestroyed() && win.webContents.send('update-status', msg);
  updater.on('checking-for-update', () => console.log('[update] verific'));
  updater.on('update-not-available', (i) => console.log('[update] ultima versiune', i?.version));
  updater.on('update-available', (i) => {
    console.log('[update] disponibila', i.version);
    tell({ state: 'downloading', version: i.version });
  });
  updater.on('download-progress', (p) => tell({ state: 'progress', percent: Math.round(p.percent) }));
  updater.on('update-downloaded', (i) => {
    console.log('[update] descarcata', i.version);
    updateReady = i.version;
    tell({ state: 'ready', version: i.version });
  });
  updater.on('error', (err) => {
    console.warn('actualizare:', err?.message);
    // Eroarea conteaza doar daca o descarcare era in curs
    if (updateBusy || !updateReady) tell({ state: 'error' });
  });
  return updater;
}
async function checkForUpdate(manual = false) {
  const base = { supported: updatesSupported(), current: app.getVersion() };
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
    console.warn('verificare actualizare:', e.message);
    // Ultimul release de pe GitHub nu are fisier de actualizare (ex. versiunile
    // publicate inainte de aceasta functie): nu exista nimic nou de instalat.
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
    backgroundColor: '#313338',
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

  // Linkurile din chat se deschid in browserul implicit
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

  // F12 / Ctrl+Shift+I pentru DevTools (depanare)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) {
      win.webContents.toggleDevTools();
    }
  });
}

// Pe Windows, notificarile apar doar daca aplicatia are un ID (acelasi ca in installer)
if (process.platform === 'win32') app.setAppUserModelId('com.coms.app');

app.whenReady().then(() => {
  integrateAppImage();
  const ses = session.defaultSession;

  // Permitem microfon / camera / ecran / notificari
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(['media', 'display-capture', 'notifications', 'fullscreen', 'speaker-selection'].includes(permission));
  });
  ses.setPermissionCheckHandler((_wc, permission) =>
    ['media', 'display-capture', 'notifications', 'fullscreen', 'speaker-selection'].includes(permission)
  );

  // getDisplayMedia() din renderer -> folosim sursa aleasa in selectorul nostru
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

  // Numarul de mesaje necitite pe iconita (Windows: bulina peste iconita din bara de activitati)
  ipcMain.on('set-badge', (_e, req) => {
    const count = Math.max(0, Math.floor(Number(req?.count) || 0));
    try {
      app.setBadgeCount(count);
    } catch {}
    if (process.platform === 'win32' && win && !win.isDestroyed()) {
      const img = count && /^data:image\/png;base64,/.test(String(req?.image)) ? nativeImage.createFromDataURL(req.image) : null;
      win.setOverlayIcon(img, count ? `${count} mesaje necitite` : '');
    }
  });
  // Cat timp (secunde) nu a fost folosit calculatorul: pentru statusul "Plecat" automat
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
    setImmediate(() => getUpdater()?.quitAndInstall(false, true));
    return true;
  });

  createWindow();

  // Cautam actualizari la pornire si apoi la fiecare 4 ore
  setTimeout(() => checkForUpdate(), 15 * 1000);
  setInterval(() => checkForUpdate(), 4 * 60 * 60 * 1000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

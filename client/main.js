// Coms – procesul principal Electron
'use strict';

const { app, BrowserWindow, ipcMain, desktopCapturer, session, shell, Menu } = require('electron');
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

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

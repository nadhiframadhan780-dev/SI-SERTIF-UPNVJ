// Konfigurasi proses utama Electron untuk aplikasi desktop Windows (.msi)
// Menggunakan server HTTP lokal 127.0.0.1 agar seluruh aset Vite, worker PDF, dan IndexedDB berjalan konsisten & persisten.

const { app, BrowserWindow, Menu, ipcMain, shell } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');

const DEFAULT_PORT = 45782;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

let mainWindow = null;
let localServer = null;

function resolveAssetPath(...segments) {
  return path.join(__dirname, '..', ...segments);
}

function resolveAppIcon() {
  const candidates = [
    resolveAssetPath('dist', 'pwa-512x512.png'),
    resolveAssetPath('dist', 'favicon.png'),
    resolveAssetPath('public', 'pwa-512x512.png'),
    resolveAssetPath('public', 'favicon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function startLocalStaticServer() {
  const distDir = resolveAssetPath('dist');
  const distIndex = path.join(distDir, 'index.html');

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === '/api/extract-certificate') {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          error:
            'Mode desktop lokal aktif. Metadata diekstrak dari dokumen lokal atau silakan lengkapi secara manual.',
          code: 'DESKTOP_LOCAL_MODE',
        })
      );
      return;
    }

    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const safeTarget = path.normalize(path.join(distDir, relativePath));

    let fileToServe = null;
    if (safeTarget.startsWith(distDir) && fs.existsSync(safeTarget) && fs.statSync(safeTarget).isFile()) {
      fileToServe = safeTarget;
    } else if (fs.existsSync(distIndex)) {
      fileToServe = distIndex;
    }

    if (!fileToServe) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Build files not found. Jalankan npm run build terlebih dahulu.');
      return;
    }

    const ext = path.extname(fileToServe).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = { 'Content-Type': contentType };
    if (path.basename(fileToServe) === 'version.json' || ext === '.html') {
      headers['Cache-Control'] = 'no-store';
    }

    res.writeHead(200, headers);
    fs.createReadStream(fileToServe).pipe(res);
  });

  return new Promise((resolve, reject) => {
    const tryListen = (port) => {
      const onError = (err) => {
        if (err && err.code === 'EADDRINUSE' && port !== 0) {
          tryListen(0);
          return;
        }
        reject(err);
      };
      server.once('error', onError);
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', onError);
        const addr = server.address();
        resolve({ server, port: typeof addr === 'object' && addr ? addr.port : DEFAULT_PORT });
      });
    };
    tryListen(DEFAULT_PORT);
  });
}

function createWindow(serverUrl) {
  Menu.setApplicationMenu(null);

  const iconPath = resolveAppIcon();
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 960,
    minHeight: 640,
    fullscreen: true,
    frame: false,
    autoHideMenuBar: true,
    show: false,
    title: 'SI-SERTIF UPNVJ',
    ...(iconPath ? { icon: iconPath } : {}),
    backgroundColor: '#FAFBF9',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  // Pastikan judul tab HTML tidak menampilkan bar jendela bawaan OS
  mainWindow.on('page-title-updated', (event) => {
    event.preventDefault();
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    mainWindow.setFullScreen(true);
    mainWindow.show();
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !mainWindow) return;
    if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if (
      (input.control && input.key.toLowerCase() === 'q') ||
      (input.alt && input.key === 'F4')
    ) {
      event.preventDefault();
      app.quit();
    }
  });

  // Buka tautan eksternal di browser default sistem
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(serverUrl);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  ipcMain.handle('desktop:is-fullscreen', () => {
    return mainWindow ? mainWindow.isFullScreen() : true;
  });

  ipcMain.handle('desktop:toggle-fullscreen', () => {
    if (!mainWindow) return true;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });

  ipcMain.handle('desktop:quit-app', () => {
    app.quit();
  });

  app.whenReady().then(async () => {
    const started = await startLocalStaticServer();
    localServer = started.server;
    const appUrl = `http://127.0.0.1:${started.port}/`;
    createWindow(appUrl);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow(appUrl);
      }
    });
  });

  app.on('will-quit', () => {
    if (localServer) {
      try {
        localServer.close();
      } catch {
        // ignore close errors
      }
      localServer = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}

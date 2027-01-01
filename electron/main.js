/**
 * electron/main.js — desktop shell for opencode_change.
 *
 * Runs the existing local HTTP server in-process (src/server.js) and shows
 * the UI in a standalone window — no browser tabs, no address bar. The
 * renderer only ever loads http://127.0.0.1:<port>/ and has no Node access.
 *
 * If a server is already running on the port (e.g. `npm start`), the window
 * simply reuses it instead of failing.
 */
import { app, BrowserWindow, Menu, shell, dialog } from 'electron';
import { startServer } from '../src/server.js';

const PORT = Number(process.env.PORT || 4317);
const APP_URL = `http://127.0.0.1:${PORT}/`;

let win = null;

app.setAppUserModelId('com.pedrosousa.opencodechange');

async function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    title: 'opencode_change',
    backgroundColor: '#111318',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);

  // The UI is fully local: never let this window navigate or pop up elsewhere.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(APP_URL)) event.preventDefault();
  });

  win.on('closed', () => {
    win = null;
  });

  await win.loadURL(APP_URL);
}

// One window only: a second launch focuses the existing one.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const { port, reused } = await startServer({ port: PORT });
      console.log(
        reused
          ? `desktop: using existing server on http://127.0.0.1:${port}`
          : `desktop: server started on http://127.0.0.1:${port}`,
      );
    } catch (err) {
      dialog.showErrorBox('opencode_change', `Could not start the local server:\n${err.message}`);
      app.quit();
      return;
    }

    await createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
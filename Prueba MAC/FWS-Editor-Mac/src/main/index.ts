import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow } from 'electron';
import { loadMainEnv } from './env';
import { registerIpcHandlers } from './ipc';
import { registerMediaProtocol, registerMediaProtocolScheme } from './media-protocol';

registerMediaProtocolScheme();
app.setName('FWS Editor');

let mainWindow: BrowserWindow | null = null;

function appendDiagnosticLog(label: string, detail: unknown): void {
  try {
    const logPath = path.join(app.getPath('userData'), 'fws-diagnostics.log');
    const text =
      detail instanceof Error ? detail.stack || detail.message : String(detail);
    fs.appendFileSync(
      logPath,
      `[${new Date().toISOString()}] ${label}: ${text}\n`,
      'utf-8'
    );
  } catch {
    // ignore log failures
  }
}

process.on('uncaughtException', (err) => {
  appendDiagnosticLog('uncaughtException', err);
});

process.on('unhandledRejection', (reason) => {
  appendDiagnosticLog('unhandledRejection', reason);
});

function loadRendererContent(win: BrowserWindow): void {
  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1080,
    minHeight: 720,
    backgroundColor: '#0D0B14',
    show: false,
    title: 'FWS Editor',
    autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    appendDiagnosticLog(
      'render-process-gone',
      `${details.reason} (exitCode=${details.exitCode})`
    );
    if (mainWindow && !mainWindow.isDestroyed()) {
      loadRendererContent(mainWindow);
    }
  });

  mainWindow.on('unresponsive', () => {
    appendDiagnosticLog('window-unresponsive', 'Main renderer became unresponsive');
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  loadRendererContent(mainWindow);
}

app.whenReady().then(() => {
  loadMainEnv();
  registerMediaProtocol();
  registerIpcHandlers(app.getVersion(), () => mainWindow);
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

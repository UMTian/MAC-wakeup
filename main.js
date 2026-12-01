const {
  app,
  BrowserWindow,
  ipcMain,
  powerSaveBlocker
} = require('electron');

const path = require('path');

let mainWindow = null;
let blockerId = null;
let expiryTimer = null;
let expiresAt = null;

function stopKeepAwake() {
  if (expiryTimer) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }

  expiresAt = null;

  if (blockerId !== null) {
    if (powerSaveBlocker.isStarted(blockerId)) {
      powerSaveBlocker.stop(blockerId);
    }
    blockerId = null;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 850,
    minWidth: 520,
    minHeight: 650,
    autoHideMenuBar: true,
    backgroundColor: '#0b1020',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile('index.html');

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('keep-awake:start', (event, durationSeconds = 0) => {
  const seconds = Math.max(0, Number(durationSeconds) || 0);

  if (blockerId === null || !powerSaveBlocker.isStarted(blockerId)) {
    blockerId = powerSaveBlocker.start('prevent-display-sleep');
  }

  if (expiryTimer) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }

  expiresAt = seconds > 0 ? Date.now() + seconds * 1000 : null;

  if (seconds > 0) {
    expiryTimer = setTimeout(() => {
      stopKeepAwake();

      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send('keep-awake:expired');
      }
    }, seconds * 1000);
  }

  return {
    active: blockerId !== null && powerSaveBlocker.isStarted(blockerId),
    expiresAt
  };
});

ipcMain.handle('keep-awake:stop', () => {
  stopKeepAwake();
  return { active: false, expiresAt: null };
});

ipcMain.handle('keep-awake:status', () => ({
  active: blockerId !== null && powerSaveBlocker.isStarted(blockerId),
  expiresAt
}));

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  stopKeepAwake();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

'use strict';

const { app, BrowserWindow } = require('electron');
const { registerIpc } = require('./ipc');
const { createWindow } = require('./window');
const { useLegacyUserDataPath } = require('./config');

// Electron otherwise changes its userData directory with the package name.
useLegacyUserDataPath();

app.whenReady().then(() => {
  registerIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

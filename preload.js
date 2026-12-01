const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('keepAwake', {
  start: (durationSeconds) =>
    ipcRenderer.invoke('keep-awake:start', durationSeconds),

  stop: () =>
    ipcRenderer.invoke('keep-awake:stop'),

  status: () =>
    ipcRenderer.invoke('keep-awake:status'),

  onExpired: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('keep-awake:expired', listener);

    return () => {
      ipcRenderer.removeListener('keep-awake:expired', listener);
    };
  }
});

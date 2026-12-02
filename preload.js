
const { contextBridge, ipcRenderer } = require('electron');

// ==========================================
// KEEP AWAKE API
// ==========================================

contextBridge.exposeInMainWorld('keepAwake', {
  start: (durationSeconds) =>
    ipcRenderer.invoke(
      'keep-awake:start',
      durationSeconds
    ),

  stop: () =>
    ipcRenderer.invoke('keep-awake:stop'),

  status: () =>
    ipcRenderer.invoke('keep-awake:status'),

  onExpired: (callback) => {
    if (typeof callback !== 'function') {
      throw new TypeError('Callback must be a function.');
    }

    const listener = () => callback();

    ipcRenderer.on('keep-awake:expired', listener);

    return () => {
      ipcRenderer.removeListener(
        'keep-awake:expired',
        listener
      );
    };
  }
});

// ==========================================
// SHOW ACTIVITY API
// ==========================================

contextBridge.exposeInMainWorld('showActivity', {
  // Start a new activity session.
  // options will contain selected activities
  // and selected application previews.

  start: (options) =>
    ipcRenderer.invoke(
      'show-activity:start',
      options
    ),

  // Stop the current activity session.

  stop: () =>
    ipcRenderer.invoke(
      'show-activity:stop'
    ),

  // Get the current activity session status.

  status: () =>
    ipcRenderer.invoke(
      'show-activity:status'
    ),

  // Listen for activity status updates.

  onStatus: (callback) => {
    if (typeof callback !== 'function') {
      throw new TypeError('Callback must be a function.');
    }

    const listener = (_event, status) => {
      callback(status);
    };

    ipcRenderer.on(
      'show-activity:status-changed',
      listener
    );

    // Return an unsubscribe function.

    return () => {
      ipcRenderer.removeListener(
        'show-activity:status-changed',
        listener
      );
    };
  }
});

// ==========================================
// ACTIVITY ENGINE API
// ==========================================

contextBridge.exposeInMainWorld('activityEngine', {
  start: (options) => ipcRenderer.invoke('activity:start', options),
  stop: () => ipcRenderer.invoke('activity:stop'),
  status: () => ipcRenderer.invoke('activity:status')
});

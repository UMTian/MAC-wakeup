# KeepAwake — Project Context

## Overview
**KeepAwake** is a lightweight, offline-first Windows desktop application built with **Electron** (`^40.10.6`) and packaged with **electron-builder** (`^26.18.0`). Its sole purpose is to prevent a Windows computer's display from turning off and the system from entering normal sleep while active, optionally for a user-selected duration.

- **App Name:** KeepAwake (`com.keepawake.desktop`)
- **Version:** `1.0.0`
- **Platform:** Windows (NSIS installer target)
- **Architecture:** Single-window Electron app using `contextIsolation: true` and `nodeIntegration: false`, with a clean IPC bridge between the main process and a self-contained HTML/CSS/JS renderer.

---

## Project Structure

| File | Purpose |
| :--- | :--- |
| `main.js` | Electron main process. Manages the `BrowserWindow`, owns `powerSaveBlocker` (`prevent-display-sleep`), enforces the optional expiration timer, and handles IPC channels. |
| `preload.js` | Electron preload script. Uses `contextBridge.exposeInMainWorld` to expose `window.keepAwake` safely to the renderer. |
| `index.html` | Single-file renderer UI (HTML, inline `<style>`, and inline `<script>`). Renders the dark-themed status orb, duration selector, toggle button, countdown, and toast notifications. |
| `package.json` | Project metadata, `start` / `build` scripts, Electron & `electron-builder` devDependencies, and NSIS build configuration. |
| `README.txt` | Short setup and testing notes from the project's migration/setup. |
| `icon.io` | Application icon file in the project root. |
| `dist/` | Build output directory containing `KeepAwake Setup 1.0.0.exe` and `win-unpacked/`. |

---

## How It Works

### 1. Main Process (`main.js`)
- **Window:** Creates a `900x850` (min `520x650`) `BrowserWindow` with `autoHideMenuBar: true`, `#0b1020` background, `contextIsolation: true`, and `nodeIntegration: false`.
- **Power Management:** Uses Electron's `powerSaveBlocker.start('prevent-display-sleep')` and `powerSaveBlocker.stop(blockerId)`.
- **Timer Ownership:** The main process owns `expiryTimer` (`setTimeout`) and `expiresAt` (epoch ms) so that timed sessions still expire reliably even when the window is minimized.
- **Lifecycle:**
  - `before-quit` calls `stopKeepAwake()` to release any active power blocker and clear timers.
  - `window-all-closed` calls `app.quit()`.

### 2. IPC Contract (`preload.js` ↔ `main.js`)
`window.keepAwake` exposes four methods:

| Method | IPC Channel | Arguments / Return |
| :--- | :--- | :--- |
| `start(durationSeconds)` | `keep-awake:start` (invoke) | `durationSeconds` (`0` = no limit). Returns `{ active: boolean, expiresAt: number \| null }`. |
| `stop()` | `keep-awake:stop` (invoke) | Stops blocker & timer. Returns `{ active: false, expiresAt: null }`. |
| `status()` | `keep-awake:status` (invoke) | Returns current `{ active: boolean, expiresAt: number \| null }`. |
| `onExpired(callback)` | `keep-awake:expired` (on) | Fires when the main-process timer expires. Returns an unsubscribe function. |

### 3. Renderer (`index.html`)
- **UI Elements:** Dark-mode card layout with an animated status orb, state label (`KeepAwake is ON` / `You're not keeping awake`), duration `<select>` (`0` = Until I stop, `1800` = 30m, `3600` = 1h, `7200` = 2h, `14400` = 4h), primary toggle button, wake lock & time-remaining details, and a toast banner.
- **State Sync:** On load, calls `window.keepAwake.status()` to sync with the main process. Uses a `500ms` `setInterval` to update the countdown display while active.

---

## Commands

```bash
# Install dependencies
npm install

# Run the app in development
npm start

# Build Windows NSIS installer into dist/
npm run build
```

---

## Known Limitations & Notes
- **OS Behavior:** `prevent-display-sleep` cannot override forced system hibernation policies, shutdown, or sleep triggered by closing a laptop lid.
- **No External Dependencies:** Zero runtime `dependencies`; all UI styling and logic live inline in `index.html`.

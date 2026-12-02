
const {
  app,
  BrowserWindow,
  ipcMain,
  powerSaveBlocker,
  systemPreferences,
  powerMonitor,
  shell
} = require('electron');

const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';

let mainWindow = null;
let blockerId = null;
let expiryTimer = null;
let expiresAt = null;

// ==========================================
// KEEP AWAKE: Stop power blocker and timer
// ==========================================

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

// ==========================================
// CREATE APPLICATION WINDOW
// ==========================================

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

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ==========================================
// KEEP AWAKE: START
// ==========================================

ipcMain.handle('keep-awake:start', (event, durationSeconds = 0) => {
  const seconds = Math.max(
    0,
    Number(durationSeconds) || 0
  );

  if (
    blockerId === null ||
    !powerSaveBlocker.isStarted(blockerId)
  ) {
    blockerId = powerSaveBlocker.start(
      'prevent-display-sleep'
    );
  }

  if (expiryTimer) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }

  expiresAt = seconds > 0
    ? Date.now() + seconds * 1000
    : null;

  if (seconds > 0) {
    expiryTimer = setTimeout(() => {
      stopKeepAwake();

      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send('keep-awake:expired');
      }
    }, seconds * 1000);
  }

  return {
    active:
      blockerId !== null &&
      powerSaveBlocker.isStarted(blockerId),

    expiresAt
  };
});

// ==========================================
// KEEP AWAKE: STOP
// ==========================================

ipcMain.handle('keep-awake:stop', () => {
  stopKeepAwake();

  return {
    active: false,
    expiresAt: null
  };
});

// ==========================================
// KEEP AWAKE: STATUS
// ==========================================

ipcMain.handle('keep-awake:status', () => {
  return {
    active:
      blockerId !== null &&
      powerSaveBlocker.isStarted(blockerId),

    expiresAt
  };
});

// ==========================================
// APPLICATION LIFECYCLE
// ==========================================

app.whenReady().then(() => {
  createWindow();

  // macOS: Reopen the window when the user
  // clicks the application icon in the Dock.

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Release power management resources when quitting.

app.on('before-quit', () => {
  stopKeepAwake();
  stopActivityEngine();
});

// Windows/Linux: Quit when the last window closes.
// macOS: Keep the application running in the Dock.

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// ==========================================
// WINDOWS ACTIVITY AUTOMATION ENGINE
// ==========================================

let psProcess = null;
let activityTimers = [];
let activeChildProcs = new Set();
let activityRunning = false;
let lastBotInputAt = 0;

function isUserActive() {
  // If input happened recently and wasn't from our bot, user is using the PC
  const idleSec = powerMonitor.getSystemIdleTime();
  const msSinceBot = Date.now() - lastBotInputAt;
  return idleSec < 5 && msSinceBot > 1500;
}

function ensurePowerShell() {
  if (psProcess && !psProcess.killed) return psProcess;

  psProcess = spawn('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-Command', '-'
  ], {
    stdio: ['pipe', 'ignore', 'ignore'],
    windowsHide: true
  });

  const initScript = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public struct POINT { public int X; public int Y; }
public class WinInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
}
"@
$wshell = New-Object -ComObject WScript.Shell
`;
  psProcess.stdin.write(initScript + '\n');
  psProcess.on('error', () => { psProcess = null; });
  psProcess.on('exit', () => { psProcess = null; });
  return psProcess;
}

function runMacScript(script, lang = 'AppleScript') {
  if (!activityRunning) return;
  const args = lang === 'JavaScript' ? ['-l', 'JavaScript', '-e', script] : ['-e', script];
  const child = execFile('osascript', args, () => {
    activeChildProcs.delete(child);
  });
  activeChildProcs.add(child);
  child.on('error', () => activeChildProcs.delete(child));
}

function runPsCommand(cmd) {
  const ps = ensurePowerShell();
  if (ps && ps.stdin.writable) {
    ps.stdin.write(cmd + '\n');
  }
}

function escapeSendKeys(text) {
  return text.replace(/([+^%~(){}[\]])/g, '{$1}');
}

const APP_TEMPLATES = {
  notepad: {
    ext: '.txt',
    title: 'Notepad',
    exe: 'notepad.exe',
    text: `Things to Remember
- Follow up with pending clients.
- Review project deadlines every Monday.
- Send invoices before the due date.
- Update customer records regularly.
- Never miss scheduled meetings.
- Check emails at the start of the day.
- Keep important documents organized.
- Confirm appointments one day earlier.
- Review monthly sales targets.
- Back up important company data.
`
  },
  word: {
    ext: '.docx',
    title: 'Word',
    exe: 'winword.exe',
    text: `# KeepAwake - Technical Documentation

Version: 1.0
Application Type: Desktop Utility
Technology: HTML, CSS, JavaScript, Electron

1. Application Overview
KeepAwake is a desktop utility designed to prevent a computer from entering sleep or idle mode by simulating periodic user activity.
Users can start or stop activity simulation through a simple interface.

2. Data Flow
USER -> USER INTERFACE -> EVENT HANDLERS -> ACTIVITY MANAGER -> TEMPORARY FILE MANAGER -> SIMULATED ACTIVITY -> SYSTEM REMAINS ACTIVE

3. Main Functions
- startActivity(): Starts the activity simulation.
- stopActivity(): Stops all running activity processes.
- createTemporaryFiles(): Creates demonstration files temporarily.
- simulateTyping(): Simulates typing activity in a supported application.
- updateStatus(): Updates the user interface.
- cleanupTemporaryFiles(): Removes temporary application-generated files.
`
  },
  excel: {
    ext: '.csv',
    title: 'Excel',
    exe: 'excel.exe',
    text: `Customer ID\tName\tCompany\tEmail\tPhone\tLead Source\tStatus\tDeal Value (PKR)
CUS-001\tAli Ahmed\tTechVision\tali@techvision.com\t0301-1234567\tLinkedIn\tQualified\t150,000
CUS-002\tSara Khan\tBright Solutions\tsara@bright.com\t0302-2345678\tWebsite\tNew Lead\t85,000
CUS-003\tUsman Malik\tNextGen Ltd\tusman@nextgen.com\t0303-3456789\tReferral\tNegotiation\t250,000
CUS-004\tAyesha Noor\tDigital Hub\tayesha@hub.com\t0304-4567890\tFacebook\tContacted\t65,000
CUS-005\tHamza Tariq\tAlpha Systems\thamza@alpha.com\t0305-5678901\tGoogle Ads\tConverted\t320,000
CUS-006\tZainab Ali\tCloudTech\tzainab@cloud.com\t0306-6789012\tLinkedIn\tQualified\t180,000
CUS-007\tBilal Shah\tSmartWorks\tbilal@smart.com\t0307-7890123\tWebsite\tLost\t45,000
CUS-008\tHira Aslam\tWebCraft\thira@webcraft.com\t0308-8901234\tReferral\tNew Lead\t110,000
CUS-009\tAhmed Raza\tSoftEdge\tahmed@softedge.com\t0309-9012345\tCold Call\tNegotiation\t210,000
CUS-010\tFatima Iqbal\tDataSphere\tfatima@data.com\t0310-0123456\tGoogle Ads\tConverted\t400,000
`
  },
  vscode: {
    ext: '.py',
    title: 'Visual Studio Code',
    exe: 'code',
    text: `import json
import os
from datetime import datetime, timedelta

class LibraryManagementSystem:

    def __init__(self, database_file="library_data.json"):
        self.database_file = database_file
        self.books = []
        self.members = []
        self.transactions = []
        self.load_data()

    def load_data(self):
        if os.path.exists(self.database_file):
            try:
                with open(self.database_file, "r") as file:
                    data = json.load(file)
                    self.books = data.get("books", [])
                    self.members = data.get("members", [])
                    self.transactions = data.get("transactions", [])
            except (json.JSONDecodeError, OSError):
                print("Unable to load database. Starting fresh.")
`
  }
};

function stopActivityEngine() {
  activityRunning = false;
  activityTimers.forEach(clearTimeout);
  activityTimers = [];
  activeChildProcs.forEach((child) => {
    try { child.kill('SIGKILL'); } catch (_) { }
  });
  activeChildProcs.clear();
  if (psProcess && !psProcess.killed) {
    psProcess.kill();
    psProcess = null;
  }
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

ipcMain.handle('activity:start', (event, { activities = [], applications = [], typingText = '' } = {}) => {
  stopActivityEngine();
  if (!activities.length) return { running: false };

  activityRunning = true;
  if (isWin) ensurePowerShell();
  if (isMac && !systemPreferences.isTrustedAccessibilityClient(false)) {
    systemPreferences.isTrustedAccessibilityClient(true);
  }

  if (activities.includes('cursor')) {
    let macX = 400;
    let macY = 400;
    const scheduleCursor = () => {
      if (!activityRunning) return;
      const dx = randomInt(-180, 180);
      const dy = randomInt(-180, 180);
      if (isWin) {
        runPsCommand(`$p = New-Object POINT; [WinInput]::GetCursorPos([ref]$p) | Out-Null; [WinInput]::SetCursorPos($p.X + (${dx}), $p.Y + (${dy})) | Out-Null`);
      } else if (isMac) {
        macX = Math.max(80, Math.min(1200, macX + dx));
        macY = Math.max(80, Math.min(750, macY + dy));
        runMacScript(`ObjC.import('CoreGraphics'); $.CGWarpMouseCursorPosition($.CGPointMake(${macX}, ${macY}));`, 'JavaScript');
      }
      const timer = setTimeout(scheduleCursor, randomInt(1000, 2400));
      activityTimers.push(timer);
    };
    scheduleCursor();
  }

  if (activities.includes('scroll')) {
    const scheduleScroll = () => {
      if (!activityRunning) return;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const steps = randomInt(1, 4);
      if (isWin) {
        const delta = dir * 120;
        for (let i = 0; i < steps; i++) {
          runPsCommand(`[WinInput]::mouse_event(0x0800, 0, 0, ${delta}, [UIntPtr]::Zero)`);
        }
      } else if (isMac) {
        const keyCode = dir > 0 ? 126 : 125; // Up / Down arrow key
        runMacScript(`tell application "System Events" to repeat ${steps} times\nkey code ${keyCode}\nend repeat`);
      }
      const timer = setTimeout(scheduleScroll, randomInt(1500, 3500));
      activityTimers.push(timer);
    };
    scheduleScroll();
  }

  if (activities.includes('typing') && applications.length > 0) {
    const sessionDir = path.join(app.getPath('documents'), 'KeepAwake-Sessions');
    if (!fs.existsSync(sessionDir)) {
      fs.mkdirSync(sessionDir, { recursive: true });
    }

    const stamp = Date.now();
    applications.forEach((appKey) => {
      const cfg = APP_TEMPLATES[appKey];
      if (!cfg) return;
      const filePath = path.join(sessionDir, `session-${stamp}${cfg.ext}`);
      fs.writeFileSync(filePath, '', 'utf8');
      const safePath = filePath.replace(/'/g, "''");
      if (isWin) {
        if (appKey === 'word' || appKey === 'excel') {
          const webUrl = appKey === 'word' ? 'https://docs.new' : 'https://sheets.new';
          // Priority 1: MS Word/Excel -> Priority 2: Google Docs/Sheets -> Priority 3: Compatible local app (WPS/ONLYOFFICE/default)
          runPsCommand(`if (Get-Command '${cfg.exe}' -ErrorAction SilentlyContinue) { Start-Process '${cfg.exe}' -ArgumentList '"${safePath}"' -WindowStyle Maximized -ErrorAction SilentlyContinue } else { Start-Process '${webUrl}' -ErrorAction SilentlyContinue }`);
        } else {
          runPsCommand(`if (Get-Command '${cfg.exe}' -ErrorAction SilentlyContinue) { Start-Process '${cfg.exe}' -ArgumentList '"${safePath}"' -WindowStyle Maximized -ErrorAction SilentlyContinue } else { Start-Process '"${safePath}"' -WindowStyle Maximized -ErrorAction SilentlyContinue }`);
        }
      } else if (isMac) {
        const macApps = { notepad: 'TextEdit', word: 'Microsoft Word', excel: 'Microsoft Excel', vscode: 'Visual Studio Code' };
        const appName = macApps[appKey] || 'TextEdit';
        execFile('open', ['-a', appName, filePath], (err) => {
          if (err && (appKey === 'word' || appKey === 'excel')) {
            // Priority 2: Google Docs / Google Sheets
            shell.openExternal(appKey === 'word' ? 'https://docs.new' : 'https://sheets.new');
          } else if (err) {
            // Priority 3: Other compatible app
            execFile('open', [filePath], () => { });
          }
        });
      }
    });

    let charIdx = 0;
    let appIdx = 0;
    let lastApp = null;
    const scheduleType = () => {
      if (!activityRunning) return;
      if (isUserActive()) {
        // User is actively using mouse/keyboard — pause until idle for 5-6s
        const timer = setTimeout(scheduleType, 1000);
        activityTimers.push(timer);
        return;
      }
      lastBotInputAt = Date.now();
      const appKey = applications[appIdx % applications.length];
      const cfg = APP_TEMPLATES[appKey];
      if (!cfg) return;

      if (lastApp !== appKey) {
        lastApp = appKey;
        if (isWin) {
          if (appKey === 'word' || appKey === 'excel') {
            runPsCommand(`if (-not $wshell.AppActivate('${cfg.title}')) { if (-not $wshell.AppActivate('WPS')) { $wshell.AppActivate('ONLYOFFICE') | Out-Null } }`);
          } else {
            runPsCommand(`$wshell.AppActivate('${cfg.title}') | Out-Null`);
          }
        }
      }

      // Occasionally act like a human: backspace 1-2 chars and retype
      if (charIdx > 3 && Math.random() < 0.08) {
        const backCount = randomInt(1, 2);
        charIdx = Math.max(0, charIdx - backCount);
        for (let b = 0; b < backCount; b++) {
          if (isWin) {
            runPsCommand(`[System.Windows.Forms.SendKeys]::SendWait('{BACKSPACE}')`);
          } else if (isMac) {
            runMacScript(`tell application "System Events" to key code 51`);
          }
        }
      } else {
        const content = cfg.text;
        const ch = content[charIdx % content.length];
        charIdx++;
        if (charIdx % content.length === 0) appIdx++;

        if (isWin) {
          const safeChar = ch === '\n' ? '{ENTER}' : ch === '\t' ? '{TAB}' : escapeSendKeys(ch).replace(/'/g, "''");
          runPsCommand(`[System.Windows.Forms.SendKeys]::SendWait('${safeChar}')`);
        } else if (isMac) {
          if (ch === '\n') {
            runMacScript(`tell application "System Events" to key code 36`);
          } else if (ch === '\t') {
            runMacScript(`tell application "System Events" to key code 48`);
          } else {
            const macChar = ch.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            runMacScript(`tell application "System Events" to keystroke "${macChar}"`);
          }
        }
      }

      const nextDelay = isMac
        ? (Math.random() < 0.1 ? randomInt(900, 1400) : randomInt(500, 850))
        : (Math.random() < 0.1 ? randomInt(600, 1100) : randomInt(120, 320));
      const timer = setTimeout(scheduleType, nextDelay);
      activityTimers.push(timer);
    };

    const startDelay = setTimeout(scheduleType, 2500);
    activityTimers.push(startDelay);
  }

  return { running: activityRunning };
});

ipcMain.handle('activity:stop', () => {
  stopActivityEngine();
  return { running: false };
});

ipcMain.handle('activity:status', () => ({
  running: activityRunning
}));

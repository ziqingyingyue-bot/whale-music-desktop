'use strict';
const { app, BrowserWindow, ipcMain, shell, nativeTheme, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { start } = require('./server');

// 某些机器上 Chromium 沙箱会崩（0x80000003），先尝试关闭沙箱，避免双击无反应
const LOG = process.env.WHALE_LOG || path.join(require('os').tmpdir(), 'whale-electron.log');
function log(...a) {
  try { fs.appendFileSync(LOG, '[' + new Date().toISOString() + '] ' + a.map(x => (x && x.stack) || String(x)).join(' ') + '\n'); } catch {}
}

process.on('uncaughtException', (e) => log('UNCAUGHT', e));
process.on('unhandledRejection', (e) => log('UNHANDLED', e));

let mainWindow = null;
let aiChatWindow = null;
let serverInfo = null;

/**
 * 选一个「真正能写」的数据目录。
 *
 * 背景：某些机器/安全软件会拒绝对 %APPDATA%\whale-music-desktop 的写入
 * （Chromium 日志：Failed to create directory ... 拒绝访问 (0x5)），
 * 连锁反应是单实例锁建不了 → Chromium 直接 STATUS_BREAKPOINT 退出（0x80000003），
 * 表现就是双击没反应、没有任何日志。
 *
 * 所以这里逐个试：能创建目录并能写入探测文件的才用。
 */
function pickUserDataDir() {
  const os = require('os');
  const candidates = [];

  try {
    candidates.push(path.join(app.getPath('appData'), 'whale-music-desktop'));
  } catch {}
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'WhaleMusicDesktop'));
  }
  // 便携模式：放在程序目录下（U 盘/免安装也适用）
  candidates.push(path.join(path.dirname(process.execPath), 'userdata'));
  candidates.push(path.join(os.tmpdir(), 'WhaleMusicDesktop'));
  try {
    candidates.push(path.join(os.homedir(), 'WhaleMusicDesktop'));
  } catch {}

  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const probe = path.join(dir, '.write-test-' + Date.now());
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
      return dir;
    } catch {}
  }
  return candidates[candidates.length - 1];
}

// 数据目录必须在「单实例锁」之前确定，否则锁会用默认路径
const USER_DATA_DIR = pickUserDataDir();
app.setPath('userData', USER_DATA_DIR);
try {
  // 缓存/网络数据也放到同一个可写目录，避免再次 0x5
  app.setPath('sessionData', path.join(USER_DATA_DIR, 'session'));
} catch {}
log('boot', 'electron=' + process.versions.electron, 'userData=' + USER_DATA_DIR, 'argv=' + JSON.stringify(process.argv.slice(1)));

/**
 * 单实例锁。
 *
 * 不能用 app.requestSingleInstanceLock() 的话就直接退出——它在某些机器上
 * 会因为「无法创建锁文件（错误码 5 = 拒绝访问）」返回 false，表现为
 * 双击没反应、进程秒退、没有任何日志。
 *
 * 这里改成自己维护 pid 文件：
 *  - 能读到 pid 且进程还活着 → 认为已有实例，退出
 *  - 读不到 / 进程已死 / 没权限写 → 当作没有实例，继续启动（宁可多开也别打不开）
 */
function acquireInstanceLock() {
  const dir = app.getPath('userData');
  const pidFile = path.join(dir, 'instance.pid');

  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {}

  try {
    const old = Number(String(fs.readFileSync(pidFile, 'utf8')).trim());
    if (old && old !== process.pid) {
      let alive = false;
      try {
        process.kill(old, 0);
        alive = true;
      } catch (e) {
        alive = e && e.code === 'EPERM';
      }
      if (alive) {
        log('LOCK_BUSY', 'another instance pid=' + old);
        return { ok: false, pid: old };
      }
    }
  } catch {}

  try {
    fs.writeFileSync(pidFile, String(process.pid));
  } catch (e) {
    log('LOCK_WRITE_FAIL', e); // 写不了也继续跑
  }

  app.on('will-quit', () => {
    try {
      const cur = Number(String(fs.readFileSync(pidFile, 'utf8')).trim());
      if (cur === process.pid) fs.unlinkSync(pidFile);
    } catch {}
  });

  return { ok: true };
}

const lock = acquireInstanceLock();
if (!lock.ok) {
  app.exit(0);
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

app.setAppUserModelId('com.whale.music.desktop');

async function createWindow() {
  // 与轻量版共用同一份用户数据：%LOCALAPPDATA%\WhaleMusic\data
  // （以前用 userData\data，导致桌面版和轻量版各存一份、删程序就丢）
  if (!process.env.WHALE_DATA_DIR) {
    const base = process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'WhaleMusic')
      : app.getPath('userData');
    process.env.WHALE_DATA_DIR = path.join(base, 'data');
  }
  if (!serverInfo) serverInfo = await start(0);

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1020,
    minHeight: 640,
    show: false,
    frame: false,
    backgroundColor: '#f2f6ff',
    title: '鲸鱼音乐',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.loadURL(serverInfo.url);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // 开发用：WHALE_SHOT=<png路径> 时截图后退出（不影响正常启动）
  if (process.env.WHALE_SHOT) {
    mainWindow.webContents.once('did-finish-load', async () => {
      const wait = Number(process.env.WHALE_SHOT_DELAY || 6000);
      log('did-finish-load');
      await new Promise((r) => setTimeout(r, wait));
      try {
        if (process.env.WHALE_SHOT_JS) {
          await mainWindow.webContents.executeJavaScript(process.env.WHALE_SHOT_JS);
          await new Promise((r) => setTimeout(r, 1500));
        }
        const img = await mainWindow.webContents.capturePage();
        fs.writeFileSync(process.env.WHALE_SHOT, img.toPNG());
        log('shot saved', process.env.WHALE_SHOT);
        console.log('SHOT_OK', process.env.WHALE_SHOT);
      } catch (e) {
        console.error('SHOT_FAIL', e);
      }
      app.quit();
    });
  }

  const emitState = () =>
    mainWindow?.webContents.send('win:state', {
      maximized: mainWindow.isMaximized(),
      fullscreen: mainWindow.isFullScreen(),
    });

  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
    mainWindow.on(ev, emitState);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // 外部链接交给系统浏览器
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

/**
 * AI 陪伴聊天窗口：独立的桌面浮窗（QQ 私聊风格）。
 * 不挂在主窗口里面 —— 主窗口最小化 / 被挡住时也能弹出来，并置顶显示。
 * 页面以 ?ai=1 打开，只渲染聊天浮窗本身。
 */
async function openAiChatWindow() {
  try {
    if (!serverInfo) serverInfo = await start(0);
    if (aiChatWindow && !aiChatWindow.isDestroyed()) {
      if (aiChatWindow.isMinimized()) aiChatWindow.restore();
      aiChatWindow.show();
      aiChatWindow.focus();
      return { ok: true, focused: true };
    }
    const base = String(serverInfo.url || '').replace(/\/+$/, '');
    aiChatWindow = new BrowserWindow({
      width: 440,
      height: 640,
      minWidth: 340,
      minHeight: 420,
      show: false,
      title: '和鲸鱼聊天',
      icon: path.join(__dirname, 'assets', 'icon.ico'),
      backgroundColor: '#f6f9ff',
      autoHideMenuBar: true,
      alwaysOnTop: true,
      resizable: true,
      minimizable: true,
      maximizable: false,
      fullscreenable: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });
    aiChatWindow.setMenuBarVisibility(false);
    aiChatWindow.loadURL(base + '/?ai=1');
    aiChatWindow.once('ready-to-show', () => {
      try {
        aiChatWindow.show();
        aiChatWindow.focus();
      } catch {}
    });
    aiChatWindow.on('closed', () => { aiChatWindow = null; });
    aiChatWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    return { ok: true };
  } catch (e) {
    log('AI_CHAT_WIN_FAIL', e);
    return { ok: false, error: String((e && e.message) || e) };
  }
}
ipcMain.handle('ai:open-chat', () => openAiChatWindow());

ipcMain.handle('win:minimize', () => mainWindow?.minimize());
ipcMain.handle('win:maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});
ipcMain.handle('win:close', () => mainWindow?.close());
ipcMain.handle('win:isMaximized', () => mainWindow?.isMaximized() ?? false);
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('shell:open', (_e, url) => {
  if (/^https?:/.test(String(url))) shell.openExternal(String(url));
});

log('lock ok');

app.whenReady().then(async () => {
  log('ready');
  nativeTheme.themeSource = 'light';
  try {
    await createWindow();
    log('window created');
  } catch (e) {
    log('CREATE_FAIL', e);
    dialog.showErrorBox('鲸鱼音乐启动失败', String((e && e.message) || e));
    app.quit();
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});





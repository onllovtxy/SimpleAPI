const { app, BrowserWindow, ipcMain, net, screen, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;

function createWindow() {
  // 按当前屏幕工作区收敛窗口尺寸，避免高缩放比例下窗口超出屏幕
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1280, workArea.width),
    height: Math.min(820, workArea.height),
    show: false,
    minWidth: 720,
    minHeight: 520,
    center: true,
    backgroundColor: '#f7f7f8',
    // 隐藏系统标题栏，改为与页面同色的顶栏（保留原生窗口按钮）
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#ffffff',
      symbolColor: '#1f1f23',
      height: 48,
    },
    title: 'SimpleAPI',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.removeMenu();
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'index.html'));
}

function describeError(err) {
  const parts = [];
  const msg = err && err.message ? err.message : String(err);
  parts.push(msg);
  const cause = err && err.cause;
  if (cause) {
    const detail = cause.code || cause.message;
    if (detail && detail !== msg) parts.push(`(${detail})`);
  }
  return parts.join(' ');
}

// 请求在主进程用 Node 的 fetch 发出：不受浏览器同源策略 / CORS 限制
ipcMain.handle('http:request', async (_event, payload) => {
  const started = Date.now();
  try {
    const { method = 'GET', url, headers = {}, body } = payload || {};
    if (!url || !/^https?:\/\//i.test(url)) {
      return { error: '请输入以 http:// 或 https:// 开头的完整 URL' };
    }

    const init = { method, headers, redirect: 'follow' };
    if (body !== undefined && body !== null && body !== '') init.body = body;

    // net.fetch 走 Chromium 网络栈：跟随系统代理、使用系统证书库，且不涉及页面同源策略
    const res = await net.fetch(url, init);
    const buf = Buffer.from(await res.arrayBuffer());
    const elapsed = Date.now() - started;

    const contentType = res.headers.get('content-type') || '';
    let charset = 'utf-8';
    const m = /charset\s*=\s*"?([^";]+)"?/i.exec(contentType);
    if (m) charset = m[1].trim();

    let text;
    try {
      text = new TextDecoder(charset).decode(buf);
    } catch {
      text = buf.toString('utf8');
    }

    return {
      status: res.status,
      statusText: res.statusText,
      headers: Object.fromEntries(res.headers.entries()),
      body: text,
      size: buf.length,
      time: elapsed,
      finalUrl: res.url,
    };
  } catch (err) {
    return { error: describeError(err), time: Date.now() - started };
  }
});

// ======================= 集合存储 =======================
const configPath = () => path.join(app.getPath('userData'), 'config.json');
const defaultStorageDir = () => path.join(app.getPath('documents'), 'postman');

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

// 旧版本默认目录中的集合迁移到新默认目录
function migrateLegacyCollections(newDir) {
  const legacyDir = path.join(app.getPath('documents'), 'SimpleAPI', 'Collections');
  if (path.resolve(legacyDir) === path.resolve(newDir) || !fs.existsSync(legacyDir)) return;
  let entries = [];
  try {
    entries = fs.readdirSync(legacyDir).filter((f) => f.toLowerCase().endsWith('.json'));
  } catch {
    return;
  }
  for (const file of entries) {
    try {
      const src = path.join(legacyDir, file);
      let target = path.join(newDir, file);
      let i = 2;
      while (fs.existsSync(target)) target = path.join(newDir, `${path.basename(file, '.json')} (${i++}).json`);
      try {
        fs.renameSync(src, target);
      } catch {
        fs.copyFileSync(src, target);
      }
    } catch {
      // 忽略单个文件的迁移失败
    }
  }
}

function getStorageDir() {
  const cfg = readConfig();
  const dir = cfg.storageDir || defaultStorageDir();
  fs.mkdirSync(dir, { recursive: true });
  if (!cfg.storageDir) {
    // 首次运行新版本：迁移旧目录并固定默认路径
    migrateLegacyCollections(dir);
    cfg.storageDir = dir;
    writeConfig(cfg);
  }
  return dir;
}

function safeFileName(name) {
  return String(name || 'Collection')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Collection';
}

function uniquePath(dir, base, ext = '.json') {
  let p = path.join(dir, base + ext);
  let i = 2;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${i++})${ext}`);
  return p;
}

async function loadCollections() {
  const dir = getStorageDir();
  let entries = [];
  try {
    entries = (await fsp.readdir(dir)).filter((f) => f.toLowerCase().endsWith('.json'));
  } catch {
    entries = [];
  }
  const loaded = await Promise.all(entries.map(async (file) => {
    const filePath = path.join(dir, file);
    try {
      const data = JSON.parse(await fsp.readFile(filePath, 'utf8'));
      if (!data || !Array.isArray(data.item)) return null;
      const name = (data.info && data.info.name) || path.basename(file, '.json');
      return { filePath, name, data };
    } catch {
      // 忽略无法解析的 JSON 文件
      return null;
    }
  }));
  const collections = loaded.filter(Boolean);
  collections.sort((a, b) => a.name.localeCompare(b.name));
  return { dir, collections };
}

ipcMain.handle('store:init', () => loadCollections());

ipcMain.handle('store:create', async (_event, payload) => {
  try {
    const { name, data } = payload || {};
    const dir = getStorageDir();
    const filePath = uniquePath(dir, safeFileName(name || (data && data.info && data.info.name)));
    await fsp.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
    return { filePath };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('store:save', async (_event, payload) => {
  try {
    const { filePath, data } = payload || {};
    if (!filePath || !/\.json$/i.test(filePath)) return { error: '无效的集合文件路径' };
    await fsp.mkdir(path.dirname(filePath), { recursive: true });
    await fsp.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('store:remove', async (_event, filePath) => {
  try {
    if (filePath && /\.json$/i.test(filePath)) await fsp.unlink(filePath).catch(() => {});
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('store:rename-file', async (_event, payload) => {
  try {
    const { filePath, name } = payload || {};
    if (!filePath || !/\.json$/i.test(filePath)) return { error: '无效的集合文件路径' };
    const dir = path.dirname(filePath);
    const base = safeFileName(name);
    let target = path.join(dir, base + '.json');
    if (path.resolve(target) !== path.resolve(filePath)) {
      let i = 2;
      while (fs.existsSync(target)) target = path.join(dir, `${base} (${i++}).json`);
      await fsp.rename(filePath, target);
    }
    return { filePath: target };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('store:set-dir', async (_event, payload) => {
  try {
    const picked = await dialog.showOpenDialog({
      title: '选择集合存储目录',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (picked.canceled || !picked.filePaths[0]) return { canceled: true };

    const newDir = picked.filePaths[0];
    fs.mkdirSync(newDir, { recursive: true });
    const oldDir = getStorageDir();
    const mapping = [];

    if (path.resolve(newDir) !== path.resolve(oldDir)) {
      for (const filePath of (payload && payload.files) || []) {
        try {
          if (!filePath || !fs.existsSync(filePath)) continue;
          const base = path.basename(filePath, '.json');
          let target = path.join(newDir, base + '.json');
          let i = 2;
          while (fs.existsSync(target)) target = path.join(newDir, `${base} (${i++}).json`);
          try {
            await fsp.rename(filePath, target);
          } catch {
            await fsp.copyFile(filePath, target);
            await fsp.unlink(filePath);
          }
          mapping.push({ from: filePath, to: target });
        } catch {
          // 单个文件移动失败时保留原路径，集合仍可继续使用
        }
      }
    }

    const cfg = readConfig();
    cfg.storageDir = newDir;
    writeConfig(cfg);
    return { dir: newDir, mapping };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('store:open-dir', async () => {
  await shell.openPath(getStorageDir());
  return { ok: true };
});

// 冒烟测试会 require 本文件以复用 IPC 处理器，此时不创建主窗口
if (!process.env.API_PLAYGROUND_SMOKE) {
  app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

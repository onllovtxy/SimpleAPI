// 冒烟测试：验证渲染进程通过 IPC 使用主进程发起请求时不受 CORS 限制。
// 用法：npx electron build-tools/smoke.js
process.env.API_PLAYGROUND_SMOKE = '1';

const { app, BrowserWindow } = require('electron');
const http = require('http');
const path = require('path');
const fs = require('fs');
require('../main.js'); // 复用真实的 IPC 请求处理器

const LOG = path.join(__dirname, 'smoke.log');
fs.writeFileSync(LOG, '');
function log(msg) {
  fs.appendFileSync(LOG, msg + '\n');
}

app.disableHardwareAcceleration();

const watchdog = setTimeout(() => {
  log('SMOKE_TEST=FAIL (timeout)');
  app.exit(2);
}, 20000);

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    // 故意不返回任何 Access-Control-Allow-* 头
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      ok: true,
      method: req.method,
      path: req.url,
      xTest: req.headers['x-test'] || null,
      body,
    }));
  });
});

app.whenReady().then(async () => {
  log('step: app ready');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  log('step: server on ' + port);

  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      sandbox: false,
    },
  });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  log('step: page loaded');

  const getRes = await win.webContents.executeJavaScript(
    `window.api.request({ method: 'GET', url: 'http://127.0.0.1:${port}/hello', headers: { 'X-Test': 'cors-free' } })`
  );
  log('GET=' + JSON.stringify(getRes));

  const postRes = await win.webContents.executeJavaScript(
    `window.api.request({ method: 'POST', url: 'http://127.0.0.1:${port}/echo', headers: { 'Content-Type': 'application/json' }, body: '{"a":1}' })`
  );
  log('POST=' + JSON.stringify(postRes));

  const apiType = await win.webContents.executeJavaScript('typeof window.api');
  log('UI_HAS_API=' + apiType);

  const pass =
    apiType === 'object' &&
    getRes.status === 200 &&
    JSON.parse(getRes.body).xTest === 'cors-free' &&
    JSON.parse(postRes.body).body === '{"a":1}';

  log(pass ? 'SMOKE_TEST=PASS' : 'SMOKE_TEST=FAIL');
  clearTimeout(watchdog);
  server.close();
  app.exit(pass ? 0 : 1);
}).catch((err) => {
  log('SMOKE_TEST=FAIL ' + (err && err.stack ? err.stack : err));
  app.exit(1);
});

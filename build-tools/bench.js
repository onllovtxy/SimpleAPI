// 性能基准：测量启动/导入/侧边栏渲染耗时。生成的测试集合会在结束时删除。
process.env.API_PLAYGROUND_SMOKE = '1';

const { app, BrowserWindow } = require('electron');
const path = require('path');
require('../main.js');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      sandbox: false,
    },
  });
  const t0 = Date.now();
  win.webContents.on('dom-ready', () => console.log('PERF dom-ready ms=' + (Date.now() - t0)));
  win.webContents.on('did-finish-load', () => console.log('PERF did-finish-load ms=' + (Date.now() - t0)));
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  console.log('PERF loadFile-resolved ms=' + (Date.now() - t0));

  const result = await win.webContents.executeJavaScript(`(async () => {
    const out = { nav: {} };
    const nav = performance.getEntriesByType('navigation')[0];
    if (nav) {
      out.nav.responseEnd = Math.round(nav.responseEnd);
      out.nav.domContentLoaded = Math.round(nav.domContentLoadedEventEnd);
      out.nav.loadEvent = Math.round(nav.loadEventEnd);
    }

    const waitStart = performance.now();
    while (!storageDir && performance.now() - waitStart < 10000) {
      await new Promise((r) => setTimeout(r, 20));
    }
    out.initDoneAt = Math.round(performance.now());
    out.initialCollections = collections.length;

    const FOLDERS = 40, PER_FOLDER = 50;
    const payload = JSON.stringify({ someField: 'x'.repeat(400), nested: { a: 1, b: 2 } });
    const items = [];
    for (let f = 0; f < FOLDERS; f++) {
      const folder = { name: 'PerfFolder ' + f, item: [] };
      for (let i = 0; i < PER_FOLDER; i++) {
        folder.item.push({
          name: 'PerfReq ' + f + '-' + i,
          request: {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json' }, { key: 'X-Test', value: '1' }],
            url: { raw: 'https://api.example.com/perf/' + f + '/' + i + '?q=' + i },
            body: { mode: 'raw', raw: payload },
          },
        });
      }
      items.push(folder);
    }
    const data = {
      info: { name: '__PERF_BENCH__', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: items,
    };

    let t = performance.now();
    const text = JSON.stringify(data, null, 2);
    out.stringifyPrettyMs = Math.round(performance.now() - t);
    out.prettyBytes = text.length;
    t = performance.now();
    JSON.parse(text);
    out.parseMs = Math.round(performance.now() - t);

    t = performance.now();
    const res = await window.store.create({ name: '__PERF_BENCH__', data });
    out.ipcCreateMs = Math.round(performance.now() - t);
    out.createOk = !res.error;

    t = performance.now();
    const benchCol = { filePath: res.filePath, name: '__PERF_BENCH__', data };
    collections.push(benchCol);
    renderSidebar();
    out.renderSidebarMs = Math.round(performance.now() - t);
    out.domNodesAfterRender = document.querySelectorAll('#treeContainer *').length;

    t = performance.now();
    const colNode = [...document.querySelectorAll('.tree-collection')].find((n) => n._collection === benchCol);
    colNode.click();
    out.expandCollectionMs = Math.round(performance.now() - t);
    out.domNodesAfterExpand = document.querySelectorAll('#treeContainer *').length;

    t = performance.now();
    filterTree('PerfReq 3');
    out.filterMaterializeMs = Math.round(performance.now() - t);
    filterTree('');

    t = performance.now();
    renderSidebar();
    out.renderSidebarAgainMs = Math.round(performance.now() - t);

    t = performance.now();
    const node = revealItem(benchCol, data.item[0].item[0]);
    if (node) node.click();
    out.openFirstRequestMs = Math.round(performance.now() - t);
    out.reqBodyLength = reqEditor.getValue().length;

    collections = collections.filter((c) => c.filePath !== res.filePath);
    renderSidebar();
    await window.store.remove(res.filePath);
    return out;
  })()`);

  console.log('PERF_RESULT=' + JSON.stringify(result));
  setTimeout(() => app.exit(0), 100);
}).catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  app.exit(1);
});

// 端到端 UI 测试：懒加载树、深路径展开、过滤、真实导入流程。测试数据会清理。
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
  await win.loadFile(path.join(__dirname, '..', 'index.html'));

  const result = await win.webContents.executeJavaScript(`(async () => {
    const assert = (cond, msg) => { if(!cond) throw new Error('ASSERT: ' + msg); };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const t0 = performance.now();
    while(!storageDir && performance.now() - t0 < 10000) await sleep(20);

    const collectionsBefore = collections.length;
    assert(document.querySelectorAll('.tree-collection').length === collectionsBefore, 'collection nodes rendered');
    assert(document.querySelectorAll('.tree-request').length === 0, 'tree starts lazy');

    const colNode = [...document.querySelectorAll('.tree-collection')]
      .find((n) => n.nextElementSibling._lazyItems.length > 0);
    if(colNode){
      const colChildren = colNode.nextElementSibling;
      colNode.click();
      assert(colChildren.style.display === 'block', 'collection opened');
      assert(colChildren.children.length > 0, 'collection children built on expand');
      const folderNode = colChildren.querySelector('.tree-folder');
      if(folderNode){
        const before = document.querySelectorAll('.tree-request').length;
        const fChildren = folderNode.nextElementSibling;
        folderNode.click();
        assert(fChildren.style.display === 'block', 'folder opened');
        assert(document.querySelectorAll('.tree-request').length >= before, 'folder children built');
      }
    }

    filterTree('zzz-no-such-request-zzz');
    assert([...document.querySelectorAll('.tree-request')].every((r) => r.style.display === 'none'), 'filter hides all');
    filterTree('');
    assert([...document.querySelectorAll('.tree-request')].every((r) => r.style.display === ''), 'filter clear restores');

    const F = 20, PER = 25;
    const items = [];
    for(let f = 0; f < F; f++){
      const folder = { name: 'T Folder ' + f, item: [] };
      for(let i = 0; i < PER; i++){
        folder.item.push({
          name: 'T Req ' + f + '-' + i,
          request: { method: 'GET', header: [], url: { raw: 'https://example.com/' + f + '/' + i } },
        });
      }
      items.push(folder);
    }
    const data = {
      info: { name: '__UI_TEST__', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: items,
    };
    const res = await window.store.create({ name: '__UI_TEST__', data });
    assert(!res.error, 'test collection created on disk: ' + (res.error || ''));
    const testCol = { filePath: res.filePath, name: '__UI_TEST__', data };
    collections.push(testCol);
    collections.sort((a, b) => a.name.localeCompare(b.name));
    renderSidebar();
    const testColNode = [...document.querySelectorAll('.tree-collection')].find((n) => n._collection === testCol);
    assert(testColNode, 'test collection node exists');
    const testChildren = testColNode.nextElementSibling;
    assert(testChildren.children.length === 0, 'test collection children stay lazy');

    const deep = items[F - 1].item[PER - 1];
    const node = revealItem(testCol, deep);
    assert(node, 'deep request revealed');
    node.click();
    assert(node.classList.contains('active'), 'revealed node active');
    assert(document.getElementById('url').value === deep.request.url.raw, 'URL loaded');
    assert(document.getElementById('saveBtn').disabled === false, 'save enabled');
    assert(document.querySelectorAll('.tree-request.active').length === 1, 'single active node');
    assert(document.getElementById('breadcrumb').title.includes('T Folder 19'), 'breadcrumb path correct');

    filterTree('T Req 19-24');
    const visible = [...document.querySelectorAll('.tree-request')].filter((r) => r.style.display !== 'none');
    assert(visible.length === 1, 'filter finds exactly one, got ' + visible.length);
    filterTree('');

    const importJson = JSON.stringify({
      info: { name: '__IMPORT_TEST__' },
      item: [{ name: 'IReq', request: { method: 'GET', header: [], url: { raw: 'https://example.com/import' } } }],
    });
    await handleFileSelect({
      target: {
        files: Array.from({ length: 6 }, () => new File([importJson], 'import-test.json', { type: 'application/json' })),
        value: '',
      },
    });
    const imported = collections.filter((c) => c.name.startsWith('__IMPORT_TEST__'));
    assert(imported.length === 6, 'six files imported, got ' + imported.length);
    assert(new Set(imported.map((c) => c.name)).size === 6, 'import names deduped across batches');
    assert(document.querySelectorAll('.tree-collection').length === collections.length, 'sidebar updated after import');

    // 保存一次，验证深路径重渲染后展开状态和选中状态保持
    await saveCollection(testCol);
    renderSidebar();
    const activeAfter = document.querySelector('.tree-request.active');
    assert(activeAfter && activeAfter._item === deep, 'active request survives re-render');

    const toRemove = collections.filter((c) => c.name === '__UI_TEST__' || c.name.startsWith('__IMPORT_TEST__'));
    for(const c of toRemove) await window.store.remove(c.filePath);
    collections = collections.filter((c) => !toRemove.includes(c));
    renderSidebar();
    return { ok: true, collectionsBefore, collectionsAfter: collections.length, removed: toRemove.length };
  })()`);

  console.log('UI_TEST_RESULT=' + JSON.stringify(result));
  setTimeout(() => app.exit(0), 100);
}).catch((err) => {
  console.error('UI_TEST_FAIL', err && err.stack ? err.stack : err);
  app.exit(1);
});

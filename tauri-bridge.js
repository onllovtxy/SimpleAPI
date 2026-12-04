(function initTauriBridge() {
  if (!window.__TAURI__ || !window.__TAURI__.core) return;
  const invoke = window.__TAURI__.core.invoke;

  // 标记当前运行在 Tauri 原生窗口下，用于微调顶栏右侧留白
  document.documentElement.classList.add('tauri-app');

  if (!window.api) {
    window.api = {
      request: (payload) =>
        invoke('http_request', { payload }).catch((err) => ({
          error: String(err && err.message ? err.message : err),
        })),
    };
  }

  if (!window.store) {
    window.store = {
      init: () => invoke('store_init'),
      create: (payload) => invoke('store_create', { payload }),
      save: (payload) => invoke('store_save', { payload }),
      remove: (filePath) => invoke('store_remove', { filePath }),
      renameFile: (payload) => invoke('store_rename_file', { payload }),
      setDir: (payload) => invoke('store_set_dir', { payload }),
      openDir: () => invoke('store_open_dir'),
    };
  }
})();

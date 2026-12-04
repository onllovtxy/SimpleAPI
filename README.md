# SimpleAPI 桌面版（Tauri v2 轻量版）

由 Electron 版改造为 **Tauri v2（Rust + Windows 原生 WebView2）**，完整保留原有 Postman 风格界面、本地集合管理与无跨域请求能力，同时大幅降低体积与内存占用：

- **单文件便携版（免解压）**：约 **4–6 MB**（原 Electron 版约 90 MB，且不再每次启动解压临时目录）
- **冷启动速度**：约 **200–400 ms**
- **空载内存**：约 **30–60 MB**（复用系统自带 WebView2）

## 成品获取（GitHub Actions 自动构建）

在仓库中添加 `.github/workflows/build-windows.yml` 后，推送到 `tauri` 分支或手动触发工作流，GitHub Actions 会自动在 Windows 环境下编译并产出两个可直接下载的 Artifact：

- **`SimpleAPI-portable-win-x64`** — 单文件 `SimpleAPI.exe`，双击即开、无需解压
- **`SimpleAPI-setup-win-x64`** — NSIS 安装包 `SimpleAPI_1.0.0_x64-setup.exe`

## 架构说明

```text
页面 (index.html) --> tauri-bridge.js --IPC--> Rust 后端 (src-tauri/src/main.rs) --reqwest--> 目标 API
```

- **无跨域请求**：由 Rust 主进程通过连接池化的 `reqwest`（Windows Schannel 原生 TLS）发起 HTTP 请求，自动支持 gzip / brotli / deflate 与响应字符集解码，不受浏览器 CORS 限制
- **零改造兼容原有数据**：集合继续以 Postman Collection v2.1 JSON 保存在 `文档\postman`，配置保存在 `%APPDATA%\simpleapi\config.json`，首次启动同样自动迁移旧目录 `文档\SimpleAPI\Collections`
- **前端复用**：`scripts/prepare-web.js` 在构建前自动将 `index.html`、`assets/`、`vendor/` 和 `tauri-bridge.js` 打包到 `web-dist/`，保留原有 CodeMirror 5 编辑器与懒加载集合树

## 本地开发与打包

需要 Node.js 20+、Rust 工具链以及 Windows C++ Build Tools（仅本地构建需要；不想配置本地环境可直接使用 GitHub Actions）：

```bash
npm install
npm run tauri:icon    # 从 icon.png 生成 src-tauri/icons/*
npm run tauri:dev     # 开发模式运行
npm run tauri:build   # 生成便携版 SimpleAPI.exe 和 NSIS 安装包
```

原 Electron 脚本（`npm start` / `npm run dist`）仍保留在 `package.json` 中以供对照。

## 目录

```text
SimpleAPI/
├─ src-tauri/
│  ├─ src/main.rs                  Rust 后端：无 CORS HTTP 请求 + 并发集合存储
│  ├─ Cargo.toml                   Rust 依赖与 release 体积/性能优化配置
│  ├─ tauri.conf.json              Tauri v2 应用与 NSIS 打包配置
│  └─ capabilities/default.json    Tauri v2 窗口权限配置
├─ tauri-bridge.js                 将 window.api / window.store 桥接到 Tauri IPC
├─ scripts/prepare-web.js          构建前组装 web-dist 前端资源
├─ index.html                      原有界面与交互逻辑
├─ vendor/codemirror/              CodeMirror 5 编辑器
└─ assets/                         SVG 图标与 Inter / IBM Plex Mono 字体
```

# SimpleAPI 桌面版

由 `postman网页版.html` 改造而来，用 Electron 打包成 Windows 桌面应用，彻底绕开浏览器跨域（CORS）限制。

## 成品

- **`dist/SimpleAPI.exe`** — 便携版单文件，双击即可运行，无需安装（每次启动会先解压，启动比安装版慢）
- **`dist/SimpleAPI Setup 1.0.0.exe`** — 安装版，日常使用推荐，启动最快；运行 `npm run dist:installer` 生成

## 为什么不再跨域

网页版是在浏览器里用 `fetch` 发请求，受同源策略限制；桌面版的发请求逻辑移到了 Electron 主进程：

```
页面 (index.html) --IPC--> preload.js --IPC--> main.js --net.fetch--> 目标 API
```

- `net.fetch` 走 Chromium 网络栈，由主进程发起，不存在页面同源策略，因此不需要目标服务返回 `Access-Control-Allow-Origin`
- 会跟随系统代理设置，并使用系统证书库
- 渲染进程保持 `contextIsolation: true`、`nodeIntegration: false`，只暴露一个最小的 `window.api.request`

## 使用

- URL 需带 `http://` 或 `https://` 前缀
- 左侧栏顶部的 **New / Import**：新建集合、批量导入 Postman Collection v2.x JSON（可多选）
- 拖动文件栏右侧的分隔条可以调整文件栏宽度；拖动请求/响应之间的分隔条可以调整左右比例，宽度和比例会自动记住
- 文件栏右下角的按钮可以收起边栏，收起后左下角出现展开按钮
- 支持同时显示多个集合，和 Postman 一样在左侧展开/折叠查看
- 点击集合中的请求后，顶部显示 `集合 / 文件夹 / 请求名` 面包屑；地址栏、Body、Headers 会载入
- **Save**：把当前请求的方法、URL、Headers、Body 写回所属集合并落盘
- 右键集合 / 文件夹 / 请求：重命名、复制、删除；集合和文件夹还可以新建请求
- 左侧栏的 **⋯**：更改默认存储路径、打开存储文件夹
- 默认存储路径为 `文档\postman`（本机即 `C:\Users\nearbliss\Documents\postman`），新建和导入的集合都会保存在这里；配置保存在 `%APPDATA%\simpleapi\config.json`，旧版本 `文档\SimpleAPI\Collections` 里的集合会自动迁移
- 切换请求时，右侧会显示该请求上次的响应；该请求原本没有响应时显示空状态
- 响应缓存保留 5 分钟，5 分钟没有任何操作后自动清空
- 请求地址栏占满整行；Body 编辑器无边框、默认铺满整个面板；右侧响应区与左侧同尺寸对齐
- 顶部使用自定义同色标题栏（保留原生最小化/最大化/关闭按钮，可拖动）
- 请求/响应编辑器与 Postman 风格一致：IBM Plex Mono 12px、行号、自动换行、灰色圆角卡片、JSON 语法高亮（CodeMirror）
- UI 字体使用 Inter（中文自动回退到微软雅黑）
- 响应状态、耗时、大小显示在响应面板的状态行中
- History 仅记录本次运行期间的请求

## 开发与重新打包

需要 Node.js 20+：

```bash
npm install
npm start              # 开发模式运行
npm run dist           # 重新生成便携版 dist/SimpleAPI.exe
npm run dist:installer # 生成安装版 dist/SimpleAPI Setup 1.0.0.exe
```

国内网络建议在打包前设置镜像：

```bash
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
```

## 说明与限制

- 便携版每次启动会先解压到临时目录，已改用 zip 封装（解压快于旧的 LZMA 封装，但文件更大）；日常使用建议安装 `SimpleAPI Setup`，启动最快
- 未做代码签名，Windows SmartScreen / 杀毒软件可能提示“未知发布者”，选择“仍要运行”即可
- 单文件约 90 MB（Electron 运行时体积）
- 自签名或内网 HTTPS 证书默认会报证书错误；如有需要可再加“忽略证书错误”选项
- 响应按文本显示，二进制文件（图片、下载流）会显示为乱码

## 目录

```
api-playground/
├─ main.js              主进程：窗口 + 发起 HTTP 请求（net.fetch，无 CORS）
├─ preload.js           contextBridge 暴露 window.api.request
├─ index.html           界面与交互（由原 HTML 改造）
├─ icon.png             应用图标（由 assets/icon.svg 生成）
├─ vendor/codemirror/   CodeMirror 编辑器（行号 / JSON 高亮 / 自动换行）
├─ assets/fonts/        Inter + IBM Plex Mono 字体
├─ assets/icon.svg      SimpleAPI 图标源文件
├─ build-tools/         图标生成、冒烟测试脚本
└─ dist/SimpleAPI.exe
```

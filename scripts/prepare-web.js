const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'web-dist');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// 注入 Tauri 桥接脚本和原生标题栏样式微调，保持原始 index.html 零改动
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html.replace(
  '</head>',
  '<style>.tauri-app .appbar{padding-right:16px}</style>\n</head>'
);
html = html.replace(
  '<script src="vendor/codemirror/codemirror.js"></script>',
  '<script src="tauri-bridge.js"></script>\n<script src="vendor/codemirror/codemirror.js"></script>'
);
fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');

fs.copyFileSync(path.join(root, 'tauri-bridge.js'), path.join(outDir, 'tauri-bridge.js'));
copyDir(path.join(root, 'assets'), path.join(outDir, 'assets'));
copyDir(path.join(root, 'vendor'), path.join(outDir, 'vendor'));

console.log('Prepared web-dist for Tauri.');

process.env.API_PLAYGROUND_SMOKE = '1';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.svg'), 'utf8');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;width:512px;height:512px;background:transparent;overflow:hidden}
    svg{display:block;width:512px;height:512px}
  </style></head><body>${svg}</body></html>`;

  const win = new BrowserWindow({
    width: 512, height: 512, show: false, frame: false, transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 800));

  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  const buf = img.toPNG();
  fs.writeFileSync(path.join(__dirname, '..', 'icon.png'), buf);

  const bmp = img.toBitmap();
  console.log('ICON_OK size=' + JSON.stringify(img.getSize()) + ' cornerAlpha=' + bmp[3] + ' bytes=' + buf.length);
  app.exit(0);
}).catch((err) => {
  console.error(err);
  app.exit(1);
});

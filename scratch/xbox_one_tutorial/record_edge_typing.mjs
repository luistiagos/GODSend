import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/recordings';
const refFramePath = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/frames_ref/04_edge_newtab.png';
fs.mkdirSync(outDir, { recursive: true });
const bgB64 = `data:image/png;base64,${fs.readFileSync(refFramePath).toString('base64')}`;

const tmpVidDir = path.join(outDir, 'tmp_edge');
fs.mkdirSync(tmpVidDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: tmpVidDir, size: { width: 1280, height: 720 } },
});
const page = await ctx.newPage();

await page.setContent(`<!doctype html>
<html><head><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1280px; height: 720px; overflow: hidden; font-family: 'Segoe UI', system-ui, sans-serif; background: #000; }
.bg { position: absolute; inset: 0; width: 1280px; height: 720px; }
/* Cover the old URL text in Edge's address bar cleanly */
.url-cover {
  position: absolute; left: 138px; top: 105px; width: 775px; height: 32px;
  background: #2b2b2b; border-radius: 4px;
  display: flex; align-items: center; padding: 0 12px; gap: 8px;
  border: 2px solid transparent; transition: border-color 0.25s, box-shadow 0.25s;
}
.url-cover.active {
  border-color: #00d2ff;
  box-shadow: 0 0 18px rgba(0, 210, 255, 0.55);
  background: #1e293b;
}
.lock { color: #9ca3af; font-size: 13px; }
.url-text { color: #f8fafc; font-size: 15px; font-weight: 600; letter-spacing: 0.1px; white-space: nowrap; }
.caret { display: inline-block; width: 2px; height: 18px; background: #00d2ff; vertical-align: middle; margin-left: 1px; opacity: 0; }
.url-cover.active .caret { opacity: 1; animation: blink 0.8s infinite; }
@keyframes blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }

/* Xbox circular cursor */
.xbox-cursor {
  position: absolute; left: 640px; top: 380px; width: 32px; height: 32px;
  margin-left: -16px; margin-top: -16px;
  border-radius: 50%; border: 3px solid #ffffff;
  background: rgba(15, 23, 42, 0.72);
  box-shadow: 0 0 12px rgba(0,0,0,0.8);
  transition: left 0.8s cubic-bezier(0.22,1,0.36,1), top 0.8s cubic-bezier(0.22,1,0.36,1);
  display: flex; align-items: center; justify-content: center;
  z-index: 20;
}
.xbox-cursor::after { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #ffffff; }

.star-ring {
  position: absolute; left: 917px; top: 100px; width: 42px; height: 42px;
  border-radius: 10px; border: 3.5px solid #22c55e;
  background: rgba(34, 197, 94, 0.16);
  box-shadow: 0 0 22px rgba(34, 197, 94, 0.75);
  opacity: 0; transition: opacity 0.35s;
}
.star-ring.show { opacity: 1; }

.callout {
  position: absolute; left: 200px; top: 168px; max-width: 650px;
  background: rgba(11, 18, 28, 0.94); border: 2px solid #00d2ff;
  border-radius: 14px; padding: 14px 20px; color: #f8fafc;
  box-shadow: 0 14px 36px rgba(0,0,0,0.75);
  transition: opacity 0.35s;
}
.callout.fav { left: 560px; top: 168px; border-color: #22c55e; max-width: 560px; opacity: 0; }
.callout.fav.show { opacity: 1; }
.tag {
  display: inline-block; font-size: 12px; font-weight: 800; color: #041824;
  background: #00d2ff; padding: 3px 10px; border-radius: 6px; margin-bottom: 6px;
}
.callout.fav .tag { background: #22c55e; color: #052e16; }
.callout h3 { font-size: 20px; font-weight: 800; margin-bottom: 4px; }
.callout p { font-size: 15px; color: #cbd5e1; line-height: 1.4; }
.kbd { display: inline-block; background: #1e293b; border: 1.5px solid #60a5fa; color: #93c5fd; font-weight: 800; padding: 1px 8px; border-radius: 6px; font-size: 14px; }
</style></head><body>
  <img class="bg" src="${bgB64}" />
  <div id="urlBox" class="url-cover"><span class="lock">🔒</span><span id="urlText" class="url-text">Pesquisar ou digitar endereço</span><span class="caret"></span></div>
  <div id="starRing" class="star-ring"></div>
  <div id="cursor" class="xbox-cursor"></div>

  <div id="c1" class="callout">
    <div class="tag">DIGITE O ENDEREÇO NO TOPO</div>
    <h3>Clique na barra de endereços com o botão <span class="kbd">A</span></h3>
    <p>Digite exatamente: <b>play.digitalstoregames.com</b> e confirme para abrir o site.</p>
  </div>

  <div id="c2" class="callout fav">
    <div class="tag">DICA DE OURO</div>
    <h3>Salve nos Favoritos (<span style="color:#fde047">★</span>)</h3>
    <p>Depois que abrir, clique na estrela lá em cima para entrar com 1 clique nas próximas vezes.</p>
  </div>
</body></html>`);

await page.waitForTimeout(1000);
// Move Xbox cursor to address bar
await page.evaluate(() => {
  const cur = document.getElementById('cursor');
  cur.style.left = '430px';
  cur.style.top = '121px';
});
await page.waitForTimeout(900);

// Focus address bar & clear text
await page.evaluate(() => {
  document.getElementById('urlBox').classList.add('active');
  document.getElementById('urlText').textContent = '';
});
await page.waitForTimeout(450);

// Type play.digitalstoregames.com calmly
const targetUrl = 'https://play.digitalstoregames.com/';
for (let i = 1; i <= targetUrl.length; i++) {
  await page.evaluate((s) => {
    document.getElementById('urlText').textContent = s;
  }, targetUrl.slice(0, i));
  await page.waitForTimeout(85);
}
await page.waitForTimeout(1300);

// Show favorite star tip
await page.evaluate(() => {
  document.getElementById('c1').style.opacity = '0';
  document.getElementById('cursor').style.left = '938px';
  document.getElementById('cursor').style.top = '121px';
  document.getElementById('starRing').classList.add('show');
  document.getElementById('c2').classList.add('show');
});
await page.waitForTimeout(4000);

const vidPath = await page.video().path();
await ctx.close();
await browser.close();
await new Promise((r) => setTimeout(r, 800));
fs.copyFileSync(vidPath, path.join(outDir, 'rec_edge_typing.webm'));
console.log('Saved rec_edge_typing.webm');

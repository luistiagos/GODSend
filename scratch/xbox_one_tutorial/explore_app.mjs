import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/explore';
fs.mkdirSync(outDir, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webarcade-explore-'));

const context = await chromium.launchPersistentContext(profileDir, {
  channel: 'chrome',
  headless: true,
  viewport: { width: 1280, height: 720 },
  locale: 'pt-BR',
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--lang=pt-BR'],
});

const page = context.pages()[0] || (await context.newPage());
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('[CONSOLE ERROR]', msg.text());
});

await page.goto('https://play.digitalstoregames.com/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
await page.screenshot({ path: path.join(outDir, '01_login.png') });
console.log('01_login saved. Inputs:', await page.locator('input').count());

// Try logging in cleanly
const inputs = page.locator('input');
if ((await inputs.count()) >= 2) {
  await inputs.nth(0).fill('hablichluis@gmail.com');
  await inputs.nth(1).fill('luis1234');
  // Click Entrar
  const entrarBtn = page.getByRole('button', { name: /entrar/i }).first();
  await entrarBtn.click();
  await page.waitForTimeout(5000);
}
await page.screenshot({ path: path.join(outDir, '02_after_login.png') });
const texts = await page.evaluate(() => document.body.innerText.slice(0, 1500));
console.log('After login text:\n', texts);

// Dump visible clickable items / categories
const buttonsInfo = await page.evaluate(() => {
  const els = [...document.querySelectorAll('button, [role="button"], [tabindex="0"], .lemuroid-system-card, .lemuroid-game-card')];
  return els.slice(0, 40).map(el => ({
    tag: el.tagName,
    cls: el.className,
    text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 80),
  }));
});
console.log('Clickable elements:', JSON.stringify(buttonsInfo, null, 2));

await context.close();
fs.rmSync(profileDir, { recursive: true, force: true });

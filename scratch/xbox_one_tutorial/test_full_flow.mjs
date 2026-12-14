import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/flow_test';
fs.mkdirSync(outDir, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webarcade-flow-'));

const context = await chromium.launchPersistentContext(profileDir, {
  channel: 'chrome',
  headless: true,
  viewport: { width: 1280, height: 720 },
  locale: 'pt-BR',
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--lang=pt-BR', '--autoplay-policy=no-user-gesture-required'],
});

const page = context.pages()[0] || (await context.newPage());
await page.goto('https://play.digitalstoregames.com/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);

// Screenshot QR option too
const qrBtn = page.getByRole('button', { name: /celular|qr/i }).first();
if (await qrBtn.isVisible()) {
  await qrBtn.click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(outDir, '01b_login_qr.png') });
  const backBtn = page.getByRole('button', { name: /voltar/i }).first();
  await backBtn.click();
  await page.waitForTimeout(1000);
}

// Login
const inputs = page.locator('input');
await inputs.nth(0).fill('hablichluis@gmail.com');
await inputs.nth(1).fill('luis1234');
await page.getByRole('button', { name: /entrar/i }).first().click();
await page.waitForTimeout(4000);

// Click Super Nintendo
const snes = page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first();
await snes.click();
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(outDir, '03_snes_games.png') });

// Check search button or top games in SNES
const firstGames = await page.evaluate(() => {
  return [...document.querySelectorAll('button.lemuroid-game-card, [class*="game-card"]')]
    .slice(0, 15)
    .map(el => (el.innerText || '').trim().replace(/\n/g, ' | '));
});
console.log('Top SNES games:', firstGames);

// Try searching "Super Mario World" using Buscar button
await page.getByRole('button', { name: /buscar/i }).first().click();
await page.waitForTimeout(1000);
await page.screenshot({ path: path.join(outDir, '04_search_modal.png') });

const searchInput = page.locator('input').first();
await searchInput.fill('Super Mario World');
await page.waitForTimeout(1000);
await page.keyboard.press('Enter');
await page.waitForTimeout(2000);
await page.screenshot({ path: path.join(outDir, '05_search_results.png') });

const searchGames = await page.evaluate(() => {
  return [...document.querySelectorAll('button, [role="button"]')]
    .map(el => ({ cls: el.className, text: (el.innerText || '').trim().replace(/\n/g, ' | ') }))
    .filter(x => /mario/i.test(x.text));
});
console.log('Mario matches:', searchGames.slice(0, 10));

// Launch first Super Mario World match
const marioCard = page.locator('button', { hasText: /Super Mario World/i }).first();
await marioCard.click();
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(outDir, '06_after_game_click.png') });

// Check if versions modal opened
const versionBtn = page.locator('button', { hasText: /USA|Brasil|Jogar|Selecionar/i }).first();
if (await versionBtn.isVisible().catch(() => false)) {
  console.log('Version modal visible, clicking:', await versionBtn.innerText());
  await versionBtn.click();
}

// Wait for game canvas / emulator to load
await page.waitForTimeout(10000);
await page.screenshot({ path: path.join(outDir, '07_game_running.png') });
console.log('Iframes count:', page.frames().length);
for (const f of page.frames()) {
  console.log('Frame URL:', f.url());
}

// Try pressing Enter / Z inside game then Escape for pause
await page.keyboard.press('Enter');
await page.waitForTimeout(2000);
await page.keyboard.press('Enter');
await page.waitForTimeout(2000);
await page.screenshot({ path: path.join(outDir, '08_game_started.png') });

await page.keyboard.press('Escape');
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(outDir, '09_pause_menu.png') });

// Check buttons inside pause menu across all frames
for (const f of page.frames()) {
  const btns = await f.evaluate(() => [...document.querySelectorAll('button, [role="button"]')].map(b => (b.innerText || b.getAttribute('aria-label') || '').trim())).catch(() => []);
  if (btns.length) console.log('Buttons in frame', f.url().slice(0, 60), ':', btns);
}

await context.close();
fs.rmSync(profileDir, { recursive: true, force: true });

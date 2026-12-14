import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/flow_smw';
fs.mkdirSync(outDir, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webarcade-smw-'));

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
await page.waitForTimeout(2500);
const inputs = page.locator('input');
await inputs.nth(0).fill('hablichluis@gmail.com');
await inputs.nth(1).fill('luis1234');
await page.getByRole('button', { name: /entrar/i }).first().click();
await page.waitForTimeout(3000);

await page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first().click();
await page.waitForTimeout(1500);
await page.getByRole('button', { name: /buscar/i }).first().click();
await page.waitForTimeout(700);
await page.locator('input').first().fill('Super Mario World');
await page.keyboard.press('Enter');
await page.waitForTimeout(1200);
const cards = page.locator('button.lemuroid-game-card');
for (let i = 0; i < await cards.count(); i++) {
  if (/^Super Mario World$/i.test((await cards.nth(i).innerText()).trim())) {
    await cards.nth(i).click();
    break;
  }
}
await page.waitForTimeout(10000);

// Click inside iframe canvas to focus
const gameFrame = page.frames().find(f => f !== page.mainFrame());
await gameFrame.locator('canvas').first().click({ force: true }).catch(() => page.mouse.click(640, 360));
await page.waitForTimeout(400);

async function tapKey(code, holdMs = 200, waitAfter = 600) {
  await page.keyboard.down(code);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(code);
  await page.waitForTimeout(waitAfter);
}

await tapKey('Enter', 220, 1100);
await tapKey('Enter', 220, 1100);
await tapKey('Enter', 220, 1500);

// Dismiss Welcome box: try KeyX (B), KeyZ (A), KeyA (X), KeyS (Y)
for (const k of ['KeyX', 'KeyZ', 'KeyA', 'KeyS', 'Enter']) {
  await tapKey(k, 220, 500);
}
await page.screenshot({ path: path.join(outDir, '01_after_dismiss.png') });

// Move right on map (Yoshi's Island 1) and enter level!
await tapKey('ArrowLeft', 250, 500);
await tapKey('KeyX', 250, 2000);
await page.screenshot({ path: path.join(outDir, '02_in_level1.png') });

// Also try ArrowRight on map if left didn't enter
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(1200);
await page.keyboard.up('ArrowRight');
await page.screenshot({ path: path.join(outDir, '03_moved_right.png') });

await context.close();
fs.rmSync(profileDir, { recursive: true, force: true });

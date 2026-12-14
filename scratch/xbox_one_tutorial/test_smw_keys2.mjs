import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/flow_smw3';
fs.mkdirSync(outDir, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webarcade-smw3-'));

const ctx = await chromium.launchPersistentContext(profileDir, {
  channel: 'chrome',
  headless: true,
  viewport: { width: 1280, height: 720 },
  locale: 'pt-BR',
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--lang=pt-BR', '--autoplay-policy=no-user-gesture-required'],
});
const page = ctx.pages()[0] || (await ctx.newPage());
await page.goto('https://play.digitalstoregames.com/', { waitUntil: 'domcontentloaded' });
await page.locator('input').first().waitFor({ state: 'visible', timeout: 20000 });
await page.locator('input').nth(0).fill('hablichluis@gmail.com');
await page.locator('input').nth(1).fill('luis1234');
await page.getByRole('button', { name: /entrar/i }).first().click();
await page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first().waitFor({ state: 'visible', timeout: 20000 });

await page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first().click();
await page.locator('button.lemuroid-game-card').first().waitFor({ state: 'visible', timeout: 15000 });
await page.getByRole('button', { name: /buscar/i }).first().click();
await page.locator('input').first().waitFor({ state: 'visible', timeout: 10000 });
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
const gameFrame = page.frames().find(f => f !== page.mainFrame());
await gameFrame.locator('canvas').first().waitFor({ state: 'visible', timeout: 20000 });
await page.mouse.click(640, 360);
await page.waitForTimeout(500);

async function tapKey(code, holdMs = 250, waitAfter = 800) {
  await page.keyboard.down(code);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(code);
  await page.waitForTimeout(waitAfter);
}

// Title -> File Select -> Empty File -> Intro
await tapKey('Enter', 250, 1200);
await tapKey('Enter', 250, 1200);
await tapKey('Enter', 250, 3000);

// Dismiss Welcome! box (try B = KeyX, A = KeyZ, Space, and check)
await tapKey('KeyX', 300, 1000);
await tapKey('KeyZ', 300, 1000);
await page.screenshot({ path: path.join(outDir, '01_after_bz.png') });

// Move right to exit Yoshi's House
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(2200);
await page.keyboard.up('ArrowRight');
await page.screenshot({ path: path.join(outDir, '02_overworld_or_house.png') });

// Enter Yoshi's Island 2 (1 step left on map -> X/Z) or check map
await tapKey('ArrowLeft', 300, 500);
await tapKey('KeyX', 250, 2500);
await page.screenshot({ path: path.join(outDir, '03_level.png') });

// Move right in level
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(1500);
await page.keyboard.down('KeyX');
await page.waitForTimeout(350);
await page.keyboard.up('KeyX');
await page.waitForTimeout(600);
await page.keyboard.up('ArrowRight');
await page.screenshot({ path: path.join(outDir, '04_level_moved.png') });

await ctx.close();
fs.rmSync(profileDir, { recursive: true, force: true });

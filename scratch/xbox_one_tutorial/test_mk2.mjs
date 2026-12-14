import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/flow_mk2';
fs.mkdirSync(outDir, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webarcade-mk2-'));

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
await page.locator('input').first().fill('Super Mario Kart');
await page.keyboard.press('Enter');
await page.waitForTimeout(1200);
await page.locator('button.lemuroid-game-card').first().click();

await page.waitForTimeout(10000);
const gameFrame = page.frames().find(f => f !== page.mainFrame());
await gameFrame.locator('canvas').first().waitFor({ state: 'visible', timeout: 20000 });
await page.mouse.click(640, 360);
await page.waitForTimeout(400);

async function tapKey(code, holdMs = 250, waitAfter = 900) {
  await page.keyboard.down(code);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(code);
  await page.waitForTimeout(waitAfter);
}

// Title -> 1P -> GP -> Mario -> OK -> Mushroom Cup -> OK -> Race!
await tapKey('Enter', 250, 1200);
await tapKey('Enter', 250, 1200);
await tapKey('KeyX', 250, 1200);
await tapKey('KeyX', 250, 1200);
await tapKey('KeyX', 250, 1200);
await tapKey('KeyX', 250, 1200);
await tapKey('KeyX', 250, 1200);
await page.waitForTimeout(5500); // Lakitu countdown!
await page.screenshot({ path: path.join(outDir, '01_race_start.png') });

// Accelerate (KeyX = B) for 2.5s
await page.keyboard.down('KeyX');
await page.waitForTimeout(2500);
await page.keyboard.up('KeyX');
await page.screenshot({ path: path.join(outDir, '02_driving.png') });

await ctx.close();
fs.rmSync(profileDir, { recursive: true, force: true });

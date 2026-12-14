import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/flow_smw2';
fs.mkdirSync(outDir, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webarcade-smw2-'));

// Step 1: Login cleanly in context1
const ctx1 = await chromium.launchPersistentContext(profileDir, {
  channel: 'chrome',
  headless: true,
  viewport: { width: 1280, height: 720 },
  locale: 'pt-BR',
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--lang=pt-BR'],
});
const p1 = ctx1.pages()[0] || (await ctx1.newPage());
await p1.goto('https://play.digitalstoregames.com/', { waitUntil: 'domcontentloaded' });
await p1.locator('input').first().waitFor({ state: 'visible', timeout: 20000 });
await p1.locator('input').nth(0).fill('hablichluis@gmail.com');
await p1.locator('input').nth(1).fill('luis1234');
await p1.getByRole('button', { name: /entrar/i }).first().click();
await p1.locator('button.lemuroid-system-card').first().waitFor({ state: 'visible', timeout: 20000 });
await ctx1.close();

// Step 2: Reopen profile in context2 (already logged in!)
const ctx2 = await chromium.launchPersistentContext(profileDir, {
  channel: 'chrome',
  headless: true,
  viewport: { width: 1280, height: 720 },
  locale: 'pt-BR',
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--lang=pt-BR', '--autoplay-policy=no-user-gesture-required'],
});
const page = ctx2.pages()[0] || (await ctx2.newPage());
await page.goto('https://play.digitalstoregames.com/', { waitUntil: 'domcontentloaded' });
await page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first().waitFor({ state: 'visible', timeout: 20000 });
console.log('Reopened logged in directly!');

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

async function tapKey(code, holdMs = 220, waitAfter = 600) {
  await page.keyboard.down(code);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(code);
  await page.waitForTimeout(waitAfter);
}

// Title -> File select -> Enter file -> Intro -> Dismiss Welcome!
await tapKey('Enter', 250, 1200);
await tapKey('Enter', 250, 1200);
await tapKey('Enter', 250, 1800);
// On Welcome box: press A (KeyZ) or B (KeyX) or Start (Enter)
await tapKey('KeyZ', 250, 800);
await tapKey('KeyX', 250, 800);
await tapKey('Enter', 250, 1500);
await page.screenshot({ path: path.join(outDir, '01_overworld.png') });

// On overworld map: move LEFT to Yoshi's Island 1 and press KeyZ/KeyX to enter level!
await tapKey('ArrowLeft', 350, 600);
await tapKey('KeyZ', 250, 400);
await tapKey('KeyX', 250, 2800);
await page.screenshot({ path: path.join(outDir, '02_level1.png') });

// Run right inside level 1
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(1400);
await page.keyboard.down('KeyX');
await page.waitForTimeout(350);
await page.keyboard.up('KeyX');
await page.waitForTimeout(700);
await page.keyboard.up('ArrowRight');
await page.screenshot({ path: path.join(outDir, '03_mario_saved_spot.png') });

// Pause -> Save States -> Salvar
await tapKey('Escape', 250, 1200);
await gameFrame.locator('button', { hasText: /Save States/i }).first().click();
await gameFrame.getByText('Salvar', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
await gameFrame.getByText('Salvar', { exact: true }).first().click();
await page.waitForTimeout(2000);

// Now move Mario left to another spot
await page.keyboard.down('ArrowLeft');
await page.waitForTimeout(1600);
await page.keyboard.up('ArrowLeft');
await page.screenshot({ path: path.join(outDir, '04_mario_different_spot.png') });

// Pause -> Save States -> inspect filled Slot 1 -> Carregar
await tapKey('Escape', 250, 1200);
await gameFrame.locator('button', { hasText: /Save States/i }).first().click();
await gameFrame.getByText('Carregar', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
await page.screenshot({ path: path.join(outDir, '05_slot_filled.png') });
await gameFrame.getByText('Carregar', { exact: true }).first().click();
await page.waitForTimeout(2000);
await page.screenshot({ path: path.join(outDir, '06_after_load.png') });

// Pause -> Voltar ao catálogo -> Recentes
await tapKey('Escape', 250, 1200);
await gameFrame.locator('button', { hasText: /Voltar ao catálogo/i }).first().click();
await page.waitForTimeout(2000);
await page.getByRole('tab', { name: /Recentes/i }).first().click();
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(outDir, '07_recents.png') });

await ctx2.close();
fs.rmSync(profileDir, { recursive: true, force: true });
console.log('ALL FLOW STEPS SUCCEEDED!');

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/flow_test4';
fs.mkdirSync(outDir, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webarcade-flow4-'));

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

const inputs = page.locator('input');
await inputs.nth(0).fill('hablichluis@gmail.com');
await inputs.nth(1).fill('luis1234');
await page.getByRole('button', { name: /entrar/i }).first().click();
await page.waitForTimeout(3500);

await page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first().click();
await page.waitForTimeout(2000);
await page.getByRole('button', { name: /buscar/i }).first().click();
await page.waitForTimeout(800);
await page.locator('input').first().fill('Super Mario World');
await page.keyboard.press('Enter');
await page.waitForTimeout(1500);

const cards = page.locator('button.lemuroid-game-card');
for (let i = 0; i < await cards.count(); i++) {
  if (/^Super Mario World$/i.test((await cards.nth(i).innerText()).trim())) {
    await cards.nth(i).click();
    break;
  }
}

await page.waitForTimeout(11000);
const gameFrame = page.frames().find(f => f !== page.mainFrame());

async function tapKey(code, holdMs = 180, waitAfter = 600) {
  await page.keyboard.down(code);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(code);
  await page.waitForTimeout(waitAfter);
}

await page.mouse.click(640, 360);
await page.waitForTimeout(300);
await tapKey('Enter', 200, 1200);
await tapKey('Enter', 200, 1200);
await tapKey('Enter', 200, 1500);
// Dismiss Welcome box with KeyZ (A button on SNES)
await tapKey('KeyZ', 200, 1000);
// Run right and jump in level 1!
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(1400);
await page.keyboard.down('KeyZ');
await page.waitForTimeout(300);
await page.keyboard.up('KeyZ');
await page.waitForTimeout(800);
await page.keyboard.up('ArrowRight');
await page.screenshot({ path: path.join(outDir, '01_mario_in_level.png') });

// Open pause menu
await tapKey('Escape', 200, 1200);
await gameFrame.locator('button', { hasText: /Save States/i }).first().click();
await page.waitForTimeout(1500);

console.log('SaveStates elements:', await gameFrame.evaluate(() =>
  [...document.querySelectorAll('button, [role="button"], a, div')].filter(el => /Salvar|Carregar|OK/i.test(el.innerText || '') && el.children.length <= 2)
    .map(el => ({ tag: el.tagName, cls: el.className, text: (el.innerText || '').trim(), rect: el.getBoundingClientRect() }))
));

await gameFrame.getByText('Salvar', { exact: true }).first().click();
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(outDir, '02_after_save.png') });

// Close OK and Resume
await gameFrame.getByText('OK', { exact: true }).first().click();
await page.waitForTimeout(1000);
await gameFrame.locator('button', { hasText: /Continuar/i }).first().click();
await page.waitForTimeout(800);

// Move Mario left so state visibly changes
await page.keyboard.down('ArrowLeft');
await page.waitForTimeout(1800);
await page.keyboard.up('ArrowLeft');
await page.screenshot({ path: path.join(outDir, '03_mario_moved_left.png') });

// Pause -> Save States -> Carregar
await tapKey('Escape', 200, 1200);
await gameFrame.locator('button', { hasText: /Save States/i }).first().click();
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(outDir, '04_save_slot_ready.png') });

await gameFrame.getByText('Carregar', { exact: true }).first().click();
await page.waitForTimeout(2200);
await page.screenshot({ path: path.join(outDir, '05_after_load.png') });

// Pause -> Voltar ao catálogo -> Recentes
await tapKey('Escape', 200, 1200);
await gameFrame.locator('button', { hasText: /Voltar ao catálogo/i }).first().click();
await page.waitForTimeout(2000);

await page.getByRole('tab', { name: /Recentes/i }).first().click();
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(outDir, '06_recents_tab.png') });

await context.close();
fs.rmSync(profileDir, { recursive: true, force: true });

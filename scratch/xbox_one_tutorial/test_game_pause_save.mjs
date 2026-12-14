import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/flow_test2';
fs.mkdirSync(outDir, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webarcade-flow2-'));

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

// Click Super Nintendo
await page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first().click();
await page.waitForTimeout(2000);

// Search Super Mario World
await page.getByRole('button', { name: /buscar/i }).first().click();
await page.waitForTimeout(800);
await page.locator('input').first().fill('Super Mario World');
await page.keyboard.press('Enter');
await page.waitForTimeout(1500);

// Click exact Super Mario World card (not Yoshi's Island)
const cards = page.locator('button.lemuroid-game-card');
const cnt = await cards.count();
for (let i = 0; i < cnt; i++) {
  const txt = (await cards.nth(i).innerText()).trim();
  console.log('Card', i, ':', txt);
  if (/^Super Mario World$/i.test(txt)) {
    await cards.nth(i).click();
    break;
  }
}

// Wait for iframe and canvas inside iframe
await page.waitForTimeout(3000);
console.log('Frames after click:', page.frames().map(f => f.url()));
await page.screenshot({ path: path.join(outDir, '01_loading_game.png') });

await page.waitForTimeout(10000);
console.log('Frames after 13s:', page.frames().map(f => f.url()));
await page.screenshot({ path: path.join(outDir, '02_game_loaded.png') });

// Focus iframe and press Enter to start game
const gameFrame = page.frames().find(f => f !== page.mainFrame());
if (gameFrame) {
  await page.mouse.click(640, 360);
  await page.waitForTimeout(500);
  for (let k = 0; k < 4; k++) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1200);
  }
  await page.screenshot({ path: path.join(outDir, '03_gameplay.png') });

  // Open pause menu
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(outDir, '04_pause_menu.png') });

  const pauseBtns = await gameFrame.evaluate(() =>
    [...document.querySelectorAll('button, [role="button"]')].map(b => ({
      cls: b.className,
      text: (b.innerText || b.getAttribute('aria-label') || b.title || '').trim(),
    }))
  );
  console.log('Pause buttons:', JSON.stringify(pauseBtns, null, 2));

  // Click Save States
  const saveStatesBtn = gameFrame.locator('button, [role="button"]', { hasText: /Save States|Salvar/i }).first();
  if (await saveStatesBtn.isVisible().catch(() => false)) {
    await saveStatesBtn.click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(outDir, '05_save_states.png') });
    const slotBtns = await gameFrame.evaluate(() =>
      [...document.querySelectorAll('button, [role="button"]')].map(b => (b.innerText || '').trim())
    );
    console.log('SaveStates buttons:', slotBtns);

    // Click Salvar
    const saveBtn = gameFrame.locator('button, [role="button"]', { hasText: /^Salvar$/i }).first();
    if (await saveBtn.isVisible().catch(() => false)) {
      await saveBtn.click();
      await page.waitForTimeout(2500);
      await page.screenshot({ path: path.join(outDir, '06_after_save.png') });
    }
  }
}

await context.close();
fs.rmSync(profileDir, { recursive: true, force: true });

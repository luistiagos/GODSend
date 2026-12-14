import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/flow_mk3';
fs.mkdirSync(outDir, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webarcade-mk3-'));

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

async function tapKey(code, holdMs = 250, waitAfter = 1000) {
  await page.keyboard.down(code);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(code);
  await page.waitForTimeout(waitAfter);
}

// Title -> 1P GAME -> MARIOKART GP -> Choose driver (Mario) -> 1P OK? -> Mushroom Cup -> OK -> Race!
await tapKey('KeyZ', 250, 1200);
await tapKey('KeyZ', 250, 1200);
await tapKey('KeyZ', 250, 1200);
await tapKey('KeyZ', 250, 1200);
await tapKey('KeyZ', 250, 1200);
await tapKey('KeyZ', 250, 1200);
await page.waitForTimeout(5500);
await page.screenshot({ path: path.join(outDir, '01_race_start.png') });

// Drive forward with KeyZ (B = accelerate)
await page.keyboard.down('KeyZ');
await page.waitForTimeout(2600);
await page.keyboard.up('KeyZ');
await page.screenshot({ path: path.join(outDir, '02_driving.png') });

// Pause -> Save States -> Salvar
await tapKey('Escape', 250, 1200);
await gameFrame.locator('button', { hasText: /Save States/i }).first().click();
await gameFrame.getByText('Salvar', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
await page.waitForTimeout(500);
await gameFrame.getByText('Salvar', { exact: true }).first().click();
await page.waitForTimeout(1800);

// Turn right off track for 2.5s
await page.keyboard.down('KeyZ');
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(2200);
await page.keyboard.up('ArrowRight');
await page.keyboard.up('KeyZ');
await page.screenshot({ path: path.join(outDir, '03_off_track.png') });

// Pause -> Save States -> inspect filled slot -> Carregar
await tapKey('Escape', 250, 1200);
await gameFrame.locator('button', { hasText: /Save States/i }).first().click();
await gameFrame.getByText('Carregar', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
await page.waitForTimeout(600);
await page.screenshot({ path: path.join(outDir, '04_slot_filled.png') });
await gameFrame.getByText('Carregar', { exact: true }).first().click();
await page.waitForTimeout(1800);
await page.screenshot({ path: path.join(outDir, '05_loaded_back.png') });

// Pause -> Voltar ao catálogo -> Limpar busca -> Recentes
await tapKey('Escape', 250, 1200);
await gameFrame.locator('button', { hasText: /Voltar ao catálogo/i }).first().click();
await page.waitForTimeout(1500);
const clearBtn = page.locator('button', { hasText: /Limpar busca/i }).first();
if (await clearBtn.isVisible().catch(() => false)) await clearBtn.click();
await page.waitForTimeout(800);
await page.getByRole('tab', { name: /Recentes/i }).first().click();
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(outDir, '06_recents.png') });

await ctx.close();
fs.rmSync(profileDir, { recursive: true, force: true });
console.log('MK3 COMPLETE!');

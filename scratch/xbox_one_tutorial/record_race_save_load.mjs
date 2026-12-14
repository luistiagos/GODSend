import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/recordings';
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tut-race-'));

// Auth silently
{
  const ctxA = await chromium.launchPersistentContext(profileDir, {
    channel: 'chrome', headless: true, viewport: { width: 1280, height: 720 }, locale: 'pt-BR',
    ignoreDefaultArgs: ['--enable-automation'], args: ['--lang=pt-BR'],
  });
  const p = ctxA.pages()[0] || (await ctxA.newPage());
  await p.goto('https://play.digitalstoregames.com/', { waitUntil: 'domcontentloaded' });
  await p.locator('input').first().waitFor({ state: 'visible', timeout: 25000 });
  await p.locator('input').nth(0).fill('hablichluis@gmail.com');
  await p.locator('input').nth(1).fill('luis1234');
  await p.getByRole('button', { name: /entrar/i }).first().click();
  await p.locator('button.lemuroid-system-card').first().waitFor({ state: 'visible', timeout: 25000 });
  await ctxA.close();
}

const tmpDir = path.join(outDir, 'tmp_race');
fs.mkdirSync(tmpDir, { recursive: true });
const ctx = await chromium.launchPersistentContext(profileDir, {
  channel: 'chrome', headless: false, viewport: { width: 1280, height: 720 }, locale: 'pt-BR',
  recordVideo: { dir: tmpDir, size: { width: 1280, height: 720 } },
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions', '--lang=pt-BR', '--autoplay-policy=no-user-gesture-required'],
});
const page = ctx.pages()[0] || (await ctx.newPage());
const t0 = Date.now();
const events = [];
const mark = (name) => {
  const t = Number(((Date.now() - t0) / 1000).toFixed(3));
  events.push({ event: name, t });
  console.log(`[RACE] ${t}s -> ${name}`);
};

await page.goto('https://play.digitalstoregames.com/', { waitUntil: 'domcontentloaded' });
await page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first().waitFor({ state: 'visible', timeout: 25000 });
await page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first().click();
await page.locator('button.lemuroid-game-card').first().waitFor({ state: 'visible', timeout: 20000 });
await page.getByRole('button', { name: /buscar/i }).first().click();
await page.locator('input').first().waitFor({ state: 'visible', timeout: 10000 });
await page.locator('input').first().fill('Super Mario Kart');
await page.keyboard.press('Enter');
await page.waitForTimeout(1200);
await page.locator('button.lemuroid-game-card').first().click();

await page.waitForTimeout(3000);
let gameFrame = page.frames().find((f) => f !== page.mainFrame());
for (let i = 0; i < 20 && !gameFrame; i++) {
  await page.waitForTimeout(500);
  gameFrame = page.frames().find((f) => f !== page.mainFrame());
}
await gameFrame.locator('canvas').first().waitFor({ state: 'visible', timeout: 30000 });
await page.waitForTimeout(4500);
await page.mouse.click(640, 360);

async function tapKey(code, holdMs = 280, waitAfter = 1000) {
  await page.keyboard.down(code);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(code);
  await page.waitForTimeout(waitAfter);
}

// Keep tapping KeyZ every 1.4s until we are clearly inside Mushroom Cup -> Race!
// Title -> 1P -> GP -> 50cc -> YES -> Driver Select (takes ~3.5s) -> Mario -> 1P OK? -> Cup
for (let i = 0; i < 4; i++) await tapKey('KeyZ', 280, 1000); // -> Choose your driver
await page.waitForTimeout(3000);
await tapKey('KeyZ', 280, 1400); // Mario -> 1P OK?
await tapKey('KeyZ', 280, 2500); // Confirm 1P OK? -> 50cc Mushroom Cup
await tapKey('KeyZ', 280, 1200); // Confirm Mushroom Cup -> Mario Circuit 1!
await tapKey('KeyZ', 280, 1200); // extra confirm in case Mushroom Cup needed one more
mark('lakitu_countdown');
await page.waitForTimeout(6500);

mark('race_driving_start');
await page.keyboard.down('KeyZ');
await page.waitForTimeout(3200);
await page.keyboard.down('ArrowLeft');
await page.waitForTimeout(350);
await page.keyboard.up('ArrowLeft');
await page.waitForTimeout(1200);
await page.keyboard.up('KeyZ');
mark('race_saved_spot');

async function injectTutorialCursor(frame) {
  await frame.evaluate(() => {
    if (document.getElementById('__tut_cursor')) return;
    const style = document.createElement('style');
    style.textContent = `
      #__tut_cursor { position: fixed; top: 0; left: 0; width: 28px; height: 28px; pointer-events: none; z-index: 2147483647; transform: translate(640px, 360px); transition: transform 0.65s cubic-bezier(0.22,1,0.36,1); filter: drop-shadow(0 3px 6px rgba(0,0,0,0.75)); }
      #__tut_ripple { position: fixed; top: 0; left: 0; width: 46px; height: 46px; margin-left: -23px; margin-top: -23px; border-radius: 50%; border: 3px solid #22c55e; background: rgba(34,197,94,0.25); pointer-events: none; z-index: 2147483646; opacity: 0; transform: scale(0.3); }
      @keyframes __tut_ripple_anim { 0% { opacity: 0.95; transform: scale(0.35); } 100% { opacity: 0; transform: scale(1.7); } }
      .__tut_ripple_active { animation: __tut_ripple_anim 0.55s ease-out forwards; }
      .__tut_highlight { outline: 3px solid #22c55e !important; outline-offset: 3px !important; box-shadow: 0 0 0 7px rgba(34,197,94,0.24) !important; }
    `;
    document.head.appendChild(style);
    const c = document.createElement('div'); c.id = '__tut_cursor';
    c.innerHTML = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M4 2L19 12.5L11.5 13.8L8.2 21L4 2Z" fill="#fff" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
    document.body.appendChild(c);
    const r = document.createElement('div'); r.id = '__tut_ripple'; document.body.appendChild(r);
  });
}

async function smoothClickFrame(locator, pauseBefore = 600, pauseAfter = 800) {
  await locator.waitFor({ state: 'visible', timeout: 15000 });
  await injectTutorialCursor(gameFrame);
  const box = await locator.boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await gameFrame.evaluate(({ x, y }) => {
    const c = document.getElementById('__tut_cursor');
    if (c) { c.style.opacity = '1'; c.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; }
  }, { x: cx, y: cy });
  await page.waitForTimeout(700);
  await locator.evaluate((el) => el.classList.add('__tut_highlight')).catch(() => {});
  await page.waitForTimeout(pauseBefore);
  await gameFrame.evaluate(({ x, y }) => {
    const r = document.getElementById('__tut_ripple');
    if (!r) return;
    r.classList.remove('__tut_ripple_active'); r.style.left = `${Math.round(x)}px`; r.style.top = `${Math.round(y)}px`;
    void r.offsetWidth; r.classList.add('__tut_ripple_active');
  }, { x: cx, y: cy });
  await locator.click();
  await page.waitForTimeout(260);
  await gameFrame.evaluate(() => document.querySelectorAll('.__tut_highlight').forEach((e) => e.classList.remove('__tut_highlight'))).catch(() => {});
  await page.waitForTimeout(pauseAfter);
}

// Pause 1 -> Save States -> Salvar
await tapKey('Escape', 280, 1200);
mark('pause_1');
await page.waitForTimeout(1800);
await smoothClickFrame(gameFrame.locator('button', { hasText: /Save States/i }).first(), 600, 1000);
await gameFrame.getByText('Salvar', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
mark('slot_empty');
await page.waitForTimeout(1500);
await smoothClickFrame(gameFrame.getByText('Salvar', { exact: true }).first(), 600, 1000);
await gameFrame.evaluate(() => { const c = document.getElementById('__tut_cursor'); if (c) c.style.opacity = '0'; }).catch(() => {});
mark('resumed_after_save');

// Drive right onto grass/dirt for 2.5s
await page.keyboard.down('KeyZ');
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(2400);
await page.keyboard.up('ArrowRight');
await page.keyboard.up('KeyZ');
mark('off_track');

// Pause 2 -> Save States -> Carregar
await tapKey('Escape', 280, 1200);
mark('pause_2');
await smoothClickFrame(gameFrame.locator('button', { hasText: /Save States/i }).first(), 500, 900);
await gameFrame.getByText('Carregar', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
mark('slot_filled');
await page.waitForTimeout(2000);
await smoothClickFrame(gameFrame.getByText('Carregar', { exact: true }).first(), 600, 1000);
await gameFrame.evaluate(() => { const c = document.getElementById('__tut_cursor'); if (c) c.style.opacity = '0'; }).catch(() => {});
mark('loaded_back');

await page.keyboard.down('KeyZ');
await page.waitForTimeout(2200);
await page.keyboard.up('KeyZ');
mark('end');

const vidPath = await page.video().path();
await ctx.close();
await new Promise((r) => setTimeout(r, 800));
fs.copyFileSync(vidPath, path.join(outDir, 'rec_mario_race.webm'));
fs.writeFileSync(path.join(outDir, 'events_race.json'), JSON.stringify(events, null, 2));
fs.rmSync(profileDir, { recursive: true, force: true });
console.log('Saved rec_mario_race.webm cleanly!');

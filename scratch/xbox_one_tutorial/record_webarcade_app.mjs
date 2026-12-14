import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const outDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial/recordings';
fs.mkdirSync(outDir, { recursive: true });

async function injectTutorialCursor(page, accent = '#22c55e') {
  await page.evaluate((accent) => {
    if (document.getElementById('__tut_cursor')) return;
    const style = document.createElement('style');
    style.textContent = `
      #__tut_cursor {
        position: fixed; top: 0; left: 0; width: 28px; height: 28px;
        pointer-events: none; z-index: 2147483647;
        transform: translate(640px, 360px);
        transition: transform 0.65s cubic-bezier(0.22, 1, 0.36, 1);
        filter: drop-shadow(0 3px 6px rgba(0,0,0,0.75));
      }
      #__tut_ripple {
        position: fixed; top: 0; left: 0; width: 46px; height: 46px;
        margin-left: -23px; margin-top: -23px; border-radius: 50%;
        border: 3px solid ${accent}; background: rgba(34, 197, 94, 0.25);
        pointer-events: none; z-index: 2147483646; opacity: 0; transform: scale(0.3);
      }
      @keyframes __tut_ripple_anim {
        0% { opacity: 0.95; transform: scale(0.35); }
        100% { opacity: 0; transform: scale(1.7); }
      }
      .__tut_ripple_active { animation: __tut_ripple_anim 0.55s ease-out forwards; }
      .__tut_highlight {
        outline: 3px solid ${accent} !important; outline-offset: 3px !important;
        box-shadow: 0 0 0 7px rgba(34, 197, 94, 0.24) !important;
      }
    `;
    document.head.appendChild(style);
    const cursor = document.createElement('div');
    cursor.id = '__tut_cursor';
    cursor.innerHTML = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M4 2L19 12.5L11.5 13.8L8.2 21L4 2Z" fill="#ffffff" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
    document.body.appendChild(cursor);
    const ripple = document.createElement('div');
    ripple.id = '__tut_ripple';
    document.body.appendChild(ripple);
  }, accent);
}

async function moveCursorTo(page, locator) {
  await locator.waitFor({ state: 'visible', timeout: 20000 });
  const box = await locator.boundingBox();
  if (!box) return;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.evaluate(({ x, y }) => {
    const c = document.getElementById('__tut_cursor');
    if (c) c.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }, { x: cx, y: cy });
  await page.waitForTimeout(700);
}

async function smoothClick(page, locator, pauseBeforeMs = 450, pauseAfterMs = 700) {
  await locator.waitFor({ state: 'visible', timeout: 25000 });
  const vp = page.viewportSize() || { width: 1280, height: 720 };
  const preBox = await locator.boundingBox();
  if (!preBox || preBox.y < 10 || preBox.y + preBox.height > vp.height - 20) {
    await locator.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    await page.waitForTimeout(450);
  }
  const box = await locator.boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.evaluate(({ x, y }) => {
    const c = document.getElementById('__tut_cursor');
    if (c) c.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }, { x: cx, y: cy });
  await page.waitForTimeout(700);
  await locator.evaluate((el) => el.classList.add('__tut_highlight')).catch(() => {});
  await page.waitForTimeout(pauseBeforeMs);
  await page.evaluate(({ x, y }) => {
    const r = document.getElementById('__tut_ripple');
    if (!r) return;
    r.classList.remove('__tut_ripple_active');
    r.style.left = `${Math.round(x)}px`;
    r.style.top = `${Math.round(y)}px`;
    void r.offsetWidth;
    r.classList.add('__tut_ripple_active');
  }, { x: cx, y: cy });
  await locator.click();
  await page.waitForTimeout(260);
  await page.evaluate(() => {
    document.querySelectorAll('.__tut_highlight').forEach((el) => el.classList.remove('__tut_highlight'));
  }).catch(() => {});
  await page.waitForTimeout(pauseAfterMs);
}

async function hideCursorIn(target) {
  await target.evaluate(() => {
    const c = document.getElementById('__tut_cursor');
    if (c) c.style.opacity = '0';
  }).catch(() => {});
}

async function showCursorIn(target) {
  await target.evaluate(() => {
    const c = document.getElementById('__tut_cursor');
    if (c) c.style.opacity = '1';
  }).catch(() => {});
}

async function smoothClickFrame(page, frame, locator, pauseBeforeMs = 550, pauseAfterMs = 700) {
  await locator.waitFor({ state: 'visible', timeout: 25000 });
  await injectTutorialCursor(frame, '#22c55e');
  const box = await locator.boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await frame.evaluate(({ x, y }) => {
    const c = document.getElementById('__tut_cursor');
    if (c) {
      c.style.opacity = '1';
      c.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
  }, { x: cx, y: cy });
  await page.waitForTimeout(700);
  await locator.evaluate((el) => el.classList.add('__tut_highlight')).catch(() => {});
  await page.waitForTimeout(pauseBeforeMs);
  await frame.evaluate(({ x, y }) => {
    const r = document.getElementById('__tut_ripple');
    if (!r) return;
    r.classList.remove('__tut_ripple_active');
    r.style.left = `${Math.round(x)}px`;
    r.style.top = `${Math.round(y)}px`;
    void r.offsetWidth;
    r.classList.add('__tut_ripple_active');
  }, { x: cx, y: cy });
  await locator.click();
  await page.waitForTimeout(260);
  await frame.evaluate(() => {
    document.querySelectorAll('.__tut_highlight').forEach((el) => el.classList.remove('__tut_highlight'));
  }).catch(() => {});
  await page.waitForTimeout(pauseAfterMs);
}

const appProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'tut-app2-'));
{
  const ctxAuth = await chromium.launchPersistentContext(appProfile, {
    channel: 'chrome',
    headless: true,
    viewport: { width: 1280, height: 720 },
    locale: 'pt-BR',
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--lang=pt-BR'],
  });
  const pAuth = ctxAuth.pages()[0] || (await ctxAuth.newPage());
  await pAuth.goto('https://play.digitalstoregames.com/', { waitUntil: 'domcontentloaded' });
  await pAuth.locator('input').first().waitFor({ state: 'visible', timeout: 25000 });
  await pAuth.locator('input').nth(0).fill('hablichluis@gmail.com');
  await pAuth.locator('input').nth(1).fill('luis1234');
  await pAuth.getByRole('button', { name: /entrar/i }).first().click();
  await pAuth.locator('button.lemuroid-system-card').first().waitFor({ state: 'visible', timeout: 25000 });
  await ctxAuth.close();
}

{
  const appVidDir = path.join(outDir, 'tmp_app2');
  fs.mkdirSync(appVidDir, { recursive: true });
  const ctx = await chromium.launchPersistentContext(appProfile, {
    channel: 'chrome',
    headless: false,
    viewport: { width: 1280, height: 720 },
    locale: 'pt-BR',
    recordVideo: { dir: appVidDir, size: { width: 1280, height: 720 } },
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions', '--lang=pt-BR', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  const t0 = Date.now();
  const events = [];
  const mark = (name) => {
    const t = Number(((Date.now() - t0) / 1000).toFixed(3));
    events.push({ event: name, t });
    console.log(`[EVENT] ${t}s -> ${name}`);
  };

  await page.goto('https://play.digitalstoregames.com/', { waitUntil: 'domcontentloaded' });
  await page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first().waitFor({ state: 'visible', timeout: 25000 });
  await injectTutorialCursor(page, '#22c55e');
  mark('systems_ready');
  await page.waitForTimeout(2600);

  await moveCursorTo(page, page.locator('button.lemuroid-system-card', { hasText: 'Nintendo 64' }).first());
  await page.waitForTimeout(450);
  await moveCursorTo(page, page.locator('button.lemuroid-system-card', { hasText: 'PlayStation' }).first());
  await page.waitForTimeout(450);
  mark('click_snes');
  await smoothClick(page, page.locator('button.lemuroid-system-card', { hasText: 'Super Nintendo' }).first(), 550, 1200);
  await page.locator('button.lemuroid-game-card').first().waitFor({ state: 'visible', timeout: 20000 });
  mark('snes_games_ready');
  await page.waitForTimeout(2400);

  mark('click_search');
  await smoothClick(page, page.getByRole('button', { name: /buscar/i }).first(), 500, 800);
  await page.locator('input').first().waitFor({ state: 'visible', timeout: 10000 });
  mark('typing_search');
  await page.locator('input').first().type('Super Mario Kart', { delay: 95 });
  await page.waitForTimeout(700);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1600);
  mark('search_results_ready');

  mark('click_game');
  await smoothClick(page, page.locator('button.lemuroid-game-card').first(), 600, 1000);

  await page.waitForTimeout(3000);
  let gameFrame = page.frames().find((f) => f !== page.mainFrame());
  for (let i = 0; i < 20 && !gameFrame; i++) {
    await page.waitForTimeout(500);
    gameFrame = page.frames().find((f) => f !== page.mainFrame());
  }
  await gameFrame.locator('canvas').first().waitFor({ state: 'visible', timeout: 30000 });
  mark('game_booted');
  await page.waitForTimeout(6000);

  await page.mouse.click(640, 360);
  await hideCursorIn(page);

  async function tapKey(code, holdMs = 250, waitAfter = 950) {
    await page.keyboard.down(code);
    await page.waitForTimeout(holdMs);
    await page.keyboard.up(code);
    await page.waitForTimeout(waitAfter);
  }

  mark('navigating_game_menus');
  // 1: Title -> 1P GAME, 2: 1P -> GP, 3: GP -> 50cc, 4: 50cc -> YES
  for (let i = 0; i < 4; i++) {
    await tapKey('KeyZ', 260, 1100);
  }
  await page.waitForTimeout(1600); // Choose your driver fade-in
  await tapKey('KeyZ', 260, 1100); // Select Mario -> 1P OK?
  await tapKey('KeyZ', 260, 2200); // Confirm 1P OK? -> Mushroom Cup fade-in
  await tapKey('KeyZ', 260, 1000); // Confirm Mushroom Cup -> Race loads!
  mark('lakitu_countdown');
  await page.waitForTimeout(6800);

  mark('race_driving_start');
  await page.keyboard.down('KeyZ');
  await page.waitForTimeout(1800);
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowLeft');
  await page.waitForTimeout(1400);
  await page.keyboard.up('KeyZ');
  mark('race_driving_saved_spot');

  await tapKey('Escape', 250, 1200);
  mark('pause_menu_1');
  await injectTutorialCursor(gameFrame, '#22c55e');
  await page.waitForTimeout(2200);

  mark('click_save_states_1');
  await smoothClickFrame(page, gameFrame, gameFrame.locator('button', { hasText: /Save States/i }).first(), 600, 1000);
  await gameFrame.getByText('Salvar', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
  mark('save_slot_empty_ready');
  await page.waitForTimeout(1800);

  mark('click_salvar');
  await smoothClickFrame(page, gameFrame, gameFrame.getByText('Salvar', { exact: true }).first(), 600, 1200);
  await hideCursorIn(gameFrame);
  mark('resumed_after_save');
  await page.waitForTimeout(600);

  await page.keyboard.down('KeyZ');
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(2400);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('KeyZ');
  mark('drove_off_track');
  await page.waitForTimeout(400);

  await tapKey('Escape', 250, 1200);
  mark('pause_menu_2');
  await smoothClickFrame(page, gameFrame, gameFrame.locator('button', { hasText: /Save States/i }).first(), 500, 900);
  await gameFrame.getByText('Carregar', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
  mark('save_slot_filled_ready');
  await page.waitForTimeout(2200);

  mark('click_carregar');
  await smoothClickFrame(page, gameFrame, gameFrame.getByText('Carregar', { exact: true }).first(), 600, 1000);
  await hideCursorIn(gameFrame);
  mark('loaded_back_to_track');
  await page.keyboard.down('KeyZ');
  await page.waitForTimeout(1800);
  await page.keyboard.up('KeyZ');

  await tapKey('Escape', 250, 1200);
  mark('pause_menu_3');
  await smoothClickFrame(page, gameFrame, gameFrame.locator('button', { hasText: /Voltar ao catálogo/i }).first(), 600, 1200);

  await page.locator('button', { hasText: /Limpar busca/i }).first().waitFor({ state: 'visible', timeout: 15000 });
  await injectTutorialCursor(page, '#22c55e');
  await showCursorIn(page);
  mark('returned_to_catalog');
  await page.waitForTimeout(1200);
  await smoothClick(page, page.locator('button', { hasText: /Limpar busca/i }).first(), 450, 900);

  await page.getByRole('tab', { name: /Recentes/i }).first().waitFor({ state: 'visible', timeout: 15000 });
  mark('bottom_nav_visible');
  await page.waitForTimeout(1200);
  await smoothClick(page, page.getByRole('tab', { name: /Recentes/i }).first(), 600, 1200);
  mark('recents_open');
  await page.waitForTimeout(3500);
  mark('end');

  const vidPath = await page.video().path();
  await ctx.close();
  await new Promise((r) => setTimeout(r, 1000));
  fs.copyFileSync(vidPath, path.join(outDir, 'rec_app_gameplay.webm'));
  fs.writeFileSync(path.join(outDir, 'events_app.json'), JSON.stringify(events, null, 2));
  fs.rmSync(appProfile, { recursive: true, force: true });
  console.log('Saved rec_app_gameplay.webm cleanly!');
}

// Phone test: emulates a touch-screen phone in Chrome, checks the menus fit,
// then drives a race with real multi-touch on the on-screen controls.
// Usage: node tests/browser.mobile.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.argv[2] || 'http://localhost:3001';
const OUT = process.argv[3] || 'test-results';
fs.mkdirSync(OUT, { recursive: true });
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (c, m) => { console.log(`${c ? '  ok  ' : ' FAIL '} ${m}`); if (!c) failures++; };

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const phone = (w, h) => browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
const errs = [];
const watch = (page) => { page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text())); };

try {
  // ------------------------------------------------ menus, portrait and landscape
  for (const [name, w, h] of [['portrait', 390, 844], ['landscape', 844, 390]]) {
    const ctx = await phone(w, h);
    const page = await ctx.newPage();
    watch(page);
    console.log(`== Menus, phone ${name} (${w}x${h})`);
    for (const route of ['/', '/play', '/tracks', '/garage', '/multiplayer', '/settings', '/how-to-play']) {
      await page.goto(BASE + route);
      await sleep(route === '/garage' ? 2500 : 700);
      const m = await page.evaluate(() => {
        const vw = window.innerWidth;
        // anything wider than the screen that is not inside a horizontal scroller
        const wide = [...document.querySelectorAll('body *')].filter((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.right <= vw + 2) return false;
          for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return false; }
          return true;
        });
        return { overflow: document.documentElement.scrollWidth - vw, wide: wide.slice(0, 3).map((el) => el.className || el.tagName) };
      });
      check(m.overflow <= 2 && m.wide.length === 0, `${route.padEnd(13)} fits the screen width${m.wide.length ? ' (too wide: ' + m.wide.join(', ') + ')' : ''}`);
      await page.screenshot({ path: path.join(OUT, `mobile-${name}-${route.replace(/\W/g, '') || 'home'}.png`) });
    }
    if (name === 'portrait') {
      // the lobby in portrait: join flow is usable
      await page.goto(BASE + '/multiplayer');
      await page.getByText('Connected to game server').waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: 'Create room' }).scrollIntoViewIfNeeded();
      await page.getByRole('button', { name: 'Create room' }).tap();
      await page.waitForURL(/\/multiplayer\/[A-Z0-9]{6}$/);
      await sleep(600);
      const lob = await page.evaluate(() => {
        const vis = (sel) => { const el = document.querySelector(sel); if (!el) return false; const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.width > 0; };
        return { start: vis('.lobby-action .btn'), cars: document.querySelectorAll('.car-strip .ccard').length, pics: document.querySelectorAll('.player-row .pcarpic').length };
      });
      check(lob.start && lob.cars === 7 && lob.pics === 1, `lobby: Start button on screen without scrolling, ${lob.cars} cars to choose, player's car pictured`);
      await page.screenshot({ path: path.join(OUT, 'mobile-portrait-lobby.png') });
      await page.getByRole('button', { name: 'Leave room' }).tap();
    }
    await ctx.close();
  }

  // ------------------------------------------------------- racing with touch
  console.log('== Race with touch controls (phone landscape 844x390)');
  const ctx = await phone(844, 390);
  const page = await ctx.newPage();
  watch(page);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i, radiusX: 12, radiusY: 12, force: 1 })) });
  await page.goto(BASE + '/');
  await page.evaluate(() => localStorage.setItem('apex-velocity-settings', JSON.stringify({ state: { trackId: 'sunnybay', carId: 'hopper', laps: 2, aiCount: 3, items: true }, version: 2 })));
  await page.goto(BASE + '/play');
  await page.getByRole('button', { name: 'Start race' }).scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Start race' }).tap();
  await page.waitForSelector('.hud.touch', { timeout: 90000 });
  check(await page.locator('.touch .t-steer').isVisible(), 'touch controls appear on a phone automatically');
  await page.waitForFunction(() => window.__race?.phase === 'racing', null, { timeout: 30000 });
  await sleep(2500);
  const s1 = await page.evaluate(() => ({ v: window.__race.local.vehicle.forwardSpeed, tier: window.__perf.tier }));
  check(s1.v > 8, `auto-accelerate: the car drives off by itself (${(s1.v * 3.6).toFixed(0)} km/h), graphics start on the phone tier (${s1.tier})`);
  await page.screenshot({ path: path.join(OUT, 'mobile-race-1.png') });

  const box = async (sel) => { const b = await page.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height }; };
  const pad = await box('.t-steer');
  const brake = await box('.t-btn.brake');
  // steer right: finger on the right end of the pad
  await touch('touchStart', [{ x: pad.x + pad.w * 0.36, y: pad.y, id: 1 }]);
  await sleep(450);
  const right = await page.evaluate(() => window.__race.local.vehicle.steer);
  // slide the same finger to the left end
  await touch('touchMove', [{ x: pad.x - pad.w * 0.36, y: pad.y, id: 1 }]);
  await sleep(600);
  const left = await page.evaluate(() => window.__race.local.vehicle.steer);
  check(right < -0.05 && left > 0.05, `steering slider follows the thumb (right ${right.toFixed(2)}, left ${left.toFixed(2)} rad)`);
  // second finger on the brake while the first still steers: true multi-touch
  const v0 = await page.evaluate(() => window.__race.local.vehicle.forwardSpeed);
  await touch('touchMove', [{ x: pad.x, y: pad.y, id: 1 }]);
  await touch('touchStart', [{ x: pad.x, y: pad.y, id: 1 }, { x: brake.x, y: brake.y, id: 2 }]);
  await sleep(900);
  const both = await page.evaluate(() => ({ v: window.__race.local.vehicle.forwardSpeed, brake: window.__race.local.vehicle.brake, t: { ...window.__input_touch } }));
  check(both.brake > 0.5 && both.v < v0 - 2, `brake works while steering with the other thumb (${(v0 * 3.6).toFixed(0)} -> ${(both.v * 3.6).toFixed(0)} km/h)`);
  await touch('touchEnd', []);
  await sleep(300);
  check(await page.evaluate(() => window.__race.local.vehicle.brake) < 0.1, 'lifting the fingers releases the controls');

  // item slot is tappable
  await page.evaluate(() => { const s = window.__race; const p = s.itemWorld.players.get(s.local.id); p.item = 'turbo'; p.readyAt = 0; s.items.held.set(s.local.id, { item: 'turbo', readyAt: 0 }); });
  await sleep(250);
  const slot = await box('.item-slot');
  await page.touchscreen.tap(slot.x, slot.y);
  await sleep(400);
  check(await page.evaluate(() => window.__race.local.vehicle.boosting && !window.__race.items.held.has(window.__race.local.id)), 'tapping the item slot uses the power-up (turbo fired)');

  // pause button
  await page.locator('.t-top button').first().tap();
  await page.getByRole('button', { name: 'Resume' }).waitFor({ timeout: 5000 });
  check(true, 'pause button opens the menu');
  await page.screenshot({ path: path.join(OUT, 'mobile-race-2-paused.png') });
  await page.getByRole('button', { name: 'Resume' }).tap();
  await sleep(1500);
  const fps = await page.evaluate(() => { const ft = window.__perf.frameTimes.slice(-120); return 1000 / (ft.reduce((a, b) => a + b, 0) / ft.length); });
  console.log(`      (frame rate in this emulation: ${fps.toFixed(0)} FPS, auto tier ${await page.evaluate(() => window.__perf.tier)})`);
  await page.screenshot({ path: path.join(OUT, 'mobile-race-3.png') });

  // portrait: the rotate hint covers the race
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(500);
  check(await page.locator('.rotate-hint').isVisible(), 'held upright, the race asks you to turn the phone sideways');
  await page.screenshot({ path: path.join(OUT, 'mobile-race-4-portrait.png') });
  await ctx.close();

  const real = errs.filter((m) => !/X3595|gradient instruction|deprecated|PCFSoftShadowMap|fullscreen|orientation/i.test(m));
  check(real.length === 0, `no page errors (${real.slice(0, 3).join(' | ')})`);
} catch (e) {
  console.error('FAILURE', e);
  failures++;
}
await browser.close();
console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL MOBILE CHECKS PASSED');
process.exit(failures ? 1 : 0);

// Browser smoke test: drives the real game in Chrome, collects console errors,
// takes screenshots. Usage: node tests/browser.smoke.mjs [baseUrl] [outDir]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] || 'http://localhost:3001';
const OUT = process.argv[3] || 'test-results';
fs.mkdirSync(OUT, { recursive: true });
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

const steps = (process.env.STEPS || 'menu,race').split(',');
try {
  if (steps.includes('menu')) {
    await page.goto(BASE + '/');
    await sleep(3500);
    await shot('01-menu');
    for (const p of ['garage', 'tracks', 'multiplayer', 'settings', 'how-to-play', 'play']) {
      await page.goto(`${BASE}/${p}`);
      await sleep(p === 'garage' ? 3000 : 900);
      await shot(`02-${p}`);
    }
  }
  if (steps.includes('race')) {
    const track = process.env.TRACK || 'metro';
    await page.goto(BASE + '/');
    await page.evaluate((track) => {
      const k = 'apex-velocity-settings';
      const s = JSON.parse(localStorage.getItem(k) || '{"state":{},"version":1}');
      s.state = { ...s.state, trackId: track, quality: process?.env?.Q || s.state.quality || 'high', showFps: true, laps: 1 };
      localStorage.setItem(k, JSON.stringify(s));
    }, track).catch(async () => {
      await page.evaluate((track) => {
        const k = 'apex-velocity-settings';
        const s = JSON.parse(localStorage.getItem(k) || '{"state":{},"version":1}');
        s.state = { ...s.state, trackId: track, showFps: true, laps: 1 };
        localStorage.setItem(k, JSON.stringify(s));
      }, track);
    });
    await page.goto(BASE + '/play');
    await sleep(500);
    await page.getByText('Start race').click();
    await page.waitForSelector('.hud', { timeout: 60000 });
    await sleep(1500);
    await shot(`10-${track}-countdown`);
    await sleep(3000);
    await page.keyboard.down('KeyW');
    await sleep(2500);
    await shot(`11-${track}-accel`);
    await sleep(3000);
    await page.keyboard.down('ShiftLeft');
    await sleep(1200);
    await shot(`12-${track}-nitro`);
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.down('KeyA');
    await page.keyboard.down('Space');
    await sleep(900);
    await shot(`13-${track}-drift`);
    await page.keyboard.up('Space');
    await page.keyboard.up('KeyA');
    await sleep(2500);
    await page.keyboard.up('KeyW');
    await page.keyboard.press('KeyC');
    await page.keyboard.press('KeyC');
    await sleep(600);
    await shot(`14-${track}-hoodcam`);
    await page.keyboard.press('KeyC');
    await page.keyboard.press('KeyC');
    const hud = await page.evaluate(() => document.querySelector('.fps')?.textContent);
    console.log('FPS readout:', hud);
  }
} catch (e) {
  console.error('SMOKE FAILURE:', e.message);
  await shot('99-failure').catch(() => {});
  errors.push(`[test] ${e.message}`);
}
await browser.close();
const relevant = errors.filter((e) => !/GPU stall|WebGL: INVALID_ENUM|Automatic fallback to software|AudioContext was not allowed|THREE.WebGLRenderer: Context Lost/.test(e));
console.log(`\nConsole errors/warnings (${relevant.length}):`);
for (const e of [...new Set(relevant)].slice(0, 40)) console.log('  ', e.slice(0, 300));

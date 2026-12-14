// Photographs every track and car from the running game for the menu cards.
//   npm run build && npm start        (in one terminal)
//   node scripts/make-thumbs.mjs      (in another)  -> public/img/tracks, public/img/cars
// then build again so the pictures are served. Needs Chrome and a GPU.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TRACKS } from '../shared/tracks.js';
import { CARS } from '../shared/cars.js';

const BASE = process.argv[2] || 'http://localhost:3001';
const ONLY = process.argv[3] ? process.argv[3].split(',') : null;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_T = path.join(ROOT, 'public/img/tracks');
const OUT_C = path.join(ROOT, 'public/img/cars');
fs.mkdirSync(OUT_T, { recursive: true });
fs.mkdirSync(OUT_C, { recursive: true });
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// which car stars on each track's card, and when to press the shutter
const SHOTS = {
  metro: { car: 'vortex', after: 7 },
  alpine: { car: 'raptor', after: 9 },
  neon: { car: 'aero', after: 8 },
  grandprix: { car: 'raptor', after: 8 },
  coastal: { car: 'titan', after: 8 },
  sunnybay: { car: 'hopper', jump: true }, // jump: press the shutter as the car reaches the first ramp
  canyon: { car: 'brute', jump: true },
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });

// ------------------------------------------------------------------ tracks
for (const def of TRACKS) {
  if (ONLY && !ONLY.includes(def.id)) continue;
  const cfg = SHOTS[def.id] || { car: 'vortex', after: 8 };
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.goto(BASE + '/');
  await page.evaluate(([track, car]) => localStorage.setItem('apex-velocity-settings', JSON.stringify({ state: { trackId: track, carId: car, quality: 'ultra', laps: 3, aiCount: 5, items: true, handling: 'arcade', camera: 'chase', showFps: false, muted: true }, version: 2 })), [def.id, cfg.car]);
  await page.goto(BASE + '/play');
  await page.getByText('Start race').click();
  await page.waitForFunction(() => window.__race?.phase === 'racing', null, { timeout: 90000 });
  await page.evaluate(() => {
    window.__race.autopilot = true;
    for (const c of window.__race.cars) c.render.hideTag = true;
  });
  await page.addStyleTag({ content: '.hud, .fps, .center-msg, .countdown { display: none !important; }' });
  if (cfg.jump) {
    // wheels just off the lip of the first ramp, and not in the middle of an item spin-out
    await page
      .waitForFunction(() => {
        const s = window.__race;
        const v = s.local.vehicle;
        const d = s.local.tracker.lastS - s.track.jumps[0].s;
        return d > 14 && d < 40 && !v.grounded && !v.spin;
      }, null, { timeout: 120000, polling: 16 })
      .catch(() => console.log('  (no clean jump seen, taking the picture anyway)'));
  } else await sleep(cfg.after * 1000);
  const file = path.join(OUT_T, `${def.id}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
  console.log(`track ${def.id.padEnd(10)} -> ${path.relative(ROOT, file)} (${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
  await page.close();
}

// -------------------------------------------------------------------- cars
for (const car of CARS) {
  if (ONLY && !ONLY.includes(car.id)) continue;
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  await page.goto(`${BASE}/thumb/${car.id}`);
  await page.waitForSelector('canvas', { timeout: 30000 });
  await sleep(3000);
  const file = path.join(OUT_C, `${car.id}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 84 });
  console.log(`car   ${car.id.padEnd(10)} -> ${path.relative(ROOT, file)} (${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
  await page.close();
}
await browser.close();

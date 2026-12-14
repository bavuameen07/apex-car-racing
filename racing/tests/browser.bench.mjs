// FPS benchmark: drives a race on each track and reports avg FPS, 1% low and draw calls.
// Usage: node tests/browser.bench.mjs [baseUrl] [quality] [tracks]
// Env: CAPPED=1 keeps the normal 60 Hz frame cap (like real play) and reports how
//      many frames were on time; without it the cap is removed to show headroom.
//      VIEWPORT=1920x1080, THROTTLE=4 (CPU slowdown factor).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { TRACK_IDS } from '../shared/tracks.js';
const BASE = process.argv[2] || 'http://localhost:3001';
const QUALITY = process.argv[3] || 'high';
const TRACKS = process.argv[4] ? process.argv[4].split(',') : TRACK_IDS;
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...(process.env.CAPPED ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'])] });
const [VW, VH] = (process.env.VIEWPORT || '1920x1080').split('x').map(Number);
const page = await browser.newPage({ viewport: { width: VW, height: VH } });
// THROTTLE=4 slows the CPU 4x to imitate a weak laptop
if (process.env.THROTTLE) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.THROTTLE) });
const rows = [];
for (const track of TRACKS) {
  await page.goto(BASE + '/');
  await page.evaluate(([track, q]) => localStorage.setItem('apex-velocity-settings', JSON.stringify({ state: { trackId: track, quality: q, laps: 3, aiCount: 5 }, version: 2 })), [track, QUALITY]);
  await page.goto(BASE + '/race', { waitUntil: 'load' });
  await page.goto(BASE + '/play');
  await page.getByText('Start race').click();
  await page.waitForFunction(() => window.__race?.phase === 'racing', null, { timeout: 60000 });
  await page.keyboard.down('KeyW');
  await sleep(2000);
  await page.evaluate(() => (window.__perf.frameTimes = []));
  // drive 12 s with some steering so the camera sweeps the scenery
  for (let i = 0; i < 6; i++) {
    await page.keyboard.down(i % 2 ? 'KeyA' : 'KeyD');
    await sleep(700);
    await page.keyboard.up(i % 2 ? 'KeyA' : 'KeyD');
    await sleep(1300);
  }
  const r = await page.evaluate(() => {
    const ft = window.__perf.frameTimes.slice().sort((a, b) => a - b);
    const avg = ft.reduce((s, x) => s + x, 0) / ft.length;
    const p99 = ft[Math.floor(ft.length * 0.99)];
    return { onTime: (100 * ft.filter((x) => x < 20).length) / ft.length, worst: ft[ft.length - 1], fps: 1000 / avg, low1: 1000 / p99, calls: window.__perf.calls, tris: window.__perf.triangles, frames: ft.length, tier: window.__perf.tier };
  });
  await page.keyboard.up('KeyW');
  rows.push({ track, ...r });
  console.log(`${track.padEnd(10)} ${process.env.CAPPED ? `on-time frames ${r.onTime.toFixed(1)}% | worst frame ${r.worst.toFixed(0)} ms | ` : ''}avg ${r.fps.toFixed(0).padStart(4)} fps | 1% low ${r.low1.toFixed(0).padStart(4)} fps | draw calls ${String(r.calls).padStart(5)} | tris ${(r.tris / 1000).toFixed(0)}k${r.tier != null ? ' | auto tier ' + r.tier : ''}`);
}
await browser.close();

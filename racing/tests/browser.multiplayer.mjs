// Two independent browser sessions race each other through the real server.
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
const mk = async (name, car, base = BASE) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } }); // separate storage = separate player
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await page.goto(base + '/');
  await page.evaluate(([name, car]) => localStorage.setItem('apex-velocity-settings', JSON.stringify({ state: { playerName: name, carId: car, quality: 'medium' }, version: 1 })), [name, car]);
  return { page, errs, ctx };
};
try {
  const A = await mk('HostAlice', 'raptor');
  await A.page.goto(BASE + '/multiplayer');
  await A.page.getByText('Laps').first().waitFor();
  await A.page.locator('.seg button', { hasText: /^1$/ }).first().click();
  await A.page.getByText('Create room', { exact: true }).click();
  await A.page.waitForURL(/\/multiplayer\/[A-Z0-9]{6}$/);
  const code = A.page.url().split('/').pop();
  check(true, `host created room ${code}`);
  const invite = await A.page.locator('.invite input').first().inputValue();
  check(invite.endsWith(`/multiplayer/${code}`), `invitation link shown: ${invite}`);
  await A.page.getByText('Same Wi-Fi (LAN) link').waitFor({ timeout: 5000 }).catch(() => {});
  const vals = await A.page.locator('.invite input').evaluateAll((els) => els.map((e) => e.value));
  const lan = vals.find((v) => /^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/multiplayer\//.test(v)) || '';
  check(/^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/multiplayer\//.test(lan), `LAN invitation link shown: ${lan}`);

  const B = await mk('GuestBob', 'titan', lan ? new URL(lan).origin : BASE);
  // guest opens the invitation link (use the LAN address = like a second device on Wi-Fi)
  await B.page.goto(lan || invite);
  await B.page.getByText('HostAlice', { exact: true }).waitFor({ timeout: 15000 });
  await A.page.getByText('GuestBob', { exact: true }).waitFor({ timeout: 15000 });
  check(true, 'both players see each other in the lobby (guest joined via LAN link)');
  const startBtn = A.page.getByRole('button', { name: 'Start race' });
  check(await startBtn.isDisabled(), 'Start disabled while guest not ready');
  await B.page.getByRole('button', { name: 'Ready', exact: true }).click();
  await A.page.locator('.badge.ready').nth(1).waitFor();
  await sleep(300);
  check(!(await startBtn.isDisabled()), 'Start enabled once guest is ready');
  await A.page.screenshot({ path: path.join(OUT, 'mp-01-lobby-host.png') });
  await startBtn.click();
  await Promise.all([A.page.waitForSelector('.hud', { timeout: 60000 }), B.page.waitForSelector('.hud', { timeout: 60000 })]);
  check(true, 'race view loaded on both clients');
  await sleep(2500);
  await B.page.screenshot({ path: path.join(OUT, 'mp-02-countdown-guest.png') });
  // wait for GO
  await A.page.waitForFunction(() => window.__race?.phase === 'racing', null, { timeout: 15000 });
  await B.page.waitForFunction(() => window.__race?.phase === 'racing', null, { timeout: 15000 });
  check(true, 'countdown finished on both clients');
  await A.page.keyboard.down('KeyW');
  await B.page.keyboard.down('KeyW');
  await sleep(5000);
  // compare: what B sees of A vs A's own position
  const probe = async (p) => p.evaluate(() => {
    const s = window.__race;
    const remote = s.cars.find((c) => c.kind === 'remote');
    return { me: s.local.render.pos.toArray(), meSpeed: s.local.render.speed, remote: remote ? { pos: remote.render.pos.toArray(), visible: remote.render.visible, name: remote.name } : null, t: Date.now() };
  });
  const [pa, pb] = await Promise.all([probe(A.page), probe(B.page)]);
  check(pa.meSpeed > 20 && pb.meSpeed > 20, `both cars driving (${(pa.meSpeed * 3.6).toFixed(0)} / ${(pb.meSpeed * 3.6).toFixed(0)} km/h)`);
  check(pb.remote?.visible && pb.remote.name === 'HostAlice', 'guest renders host car');
  check(pa.remote?.visible && pa.remote.name === 'GuestBob', 'host renders guest car');
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  const errAB = dist(pa.me, pb.remote.pos);
  const errBA = dist(pb.me, pa.remote.pos);
  // remote view is ~110 ms behind by design (interpolation buffer): at ~40 m/s that is ~5 m
  check(errAB < 12 && errBA < 12, `remote positions track real positions (offset ${errAB.toFixed(1)} m / ${errBA.toFixed(1)} m, interpolation delay ~110 ms)`);
  await A.page.screenshot({ path: path.join(OUT, 'mp-03-race-host.png') });
  await B.page.screenshot({ path: path.join(OUT, 'mp-04-race-guest.png') });
  // smoothness: sample remote position on B every frame for 1s, check no teleport jumps
  const jumps = await B.page.evaluate(() => new Promise((res) => {
    const s = window.__race; const r = s.cars.find((c) => c.kind === 'remote');
    let last = null; let maxStep = 0; let n = 0; const t0 = performance.now();
    const f = () => { const p = r.render.pos; if (last) maxStep = Math.max(maxStep, Math.hypot(p.x - last.x, p.z - last.z)); last = p.clone(); n++;
      if (performance.now() - t0 < 1000) requestAnimationFrame(f); else res({ maxStep, n }); };
    requestAnimationFrame(f);
  }));
  check(jumps.maxStep < 3, `remote car moves smoothly (max per-frame step ${jumps.maxStep.toFixed(2)} m over ${jumps.n} frames)`);
  // power-ups: both machines show the same boxes and, once collected, the same inventories
  const itemsNow = (p) => p.evaluate(() => { const s = window.__race; return s.items ? { boxes: s.items.boxes.length, held: [...s.items.held.entries()].map(([id, h]) => id + ':' + h.item).sort().join(',') } : null; });
  await A.page.waitForFunction(() => window.__race.items?.held.size >= 1, null, { timeout: 30000 }).catch(() => {});
  await sleep(400);
  const [ia, ib] = await Promise.all([itemsNow(A.page), itemsNow(B.page)]);
  check(!!ia && ia.boxes >= 16 && ia.boxes === ib.boxes, `both clients have the same ${ia?.boxes} item boxes`);
  check(!!ia?.held && ia.held === ib.held, `inventories match on both machines, decided by the server (${ia?.held})`);
  // whoever holds an item uses it with F: it leaves both inventories
  const holder = await A.page.evaluate(() => window.__race.items.held.has(window.__race.local.id)) ? A : B;
  const holderId = await holder.page.evaluate(() => window.__race.local.id);
  await holder.page.waitForFunction(() => { const s = window.__race; const h = s.items.held.get(s.local.id); return h && s.items.now >= h.readyAt; }, null, { timeout: 5000 }).catch(() => {});
  await holder.page.keyboard.press('KeyF');
  await sleep(700);
  const gone = await Promise.all([A, B].map((x) => x.page.evaluate((id) => !window.__race.items.held.has(id), holderId)));
  check(gone[0] && gone[1], 'pressing F uses the item: it disappears from the inventory on both machines');
  // server-side progress reaches clients
  const pos = await A.page.evaluate(() => window.__race.lastSnap?.players.map((p) => `${p.id}:P${p.pos}:L${p.lap}`).join(' '));
  check(!!pos, `server standings in snapshots: ${pos}`);
  // reconnection: guest reloads the page mid-race
  await B.page.keyboard.up('KeyW');
  await B.page.reload();
  await B.page.waitForSelector('.hud', { timeout: 60000 });
  await B.page.waitForFunction(() => window.__race?.phase === 'racing', null, { timeout: 20000 });
  const afterReload = await probe(B.page);
  check(afterReload.remote?.name === 'HostAlice', 'guest rejoined the running race after page reload (same session)');
  const lobbyState = await A.page.evaluate(() => window.__race.cars.filter((c) => c.kind === 'remote').map((c) => `${c.name}:${c.connected}`).join(','));
  check(lobbyState === 'GuestBob:true', `host sees guest connected again (${lobbyState})`);
  await B.page.screenshot({ path: path.join(OUT, 'mp-05-guest-after-reload.png') });
  for (const x of [A, B]) {
    const e = x.errs.filter((m) => !/X3595|gradient instruction|deprecated/.test(m));
    check(e.length === 0, `no page errors (${e.slice(0, 3).join(' | ')})`);
  }
} catch (e) {
  console.error('FAILURE', e);
  failures++;
}
await browser.close();
console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL BROWSER MULTIPLAYER CHECKS PASSED');
process.exit(failures ? 1 : 0);

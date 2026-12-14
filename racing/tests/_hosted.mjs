// Simulates a hosted copy: the browser reaches the server under a public-style
// hostname (mapped to this machine), with no PUBLIC_URL / ALLOWED_ORIGINS set.
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
const PORT = 3104;
const HOSTNAME = 'my-race.example';
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), QUIET: '1', RENDER_EXTERNAL_URL: `http://${HOSTNAME}:${PORT}`, PUBLIC_URL: '', ALLOWED_ORIGINS: '', NODE_ENV: 'production' }, stdio: 'ignore' });
let ok = true;
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: [`--host-resolver-rules=MAP ${HOSTNAME} 127.0.0.1`] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://${HOSTNAME}:${PORT}/multiplayer`);
  const connected = await p.getByText('Connected to game server').waitFor({ timeout: 12000 }).then(() => true).catch(() => false);
  console.log(`${connected ? '  ok  ' : ' FAIL '} browser on a public-style address connects to the game server with no configuration`);
  ok &&= connected;
  if (connected) {
    await p.getByRole('button', { name: 'Create room' }).click();
    await p.waitForURL(/\/multiplayer\/[A-Z0-9]{6}$/, { timeout: 10000 });
    await p.waitForTimeout(800);
    const links = await p.locator('.invite input').evaluateAll((els) => els.map((e) => e.value));
    const invite = links.find((v) => v.includes('/multiplayer/'));
    const good = invite?.startsWith(`http://${HOSTNAME}:${PORT}/multiplayer/`) && !links.some((v) => /\/\/(192\.168|10\.|172\.)/.test(v));
    console.log(`${good ? '  ok  ' : ' FAIL '} the invitation link uses the public address and no home-network link is shown (${invite})`);
    ok &&= !!good;
    const pics = await p.evaluate(() => [...document.querySelectorAll('.ccard .pic')].length);
    console.log(`${pics === 7 && !errs.length ? '  ok  ' : ' FAIL '} lobby loads there with all ${pics} car pictures, no page errors`);
    ok &&= pics === 7 && !errs.length;
  }
  await b.close();
} finally {
  srv.kill();
}
console.log(ok ? 'HOSTED CHECK PASSED' : 'HOSTED CHECK FAILED');
process.exit(ok ? 0 : 1);

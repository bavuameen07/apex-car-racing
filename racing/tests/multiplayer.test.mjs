// End-to-end multiplayer test: real server + real Socket.IO clients.
process.env.QUIET = '1';
import { io as ioc } from 'socket.io-client';
const { createServer } = await import("../server/index.js");
import { buildTrack, gridSlot, sampleAt } from '../shared/trackMath.js';
import { getTrackDef } from '../shared/tracks.js';
import { ST } from '../shared/protocol.js';
import { ITEM_CFG } from '../shared/items.js';
const ITEM_IMMUNE = ITEM_CFG.immuneMs;

let failures = 0;
const check = (cond, msg) => {
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${msg}`);
  if (!cond) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { server, rooms } = createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}`;

const connect = () => new Promise((res, rej) => {
  const s = ioc(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  s.on('connect', () => res(s));
  s.on('connect_error', rej);
});
const emit = (s, ev, data) => new Promise((res) => s.emit(ev, data, res));
const waitFor = (s, ev, pred = () => true, ms = 8000) => new Promise((res, rej) => {
  const to = setTimeout(() => { s.off(ev, h); rej(new Error(`timeout waiting for ${ev}`)); }, ms);
  const h = (d) => { if (pred(d)) { clearTimeout(to); s.off(ev, h); res(d); } };
  s.on(ev, h);
});
const stateArr = (seq, x, z, yaw, v = 0) => {
  const a = new Array(ST.LEN).fill(0);
  a[ST.SEQ] = seq; a[ST.X] = x; a[ST.Y] = 0.7; a[ST.Z] = z;
  a[ST.QY] = Math.sin(yaw / 2); a[ST.QW] = Math.cos(yaw / 2);
  a[ST.VX] = Math.sin(yaw) * v; a[ST.VZ] = Math.cos(yaw) * v;
  return a;
};

try {
  console.log('== Rooms & lobby');
  const A = await connect();
  const B = await connect();
  const C = await connect();
  const created = await emit(A, 'room:create', { name: 'Alice', car: 'raptor', settings: { track: 'metro', laps: 1, maxPlayers: 2 } });
  check(created.ok && /^[A-Z2-9]{6}$/.test(created.room.code), `room created: ${created.room?.code}`);
  const code = created.room.code;
  check(created.room.players[0].host, 'creator is host');

  let r = await emit(B, 'room:join', { code: 'ZZ', name: 'Bob' });
  check(!r.ok && /Invalid/.test(r.error), `invalid code rejected (${r.error})`);
  r = await emit(B, 'room:join', { code: 'ABCDEF', name: 'Bob' });
  check(!r.ok && /not found/i.test(r.error), `unknown room rejected (${r.error})`);

  const roomSeenByA = waitFor(A, 'room:state', (s) => s.players.length === 2);
  const joined = await emit(B, 'room:join', { code: code.toLowerCase(), name: 'Bob', car: 'titan' });
  check(joined.ok && joined.room.players.length === 2, 'second player joins (lower-case code accepted)');
  const viewA = await roomSeenByA;
  check(viewA.players.map((p) => `${p.name}:${p.car}`).join(',') === 'Alice:raptor,Bob:titan', 'host sees both players with cars');

  r = await emit(C, 'room:join', { code, name: 'Carol' });
  check(!r.ok && /full/i.test(r.error), `full room rejected (${r.error})`);

  r = await emit(B, 'race:start', {});
  check(!r.ok && /host/i.test(r.error), 'non-host cannot start');
  r = await emit(A, 'race:start', {});
  check(!r.ok && /Waiting for Bob/.test(r.error), `start blocked until ready (${r.error})`);
  r = await emit(B, 'player:update', { car: 'vortex' });
  check(r.ok, 'car change in lobby');
  r = await emit(B, 'player:update', { ready: true });
  check(r.ok, 'ready toggled');
  r = await emit(B, 'player:update', { car: 'not-a-car' });
  check(!r.ok, 'invalid car rejected');

  console.log('== Race');
  const countdownA = waitFor(A, 'race:countdown');
  const countdownB = waitFor(B, 'race:countdown');
  r = await emit(A, 'race:start', {});
  check(r.ok, 'host starts race');
  const [cdA, cdB] = await Promise.all([countdownA, countdownB]);
  check(cdA.startAt === cdB.startAt && cdA.startAt > Date.now(), 'both receive the same countdown start time');

  const track = buildTrack(getTrackDef('metro'));
  const gA = gridSlot(track, 0);
  const gB = gridSlot(track, 1);
  // During countdown, try to jump the start: should be corrected.
  const correctB = waitFor(B, 'race:correct');
  B.emit('st', stateArr(1, gB.x + Math.sin(gB.yaw) * 30, gB.z + Math.cos(gB.yaw) * 30, gB.yaw));
  const corr = await correctB;
  check(Math.hypot(corr.x - gB.x, corr.z - gB.z) < 1, 'jump-start during countdown corrected back to grid');

  // snapshots carry the other player's state
  A.emit('st', stateArr(2, gA.x, gA.z, gA.yaw));
  const snap = await waitFor(B, 'snap', (s) => s.players.some((p) => p.s && Math.abs(p.s[ST.X] - gA.x) < 0.01));
  check(!!snap, 'player B receives player A state in snapshots');

  await sleep(Math.max(0, cdA.startAt - Date.now()) + 100);
  const racing = rooms.getRoom(code).phase;
  check(racing === 'racing', `phase is racing after countdown (${racing})`);

  // Drive both cars along the centre line. A at 95 m/s, B at 85 m/s. 20 Hz updates.
  const checkpointsA = [];
  A.on('race:checkpoint', (e) => checkpointsA.push(e.cp));
  const finishes = [];
  A.on('race:finish', (e) => finishes.push(e));
  const resultsP = waitFor(A, 'race:results', () => true, 60000);
  let sA = track.length - 14, sB = track.length - 17, seq = 10;
  let cheated = false, cheatCorrected = false;
  B.on('race:correct', () => (cheatCorrected = true));
  const t0 = Date.now();
  let posSnap = null;
  let lastT = Date.now();
  A.on('snap', (s) => (posSnap = s));
  while (finishes.length < 2 && Date.now() - t0 < 50000) {
    await sleep(50);
    seq++;
    const dtReal = (Date.now() - lastT) / 1000;
    lastT = Date.now();
    sA += 95 * dtReal;
    sB += 85 * dtReal;
    const pa = sampleAt(track, sA);
    const pb = sampleAt(track, sB);
    A.emit('st', stateArr(seq, pa.x, pa.z, pa.yaw, 95));
    if (!cheated && Date.now() - t0 > 3000) {
      // cheat attempt: teleport 600 m ahead
      cheated = true;
      const pc = sampleAt(track, sB + 600);
      B.emit('st', stateArr(seq, pc.x, pc.z, pc.yaw, 85));
      continue;
    }
    B.emit('st', stateArr(seq, pb.x, pb.z, pb.yaw, 85));
  }
  check(cheatCorrected, 'teleport cheat rejected and corrected by server');
  check(checkpointsA.length === track.checkpoints.length, `A passed all ${track.checkpoints.length} checkpoints in order (${checkpointsA.join(',')})`);
  check(finishes.length === 2 && finishes[0].name === 'Alice' && finishes[1].name === 'Bob', `finish order Alice, Bob (${finishes.map((f) => `${f.name}:P${f.place}:${(f.time / 1000).toFixed(1)}s`).join(' ')})`);
  const expectedA = (track.length + 14) / 95;
  check(Math.abs(finishes[0].time / 1000 - expectedA) < 1.5, `server race time plausible (${(finishes[0].time / 1000).toFixed(2)}s vs ~${expectedA.toFixed(2)}s)`);
  const results = await resultsP;
  check(results.results.length === 2 && results.results[0].place === 1, 'results broadcast');
  check(rooms.getRoom(code).phase === 'results', 'room in results phase');

  console.log('== Reconnect & sessions');
  const bobId = joined.playerId;
  const discSeen = waitFor(A, 'room:state', (s) => s.players.find((p) => p.id === bobId)?.connected === false);
  B.disconnect();
  await discSeen;
  check(true, 'host sees Bob disconnected');
  const B2 = await connect();
  r = await emit(B2, 'room:join', { code, token: joined.token, name: 'Bob' });
  check(r.ok && r.rejoined && r.playerId === bobId, 'Bob reconnects to same player slot with session token');

  const replaced = waitFor(B2, 'session:replaced');
  const B3 = await connect();
  r = await emit(B3, 'room:join', { code, token: joined.token });
  await replaced;
  check(r.ok && r.playerId === bobId, 'duplicate session: new tab takes over, old tab notified');
  r = await emit(B2, 'player:update', { ready: true });
  check(!r.ok, 'old tab can no longer act');

  r = await emit(A, 'room:lobby', {});
  check(r.ok && rooms.getRoom(code).phase === 'lobby', 'host returns room to lobby');

  console.log('== Host migration & cleanup');
  const hostSeen = waitFor(B3, 'room:state', (s) => s.hostId === bobId);
  await emit(A, 'room:leave', {});
  await hostSeen;
  check(true, 'host leaves -> Bob becomes host');
  await emit(B3, 'room:leave', {});
  check(!rooms.getRoom(code), 'empty room removed');

  console.log('== Items (server authoritative)');
  {
    const E = await connect();
    const F = await connect();
    const cr = await emit(E, 'room:create', { name: 'Eve', car: 'vortex', settings: { track: 'metro', laps: 3, maxPlayers: 2 } });
    const code2 = cr.room.code;
    const eve = cr.playerId;
    check(cr.room.settings.items === true && cr.room.settings.handling === 'arcade', 'rooms default to items on and arcade handling');
    const jf = await emit(F, 'room:join', { code: code2, name: 'Finn', car: 'titan' });
    const finn = jf.playerId;
    await emit(F, 'player:update', { ready: true });
    const cd = waitFor(E, 'race:countdown');
    await emit(E, 'race:start', {});
    const { startAt } = await cd;
    const world = rooms.getRoom(code2).race.items;
    const evE = [];
    const evF = [];
    const snaps = [];
    E.on('item:ev', (l) => evE.push(...l));
    F.on('item:ev', (l) => evF.push(...l));
    E.on('snap', (sn) => sn.rk && snaps.push(sn.rk));
    const t2 = buildTrack(getTrackDef('metro'));
    // each car: arc position s and lateral offset; drive() sends 20 Hz states like a client
    const cars = { E: { sock: E, s: t2.length - 14, lat: 0, v: 0 }, F: { sock: F, s: t2.length - 17, lat: 0, v: 0 } };
    let seq2 = 0;
    let last2 = Date.now();
    const drive = async (ms, until = () => false) => {
      const end = Date.now() + ms;
      while (Date.now() < end && !until()) {
        await sleep(50);
        const dt = (Date.now() - last2) / 1000;
        last2 = Date.now();
        seq2++;
        for (const c of Object.values(cars)) {
          c.s += c.v * dt;
          const p = sampleAt(t2, c.s);
          c.sock.emit('st', stateArr(seq2, p.x + p.rx * c.lat, p.z + p.rz * c.lat, p.yaw, c.v));
        }
      }
    };
    await drive(Math.max(0, startAt - Date.now()) + 150);
    last2 = Date.now();
    check(!!world && world.boxes.length >= 16, `the race has ${world?.boxes.length} item boxes`);
    r = await emit(E, 'item:use', {});
    check(!r.ok, `using an item you do not hold is refused (${r.error})`);

    // both drive through the first row of boxes, on different sides of the road
    const row = world.boxes.filter((b) => b.row === 0);
    cars.E.lat = row[0].lat; cars.F.lat = row[row.length - 1].lat;
    cars.E.v = 60; cars.F.v = 60;
    const rowS = row[0].s + t2.length; // s counts on from the grid (just before the line)
    await drive(9000, () => cars.E.s > rowS + 15 && cars.F.s > rowS + 15);
    await sleep(150);
    const gotE = evE.find((e) => e.type === 'got' && e.id === eve);
    const gotF = evE.find((e) => e.type === 'got' && e.id === finn);
    check(!!gotE && !!gotF, `both cars collected from the first row (Eve: ${gotE?.item}, Finn: ${gotF?.item})`);
    check(evE.filter((e) => e.type === 'box').length === 2 && JSON.stringify(evE) === JSON.stringify(evF), 'both clients were told the same thing: 2 boxes taken, who got what');
    check(world.players.get(eve).item === gotE?.item, 'the server, not the client, holds the inventory');

    // Rocket: Eve (behind) fires at Finn (ahead). Items are forced so the test is deterministic.
    cars.F.s = cars.E.s + 90; cars.E.lat = 0; cars.F.lat = 3; cars.E.v = 50; cars.F.v = 50;
    world.players.get(finn).x = null; // Finn is repositioned by the test, not driving there
    await drive(300);
    world.players.get(eve).item = 'rocket'; world.players.get(eve).readyAt = 0;
    world.players.get(finn).item = null;
    evE.length = 0; evF.length = 0;
    r = await emit(E, 'item:use', {});
    check(r.ok, 'rocket fired through the server');
    await drive(6000, () => evF.some((e) => e.type === 'hit'));
    const hit = evF.find((e) => e.type === 'hit');
    check(hit?.id === finn && hit.by === eve && hit.kind === 'rocket' && hit.blocked === false, 'the car ahead is told it was hit by the rocket');
    check(evE.some((e) => e.type === 'rocket+') && evE.some((e) => e.type === 'rocket-' && e.hit) && snaps.length > 0, `rocket launch, flight (${snaps.length} snapshots carried its position) and impact reached the other client`);

    // Oil: Finn drops a slick, Eve drives over it.
    await drive(ITEM_IMMUNE + 200);
    world.players.get(finn).item = 'oil'; world.players.get(finn).readyAt = 0;
    cars.E.lat = 3; evE.length = 0; evF.length = 0;
    r = await emit(F, 'item:use', {});
    const slick = evE.find((e) => e.type === 'hazard+')?.h;
    check(r.ok && !!slick && slick.owner === finn, 'oil slick placed by the server behind the car');
    await drive(6000, () => evE.some((e) => e.type === 'hit'));
    const hit2 = evE.find((e) => e.type === 'hit');
    check(hit2?.id === eve && hit2.kind === 'oil' && evE.some((e) => e.type === 'hazard-' && e.id === slick?.id), 'the following car hits the slick: spin-out announced, slick removed');

    // Shield blocks a rocket.
    await drive(ITEM_IMMUNE + 200);
    cars.F.s = cars.E.s + 80; cars.F.lat = 0; cars.E.lat = 0;
    world.players.get(finn).x = null;
    await drive(300);
    world.players.get(finn).item = 'shield'; world.players.get(finn).readyAt = 0;
    world.players.get(eve).item = 'rocket'; world.players.get(eve).readyAt = 0;
    evE.length = 0; evF.length = 0;
    await emit(F, 'item:use', {});
    await emit(E, 'item:use', {});
    await drive(6000, () => evF.some((e) => e.type === 'hit'));
    check(evF.find((e) => e.type === 'hit')?.blocked === true, 'a raised shield blocks the rocket');

    // Sticky slime: Finn drops it, Eve drives into it.
    await drive(ITEM_IMMUNE + 200);
    cars.F.s = cars.E.s + 40; cars.F.lat = -3; cars.E.lat = -3; cars.E.v = 50; cars.F.v = 50;
    world.players.get(finn).x = null;
    await drive(300);
    world.players.get(finn).item = 'slime'; world.players.get(finn).readyAt = 0; world.players.get(finn).shieldUntil = 0;
    evE.length = 0; evF.length = 0;
    await emit(F, 'item:use', {});
    const goo = evE.find((e) => e.type === 'hazard+')?.h;
    await drive(5000, () => evE.some((e) => e.type === 'hit'));
    const slimed = evE.find((e) => e.type === 'hit');
    check(goo?.kind === 'slime' && slimed?.id === eve && slimed.kind === 'slime' && !slimed.blocked, 'slime: the trap is placed by the server and the car that drives into it is told it is stuck');

    // Cannonball: Eve fires it up the road at Finn.
    await drive(ITEM_IMMUNE + 200);
    cars.F.s = cars.E.s + 70; cars.F.lat = 0; cars.E.lat = 0;
    world.players.get(finn).x = null;
    await drive(300);
    world.players.get(eve).item = 'ball'; world.players.get(eve).readyAt = 0;
    evE.length = 0; evF.length = 0; snaps.length = 0;
    await emit(E, 'item:use', {});
    await drive(6000, () => evF.some((e) => e.type === 'hit'));
    const shot = evF.find((e) => e.type === 'rocket+')?.r;
    const struck = evF.find((e) => e.type === 'hit');
    check(shot?.kind === 'ball' && shot.vs > 50 && struck?.id === finn && struck.kind === 'ball' && snaps.some((rk) => rk[0].length === 4), 'cannonball: launched, tracked in snapshots and it hits the car ahead');

    // Re-joining mid-race restores the item state.
    const tokenF = jf.token;
    F.disconnect();
    await sleep(200);
    check(world.players.get(finn).active === false, 'a disconnected car is left alone by items');
    const F2 = await connect();
    const sync = waitFor(F2, 'item:sync');
    r = await emit(F2, 'room:join', { code: code2, token: tokenF, name: 'Finn', car: 'titan' });
    const snapSync = await sync;
    check(r.ok && r.rejoined && snapSync.boxes.length === world.boxes.length && world.players.get(finn).active === true, 'after reconnecting the client receives the current boxes, slicks and inventories');
    await emit(E, 'room:leave', {});
    await emit(F2, 'room:leave', {});
    E.disconnect(); F2.disconnect();

    // Items switched off by the host.
    const G = await connect();
    const cg = await emit(G, 'room:create', { name: 'Gus', car: 'nova', settings: { track: 'canyon', laps: 1, items: false, handling: 'sim' } });
    check(cg.room.settings.items === false && cg.room.settings.handling === 'sim' && cg.room.settings.track === 'canyon', 'host can switch items off, pick simulation handling and the new tracks');
    await emit(G, 'race:start', {});
    check(rooms.getRoom(cg.room.code).race.items === null, 'no item world is created when items are off');
    r = await emit(G, 'item:use', {});
    check(!r.ok, `item use refused in a race without items (${r.error})`);
    await emit(G, 'room:leave', {});
    G.disconnect();
  }

  console.log('== Who may connect (hosting on the internet)');
  {
    // a browser always sends Origin; Host is the address it connected to
    const tryConnect = (origin, host) => new Promise((res) => {
      const s2 = ioc(url, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { origin, host } });
      s2.on('connect', () => { s2.disconnect(); res('accepted'); });
      s2.on('connect_error', (e) => res('refused: ' + e.message));
    });
    let r2 = await tryConnect('https://my-race.onrender.com', 'my-race.onrender.com');
    check(r2 === 'accepted', `a page served by this server at a public address may connect, with no configuration (${r2})`);
    r2 = await tryConnect('https://some-other-site.example', 'my-race.onrender.com');
    check(/refused/.test(r2), `a page from a different website may not (${r2})`);
    r2 = await tryConnect('http://192.168.1.20:5173', '192.168.1.20:3001');
    check(r2 === 'accepted', `home network and the dev server (different port) still work (${r2})`);
  }

  // rate limiting
  const D = await connect();
  let limited = 0;
  await Promise.all(Array.from({ length: 80 }, () => emit(D, 'room:join', { code: 'ABCDEF' }).then((x) => { if (/Too many/.test(x.error)) limited++; })));
  check(limited > 0, `rate limiter engages on spam (${limited}/80 limited)`);

  for (const s of [A, B2, B3, C, D]) s.disconnect();
} catch (e) {
  console.error(e);
  failures++;
}
rooms.stop();
server.close();
console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL MULTIPLAYER TESTS PASSED');
process.exit(failures ? 1 : 0);

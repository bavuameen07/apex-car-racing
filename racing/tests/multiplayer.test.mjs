// End-to-end multiplayer test: real server + real Socket.IO clients.
process.env.QUIET = '1';
import { io as ioc } from 'socket.io-client';
const { createServer } = await import("../server/index.js");
import { buildTrack, gridSlot, sampleAt } from '../shared/trackMath.js';
import { getTrackDef } from '../shared/tracks.js';
import { ST } from '../shared/protocol.js';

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

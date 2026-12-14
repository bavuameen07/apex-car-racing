// Rules test for the power-up system (shared/items.js), no browser or server needed.
import { TRACKS } from '../shared/tracks.js';
import { buildTrack, sampleAt, nearest } from '../shared/trackMath.js';
import { ItemWorld, itemBoxes, rollItem, ITEM_CFG, ITEM_IDS } from '../shared/items.js';

let failures = 0;
const check = (c, m) => {
  console.log(`${c ? '  ok  ' : ' FAIL '} ${m}`);
  if (!c) failures++;
};
const seeded = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

console.log('== Item boxes on every track');
for (const def of TRACKS) {
  const t = buildTrack(def);
  const boxes = itemBoxes(t);
  const onRoad = boxes.every((b) => Math.abs(nearest(t, b.x, b.z).lateral) < t.width / 2 - 0.5);
  const offGrid = boxes.every((b) => b.s > 120 && b.s < t.length - 60);
  const clearOfRamps = boxes.every((b) => (t.jumps || []).every((j) => { const d = b.s - j.s; return d < -30 || d > 90; }));
  check(boxes.length >= 12 && onRoad && offGrid && clearOfRamps, `${def.id}: ${boxes.length} boxes in ${new Set(boxes.map((b) => b.row)).size} rows, on the road, clear of grid and ramps`);
}

const track = buildTrack(TRACKS[0]);
// helper: place a player at arc position s / lateral offset
const at = (s, lat = 0) => { const p = sampleAt(track, s); return { x: p.x + p.rx * lat, z: p.z + p.rz * lat, s: ((s % track.length) + track.length) % track.length, lat, yaw: p.yaw }; };
const put = (w, id, s, lat, t, rank = 1, total = 2) => { const p = at(s, lat); w.move(id, p.x, p.z, p.s, lat, t, rank, total); return p; };

console.log('\n== Pick-up');
{
  const w = new ItemWorld(track, { rand: seeded(7) });
  w.addPlayer('a'); w.addPlayer('b');
  const box = w.boxes[1];
  put(w, 'a', box.s - 20, box.lat, 0);
  put(w, 'b', box.s - 60, box.lat, 0);
  check(w.drain().length === 0, 'no pick-up away from a box');
  // fast car: 5 m per update steps straight over the box (swept test)
  let t = 0;
  for (let s = box.s - 20; s <= box.s + 10; s += 5) put(w, 'a', s + 2.5, box.lat, (t += 50), 2, 2);
  let ev = w.drain();
  const got = ev.find((e) => e.type === 'got');
  check(!!got && got.id === 'a' && ITEM_IDS.includes(got.item), `car crossing a box at speed collects an item (${got?.item})`);
  check(ev.some((e) => e.type === 'box' && e.i === box.i && e.until === got.readyAt - ITEM_CFG.rollMs + ITEM_CFG.boxRespawnMs), 'box is announced as taken, with its respawn time');
  put(w, 'b', box.s - 3, box.lat, t + 100); put(w, 'b', box.s + 3, box.lat, t + 150);
  check(!w.drain().some((e) => e.type === 'got'), 'a taken box gives nothing to the next car');
  check(w.use('a', got.readyAt - 10, at(box.s + 10)) === false, 'item cannot be used while the roulette is still spinning');
  // holding an item: other boxes are ignored
  const box2 = w.boxes.find((b) => b.row === 1);
  put(w, 'a', box2.s - 3, box2.lat, t + 300); put(w, 'a', box2.s + 3, box2.lat, t + 350);
  check(!w.drain().some((e) => e.type === 'got'), 'a car already holding an item does not take another');
  const later = t + ITEM_CFG.boxRespawnMs + 200;
  put(w, 'b', box.s - 3, box.lat, later); put(w, 'b', box.s + 3, box.lat, later + 50);
  check(w.drain().some((e) => e.type === 'got' && e.id === 'b'), `box respawns after ${ITEM_CFG.boxRespawnMs / 1000} s`);
  // teleport (respawn/correction) across a box must not collect it
  const w2 = new ItemWorld(track); w2.addPlayer('a');
  put(w2, 'a', box.s - 40, box.lat, 0); put(w2, 'a', box.s + 40, box.lat, 50);
  check(!w2.drain().some((e) => e.type === 'got'), 'teleporting across a box does not collect it');
}

console.log('\n== Item roll');
{
  const count = (rank, total) => { const c = {}; const r = seeded(rank * 31 + total); for (let i = 0; i < 4000; i++) { const k = rollItem(rank, total, r); c[k] = (c[k] || 0) + 1; } return c; };
  const lead = count(1, 6), last = count(6, 6), solo = count(1, 1);
  check(lead.rocket < 0.08 * 4000 && lead.oil + lead.slime + lead.shield > 0.6 * 4000, `leader: mostly traps and shields, rockets rare (${JSON.stringify(lead)})`);
  check(last.rocket + last.turbo + last.ball > 0.75 * 4000, `last place: mostly rockets, cannonballs and turbos (${JSON.stringify(last)})`);
  check([1, 2, 3, 4, 5, 6].every((rank) => ITEM_IDS.every((k) => count(rank, 6)[k] > 0)), 'every item can come up in every race position');
  check(ITEM_IDS.every((k) => solo[k] > 4000 / ITEM_IDS.length * 0.75), `driving alone: an even mix of every item (${JSON.stringify(solo)})`);
}

console.log('\n== Oil slick');
{
  const w = new ItemWorld(track); w.addPlayer('a'); w.addPlayer('b');
  w.players.get('a').item = 'oil';
  const pa = put(w, 'a', 400, 1, 1000);
  check(w.use('a', 1000, pa) === true, 'oil is used');
  let ev = w.drain();
  const hz = ev.find((e) => e.type === 'hazard+')?.h;
  const dropS = nearest(track, hz.x, hz.z).s;
  check(!!hz && Math.abs(dropS - (400 - ITEM_CFG.oilDropBehind)) < 0.5, `slick lands ${ITEM_CFG.oilDropBehind} m behind the car`);
  put(w, 'a', dropS, 1, 1300);
  check(!w.drain().some((e) => e.type === 'hit'), 'the car that dropped it is not caught by it straight away');
  put(w, 'b', dropS - 6, 1, 2000, 2, 2); put(w, 'b', dropS + 1, 1, 2050, 2, 2);
  ev = w.drain();
  check(ev.some((e) => e.type === 'hit' && e.id === 'b' && e.by === 'a' && e.kind === 'oil' && !e.blocked) && ev.some((e) => e.type === 'hazard-' && e.id === hz.id), 'a following car spins on it, and the slick is used up');
  w.players.get('a').item = 'oil'; w.use('a', 3000, at(600));
  w.drain(); w.tick(3000 + ITEM_CFG.oilLifeMs + 1, 50);
  check(w.drain().some((e) => e.type === 'hazard-') && w.hazards.size === 0, 'an untouched slick disappears after 25 s');
}

console.log('\n== Rocket and shield');
{
  const w = new ItemWorld(track); w.addPlayer('a'); w.addPlayer('b'); w.addPlayer('c');
  // a (behind) fires at b, 120 m ahead on the other side of the road; c is behind a
  let t = 10000;
  const pa = put(w, 'a', 300, -4, t, 2, 3); put(w, 'b', 420, 4, t, 1, 3); put(w, 'c', 250, 0, t, 3, 3);
  w.players.get('a').item = 'rocket';
  check(w.use('a', t, pa), 'rocket is fired');
  w.drain();
  let hit = null, steps = 0;
  while (!hit && steps++ < 200) {
    t += 50;
    put(w, 'b', 420 + steps * 2.5, 4, t, 1, 3); // b drives on at 50 m/s
    w.tick(t, 50);
    hit = w.drain().find((e) => e.type === 'hit') || null;
  }
  check(!!hit && hit.id === 'b' && hit.by === 'a' && hit.kind === 'rocket' && !hit.blocked, `rocket catches the car ahead and crosses the road to it (after ${(steps * 0.05).toFixed(1)} s)`);
  check(w.rockets.size === 0, 'the rocket is gone after it hits');
  // immunity window: a second rocket straight after does nothing
  w.players.get('a').item = 'rocket'; w.use('a', t, at(300 + 10, 4)); w.drain();
  let second = null;
  for (let i = 0; i < 40 && !second; i++) { t += 50; w.tick(t, 50); second = w.drain().find((e) => e.type === 'hit') || null; }
  check(!second, 'a car that was just hit cannot be hit again immediately');
  // shield blocks one hit
  t += 10000; w.rockets.clear();
  put(w, 'a', 300, 0, t, 2, 3); put(w, 'b', 380, 0, t, 1, 3);
  w.players.get('b').item = 'shield'; w.use('b', t, at(380));
  check(w.drain().some((e) => e.type === 'used' && e.item === 'shield' && e.until === t + ITEM_CFG.shieldMs), 'shield raised');
  w.players.get('a').item = 'rocket'; w.use('a', t, at(300)); w.drain();
  let blocked = null;
  for (let i = 0; i < 60 && !blocked; i++) { t += 50; w.tick(t, 50); blocked = w.drain().find((e) => e.type === 'hit') || null; }
  check(blocked?.blocked === true && w.players.get('b').shieldUntil === 0, 'shield absorbs the rocket and is used up');
  // nobody ahead: the rocket runs out; it never turns on its owner
  const w3 = new ItemWorld(track); w3.addPlayer('a');
  let t3 = 0; const p3 = put(w3, 'a', 300, 0, t3); w3.players.get('a').item = 'rocket'; w3.use('a', t3, p3); w3.drain();
  let end = null;
  for (let i = 0; i < 200 && !end; i++) { t3 += 50; w3.tick(t3, 50); const ev = w3.drain(); if (ev.some((e) => e.type === 'hit')) end = 'hit'; else if (ev.some((e) => e.type === 'rocket-')) end = 'expired'; }
  check(end === 'expired' && Math.abs(t3 - ITEM_CFG.rocketLifeMs) < 100, `with nobody ahead the rocket burns out after ${(t3 / 1000).toFixed(1)} s`);
  // finished cars are left alone
  const w4 = new ItemWorld(track); w4.addPlayer('a'); w4.addPlayer('b');
  put(w4, 'a', 300, 0, 0); put(w4, 'b', 360, 0, 0); w4.setActive('b', false);
  w4.players.get('a').item = 'rocket'; w4.use('a', 0, at(300)); w4.drain();
  let any = false;
  for (let i = 1; i < 110; i++) { w4.tick(i * 50, 50); if (w4.drain().some((e) => e.type === 'hit')) any = true; }
  check(!any, 'a car that has finished is not targeted');
}

console.log('\n== Sticky slime');
{
  const w = new ItemWorld(track); w.addPlayer('a'); w.addPlayer('b');
  w.players.get('a').item = 'slime';
  const pa = put(w, 'a', 500, -2, 1000);
  check(w.use('a', 1000, pa), 'slime is dropped');
  const hz = w.drain().find((e) => e.type === 'hazard+')?.h;
  check(hz?.kind === 'slime', 'the trap is announced as slime, so clients draw it green');
  const dropS = nearest(track, hz.x, hz.z).s;
  put(w, 'b', dropS - 5, -2, 2000, 2, 2); put(w, 'b', dropS + 1, -2, 2050, 2, 2);
  const ev = w.drain();
  const hit = ev.find((e) => e.type === 'hit');
  check(hit?.id === 'b' && hit.kind === 'slime' && hit.by === 'a' && !hit.blocked, 'the car that drives into it is slimed (a slow-down, not a spin)');
  // a shield protects from slime as well
  w.players.get('a').item = 'slime'; w.use('a', 9000, at(700, 0)); w.drain();
  w.players.get('b').item = 'shield'; w.use('b', 9000, at(650, 0)); w.drain();
  const d2 = 700 - ITEM_CFG.oilDropBehind;
  put(w, 'b', d2 - 5, 0, 10000, 2, 2); put(w, 'b', d2 + 1, 0, 10050, 2, 2);
  check(w.drain().find((e) => e.type === 'hit')?.blocked === true, 'a shield protects against slime too');
}

console.log('\n== Cannonball');
{
  // fired straight at a car ahead in the same lane
  const w = new ItemWorld(track); w.addPlayer('a'); w.addPlayer('b');
  let t = 0;
  const pa = put(w, 'a', 300, 2, t, 2, 2); put(w, 'b', 400, 2, t, 1, 2);
  w.players.get('a').item = 'ball';
  check(w.use('a', t, pa), 'cannonball is fired');
  const launch = w.drain().find((e) => e.type === 'rocket+')?.r;
  check(launch?.kind === 'ball' && Math.abs(launch.vlat) < 1 && Math.abs(launch.vs - ITEM_CFG.ballSpeed) < 1, 'fired straight up the road from a car pointing up the road');
  let hit = null, steps = 0;
  while (!hit && steps++ < 160) { t += 50; put(w, 'b', 400 + steps * 2.5, 2, t, 1, 2); w.tick(t, 50); hit = w.drain().find((e) => e.type === 'hit') || null; }
  check(hit?.id === 'b' && hit.kind === 'ball' && hit.by === 'a', `it runs down the car ahead (after ${(steps * 0.05).toFixed(1)} s)`);

  // fired at an angle: it bounces off the walls and stays on the road
  const w2 = new ItemWorld(track); w2.addPlayer('a');
  const p2 = put(w2, 'a', 300, 0, 0);
  w2.players.get('a').item = 'ball';
  w2.use('a', 0, { ...p2, yaw: p2.yaw + 0.5 }); // car pointing 29 degrees left of the road
  const l2 = w2.drain().find((e) => e.type === 'rocket+').r;
  check(l2.vlat < -20, `a car pointing left sends it left (lateral speed ${l2.vlat.toFixed(0)} m/s)`);
  let bounces = 0, maxLat = 0, ended = null, t2 = 0, own = false;
  for (let i = 0; i < 200 && !ended; i++) {
    t2 += 50; w2.tick(t2, 50);
    for (const r of w2.rockets.values()) maxLat = Math.max(maxLat, Math.abs(r.lat));
    for (const e of w2.drain()) { if (e.type === 'bounce') bounces++; if (e.type === 'hit') own = true; if (e.type === 'rocket-') ended = e; }
  }
  check(bounces >= 2 && maxLat <= track.width / 2 + 3.7, `it bounces between the walls (${bounces} bounces, never further than ${maxLat.toFixed(1)} m from the centre)`);
  check(!!ended && !ended.hit && !own && t2 <= ITEM_CFG.ballLifeMs + 100, `with nobody in the way it stops after ${(t2 / 1000).toFixed(1)} s`);
  check(Array.isArray(w.rocketStates()) && new ItemWorld(track).rocketStates().length === 0, 'snapshots list the projectiles in flight');

  // a shield stops it
  const w3 = new ItemWorld(track); w3.addPlayer('a'); w3.addPlayer('b');
  let t3 = 0; const p3 = put(w3, 'a', 300, 0, t3, 2, 2); put(w3, 'b', 360, 0, t3, 1, 2);
  w3.players.get('b').item = 'shield'; w3.use('b', t3, at(360)); w3.players.get('a').item = 'ball'; w3.use('a', t3, p3); w3.drain();
  let blocked = null;
  for (let i = 0; i < 80 && !blocked; i++) { t3 += 50; w3.tick(t3, 50); blocked = w3.drain().find((e) => e.type === 'hit') || null; }
  check(blocked?.blocked === true, 'a shield stops the cannonball');
}

console.log('\n== Re-join snapshot');
{
  const w = new ItemWorld(track); w.addPlayer('a');
  w.players.get('a').item = 'oil'; w.use('a', 500, at(500)); w.drain();
  const snap = JSON.parse(JSON.stringify(w.snapshot()));
  check(snap.boxes.length === w.boxes.length && snap.hazards.length === 1 && snap.players[0].id === 'a', 'snapshot carries boxes, hazards and held items as plain JSON');
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL ITEM TESTS PASSED');
process.exit(failures ? 1 : 0);

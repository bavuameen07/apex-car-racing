// Headless physics verification using the exact browser vehicle code.
import RAPIER from '@dimforge/rapier3d-compat';
import { CARS } from '../shared/cars.js';
import { TRACKS } from '../shared/tracks.js';
import { buildTrack, gridSlot, ProgressTracker, nearest } from '../shared/trackMath.js';
import { PhysicsWorld, FIXED_DT } from '../src/game/physics/PhysicsWorld.js';
import { Vehicle, rotate } from '../src/game/physics/Vehicle.js';
import { AIDriver } from '../src/game/ai/AIDriver.js';

await RAPIER.init({});
let failures = 0;
const check = (cond, msg) => {
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${msg}`);
  if (!cond) failures++;
};

const flatTrack = buildTrack(TRACKS[0]);

function makeOpenWorld() {
  // Big open world (barriers far from origin) for straight-line tests.
  const pw = new PhysicsWorld(RAPIER, flatTrack);
  return pw;
}

for (const spec of CARS) {
  console.log(`\n== ${spec.name}`);
  const pw = makeOpenWorld();
  // Spawn far away from the track so barriers don't interfere.
  const car = new Vehicle(RAPIER, pw.world, spec, { x: 2000, y: 1.0, z: -2000, yaw: 0 });
  const step = (input, secs, onStep) => {
    for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
      car.update(FIXED_DT, input);
      pw.world.step();
      car.postStep(FIXED_DT);
      onStep?.(i * FIXED_DT);
    }
  };
  step({}, 1.5); // settle
  const restY = car.body.translation().y;
  check(restY > 0.45 && restY < 1.0, `rests on suspension (y=${restY.toFixed(2)})`);
  let t100 = null;
  let minY = 9, maxY = -9;
  step({ throttle: 1 }, 30, (t) => {
    if (t100 === null && car.forwardSpeed >= 27.78) t100 = t;
    const y = car.body.translation().y;
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  });
  const top = car.forwardSpeed * 3.6;
  check(t100 !== null && t100 < 5.5, `0-100 km/h in ${t100?.toFixed(2)} s`);
  check(top > spec.topSpeed * 3.6 * 0.85 && top < spec.topSpeed * 3.6 * 1.05, `top speed after 30s: ${top.toFixed(0)} km/h (spec ${(spec.topSpeed * 3.6).toFixed(0)})`);
  check(car.gear === spec.gears, `automatic gearbox reached top gear (${car.gear}/${spec.gears})`);
  check(minY > 0.3 && maxY < 1.2, `stays grounded (y ${minY.toFixed(2)}..${maxY.toFixed(2)})`);
  const up = rotate(car.body.rotation(), 0, 1, 0);
  check(up.y > 0.98, `level at speed (up.y=${up.y.toFixed(3)})`);
  // braking from current speed down to 100 km/h, then measure 100-0
  step({ brake: 1 }, 0.01);
  while (car.forwardSpeed > 27.78) step({ brake: 1 }, FIXED_DT);
  const p0 = car.body.translation();
  let tStop = 0;
  while (car.forwardSpeed > 0.5 && tStop < 10) {
    step({ brake: 1 }, FIXED_DT);
    tStop += FIXED_DT;
  }
  const p1 = car.body.translation();
  const bd = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  check(bd > 25 && bd < 60, `100-0 km/h braking distance ${bd.toFixed(1)} m`);
  // reverse
  step({ brake: 1 }, 2);
  check(car.forwardSpeed < -2, `reverses (v=${car.forwardSpeed.toFixed(1)} m/s)`);
  step({}, 2);
  // steering: left input should turn left (yaw increases toward +X)
  step({ throttle: 1 }, 3);
  const yaw0 = yawOf(car);
  step({ throttle: 0.5, steer: 1 }, 1);
  const dyaw = wrap(yawOf(car) - yaw0);
  check(dyaw > 0.3, `steer left turns left (dyaw=${dyaw.toFixed(2)} rad)`);
  // handbrake drift: should produce skid and no flip
  step({ throttle: 1 }, 4);
  let maxSkid = 0;
  step({ throttle: 1, steer: 1, handbrake: true }, 1.5, () => (maxSkid = Math.max(maxSkid, car.skid)));
  step({ throttle: 0.6, steer: -0.4 }, 2);
  const up2 = rotate(car.body.rotation(), 0, 1, 0);
  check(maxSkid > 0.5 && up2.y > 0.9, `handbrake drift skid=${maxSkid.toFixed(2)}, upright=${up2.y.toFixed(2)}`);
  // full-lock high-speed swerve must not flip
  step({ throttle: 1, nitro: true }, 6);
  let minUp = 1;
  step({ throttle: 1, steer: 1 }, 1, () => (minUp = Math.min(minUp, rotate(car.body.rotation(), 0, 1, 0).y)));
  step({ throttle: 1, steer: -1 }, 1, () => (minUp = Math.min(minUp, rotate(car.body.rotation(), 0, 1, 0).y)));
  check(minUp > 0.7, `high-speed swerve stays upright (min up.y=${minUp.toFixed(2)})`);
  pw.dispose();
}

// Barrier impact: drive into the barrier, must bounce/stop, not pass through.
{
  console.log('\n== Barrier impact');
  const t = flatTrack;
  const pw = new PhysicsWorld(RAPIER, t);
  const s = t.samples[100];
  const yaw = Math.atan2(-s.rx, -s.rz) ; // heading toward the left (negative right) side
  const car = new Vehicle(RAPIER, pw.world, CARS[0], { x: s.x, y: 1, z: s.z, yaw: Math.atan2(s.rx, s.rz) });
  let impacts = 0, maxImpact = 0;
  for (let i = 0; i < 60 * 6; i++) {
    car.update(FIXED_DT, { throttle: 1 });
    pw.world.step();
    car.postStep(FIXED_DT);
    for (const e of car.events) if (e.type === 'impact') { impacts++; maxImpact = Math.max(maxImpact, e.strength); }
  }
  const p = car.body.translation();
  const nn = nearest(t, p.x, p.z);
  check(Math.abs(nn.lateral) < t.width / 2 + 5, `stopped by barrier (lateral=${nn.lateral.toFixed(1)} m, limit ${(t.width / 2 + 4.5).toFixed(1)})`);
  check(impacts > 0, `impact detected (${impacts}x, max dv=${maxImpact.toFixed(1)} m/s), damage=${car.damage.toFixed(2)}`);
  check(rotate(car.body.rotation(), 0, 1, 0).y > 0.8, 'upright after crash');
  pw.dispose();
}

// AI completes a lap on every track with every car (full integration test).
console.log('\n== AI laps (all tracks x all cars)');
for (const def of TRACKS) {
  const t = buildTrack(def);
  const times = [];
  for (const spec of CARS) {
    const pw = new PhysicsWorld(RAPIER, t);
    const g = gridSlot(t, 0);
    const car = new Vehicle(RAPIER, pw.world, spec, g);
    const ai = new AIDriver(t, car, { skill: 1 });
    const tracker = new ProgressTracker(t, 1);
    let time = 0, done = false, resets = 0, offroad = 0;
    while (time < 180 && !done) {
      const input = ai.getInput(FIXED_DT);
      const p = car.body.translation();
      car.surfaceGrip = Math.abs(tracker.lateral) > t.width / 2 + 0.5 ? 0.6 : 1;
      car.update(FIXED_DT, input);
      pw.world.step();
      car.postStep(FIXED_DT);
      time += FIXED_DT;
      if (car.surfaceGrip < 1) offroad += FIXED_DT;
      const e = tracker.update(p.x, p.z, time * 1000);
      if (e.finished) done = true;
      if (car.needsReset) { resets++; car.reset({ ...g }); }
    }
    times.push(`${spec.id}:${done ? time.toFixed(1) + 's' : 'DNF'}${resets ? ` r${resets}` : ''}${offroad > 1 ? ` off${offroad.toFixed(0)}s` : ''}`);
    if (!done || resets) failures++;
    pw.dispose();
  }
  console.log(`  ${def.id.padEnd(10)} ${times.join('  ')}`);
}

function yawOf(car) {
  const f = rotate(car.body.rotation(), 0, 0, 1);
  return Math.atan2(f.x, f.z);
}
function wrap(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

// Manual gearbox: stays in the chosen gear (rev limiter), shifts on request
{
  const spec = CARS[0];
  const pw = makeOpenWorld();
  const car = new Vehicle(RAPIER, pw.world, spec, { x: 2000, y: 1, z: -2000, yaw: 0 });
  car.manual = true;
  const run = (secs) => { for (let i = 0; i < Math.round(secs / FIXED_DT); i++) { car.update(FIXED_DT, { throttle: 1 }); pw.world.step(); car.postStep(FIXED_DT); } };
  run(8);
  const v1 = car.forwardSpeed;
  check(car.gear === 1 && v1 < car.gearTop[0] * 1.08, `manual: held in 1st at the rev limiter (${(v1 * 3.6).toFixed(0)} km/h, gear ${car.gear})`);
  car.shift(1); run(0.1); car.shift(1); run(0.1); car.shift(1); run(6);
  check(car.gear === 4 && car.forwardSpeed > v1 + 5, `manual: E shifts up and the car keeps accelerating (gear ${car.gear}, ${(car.forwardSpeed * 3.6).toFixed(0)} km/h)`);
}
console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PHYSICS TESTS PASSED');
process.exit(failures ? 1 : 0);

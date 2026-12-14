// Physics-based car built on Rapier's DynamicRayCastVehicleController.
// Framework-agnostic: used in the browser and in headless Node tests.
// Local frame: +Z forward, +Y up, +X left.

import { GROUPS } from './groups.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

export class Vehicle {
  constructor(RAPIER, world, spec, pose) {
    this.RAPIER = RAPIER;
    this.world = world;
    this.spec = spec;

    const { width, length } = spec.dims;
    const hx = width / 2 - 0.05;
    const hy = 0.3;
    const hz = length / 2;
    this.half = { x: hx, y: hy, z: hz };

    const q = yawQuat(pose.yaw);
    const m = spec.mass;
    // Box inertia, with extra yaw inertia for straight-line stability.
    const ix = (m / 12) * ((2 * hy) ** 2 + (2 * hz) ** 2);
    const iy = (m / 12) * ((2 * hx) ** 2 + (2 * hz) ** 2) * 1.25;
    const iz = (m / 12) * ((2 * hx) ** 2 + (2 * hy) ** 2) * 1.3;
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pose.x, pose.y, pose.z)
      .setRotation(q)
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setLinearDamping(0.02)
      .setAngularDamping(0.6)
      .setAdditionalMassProperties(m, { x: 0, y: -0.32, z: 0.05 }, { x: ix, y: iy, z: iz }, { x: 0, y: 0, z: 0, w: 1 });
    this.body = world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.roundCuboid(hx - 0.1, hy - 0.1, hz - 0.1, 0.1)
      .setTranslation(0, 0.12, 0)
      .setDensity(0)
      .setFriction(0.25)
      .setRestitution(0.15)
      .setCollisionGroups(GROUPS.car);
    this.collider = world.createCollider(colDesc, this.body);

    // Wheels
    this.controller = world.createVehicleController(this.body);
    const r = spec.wheelRadius;
    const halfTrack = spec.track / 2;
    const halfBase = spec.wheelBase / 2;
    this.restLength = 0.32;
    // order: FL, FR, RL, RR  (left is +X)
    this.wheelPos = [
      { x: halfTrack, y: -0.08, z: halfBase },
      { x: -halfTrack, y: -0.08, z: halfBase },
      { x: halfTrack, y: -0.08, z: -halfBase },
      { x: -halfTrack, y: -0.08, z: -halfBase },
    ];
    for (const p of this.wheelPos) {
      this.controller.addWheel(p, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, this.restLength, r);
    }
    for (let i = 0; i < 4; i++) {
      const c = this.controller;
      c.setWheelSuspensionStiffness(i, spec.suspensionStiffness);
      c.setWheelSuspensionCompression(i, 4.2);
      c.setWheelSuspensionRelaxation(i, 3.4);
      c.setWheelMaxSuspensionTravel(i, 0.28);
      c.setWheelMaxSuspensionForce(i, 1e6);
      c.setWheelFrictionSlip(i, spec.grip);
      c.setWheelSideFrictionStiffness(i, 1);
    }

    // Driving state
    this.steer = 0;
    this.gear = 1;
    this.rpm = 900;
    this.shiftTimer = 0;
    this.nitro = 1;
    this.nitroActive = false;
    this.damage = 0;
    this.skid = 0; // 0..1 tyre screech intensity
    this.drifting = false;
    this.forwardSpeed = 0;
    this.speed = 0;
    this.grounded = true;
    this.upsideTimer = 0;
    this.needsReset = false;
    this.lastImpact = 0; // m/s of velocity change on last impact
    this.impactCooldown = 0;
    this.events = []; // {type:'shift'|'impact', ...}
    this.surfaceGrip = 1;
    this.surfaceSpeed = 1; // top-speed factor of the surface (soft ground drags)
    this.prevVel = { x: 0, y: 0, z: 0 };
    // Arcade handling (set by the session): more grip, quicker steering, drift
    // boosts, light damage. false = the original simulation feel.
    this.arcade = false;
    this.boostTime = 0; // seconds of boost left (turbo item, drift boost)
    this.boostPower = 1.7;
    this.boostTop = 1.22;
    this.boosting = false;
    this.driftCharge = 0; // builds while drifting on the handbrake
    this.spin = null; // active spin-out {t, dur, turns, dir, v0, keep}
    this.slowTime = 0; // seconds left stuck in something sticky
    this.slowFactor = 1; // top-speed factor while stuck
    this.airTime = 0;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = false;
    this.wheelSpin = [0, 0, 0, 0];

    // gear table: speed at redline in each gear
    const g = spec.gears;
    this.gearTop = [];
    for (let i = 1; i <= g; i++) this.gearTop.push(spec.topSpeed * 1.04 * Math.pow(i / g, 0.72));
  }

  get position() {
    return this.body.translation();
  }

  // dt: fixed physics step; input: {throttle, brake, steer, handbrake, nitro}
  update(dt, input) {
    const c = this.controller;
    const spec = this.spec;
    const body = this.body;
    const rot = body.rotation();
    const fwd = rotate(rot, 0, 0, 1);
    const up = rotate(rot, 0, 1, 0);
    const right = rotate(rot, -1, 0, 0);
    const v = body.linvel();
    const fs = v.x * fwd.x + v.y * fwd.y + v.z * fwd.z;
    const lat = v.x * right.x + v.y * right.y + v.z * right.z;
    this.forwardSpeed = fs;
    this.speed = Math.hypot(v.x, v.y, v.z);
    const absV = Math.abs(fs);
    this.events.length = 0;

    let throttle = clamp(input.throttle || 0, 0, 1);
    let brake = clamp(input.brake || 0, 0, 1);
    let steerIn = clamp(input.steer || 0, -1, 1);
    let handbrake = !!input.handbrake;
    const arcade = this.arcade;

    // grounded check
    let contacts = 0;
    for (let i = 0; i < 4; i++) if (c.wheelIsInContact(i)) contacts++;
    this.grounded = contacts >= 2;
    if (!this.grounded) this.airTime += dt;
    else {
      if (this.airTime > 0.3) this.events.push({ type: 'land', air: this.airTime });
      this.airTime = 0;
    }

    // Spin-out (hit by an item): the driver has no control until it ends.
    let spinning = false;
    if (this.spin) {
      this.spin.t += dt;
      if (this.spin.t >= this.spin.dur) this.spin = null;
      else {
        spinning = true;
        throttle = 0;
        brake = 0;
        steerIn = 0;
        handbrake = false;
      }
    }

    // Stuck in slime: the car is held to a crawl and cannot boost its way out.
    const stuck = this.slowTime > 0;
    if (stuck) {
      this.slowTime -= dt;
      this.boostTime = 0;
    }
    this.stuck = stuck;

    // Boost (turbo item / drift boost): a shove that works even off the throttle.
    const boosting = this.boostTime > 0 && !spinning && !input.locked;
    if (this.boostTime > 0) this.boostTime -= dt;
    this.boosting = boosting;
    if (boosting && brake < 0.1) throttle = 1;

    // Drift boost (arcade): hold a handbrake drift to charge, release to fire.
    if (arcade && !spinning) {
      if (handbrake && this.grounded && absV > 9 && Math.abs(lat) > 2) this.driftCharge = Math.min(2, this.driftCharge + dt);
      else if (!handbrake) {
        if (this.handbrake && this.driftCharge > 0.45) {
          this.addBoost(0.45 + this.driftCharge * 0.55, { power: 1.55, top: 1.15 });
          this.events.push({ type: 'driftBoost', level: this.driftCharge > 1.3 ? 2 : 1 });
        }
        this.driftCharge = 0;
      }
    }

    // Reverse logic: brake while (nearly) stopped drives backwards.
    let reversing = false;
    if (brake > 0.1 && throttle < 0.1 && fs < 1.0) {
      reversing = true;
    }

    // Nitro
    this.nitroActive = !!input.nitro && !input.locked && !spinning && this.nitro > 0.01 && throttle > 0.1 && !reversing;
    if (this.nitroActive) this.nitro = Math.max(0, this.nitro - dt * 0.25);
    else this.nitro = Math.min(1, this.nitro + dt * (this.drifting ? 0.09 : 0.035));

    // Gearbox (drives RPM, sound and a short torque cut on shifts).
    // Automatic by default; manual when this.manual is set (shift() from Q/E).
    const gears = spec.gears;
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    if (this.manual && !reversing) {
      if (this.gear === 0) this.gear = 1;
      const req = this.shiftRequest || 0;
      this.shiftRequest = 0;
      const next = clamp(this.gear + req, 1, gears);
      if (next !== this.gear) {
        this.gear = next;
        this.shiftTimer = req > 0 ? 0.09 : 0;
        this.events.push({ type: 'shift', gear: this.gear, up: req > 0 });
      }
    } else if (!reversing && gears > 1) {
      const topInGear = this.gearTop[this.gear - 1];
      if (absV > topInGear * 0.96 && this.gear < gears && throttle > 0.2) {
        this.gear++;
        this.shiftTimer = 0.09; // quick, smooth upshift
        this.events.push({ type: 'shift', gear: this.gear, up: true });
      } else if (this.gear > 1 && absV < this.gearTop[this.gear - 2] * 0.68) {
        this.gear--;
        this.events.push({ type: 'shift', gear: this.gear, up: false });
      }
    } else if (reversing) this.gear = 0;
    else if (this.gear === 0) this.gear = 1;
    const gi = Math.max(1, this.gear);
    const lowTop = gi > 1 ? this.gearTop[gi - 2] * 0.55 : 0;
    const topInGear = this.gearTop[Math.min(gi, gears) - 1];
    const rpmFrac = clamp((absV - lowTop * 0.4) / (topInGear - lowTop * 0.4), 0, 1);
    const idle = spec.electric ? 0 : 900;
    let targetRpm = idle + rpmFrac * (spec.redline - idle);
    if (!this.grounded || (handbrake && throttle > 0)) targetRpm = Math.max(targetRpm, idle + throttle * (spec.redline - idle) * 0.85);
    if (throttle > 0 && absV < 3) targetRpm = Math.max(targetRpm, idle + throttle * spec.redline * (input.locked ? 0.75 : 0.35));
    this.rpm = lerp(this.rpm, targetRpm, 1 - Math.exp(-dt * 14));

    // Engine force (power-limited, traction-capped)
    const dmgMul = 1 - this.damage * 0.22;
    // nitro and boost do not multiply: the stronger one applies
    const power = spec.power * Math.max(this.nitroActive ? spec.nitroPowerMul : 1, boosting ? this.boostPower : 1) * dmgMul;
    const cap = spec.maxDriveForce * Math.max(this.nitroActive ? 1.2 : 1, boosting ? 1.4 : 1);
    let drive = 0;
    let vmax = spec.topSpeed * Math.max(this.nitroActive ? 1.14 : 1, boosting ? this.boostTop : 1) * (1 - this.damage * 0.08);
    if (stuck) vmax = spec.topSpeed * this.slowFactor;
    if (reversing) {
      drive = fs > -14 ? -spec.maxDriveForce * 0.5 * brake : 0;
      brake = 0;
    } else if (throttle > 0) {
      drive = throttle * Math.min(cap, power / Math.max(absV, 4));
      if (fs > vmax) drive = 0;
      if (this.shiftTimer > 0) drive *= 0.5;
      if (this.manual && this.gear < gears && fs > topInGear) drive = 0; // rev limiter: shift up!
      if (this.manual && this.gear > 1 && absV < lowTop * 0.6) drive *= 0.45; // too high a gear: bogging down
      if (fs < -1) {
        // throttle while rolling backwards = brake first
        brake = Math.max(brake, throttle);
        drive = Math.min(cap, power / 4) * throttle;
      }
    }
    if (!this.grounded) drive = 0;
    if (input.locked) {
      // held on the grid: engine revs, car does not move
      drive = 0;
      brake = 1;
      reversing = false;
    }
    // offroad/gravel: lose grip and power
    const sg = this.surfaceGrip;
    drive *= 0.6 + 0.4 * sg;

    const awd = spec.drive === 'awd';
    const front = awd ? drive * 0.4 : 0;
    const rear = awd ? drive * 0.6 : drive;
    c.setWheelEngineForce(0, front / 2);
    c.setWheelEngineForce(1, front / 2);
    c.setWheelEngineForce(2, rear / 2);
    c.setWheelEngineForce(3, rear / 2);

    // Brakes: front-biased. Rapier brake values are impulses per step.
    const b = brake * spec.brakeForce * (spec.mass / 1400);
    c.setWheelBrake(0, b * 0.62);
    c.setWheelBrake(1, b * 0.62);
    const hb = handbrake ? spec.brakeForce * 0.55 * (spec.mass / 1400) : 0;
    c.setWheelBrake(2, b * 0.38 + hb);
    c.setWheelBrake(3, b * 0.38 + hb);
    // light engine braking / rolling resistance when coasting
    if (throttle === 0 && brake === 0 && !handbrake && this.grounded && absV > 0.5) {
      const rr = 0.6 * (spec.mass / 1400);
      for (let i = 0; i < 4; i++) c.setWheelBrake(i, rr);
    }

    // Steering: speed-sensitive with smoothing and a small counter-steer assist.
    const speedFrac = clamp(absV / spec.topSpeed, 0, 1);
    const maxSteer = lerp(spec.steerMax, spec.steerHighSpeed * (arcade ? 1.4 : 1), Math.pow(speedFrac, 0.6));
    let target = steerIn * maxSteer;
    const slipAngle = absV > 3 ? Math.atan2(lat, absV) : 0;
    if (absV > 8 && fs > 0) target += clamp(slipAngle * 0.35, -0.12, 0.12);
    const rate = (steerIn === 0 ? 5 : 3.2) * (1 + speedFrac * 0.4) * (arcade ? 1.45 : 1);
    const ds = clamp(target - this.steer, -rate * dt, rate * dt);
    this.steer += ds;
    c.setWheelSteering(0, this.steer);
    c.setWheelSteering(1, this.steer);

    // Grip: handbrake and power-oversteer reduce rear lateral grip -> drift.
    const powerOver = spec.drive !== 'awd' && throttle > 0.8 && Math.abs(steerIn) > 0.5 && absV > 12 && absV < 45;
    let rearGrip = spec.grip * spec.rearGripBias;
    let rearSide = 1;
    if (handbrake && absV > 5) {
      rearGrip *= 0.42;
      rearSide = 0.55;
    } else if (powerOver) {
      rearGrip *= 0.82;
    }
    // arcade: stickier tyres; spin-out: tyres let go so the car pirouettes along its path
    const gripMul = spinning ? 0.28 : arcade ? 1.2 : 1;
    const frontGrip = spec.grip * sg * gripMul;
    rearGrip *= sg * gripMul;
    if (spinning) rearSide = 0.2;
    // speed-dependent grip boost from downforce
    const aero = 1 + speedFrac * (spec.style === 'proto' ? 0.35 : 0.18);
    c.setWheelFrictionSlip(0, frontGrip * aero);
    c.setWheelFrictionSlip(1, frontGrip * aero);
    c.setWheelFrictionSlip(2, rearGrip * aero);
    c.setWheelFrictionSlip(3, rearGrip * aero);
    c.setWheelSideFrictionStiffness(0, spinning ? 0.2 : 1);
    c.setWheelSideFrictionStiffness(1, spinning ? 0.2 : 1);
    c.setWheelSideFrictionStiffness(2, rearSide);
    c.setWheelSideFrictionStiffness(3, rearSide);

    // Skid / drift detection
    const latAbs = Math.abs(lat);
    this.drifting = this.grounded && absV > 10 && latAbs > 3.2;
    const brakeLock = brake > 0.7 && absV > 15 ? 0.5 : 0;
    const launch = throttle > 0.9 && absV < 6 && spec.power / spec.mass > 330 ? 0.6 : 0;
    this.skid = this.grounded ? clamp(Math.max((latAbs - 2.2) / 5, brakeLock, launch, handbrake && absV > 5 ? 0.7 : 0), 0, 1) : 0;

    c.updateVehicle(dt, this.RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, GROUPS.wheelRay);

    // Aerodynamic drag and downforce (impulses act immediately).
    const m = spec.mass;
    const vel = body.linvel();
    const sp = Math.hypot(vel.x, vel.y, vel.z);
    if (sp > 0.1) {
      // soft surfaces (sand, mud) scale the top speed: drag grows by 1/f^3
      const cd = ((spec.power / spec.topSpeed ** 3) * 0.92) / this.surfaceSpeed ** 3;
      const offroadDrag = (1 - sg) * m * 0.9;
      const k = (cd * sp * sp + offroadDrag * Math.min(sp, 25) / 25) * dt;
      body.applyImpulse({ x: (-vel.x / sp) * k, y: (-vel.y / sp) * k, z: (-vel.z / sp) * k }, true);
    }
    if (this.grounded) {
      const dfK = spec.style === 'proto' ? 0.8 : 0.45;
      const df = (m * 9.81 * dfK * (sp * sp)) / spec.topSpeed ** 2;
      body.applyImpulse({ x: -up.x * df * dt, y: -up.y * df * dt, z: -up.z * df * dt }, true);
    }

    // Arcade lateral hold: extra side force at the centre of mass. The car follows
    // its nose and resists spinning, with no extra body roll (unlike tyre grip).
    if (arcade && this.grounded && !spinning && !handbrake && absV > 4 && Math.abs(lat) > 0.3) {
      const a = Math.min(Math.abs(lat) * 2.5, 4.2) * sg;
      const k = -Math.sign(lat) * a * m * dt;
      body.applyImpulse({ x: right.x * k, y: 0, z: right.z * k }, true);
    }

    // Stuck: haul the car down to the sticky top speed (about 1.4 g), then hold it there.
    if (stuck && this.grounded) {
      const lv3 = body.linvel();
      const h3 = Math.hypot(lv3.x, lv3.z);
      const cap = spec.topSpeed * this.slowFactor;
      if (h3 > cap) {
        const k = Math.max(cap, h3 - 14 * dt) / h3;
        body.setLinvel({ x: lv3.x * k, y: lv3.y, z: lv3.z * k }, true);
      }
    }

    // Spin-out: scrub speed along the path while the body turns (set below).
    if (spinning) {
      const sp2 = this.spin;
      const lv2 = body.linvel();
      const h = Math.hypot(lv2.x, lv2.z);
      const targetV = sp2.v0 * (1 - (1 - sp2.keep) * (sp2.t / sp2.dur));
      if (h > targetV && h > 0.5) {
        const k = targetV / h;
        body.setLinvel({ x: lv2.x * k, y: lv2.y, z: lv2.z * k }, true);
      }
    }

    // Stability: limit yaw rate, keep the car upright.
    const av = body.angvel();
    let ax = av.x;
    let ay = av.y;
    let az = av.z;
    const yawLimit = 2.6;
    if (spinning) {
      // whole turns over the spin, eased in and out, so it ends facing the way it started
      const sp2 = this.spin;
      ay = sp2.dir * ((sp2.turns * Math.PI * 2) / sp2.dur) * (Math.PI / 2) * Math.sin((Math.PI * sp2.t) / sp2.dur);
    } else if (Math.abs(ay) > yawLimit) ay = Math.sign(ay) * yawLimit;
    // damp roll/pitch rates (prevents cartwheels after big hits; arcade: flat in the air)
    const rp = this.grounded ? 0.94 : arcade ? 0.86 : 0.9;
    // project angular velocity on world up = yaw, rest = roll/pitch
    ax *= rp;
    az *= rp;
    body.setAngvel({ x: ax, y: ay, z: az }, true);
    // self-righting torque when tilted (anti-flip). Torque along cross(up, worldUp)
    // = (-up.z, 0, up.x) turns the car's up vector back toward the sky.
    const tiltLimit = !this.grounded && arcade ? 0.985 : 0.82;
    if (up.y < tiltLimit) {
      const strength = m * (up.y < 0.4 ? 9 : 4) * dt;
      body.applyTorqueImpulse({ x: -up.z * strength, y: 0, z: up.x * strength }, true);
    }
    if (up.y < 0.25) {
      this.upsideTimer += dt;
      if (this.upsideTimer > 1.6) this.needsReset = true;
    } else this.upsideTimer = 0;
    // never sink below ground / launch absurdly
    const p = body.translation();
    if (p.y < -2 || p.y > 40) this.needsReset = true;
    const lv = body.linvel();
    if (lv.y > 8) body.setLinvel({ x: lv.x, y: 8, z: lv.z }, true);

    // wheel visual spin (integrated here; the controller does not report it)
    const r = spec.wheelRadius;
    const burnout = throttle > 0.8 && absV < 8 && !input.locked ? 18 * dt : 0;
    for (let i = 0; i < 4; i++) {
      const rear = i >= 2;
      if (rear && (handbrake || input.locked)) continue;
      if (!rear && brake > 0.9 && absV > 18 && this.skid > 0.4) continue; // locked fronts
      const driven = rear || spec.drive === 'awd';
      this.wheelSpin[i] += (fs / r) * dt + (driven ? burnout : 0);
    }

    this.throttle = throttle;
    this.brake = brake;
    this.handbrake = handbrake;
    const pv = body.linvel();
    this.prevVel.x = pv.x;
    this.prevVel.y = pv.y;
    this.prevVel.z = pv.z;
    if (this.impactCooldown > 0) this.impactCooldown -= dt;
  }

  // Call after world.step(): detect impacts from unexplained velocity change.
  postStep(dt) {
    const v = this.body.linvel();
    const dx = v.x - this.prevVel.x;
    const dy = v.y - this.prevVel.y + 9.81 * dt;
    const dz = v.z - this.prevVel.z;
    const dv = Math.hypot(dx, dy * 0.5, dz);
    // Mostly-vertical changes are ramps and landings (reported as 'land'), not crashes.
    const vertical = Math.hypot(dx, dz) < 1;
    if (dv > 1.4 && !vertical && this.impactCooldown <= 0) {
      this.lastImpact = dv;
      this.impactCooldown = 0.12;
      if (dv > 3) this.damage = Math.min(1, this.damage + (dv - 3) * 0.011 * (this.arcade ? 0.4 : 1));
      this.events.push({ type: 'impact', strength: dv });
    }
  }

  // Extra shove for `seconds` (turbo item, drift boost, boost pads).
  addBoost(seconds, { power = 1.7, top = 1.22 } = {}) {
    this.boostTime = Math.max(this.boostTime, seconds);
    this.boostPower = power;
    this.boostTop = top;
  }

  // Drove into something sticky: top speed is cut to `factor` for `seconds`.
  slowDown({ seconds = 2.8, factor = 0.42 } = {}) {
    this.slowTime = Math.max(this.slowTime, seconds);
    this.slowFactor = factor;
    this.boostTime = 0;
    this.driftCharge = 0;
    return true;
  }

  // Hit by an item: spin `turns` whole turns over `dur` seconds, keeping
  // `keep` of the current speed. Returns false if already spinning.
  spinOut({ dur = 1.4, turns = 2, keep = 0.45, hop = 0 } = {}) {
    if (this.spin) return false;
    const v = this.body.linvel();
    this.spin = { t: 0, dur, turns, keep, dir: Math.random() < 0.5 ? -1 : 1, v0: Math.hypot(v.x, v.z) };
    this.boostTime = 0;
    this.driftCharge = 0;
    if (hop > 0 && this.grounded) this.body.applyImpulse({ x: 0, y: this.spec.mass * hop, z: 0 }, true);
    return true;
  }

  wheelState(i) {
    const c = this.controller;
    return {
      suspension: c.wheelSuspensionLength(i) ?? this.restLength,
      rotation: this.wheelSpin[i],
      steering: c.wheelSteering(i) || 0,
      contact: c.wheelIsInContact(i),
    };
  }

  // Manual gearbox: dir = +1 (up) or -1 (down); applied on the next physics step.
  shift(dir) {
    this.shiftRequest = dir > 0 ? 1 : -1;
  }

  reset(pose) {
    const b = this.body;
    b.setTranslation({ x: pose.x, y: pose.y, z: pose.z }, true);
    b.setRotation(yawQuat(pose.yaw), true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.prevVel = { x: 0, y: 0, z: 0 };
    this.steer = 0;
    this.upsideTimer = 0;
    this.needsReset = false;
    this.gear = 1;
    this.spin = null;
    this.slowTime = 0;
    this.boostTime = 0;
    this.driftCharge = 0;
    this.airTime = 0;
  }

  dispose() {
    try {
      this.world.removeVehicleController(this.controller);
    } catch {}
    try {
      this.world.removeRigidBody(this.body);
    } catch {}
  }
}

export function yawQuat(yaw) {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

// rotate vector (x,y,z) by quaternion q
export function rotate(q, x, y, z) {
  const ix = q.w * x + q.y * z - q.z * y;
  const iy = q.w * y + q.z * x - q.x * z;
  const iz = q.w * z + q.x * y - q.y * x;
  const iw = -q.x * x - q.y * y - q.z * z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

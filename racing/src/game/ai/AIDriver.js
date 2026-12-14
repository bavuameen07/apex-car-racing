// Track-following AI that produces the same inputs a human would (throttle,
// brake, steer). Used for Quick Race opponents and automated physics tests.
import { nearest, sampleAt } from '../../../shared/trackMath.js';
import { rotate } from '../physics/Vehicle.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class AIDriver {
  constructor(track, vehicle, { skill = 1, laneOffset = 0 } = {}) {
    this.track = track;
    this.vehicle = vehicle;
    this.skill = skill; // 0.8 .. 1.05
    this.laneOffset = laneOffset;
    this.hint = -1;
    this.stuckTimer = 0;
    this.reverseTimer = 0;
  }

  getInput(dt) {
    const t = this.track;
    const v = this.vehicle;
    const p = v.body.translation();
    const q = v.body.rotation();
    const fwd = rotate(q, 0, 0, 1);
    const nn = nearest(t, p.x, p.z, this.hint);
    this.hint = nn.index;
    const speed = Math.max(0, v.forwardSpeed);

    // look-ahead target point
    const look = 9 + speed * 0.55;
    const tp = sampleAt(t, nn.s + look);
    const lane = this.laneOffset * t.width * 0.25;
    const tx = tp.x + tp.rx * lane - p.x;
    const tz = tp.z + tp.rz * lane - p.z;
    const targetYaw = Math.atan2(tx, tz);
    const yaw = Math.atan2(fwd.x, fwd.z);
    let err = targetYaw - yaw;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    // steer > 0 = left (local +X) — positive yaw error means target is to the left
    let steer = clamp(err * 2.4, -1, 1);

    // target speed from the tightest curvature in the braking window
    let maxCurv = 0;
    const window = 25 + speed * 2.2;
    for (let d = 5; d < window; d += 6) {
      const c = Math.abs(sampleAt(t, nn.s + d).curv);
      if (c > maxCurv) maxCurv = c;
    }
    // usable cornering grip: tyres x driver skill x surface (x arcade handling)
    const mu = 0.56 * v.spec.grip * this.skill * (v.arcade ? 1.16 : 1) * Math.min(1, v.surfaceGrip + 0.06);
    const vCorner = maxCurv > 1e-4 ? Math.sqrt((mu * 9.81) / maxCurv) : 999;
    const target = Math.min(v.spec.topSpeed, vCorner);
    let throttle = 0;
    let brake = 0;
    if (speed < target - 1.5) throttle = 1;
    else if (speed > target + 2) brake = clamp((speed - target) / 10, 0.25, 1);
    else throttle = 0.4;
    // drift back to the racing line if off it
    if (Math.abs(nn.lateral) > t.width / 2) throttle = Math.min(throttle, 0.6);

    // stuck recovery: reverse briefly
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      return { throttle: 0, brake: 1, steer: -steer, handbrake: false, nitro: false };
    }
    if (speed < 1.5 && throttle > 0) this.stuckTimer += dt;
    else this.stuckTimer = 0;
    if (this.stuckTimer > 1.5) {
      this.stuckTimer = 0;
      this.reverseTimer = 1.2;
    }
    const nitro = this.skill > 0.95 && speed > 20 && maxCurv < 0.004 && v.nitro > 0.5;
    return { throttle, brake, steer, handbrake: false, nitro };
  }
}

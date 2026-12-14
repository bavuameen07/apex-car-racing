// Owns the Rapier world: ground, track barriers, kinematic proxies for remote
// players, and a fixed-timestep accumulator.
import { GROUPS } from './groups.js';
import { yawQuat } from './Vehicle.js';
import { rampProfile } from '../../../shared/trackMath.js';

export const FIXED_DT = 1 / 60;

export class PhysicsWorld {
  constructor(RAPIER, track) {
    this.RAPIER = RAPIER;
    this.track = track;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
    this.acc = 0;
    this.proxies = new Map();
    this.buildStatic();
  }

  buildStatic() {
    const R = this.RAPIER;
    const w = this.world;
    const ground = w.createRigidBody(R.RigidBodyDesc.fixed());
    w.createCollider(
      R.ColliderDesc.cuboid(4000, 1, 4000).setTranslation(0, -1, 0).setFriction(0.9).setCollisionGroups(GROUPS.ground),
      ground,
    );
    // Barriers: chained boxes either side of the road.
    const t = this.track;
    const n = t.samples.length;
    const off = barrierOffset(t);
    const stride = 3;
    const barriers = w.createRigidBody(R.RigidBodyDesc.fixed());
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i += stride) {
        const a = t.samples[i];
        const b = t.samples[(i + stride) % n];
        const ax = a.x + a.rx * off * side;
        const az = a.z + a.rz * off * side;
        const bx = b.x + b.rx * off * side;
        const bz = b.z + b.rz * off * side;
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        const yaw = Math.atan2(bx - ax, bz - az);
        w.createCollider(
          R.ColliderDesc.cuboid(0.35, 0.8, len / 2 + 0.35)
            .setTranslation((ax + bx) / 2, 0.8, (az + bz) / 2)
            .setRotation(yawQuat(yaw))
            .setFriction(0.05)
            .setRestitution(0.2)
            .setCollisionGroups(GROUPS.barrier),
          barriers,
        );
      }
    }
    // Jump ramps: boxes following the shared ramp profile, barrier to barrier.
    // In the ground group so wheels (suspension rays) roll up them.
    for (const j of t.jumps || []) {
      const pts = rampProfile(j);
      const thick = 0.3;
      const ramp = w.createRigidBody(R.RigidBodyDesc.fixed());
      const cy = Math.cos(j.yaw / 2);
      const sy = Math.sin(j.yaw / 2);
      for (let i = 0; i < pts.length - 1; i++) {
        const [d0, y0] = pts[i];
        const [d1, y1] = pts[i + 1];
        const len = Math.hypot(d1 - d0, y1 - y0);
        const ang = Math.atan2(y1 - y0, d1 - d0);
        // box centre: half a thickness below the surface, along its normal
        const dm = (d0 + d1) / 2 + Math.sin(ang) * thick;
        const ym = (y0 + y1) / 2 - Math.cos(ang) * thick;
        // yaw to the track heading, then pitch nose-up (rotation about local +X by -ang)
        const cx = Math.cos(-ang / 2);
        const sx = Math.sin(-ang / 2);
        w.createCollider(
          R.ColliderDesc.cuboid(off + 0.4, thick, len / 2 + 0.03)
            .setTranslation(j.x + j.tx * dm, ym, j.z + j.tz * dm)
            .setRotation({ x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx })
            .setFriction(0.9)
            .setCollisionGroups(GROUPS.ground),
          ramp,
        );
      }
    }
  }

  addProxy(id, spec, pose) {
    if (this.proxies.has(id)) return this.proxies.get(id);
    const R = this.RAPIER;
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(pose.x, pose.y, pose.z).setRotation(yawQuat(pose.yaw || 0)),
    );
    const { width, length } = spec.dims;
    const col = this.world.createCollider(
      R.ColliderDesc.roundCuboid(width / 2 - 0.15, 0.2, length / 2 - 0.1, 0.1)
        .setTranslation(0, 0.12, 0)
        .setFriction(0.25)
        .setRestitution(0.15)
        .setCollisionGroups(GROUPS.proxy),
      body,
    );
    const proxy = { body, col, id };
    this.proxies.set(id, proxy);
    return proxy;
  }

  setProxyPose(id, p, q) {
    const proxy = this.proxies.get(id);
    if (!proxy) return;
    proxy.body.setNextKinematicTranslation(p);
    proxy.body.setNextKinematicRotation(q);
  }

  removeProxy(id) {
    const proxy = this.proxies.get(id);
    if (!proxy) return;
    this.world.removeRigidBody(proxy.body);
    this.proxies.delete(id);
  }

  // Which proxy (remote player id) is the given collider touching, if any.
  touchingProxy(collider) {
    let hit = null;
    this.world.contactPairsWith(collider, (other) => {
      for (const [id, p] of this.proxies) if (p.col.handle === other.handle) hit = id;
    });
    return hit;
  }

  // Advance by real frame time. Runs fixed steps; returns interpolation alpha.
  advance(frameDt, beforeStep, afterStep) {
    this.acc += Math.min(frameDt, 0.1);
    let steps = 0;
    while (this.acc >= FIXED_DT && steps < 4) {
      beforeStep?.(FIXED_DT);
      this.world.step();
      afterStep?.(FIXED_DT);
      this.acc -= FIXED_DT;
      steps++;
    }
    if (steps === 4) this.acc = 0;
    return this.acc / FIXED_DT;
  }

  dispose() {
    try {
      this.world.free();
    } catch {}
  }
}

export function barrierOffset(track) {
  return track.width / 2 + 4.5;
}

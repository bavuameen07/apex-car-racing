// Snapshot interpolation for remote cars. Snapshots are stamped with the server
// receive time; we render INTERP_DELAY_MS in the past and interpolate with
// Hermite splines using velocities (smooth, no teleporting). If data runs dry we
// extrapolate briefly using velocity, then hold.
import * as THREE from 'three';
import { ST } from '../../shared/protocol.js';

const MAX_EXTRAPOLATE_MS = 250;
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

export class RemoteBuffer {
  constructor() {
    this.snaps = []; // {t, s:array}
    this.lastSeq = -1;
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.steer = 0;
    this.rpm = 0;
    this.flags = 0;
    this.damage = 0;
    this.valid = false;
    this.snapCorrection = new THREE.Vector3(); // visual error offset that decays
  }

  push(t, s) {
    if (!s || t <= 0) return;
    const last = this.snaps[this.snaps.length - 1];
    if (last && (t <= last.t || s[ST.SEQ] === last.s[ST.SEQ])) return;
    this.snaps.push({ t, s });
    if (this.snaps.length > 30) this.snaps.shift();
  }

  // big discontinuity (respawn/correction): drop history
  hardReset() {
    this.snaps.length = 0;
    this.valid = false;
  }

  sample(renderTime) {
    const snaps = this.snaps;
    if (!snaps.length) return false;
    // find a, b with a.t <= renderTime < b.t
    let a = null;
    let b = null;
    for (let k = snaps.length - 1; k >= 0; k--) {
      if (snaps[k].t <= renderTime) {
        a = snaps[k];
        b = snaps[k + 1] || null;
        break;
      }
    }
    if (!a) {
      a = snaps[0];
      b = null;
      renderTime = a.t;
    }
    const sa = a.s;
    if (b) {
      const sb = b.s;
      const dt = (b.t - a.t) / 1000;
      const u = (renderTime - a.t) / (b.t - a.t);
      // teleport (respawn/correction) -> snap
      const jump = Math.hypot(sb[ST.X] - sa[ST.X], sb[ST.Z] - sa[ST.Z]);
      if (jump > 60 * dt + 10) {
        setFrom(this, u < 0.5 ? sa : sb);
      } else {
        hermite(this.pos, sa, sb, u, dt);
        qa.set(sa[ST.QX], sa[ST.QY], sa[ST.QZ], sa[ST.QW]);
        qb.set(sb[ST.QX], sb[ST.QY], sb[ST.QZ], sb[ST.QW]);
        this.quat.slerpQuaternions(qa, qb, u);
        this.vel.set(
          sa[ST.VX] + (sb[ST.VX] - sa[ST.VX]) * u,
          sa[ST.VY] + (sb[ST.VY] - sa[ST.VY]) * u,
          sa[ST.VZ] + (sb[ST.VZ] - sa[ST.VZ]) * u,
        );
        this.steer = sa[ST.STEER] + (sb[ST.STEER] - sa[ST.STEER]) * u;
        this.rpm = sa[ST.RPM] + (sb[ST.RPM] - sa[ST.RPM]) * u;
        this.flags = u < 0.5 ? sa[ST.FLAGS] : sb[ST.FLAGS];
        this.damage = sb[ST.DAMAGE];
      }
    } else {
      // extrapolate from the latest snapshot
      const ex = Math.min(MAX_EXTRAPOLATE_MS, renderTime - a.t) / 1000;
      setFrom(this, sa);
      this.pos.x += sa[ST.VX] * ex;
      this.pos.y += Math.max(-0.5, sa[ST.VY] * ex);
      this.pos.z += sa[ST.VZ] * ex;
    }
    // drop old snapshots (keep one before renderTime)
    while (snaps.length > 2 && snaps[1].t < renderTime - 200) snaps.shift();
    this.valid = true;
    return true;
  }
}

function setFrom(o, s) {
  o.pos.set(s[ST.X], s[ST.Y], s[ST.Z]);
  o.quat.set(s[ST.QX], s[ST.QY], s[ST.QZ], s[ST.QW]).normalize();
  o.vel.set(s[ST.VX], s[ST.VY], s[ST.VZ]);
  o.steer = s[ST.STEER];
  o.rpm = s[ST.RPM];
  o.flags = s[ST.FLAGS];
  o.damage = s[ST.DAMAGE];
}

// cubic Hermite between positions with velocities as tangents
function hermite(out, a, b, u, dt) {
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  out.set(
    h00 * a[ST.X] + h10 * dt * a[ST.VX] + h01 * b[ST.X] + h11 * dt * b[ST.VX],
    h00 * a[ST.Y] + h10 * dt * a[ST.VY] + h01 * b[ST.Y] + h11 * dt * b[ST.VY],
    h00 * a[ST.Z] + h10 * dt * a[ST.VZ] + h01 * b[ST.Z] + h11 * dt * b[ST.VZ],
  );
}

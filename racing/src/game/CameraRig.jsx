// Racing camera: smooth chase (spring-damped, velocity-aware), far chase, hood
// and bumper views, a cinematic intro sweep during the countdown, trackside
// "TV" replay cameras after finishing, speed FOV, nitro kick and collision shake.
import { useRef, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useSettings } from '../state/settings.js';
import { input } from '../input/Input.js';
import { audio } from '../audio/AudioEngine.js';
import { sampleAt } from '../../shared/trackMath.js';
import { barrierOffset } from './physics/PhysicsWorld.js';

export const CAMERA_MODES = ['chase', 'far', 'hood', 'bumper'];
const MODES = CAMERA_MODES;
const PRESETS = {
  chase: { dist: 6.4, height: 2.0, look: 1.1, fov: 62 },
  far: { dist: 9.5, height: 3.1, look: 1.2, fov: 60 },
  hood: { z: 0.25, height: 0.66, fov: 70, fixed: true },
  bumper: { z: 1.0, height: -0.22, fov: 76, fixed: true },
};

const tmp = {
  fwd: new THREE.Vector3(),
  vel: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  target: new THREE.Vector3(),
  look: new THREE.Vector3(),
  up: new THREE.Vector3(),
  lookCur: new THREE.Vector3(),
  q: new THREE.Quaternion(),
};

export function CameraRig({ session }) {
  const { camera } = useThree();
  const st = useRef({ init: false, vel: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, 1), look: new THREE.Vector3(), tv: null, tvTime: 0, introT: 0 });

  useEffect(() => {
    const off = input.on('KeyC', () => {
      const s = useSettings.getState();
      const i = MODES.indexOf(s.camera);
      s.set({ camera: MODES[(i + 1) % MODES.length] });
    });
    return off;
  }, []);

  useFrame((state, dt) => {
    dt = Math.min(dt, 0.05);
    const s = st.current;
    const car = session.local;
    const r = car.render;
    const mode = useSettings.getState().camera;
    const P = PRESETS[mode] || PRESETS.chase;
    const speed = r.speed;
    const spec = car.spec;
    tmp.fwd.set(0, 0, 1).applyQuaternion(r.quat);
    const flatFwd = tmp.dir.set(tmp.fwd.x, 0, tmp.fwd.z).normalize();

    // cinematic replay cams after finishing
    if (session.local.finished && performance.now() - session.finishedAt > 1500) {
      const tvFov = tvCamera(s, camera, session, r, dt);
      finishFrame(camera, tvFov, dt, session, state);
      return;
    }

    if (P.fixed) {
      // hood / cockpit: rigid to the car
      const zOff = mode === 'bumper' ? spec.dims.length / 2 + 0.05 : P.z;
      tmp.target.set(0, P.height, zOff).applyQuaternion(r.quat).add(r.pos);
      camera.position.copy(tmp.target);
      tmp.look.set(0, P.height - 0.15, 30).applyQuaternion(r.quat).add(r.pos);
      camera.up.set(0, 1, 0).applyQuaternion(r.quat).lerp(tmp.up.set(0, 1, 0), 0.7).normalize();
      camera.lookAt(tmp.look);
      s.init = false;
    } else {
      // follow direction blends heading with velocity (keeps drift angle visible)
      tmp.vel.copy(session.local.vehicle.body.linvel());
      tmp.vel.y = 0;
      const vlen = tmp.vel.length();
      const want = tmp.target.copy(flatFwd);
      if (vlen > 4 && car.vehicle.forwardSpeed > 0) want.lerp(tmp.vel.normalize(), 0.35).normalize();
      if (car.vehicle.forwardSpeed < -2) want.copy(flatFwd); // reversing: stay behind
      if (!s.init) {
        s.dir.copy(want);
        s.init = true;
      }
      const turnRate = 1 - Math.exp(-dt * (3.2 + speed * 0.04));
      s.dir.lerp(want, turnRate).normalize();
      // pulls back a little with speed (on purpose); the spring below no longer adds lag on top
      const dist = P.dist + Math.min(2.4, speed * 0.04) + (r.nitro ? 0.7 : 0);
      const height = P.height + Math.min(0.5, speed * 0.004);
      const desired = tmp.look.copy(r.pos).addScaledVector(s.dir, -dist);
      desired.y = r.pos.y + height;
      // intro: start in front of the car and sweep around during the countdown
      if (session.phase === 'countdown') {
        const remain = Math.max(0, session.startAt - session.clock());
        const k = THREE.MathUtils.smoothstep(1 - Math.min(1, remain / 3600), 0, 1);
        const ang = (1 - k) * Math.PI * 0.95;
        const rad = dist + (1 - k) * 4;
        tmp.q.setFromAxisAngle(tmp.up.set(0, 1, 0), ang);
        const around = tmp.vel.copy(s.dir).negate().applyQuaternion(tmp.q).multiplyScalar(rad);
        desired.copy(r.pos).add(around);
        desired.y = r.pos.y + height + (1 - k) * 1.2;
        camera.position.copy(desired);
      } else {
        // Ride along with the car first, then spring toward the desired point. Without
        // this the spring trails a fixed fraction of a second behind: ~12 m at 160 km/h,
        // far enough for rivals to get between the camera and the car.
        if (!session.paused || session.mp) {
          const lv = car.vehicle.body.linvel();
          camera.position.x += lv.x * dt;
          camera.position.z += lv.z * dt;
        }
        // critically damped spring toward the desired point
        const stiffness = 60;
        const damping = 2 * Math.sqrt(stiffness);
        const ax = (desired.x - camera.position.x) * stiffness - s.vel.x * damping;
        const ay = (desired.y - camera.position.y) * stiffness - s.vel.y * damping;
        const az = (desired.z - camera.position.z) * stiffness - s.vel.z * damping;
        s.vel.x += ax * dt;
        s.vel.y += ay * dt;
        s.vel.z += az * dt;
        camera.position.addScaledVector(s.vel, dt);
        // never let the camera lag absurdly (respawn/teleport)
        if (camera.position.distanceTo(desired) > 25) {
          camera.position.copy(desired);
          s.vel.set(0, 0, 0);
        }
      }
      if (camera.position.y < r.pos.y + 0.6) camera.position.y = r.pos.y + 0.6;
      tmp.target.copy(r.pos).addScaledVector(flatFwd, 2.5 + speed * 0.05);
      tmp.target.y = r.pos.y + P.look;
      if (!s.look.lengthSq()) s.look.copy(tmp.target);
      s.look.lerp(tmp.target, 1 - Math.exp(-dt * 12));
      camera.up.set(0, 1, 0);
      camera.lookAt(s.look);
    }
    finishFrame(camera, P.fov + Math.min(16, speed * 0.2) + (r.nitro ? 7 : 0), dt, session, state);
  });
  return null;
}

function finishFrame(camera, fov, dt, session, state) {
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 4));
  // collision shake + high-speed micro vibration
  const sh = session.shake * session.shake;
  const vib = session.local.render.speed > 40 ? (session.local.render.speed - 40) * 0.0004 : 0;
  if (sh > 0.001 || vib > 0) {
    const t = state.clock.elapsedTime;
    camera.position.x += (Math.sin(t * 61) * 0.25 * sh + Math.sin(t * 37) * vib);
    camera.position.y += (Math.cos(t * 53) * 0.18 * sh + Math.cos(t * 41) * vib);
    camera.rotation.z += Math.sin(t * 47) * 0.02 * sh;
  }
  camera.updateProjectionMatrix();
  // spatial audio listener follows the camera
  const fwd = tmp.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
  const up = tmp.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  audio.setListener(camera.position, fwd, up);
}

// Trackside broadcast cameras: pick a spot ahead of the car beside the barrier,
// hold it while the car passes, then jump to the next.
function tvCamera(s, camera, session, r, dt) {
  const track = session.track;
  const tr = session.local.tracker;
  const carS = track.samples[tr.hint >= 0 ? tr.hint : 0].s;
  if (!s.tv || s.tvTime > 7 || camera.position.distanceTo(r.pos) > 90) {
    const ahead = carS + 60;
    const p = sampleAt(track, ahead);
    const side = Math.random() < 0.5 ? -1 : 1;
    const off = barrierOffset(track) + 3;
    s.tv = new THREE.Vector3(p.x + p.rx * off * side, 2.2 + Math.random() * 3, p.z + p.rz * off * side);
    s.tvTime = 0;
  }
  s.tvTime += dt;
  camera.position.copy(s.tv);
  camera.up.set(0, 1, 0);
  tmp.target.copy(r.pos);
  tmp.target.y += 0.6;
  if (!s.look.lengthSq()) s.look.copy(tmp.target);
  s.look.lerp(tmp.target, 1 - Math.exp(-dt * 8));
  camera.lookAt(s.look);
  // zoom in when far
  const d = camera.position.distanceTo(r.pos);
  return THREE.MathUtils.clamp(1200 / Math.max(10, d), 18, 70);
}

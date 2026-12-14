// Pooled particle systems driven by the RaceSession: tyre smoke, sparks,
// skid marks, rain and damage smoke. Fixed-size GPU buffers, no allocations per frame.
import { useMemo, useRef, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { softSpriteTexture } from '../world/textures.js';

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();

// '#rrggbb' -> cached THREE.Color (particle colours arrive as strings)
const colorCache = new Map();
function rgb(hex) {
  let c = colorCache.get(hex);
  if (!c) colorCache.set(hex, (c = new THREE.Color(hex)));
  return c;
}

const pointsVert = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  uniform float uScale;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), 260.0);
    vAlpha = aAlpha * smoothstep(1.5, 9.0, -mv.z);
    vColor = aColor;
  }
`;
const pointsFrag = /* glsl */ `
  uniform sampler2D uTex;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec4 t = texture2D(uTex, gl_PointCoord);
    gl_FragColor = vec4(vColor, t.a * vAlpha);
    if (gl_FragColor.a < 0.01) discard;
  }
`;

function usePointsSystem(max, additive) {
  const { size } = useThree();
  return useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(max * 3);
    const sz = new Float32Array(max);
    const al = new Float32Array(max);
    const co = new Float32Array(max * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(al, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(co, 3).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mat = new THREE.ShaderMaterial({
      vertexShader: pointsVert,
      fragmentShader: pointsFrag,
      uniforms: { uTex: { value: softSpriteTexture() }, uScale: { value: size.height * 0.9 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const parts = Array.from({ length: max }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, grow: 0, r: 1, g: 1, b: 1, a: 1, drag: 0, grav: 0 }));
    return { geo, mat, parts, next: 0, max };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [max, additive]);
}

function spawn(sys, init) {
  const p = sys.parts[sys.next];
  sys.next = (sys.next + 1) % sys.max;
  Object.assign(p, init);
  p.life = p.max;
  return p;
}

function stepSystem(sys, dt, fade) {
  const pos = sys.geo.attributes.position.array;
  const sz = sys.geo.attributes.aSize.array;
  const al = sys.geo.attributes.aAlpha.array;
  const co = sys.geo.attributes.aColor.array;
  for (let i = 0; i < sys.max; i++) {
    const p = sys.parts[i];
    if (p.life > 0) {
      p.life -= dt;
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k - p.grav * dt;
      p.vz *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.02 && p.grav > 0) {
        p.y = 0.02;
        p.vy *= -0.3;
      }
      p.size += p.grow * dt;
    }
    const t = Math.max(0, p.life / p.max);
    pos[i * 3] = p.x;
    pos[i * 3 + 1] = p.y;
    pos[i * 3 + 2] = p.z;
    sz[i] = p.life > 0 ? p.size : 0;
    al[i] = p.life > 0 ? fade(t) * p.a : 0;
    co[i * 3] = p.r;
    co[i * 3 + 1] = p.g;
    co[i * 3 + 2] = p.b;
  }
  sys.geo.attributes.position.needsUpdate = true;
  sys.geo.attributes.aSize.needsUpdate = true;
  sys.geo.attributes.aAlpha.needsUpdate = true;
  sys.geo.attributes.aColor.needsUpdate = true;
}

// rear wheel world positions of a car
function rearWheels(c, out) {
  const r = c.render;
  const s = c.spec;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1;
    out[i].set(side * s.track / 2, -0.62, -s.wheelBase / 2).applyQuaternion(r.quat).add(r.pos);
  }
  return out;
}
const wheelTmp = [new THREE.Vector3(), new THREE.Vector3()];

export function TyreSmoke({ session, night }) {
  const sys = usePointsSystem(900, false);
  const acc = useRef(0);
  const dustTick = useRef(0);
  useEffect(() => () => {
    sys.geo.dispose();
    sys.mat.dispose();
  }, [sys]);
  useFrame((_, dt) => {
    acc.current += dt;
    // Smoke is pure overdraw (large see-through sprites), the most expensive thing
    // for a laptop GPU, so: modest rate, short life, and only near the player.
    const emit = acc.current > 1 / 24;
    if (emit) acc.current = 0;
    // one-shot puffs queued by the session (landings, explosions, oil splashes)
    const q = session.fxSmoke;
    while (q.length) {
      const e = q.shift();
      const c = rgb(e.color || '#b9b4aa');
      const k = night ? 0.6 : 1;
      for (let i = 0; i < (e.n || 6); i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = Math.random() * (e.spread || 2);
        spawn(sys, {
          x: e.x + Math.cos(a) * 0.4, y: e.y ?? 0.3, z: e.z + Math.sin(a) * 0.4,
          vx: Math.cos(a) * sp, vy: 0.5 + Math.random() * 1.6, vz: Math.sin(a) * sp,
          max: (e.life || 0.9) * (0.7 + Math.random() * 0.6), size: (e.size || 1.4) * (0.7 + Math.random() * 0.6), grow: 2.2, drag: 1.8, grav: -0.1,
          r: c.r * k, g: c.g * k, b: c.b * k, a: 0.5,
        });
      }
    }
    dustTick.current = (dustTick.current + 1) % 3;
    if (emit) {
      const me = session.local.render.pos;
      for (const c of session.cars) {
        const r = c.render;
        if (!r.visible) continue;
        if (c !== session.local && r.pos.distanceToSquared(me) > 110 * 110) continue;
        // dust trail on dirt, sand, mud and off the road (16 Hz, one soft puff per car)
        if (r.loose && r.dust && r.speed > 6 && dustTick.current !== 0) {
          const dc = rgb(r.dust);
          const k = night ? 0.5 : 1;
          v1.set((Math.random() - 0.5) * c.spec.track, -0.55, -c.spec.wheelBase / 2 - 0.3).applyQuaternion(r.quat).add(r.pos);
          spawn(sys, {
            x: v1.x, y: 0.3, z: v1.z,
            vx: (Math.random() - 0.5) * 1.2, vy: 0.7 + Math.random() * 0.9, vz: (Math.random() - 0.5) * 1.2,
            max: 0.7 + Math.random() * 0.5, size: 1.3, grow: 2.6, drag: 1.6, grav: -0.1,
            r: dc.r * k, g: dc.g * k, b: dc.b * k, a: 0.1 + Math.min(0.12, r.speed / 300),
          });
        }
        const shade = night ? 0.45 : 0.85;
        if (r.skid > 0.42 && r.speed > 3) {
          const w = rearWheels(c, wheelTmp);
          for (const p of w) {
            spawn(sys, {
              x: p.x + (Math.random() - 0.5) * 0.3, y: 0.25, z: p.z + (Math.random() - 0.5) * 0.3,
              vx: (Math.random() - 0.5) * 1.5, vy: 0.6 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.5,
              max: 0.9 + Math.random() * 0.7, size: 1.1, grow: 2.2, drag: 1.5, grav: -0.15,
              r: shade, g: shade, b: shade, a: 0.36 * r.skid,
            });
          }
        }
        // damage smoke from the engine bay
        if (r.damage > 0.5 && Math.random() < r.damage - 0.35) {
          v1.set(0, 0.2, c.spec.dims.length * 0.32).applyQuaternion(r.quat).add(r.pos);
          const k = r.damage > 0.8 ? 0.12 : 0.35;
          spawn(sys, {
            x: v1.x, y: v1.y, z: v1.z, vx: (Math.random() - 0.5) * 0.6, vy: 1.4, vz: (Math.random() - 0.5) * 0.6,
            max: 1.8, size: 0.8, grow: 1.8, drag: 1, grav: -0.3, r: k, g: k, b: k, a: 0.45,
          });
        }
      }
    }
    stepSystem(sys, dt, (t) => Math.sin(t * Math.PI) * 0.9);
  });
  return <points geometry={sys.geo} material={sys.mat} frustumCulled={false} renderOrder={2} />;
}

export function Sparks({ session }) {
  const sys = usePointsSystem(500, true);
  useEffect(() => () => {
    sys.geo.dispose();
    sys.mat.dispose();
  }, [sys]);
  useFrame((_, dt) => {
    const q = session.fx;
    while (q.length) {
      const e = q.shift();
      if (e.type === 'burst') {
        // coloured burst: item pick-ups, explosions, shield pops
        const c = rgb(e.color || '#ffffff');
        for (let i = 0; i < (e.n || 20); i++) {
          const a = Math.random() * Math.PI * 2;
          const el = Math.random() * Math.PI * 0.5;
          const sp = (e.speed || 8) * (0.35 + Math.random() * 0.65);
          spawn(sys, {
            x: e.pos.x, y: e.pos.y, z: e.pos.z,
            vx: Math.cos(a) * Math.cos(el) * sp, vy: Math.sin(el) * sp, vz: Math.sin(a) * Math.cos(el) * sp,
            max: (e.life || 0.6) * (0.6 + Math.random() * 0.6), size: (e.size || 0.18) * (0.7 + Math.random() * 0.7), grow: -0.1, drag: 1.2, grav: e.grav ?? 9,
            r: c.r, g: c.g, b: c.b, a: 1,
          });
        }
        continue;
      }
      if (e.type !== 'sparks') continue;
      const n = Math.min(70, Math.round(10 + e.strength * 4));
      for (let i = 0; i < n; i++) {
        const sp = 4 + Math.random() * e.strength * 0.9;
        const a = Math.random() * Math.PI * 2;
        spawn(sys, {
          x: e.pos.x, y: e.pos.y, z: e.pos.z,
          vx: Math.cos(a) * sp, vy: 1 + Math.random() * 5, vz: Math.sin(a) * sp,
          max: 0.3 + Math.random() * 0.5, size: 0.12 + Math.random() * 0.12, grow: -0.1, drag: 0.6, grav: 14,
          r: 1, g: 0.6 + Math.random() * 0.3, b: 0.2, a: 1,
        });
      }
    }
    stepSystem(sys, dt, (t) => t);
  });
  return <points geometry={sys.geo} material={sys.mat} frustumCulled={false} renderOrder={3} />;
}

// Skid marks: ring buffer of dark quads laid along rear-wheel paths.
export function SkidMarks({ session, max = 3000 }) {
  const ref = useRef();
  const state = useMemo(() => ({ next: 0, last: new Map() }), []);
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#0a0a0a', transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -10 }),
    [],
  );
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => {
    const m = ref.current;
    dummy.scale.set(0, 0, 0);
    dummy.updateMatrix();
    for (let i = 0; i < max; i++) m.setMatrixAt(i, dummy.matrix);
    m.instanceMatrix.needsUpdate = true;
    return () => {
      geo.dispose();
      mat.dispose();
    };
  }, [max, geo, mat, dummy]);
  useFrame(() => {
    const m = ref.current;
    let changed = false;
    for (const c of session.cars) {
      const r = c.render;
      const on = r.visible && r.skid > 0.4 && r.speed > 2 && r.contacts[2] !== false;
      const w = rearWheels(c, wheelTmp);
      for (let i = 0; i < 2; i++) {
        const key = `${c.id}-${i}`;
        const prev = state.last.get(key);
        const p = w[i];
        if (!on) {
          state.last.delete(key);
          continue;
        }
        if (!prev) {
          state.last.set(key, p.clone());
          continue;
        }
        const d = v2.subVectors(p, prev);
        const len = Math.hypot(d.x, d.z);
        if (len < 0.4) continue;
        dummy.position.set((p.x + prev.x) / 2, 0.045, (p.z + prev.z) / 2);
        dummy.rotation.set(0, Math.atan2(d.x, d.z), 0);
        dummy.scale.set(0.26, 1, len + 0.05);
        dummy.updateMatrix();
        m.setMatrixAt(state.next, dummy.matrix);
        state.next = (state.next + 1) % max;
        prev.copy(p);
        changed = true;
      }
    }
    if (changed) m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, max]} frustumCulled={false} renderOrder={1} />;
}

// Rain streaks around the camera.
export function Rain({ count = 6000 }) {
  const { camera } = useThree();
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 80;
      const y = Math.random() * 40;
      const z = (Math.random() - 0.5) * 80;
      pos.set([x, y, z, x + 0.05, y - 0.7, z + 0.05], i * 6);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  }, [count]);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() } },
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          uniform float uTime; uniform vec3 uCam;
          varying float vA;
          void main() {
            vec3 p = position;
            p.y = mod(p.y - uTime * 22.0, 40.0);
            p.x = uCam.x + mod(p.x - uCam.x + 40.0, 80.0) - 40.0;
            p.z = uCam.z + mod(p.z - uCam.z + 40.0, 80.0) - 40.0;
            p.y += uCam.y - 15.0;
            vA = 0.35;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: /* glsl */ `varying float vA; void main(){ gl_FragColor = vec4(0.75,0.8,0.9,vA); }`,
      }),
    [],
  );
  useEffect(() => () => {
    geo.dispose();
    mat.dispose();
  }, [geo, mat]);
  useFrame((_, dt) => {
    mat.uniforms.uTime.value += dt;
    mat.uniforms.uCam.value.copy(camera.position);
  });
  return <lineSegments geometry={geo} material={mat} frustumCulled={false} />;
}

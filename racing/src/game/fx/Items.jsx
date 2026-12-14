// Power-up visuals: floating item boxes, oil slicks and rockets. Everything is
// read each frame from session.items (plain data kept current by the session);
// no React renders happen while racing.
import { useMemo, useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { itemBoxTexture, oilTexture, slimeTexture } from '../world/textures.js';
import { ITEM_CFG } from '../../../shared/items.js';

const dummy = new THREE.Object3D();
const MAX_SLICKS = ITEM_CFG.maxHazards;
const MAX_ROCKETS = 8;

function ItemBoxes({ session }) {
  const ref = useRef();
  const boxes = session.items.boxes;
  const geo = useMemo(() => new THREE.BoxGeometry(1.5, 1.5, 1.5), []);
  const mat = useMemo(() => {
    const t = itemBoxTexture();
    return new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.85, roughness: 0.3, metalness: 0.1 });
  }, []);
  useEffect(() => () => {
    geo.dispose();
    mat.dispose();
  }, [geo, mat]);
  useFrame((state) => {
    const m = ref.current;
    if (!m) return;
    const now = session.items.now;
    const time = state.clock.elapsedTime;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      // taken boxes vanish and pop back in when they respawn
      const since = now - b.until;
      const k = b.until === 0 ? 1 : since < 0 ? 0 : Math.min(1, since / 350);
      const pop = k < 1 ? k * (1.25 - 0.25 * k) : 1;
      dummy.position.set(b.x, 1.3 + Math.sin(time * 2.4 + i) * 0.16, b.z);
      dummy.rotation.set(0.5, time * 1.5 + i * 0.7, 0.3);
      dummy.scale.setScalar(pop);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, boxes.length]} frustumCulled={false} castShadow />;
}

// Traps lying on the road. kind: 'oil' (dark slick) or 'slime' (green goo).
function Slicks({ session, kind }) {
  const ref = useRef();
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const mat = useMemo(
    () =>
      kind === 'slime'
        ? new THREE.MeshStandardMaterial({ map: slimeTexture(), transparent: true, depthWrite: false, roughness: 0.18, metalness: 0, emissive: '#2c6b12', emissiveIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -12 })
        : new THREE.MeshStandardMaterial({ map: oilTexture(), transparent: true, depthWrite: false, roughness: 0.06, metalness: 0.7, envMapIntensity: 1.6, polygonOffset: true, polygonOffsetFactor: -12 }),
    [kind],
  );
  useEffect(() => () => {
    geo.dispose();
    mat.dispose();
  }, [geo, mat]);
  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    const it = session.items;
    let i = 0;
    for (const h of it.hazards.values()) {
      if (h.kind !== kind) continue;
      if (i >= MAX_SLICKS) break;
      const grow = Math.min(1, Math.max(0.15, (it.now - (h.born || 0)) / 300));
      const size = ITEM_CFG.oilRadius * 2.5 * grow;
      dummy.position.set(h.x, 0.05, h.z);
      dummy.rotation.set(0, h.id * 1.7, 0);
      dummy.scale.set(size, 1, size);
      dummy.updateMatrix();
      m.setMatrixAt(i++, dummy.matrix);
    }
    m.count = i;
    m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, MAX_SLICKS]} frustumCulled={false} renderOrder={1} />;
}

function Rockets({ session }) {
  const pool = useRef([]);
  const tick = useRef(0);
  const mats = useMemo(
    () => ({
      body: new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.35, metalness: 0.4 }),
      iron: new THREE.MeshStandardMaterial({ color: '#3b4048', roughness: 0.42, metalness: 0.9, envMapIntensity: 1.3 }),
      band: new THREE.MeshStandardMaterial({ color: '#a9b0bd', roughness: 0.3, metalness: 1 }),
      nose: new THREE.MeshStandardMaterial({ color: '#e11d2e', emissive: '#ff2030', emissiveIntensity: 0.9, roughness: 0.4 }),
      flame: new THREE.MeshBasicMaterial({ color: '#ffb040', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    }),
    [],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  useFrame((state) => {
    const it = session.items;
    let i = 0;
    tick.current++;
    for (const r of it.rockets.values()) {
      const g = pool.current[i++];
      if (!g) break;
      g.visible = true;
      const ball = r.kind === 'ball';
      g.children[0].visible = !ball; // rocket
      g.children[1].visible = ball; // cannonball
      if (ball) {
        g.position.set(r.x, 0.72, r.z);
        g.rotation.set(0, r.yaw + Math.atan2(-(r.vlat || 0), r.vs || 1), 0);
        g.children[1].rotation.x = state.clock.elapsedTime * 26; // rolling
        if (tick.current % 4 === 0) session.fxSmoke.push({ x: r.x, y: 0.3, z: r.z, color: session.groundDust, n: 1, size: 0.9, life: 0.45, spread: 0.8 });
      } else {
        g.position.set(r.x, 0.95, r.z);
        g.rotation.set(0, r.yaw, state.clock.elapsedTime * 14);
        // smoke trail (every other frame)
        if (tick.current % 2 === 0) session.fxSmoke.push({ x: r.x, y: 0.95, z: r.z, color: '#d9d4cc', n: 1, size: 0.8, life: 0.5, spread: 0.6 });
      }
    }
    for (; i < MAX_ROCKETS; i++) if (pool.current[i]) pool.current[i].visible = false;
  });
  return Array.from({ length: MAX_ROCKETS }, (_, i) => (
    <group key={i} ref={(el) => (pool.current[i] = el)} visible={false}>
      <group>
      <mesh material={mats.body} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.2, 1.3, 12]} />
      </mesh>
      <mesh material={mats.nose} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.9]}>
        <coneGeometry args={[0.2, 0.5, 12]} />
      </mesh>
      {[0, 1, 2, 3].map((k) => (
        <mesh key={k} material={mats.nose} position={[Math.cos((k * Math.PI) / 2) * 0.26, Math.sin((k * Math.PI) / 2) * 0.26, -0.5]} rotation={[0, 0, (k * Math.PI) / 2]}>
          <boxGeometry args={[0.28, 0.03, 0.34]} />
        </mesh>
      ))}
      <mesh material={mats.flame} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -1.15]}>
        <coneGeometry args={[0.18, 1.0, 10, 1, true]} />
      </mesh>
      </group>
      {/* cannonball: riveted iron ball with two bright bands */}
      <group visible={false}>
        <mesh material={mats.iron} castShadow>
          <sphereGeometry args={[0.72, 20, 14]} />
        </mesh>
        <mesh material={mats.band} rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[0.72, 0.05, 6, 24]} />
        </mesh>
        <mesh material={mats.band}>
          <torusGeometry args={[0.72, 0.05, 6, 24]} />
        </mesh>
      </group>
    </group>
  ));
}

export function ItemsFx({ session }) {
  if (!session.items) return null;
  return (
    <>
      <ItemBoxes session={session} />
      <Slicks session={session} kind="oil" />
      <Slicks session={session} kind="slime" />
      <Rockets session={session} />
    </>
  );
}

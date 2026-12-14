// Environment: ground, instanced trees/buildings/streetlights, mountains, ocean,
// grandstands and clouds. All repeated objects use InstancedMesh.
import { useMemo, useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nearest } from '../../../shared/trackMath.js';
import { barrierOffset } from '../physics/PhysicsWorld.js';
import { groundTexture, facadeTextures, rng, crowdTexture, cloudTexture } from './textures.js';

const dummy = new THREE.Object3D();
const col = new THREE.Color();

function bounds(track) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of track.samples) {
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minZ = Math.min(minZ, s.z);
    maxZ = Math.max(maxZ, s.z);
  }
  return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, r: Math.hypot(maxX - minX, maxZ - minZ) / 2 };
}

// Place objects beside the track (outside barriers), rejecting overlaps with the road.
function scatterBeside(track, count, { minOff, maxOff, seed, clearance, stepJitter = true }) {
  const r = rng(seed);
  const out = [];
  const n = track.samples.length;
  const base = barrierOffset(track);
  let guard = 0;
  while (out.length < count && guard++ < count * 6) {
    const k = Math.floor(r() * n);
    const s = track.samples[k];
    const side = r() < 0.5 ? -1 : 1;
    const off = base + minOff + r() * (maxOff - minOff);
    const x = s.x + s.rx * off * side + (stepJitter ? (r() - 0.5) * 4 : 0);
    const z = s.z + s.rz * off * side + (stepJitter ? (r() - 0.5) * 4 : 0);
    const nn = nearest(track, x, z);
    if (nn.dist < base + clearance) continue;
    out.push({ x, z, r: r(), side, k, yaw: s.yaw });
  }
  return out;
}

// Fill an area (inside the bounding box + margin) away from the track.
function scatterArea(track, count, { seed, clearance, margin = 150 }) {
  const b = bounds(track);
  const r = rng(seed);
  const out = [];
  const base = barrierOffset(track);
  let guard = 0;
  while (out.length < count && guard++ < count * 8) {
    const x = b.minX - margin + r() * (b.maxX - b.minX + margin * 2);
    const z = b.minZ - margin + r() * (b.maxZ - b.minZ + margin * 2);
    const nn = nearest(track, x, z);
    if (nn.dist < base + clearance) continue;
    out.push({ x, z, r: r() });
  }
  return out;
}

function useInstances(ref, items, apply, deps) {
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    items.forEach((it, i) => {
      col.setRGB(-1, -1, -1);
      apply(it, i, dummy, col);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      if (col.r >= 0) m.setColorAt(i, col);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

// ------------------------------------------------------------------ ground
// southEdge: where the land ends (tracks with a sea to the south). The plane
// stops there, otherwise it would cover the water.
function Ground({ track, theme, southEdge }) {
  const b = useMemo(() => bounds(track), [track]);
  const north = b.cz + 2500;
  const south = southEdge ?? b.cz - 2500;
  const depth = north - south;
  const tex = useMemo(() => {
    const t = groundTexture(theme.ground).clone();
    t.repeat.set(220, (220 * depth) / 5000);
    t.needsUpdate = true;
    return t;
  }, [theme, depth]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[b.cx, -0.01, south + depth / 2]} receiveShadow>
      <planeGeometry args={[5000, depth]} />
      <meshStandardMaterial map={tex} roughness={1} color={theme.time === 'night' ? '#777' : '#fff'} />
    </mesh>
  );
}

// ------------------------------------------------------------------- trees
function Trees({ track, kind, count, seed, shadows, keep }) {
  const items = useMemo(
    () =>
      [
        ...scatterBeside(track, Math.floor(count * 0.6), { minOff: 6, maxOff: 60, seed, clearance: 6 }),
        ...scatterArea(track, Math.floor(count * 0.4), { seed: seed + 1, clearance: 14 }),
      ].filter((it) => !keep || keep(it)),
    [track, count, seed, keep],
  );
  const trunk = useRef();
  const crown = useRef();
  const crown2 = useRef();
  const pine = kind === 'pine';
  const palm = kind === 'palm';
  useInstances(trunk, items, (it, i, d) => {
    const s = 0.8 + it.r * 0.7;
    d.position.set(it.x, (palm ? 4.5 : 1.6) * s, it.z);
    d.rotation.set(palm ? (it.r - 0.5) * 0.25 : 0, it.r * 6, 0);
    d.scale.set(s, s, s);
  }, [items]);
  useInstances(crown, items, (it, i, d, c) => {
    const s = 0.8 + it.r * 0.7;
    if (pine) {
      d.position.set(it.x, 6 * s, it.z);
      d.scale.set(s, s * (1 + it.r * 0.4), s);
    } else if (palm) {
      d.position.set(it.x, 9.0 * s, it.z);
      d.scale.set(s, s, s);
    } else {
      d.position.set(it.x, 5.2 * s, it.z);
      d.scale.set(s * (1 + it.r * 0.3), s, s * (1 + it.r * 0.2));
    }
    d.rotation.set(0, it.r * 10, 0);
    if (pine) c.setHSL(0.33 + it.r * 0.05, 0.45, 0.16 + it.r * 0.08);
    else if (palm) c.setHSL(0.24 + it.r * 0.06, 0.5, 0.25 + it.r * 0.1);
    else c.setHSL(0.22 + it.r * 0.1, 0.45 + it.r * 0.2, 0.22 + it.r * 0.1);
  }, [items]);
  useInstances(crown2, pine ? items : [], (it, i, d, c) => {
    const s = 0.8 + it.r * 0.7;
    d.position.set(it.x, 9 * s, it.z);
    d.scale.set(s * 0.7, s * 0.8, s * 0.7);
    d.rotation.set(0, 0, 0);
    c.setHSL(0.33 + it.r * 0.05, 0.4, 0.2 + it.r * 0.06);
  }, [items]);
  const trunkGeo = useMemo(() => new THREE.CylinderGeometry(palm ? 0.22 : 0.25, palm ? 0.35 : 0.4, palm ? 9 : 3.2, 7), [palm]);
  const crownGeo = useMemo(() => {
    if (pine) return new THREE.ConeGeometry(2.6, 7, 9);
    if (palm) {
      // a crown of long fronds that arch outward and droop at the tips
      const fronds = [];
      for (let k = 0; k < 8; k++) {
        const g = new THREE.ConeGeometry(0.62, 4.6, 4, 3);
        g.scale(1, 1, 0.22); // a flat blade
        g.translate(0, 2.3, 0); // base at the trunk top
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i);
          p.setZ(i, p.getZ(i) - 0.085 * y * y); // droop grows toward the tip
        }
        g.rotateX(Math.PI / 2 - 0.42 - (k % 2) * 0.22); // lean outward, alternate heights
        g.rotateY((k / 8) * Math.PI * 2);
        g.computeVertexNormals();
        fronds.push(g);
      }
      return mergeGeometries(fronds);
    }
    const g = new THREE.IcosahedronGeometry(3, 1);
    const p = g.attributes.position;
    const r = rng(seed);
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.85 + r() * 0.3), p.getY(i) * (0.8 + r() * 0.3), p.getZ(i) * (0.85 + r() * 0.3));
    g.computeVertexNormals();
    return g;
  }, [pine, palm, seed]);
  const crown2Geo = useMemo(() => new THREE.ConeGeometry(1.9, 5, 9), []);
  return (
    <group>
      <instancedMesh ref={trunk} args={[trunkGeo, null, items.length]} castShadow={shadows} frustumCulled={false}>
        <meshStandardMaterial color={palm ? '#8a6e4b' : '#4e3b2a'} roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={crown} args={[crownGeo, null, items.length]} castShadow={shadows} frustumCulled={false}>
        <meshStandardMaterial roughness={0.85} flatShading side={palm ? THREE.DoubleSide : THREE.FrontSide} />
      </instancedMesh>
      {pine && (
        <instancedMesh ref={crown2} args={[crown2Geo, null, items.length]} castShadow={shadows} frustumCulled={false}>
          <meshStandardMaterial roughness={0.85} flatShading />
        </instancedMesh>
      )}
    </group>
  );
}

// --------------------------------------------------------------- buildings
const BUILDING_CLASSES = [
  { w: 22, d: 22, h: 30 },
  { w: 28, d: 24, h: 60 },
  { w: 34, d: 30, h: 100 },
  { w: 18, d: 18, h: 16 },
];

function boxWithUV(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  // scale UVs so windows keep real-world size (8 cols ≈ 28 m, 16 rows ≈ 56 m)
  const uv = g.attributes.uv;
  const n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i));
    const ny = Math.abs(n.getY(i));
    const sx = ny > 0.5 ? 0 : (nx > 0.5 ? d : w) / 28;
    const sy = ny > 0.5 ? 0 : h / 56;
    uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  }
  g.translate(0, h / 2, 0);
  return g;
}

function Buildings({ track, count, seed, night, neon, shadows }) {
  const items = useMemo(() => {
    const beside = scatterBeside(track, Math.floor(count * 0.55), { minOff: 22, maxOff: 90, seed, clearance: 24, stepJitter: false });
    const area = scatterArea(track, Math.floor(count * 0.45), { seed: seed + 5, clearance: 40, margin: 260 });
    return [...beside, ...area];
  }, [track, count, seed]);
  const groups = useMemo(() => {
    const gs = BUILDING_CLASSES.map(() => []);
    items.forEach((it) => gs[Math.floor(it.r * 997) % BUILDING_CLASSES.length].push(it));
    return gs;
  }, [items]);
  return (
    <group>
      {BUILDING_CLASSES.map((bc, i) => (
        <BuildingClass key={i} cls={bc} items={groups[i]} seed={seed + i} night={night} neon={neon} shadows={shadows} />
      ))}
    </group>
  );
}

function BuildingClass({ cls, items, seed, night, neon, shadows }) {
  const ref = useRef();
  const geo = useMemo(() => boxWithUV(cls.w, cls.h, cls.d), [cls]);
  const mat = useMemo(() => {
    const ft = facadeTextures(seed, seed % 3 === 0 ? 'stone' : 'glass');
    return new THREE.MeshStandardMaterial({
      map: ft.map,
      emissiveMap: ft.emissive,
      emissive: new THREE.Color(night ? '#ffffff' : '#000000'),
      emissiveIntensity: night ? 1.6 : 0,
      roughness: 0.35,
      metalness: 0.4,
      envMapIntensity: 1.2,
    });
  }, [seed, night]);
  useEffect(() => () => {
    geo.dispose();
    mat.dispose();
  }, [geo, mat]);
  useInstances(ref, items, (it, i, d, c) => {
    const hs = 0.6 + it.r * 0.9;
    d.position.set(it.x, 0, it.z);
    d.rotation.set(0, it.yaw ?? it.r * Math.PI, 0);
    d.scale.set(1, hs, 1);
    if (neon) c.setHSL(0.6 + it.r * 0.3, 0.3, 0.55);
    else c.setHSL(0.58, 0.05 + it.r * 0.1, 0.75 + it.r * 0.2);
  }, [items]);
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false} />;
}

// Neon signs on buildings (night city): emissive boards.
function NeonSigns({ track, count, seed }) {
  const items = useMemo(() => scatterBeside(track, count, { minOff: 12, maxOff: 20, seed, clearance: 12, stepJitter: false }), [track, count, seed]);
  const ref = useRef();
  useInstances(ref, items, (it, i, d, c) => {
    d.position.set(it.x, 6 + it.r * 14, it.z);
    d.rotation.set(0, it.yaw + Math.PI / 2, 0);
    d.scale.set(1 + it.r * 2, 1, 1);
    const hues = [0.83, 0.52, 0.95, 0.12, 0.6];
    c.setHSL(hues[Math.floor(it.r * hues.length)], 1, 0.55).multiplyScalar(3);
  }, [items]);
  return (
    <instancedMesh ref={ref} args={[null, null, items.length]} frustumCulled={false}>
      <boxGeometry args={[6, 1.6, 0.3]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  );
}

// ----------------------------------------------------------- streetlights
function StreetLights({ track, night, spacing = 46 }) {
  const items = useMemo(() => {
    const out = [];
    const n = track.samples.length;
    const step = Math.round(spacing / track.step);
    const off = barrierOffset(track) + 1.4;
    for (let k = 0; k < n; k += step) {
      const s = track.samples[k];
      const side = (k / step) % 2 === 0 ? 1 : -1;
      out.push({ x: s.x + s.rx * off * side, z: s.z + s.rz * off * side, yaw: s.yaw, side, rx: s.rx, rz: s.rz });
    }
    return out;
  }, [track, spacing]);
  const pole = useRef();
  const arm = useRef();
  const lamp = useRef();
  const glow = useRef();
  useInstances(pole, items, (it, i, d) => {
    d.position.set(it.x, 5, it.z);
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 1, 1);
  }, [items]);
  const armPos = (it, d, len, y) => {
    d.position.set(it.x - it.rx * it.side * len, y, it.z - it.rz * it.side * len);
    d.rotation.set(0, it.yaw + Math.PI / 2, 0);
    d.scale.set(1, 1, 1);
  };
  useInstances(arm, items, (it, i, d) => armPos(it, d, 1.6, 9.8), [items]);
  useInstances(lamp, items, (it, i, d) => armPos(it, d, 3.0, 9.65), [items]);
  useInstances(glow, night ? items : [], (it, i, d) => {
    d.position.set(it.x - it.rx * it.side * 3.0, 0.06, it.z - it.rz * it.side * 3.0);
    d.rotation.set(-Math.PI / 2, 0, 0);
    d.scale.set(1, 1, 1);
  }, [items]);
  const glowTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,226,190,0.32)');
    g.addColorStop(0.5, 'rgba(255,226,190,0.1)');
    g.addColorStop(1, 'rgba(255,226,190,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  return (
    <group>
      <instancedMesh ref={pole} args={[null, null, items.length]} frustumCulled={false} castShadow>
        <cylinderGeometry args={[0.12, 0.2, 10, 8]} />
        <meshStandardMaterial color="#3a3d42" metalness={0.8} roughness={0.4} />
      </instancedMesh>
      <instancedMesh ref={arm} args={[null, null, items.length]} frustumCulled={false}>
        <boxGeometry args={[3.4, 0.12, 0.12]} />
        <meshStandardMaterial color="#3a3d42" metalness={0.8} roughness={0.4} />
      </instancedMesh>
      <instancedMesh ref={lamp} args={[null, null, items.length]} frustumCulled={false}>
        <boxGeometry args={[1.0, 0.18, 0.45]} />
        <meshStandardMaterial color="#222" emissive="#ffd9a0" emissiveIntensity={night ? 6 : 0.4} toneMapped={!night} />
      </instancedMesh>
      {night && (
        <instancedMesh ref={glow} args={[null, null, items.length]} frustumCulled={false}>
          <planeGeometry args={[15, 15]} />
          <meshBasicMaterial map={glowTex} transparent depthWrite={false} blending={THREE.AdditiveBlending} polygonOffset polygonOffsetFactor={-8} />
        </instancedMesh>
      )}
    </group>
  );
}

// ---------------------------------------------------------------- mountains
function Mountains({ track, snow, count = 26, radius = 1500, color = '#6b7280', seed = 3, skipSouth = false }) {
  const b = useMemo(() => bounds(track), [track]);
  const geo = useMemo(() => {
    const r = rng(seed);
    const geos = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + r() * 0.2;
      const dist = radius * (0.8 + r() * 0.5);
      const h = 220 + r() * 420;
      const w = 380 + r() * 420;
      if (skipSouth && Math.sin(a) < 0.15) continue;
      const g = new THREE.ConeGeometry(w, h, 24, 10);
      const p = g.attributes.position;
      const colors = [];
      for (let k = 0; k < p.count; k++) {
        const y = p.getY(k);
        const x = p.getX(k);
        const z = p.getZ(k);
        const t = (y + h / 2) / h; // 0 base .. 1 peak
        const noise = Math.sin(x * 0.013 + i) * Math.cos(z * 0.011 + i * 2) * 0.12 + (r() - 0.5) * 0.06;
        const k2 = 1 + noise * (1 - t);
        p.setXYZ(k, x * k2, y + noise * h * 0.3 * (1 - Math.abs(t - 0.5) * 2), z * k2);
        const snowLine = 0.62 + noise;
        if (snow && t > snowLine) colors.push(0.93, 0.95, 0.98);
        else {
          const c = new THREE.Color(color).offsetHSL(0, 0, (r() - 0.5) * 0.06 + t * 0.05);
          colors.push(c.r, c.g, c.b);
        }
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      g.computeVertexNormals();
      g.translate(b.cx + Math.cos(a) * dist, h / 2 - 20, b.cz + Math.sin(a) * dist);
      geos.push(g);
    }
    return mergeGeometries(geos);
  }, [b, snow, count, radius, color, seed, skipSouth]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial vertexColors flatShading roughness={0.95} />
    </mesh>
  );
}

function mergeGeometries(geos) {
  let total = 0;
  for (const g of geos) total += g.index ? g.index.count : g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const colr = new Float32Array(total * 3);
  let o = 0;
  for (const g0 of geos) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.color) colr.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
    g.dispose();
    g0.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colr, 3));
  return out;
}

// --------------------------------------------------------------- skyline
function Skyline({ track, night, count = 140 }) {
  const b = useMemo(() => bounds(track), [track]);
  const ref = useRef();
  const items = useMemo(() => {
    const r = rng(77);
    return Array.from({ length: count }, (_, i) => {
      const a = (i / count) * Math.PI * 2 + r() * 0.05;
      const d = b.r + 700 + r() * 400;
      return { x: b.cx + Math.cos(a) * d, z: b.cz + Math.sin(a) * d, h: 60 + r() * 260, w: 30 + r() * 50, r: r() };
    });
  }, [b, count]);
  const mat = useMemo(() => {
    const ft = facadeTextures(9, 'glass');
    return new THREE.MeshStandardMaterial({
      map: ft.map, emissiveMap: ft.emissive, emissive: night ? '#fff' : '#000', emissiveIntensity: night ? 1.2 : 0, roughness: 0.5, metalness: 0.3,
    });
  }, [night]);
  const geo = useMemo(() => boxWithUV(1, 1, 1), []);
  useInstances(ref, items, (it, i, d, c) => {
    d.position.set(it.x, 0, it.z);
    d.rotation.set(0, it.r * 3, 0);
    d.scale.set(it.w, it.h, it.w);
    c.setHSL(0.6, 0.1, night ? 0.5 : 0.7 + it.r * 0.2);
  }, [items]);
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} frustumCulled={false} />;
}

// ------------------------------------------------------------------- ocean
const shoreline = (track) => bounds(track).minZ - 55;

function Ocean({ track, color = '#1f5d7a' }) {
  const b = useMemo(() => bounds(track), [track]);
  const mat = useRef();
  const tex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const r = rng(4);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)';
      ctx.beginPath();
      ctx.ellipse(r() * 256, r() * 256, 4 + r() * 14, 1 + r() * 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(120, 120);
    return t;
  }, []);
  useFrame((_, dt) => {
    tex.offset.x += dt * 0.004;
    tex.offset.y += dt * 0.002;
  });
  // ocean on the south side (negative z) beyond the track
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[b.cx, -0.3, shoreline(track) - 1195]}>
      <planeGeometry args={[6000, 2400]} />
      <meshStandardMaterial ref={mat} color={color} roughness={0.12} metalness={0.3} bumpMap={tex} bumpScale={0.8} envMapIntensity={1.4} />
    </mesh>
  );
}

// Strip of pale wet sand along the waterline.
function Beach({ track }) {
  const b = useMemo(() => bounds(track), [track]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[b.cx, -0.004, shoreline(track) + 16]}>
      <planeGeometry args={[6000, 34]} />
      <meshStandardMaterial color="#e9dcb8" roughness={0.75} />
    </mesh>
  );
}

// ------------------------------------------------------- beach & canyon
// Boulders beside the road and scattered over the land.
function Rocks({ track, count, color, seed, keep, shadows }) {
  const items = useMemo(
    () =>
      [
        ...scatterBeside(track, Math.floor(count * 0.55), { minOff: 2.5, maxOff: 45, seed, clearance: 3 }),
        ...scatterArea(track, Math.floor(count * 0.45), { seed: seed + 1, clearance: 10, margin: 220 }),
      ].filter((it) => !keep || keep(it)),
    [track, count, seed, keep],
  );
  const ref = useRef();
  const geo = useMemo(() => {
    const g = new THREE.DodecahedronGeometry(1, 0);
    const p = g.attributes.position;
    const r = rng(seed + 9);
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.8 + r() * 0.4), p.getY(i) * (0.7 + r() * 0.4), p.getZ(i) * (0.8 + r() * 0.4));
    g.computeVertexNormals();
    return g;
  }, [seed]);
  useEffect(() => () => geo.dispose(), [geo]);
  useInstances(ref, items, (it, i, d, c) => {
    const sz = 0.5 + it.r * it.r * 3.4;
    d.position.set(it.x, sz * 0.32, it.z);
    d.rotation.set(it.r * 3, it.r * 9, it.r * 5);
    d.scale.set(sz * (0.9 + it.r * 0.5), sz * 0.7, sz);
    c.set(color).offsetHSL(0, 0, (it.r - 0.5) * 0.14);
  }, [items, color]);
  return (
    <instancedMesh ref={ref} args={[geo, null, items.length]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false}>
      <meshStandardMaterial flatShading roughness={0.95} />
    </instancedMesh>
  );
}

// Saguaro-style cacti: trunk and two arms merged into one instanced shape.
function Cacti({ track, count, seed, shadows }) {
  const items = useMemo(
    () => [
      ...scatterBeside(track, Math.floor(count * 0.6), { minOff: 4, maxOff: 55, seed, clearance: 4 }),
      ...scatterArea(track, Math.floor(count * 0.4), { seed: seed + 1, clearance: 12 }),
    ],
    [track, count, seed],
  );
  const ref = useRef();
  const geo = useMemo(() => {
    const part = (r, h, x, y, z, rotZ = 0) => {
      const g = new THREE.CapsuleGeometry(r, h, 3, 8);
      if (rotZ) g.rotateZ(rotZ);
      g.translate(x, y, z);
      g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
      return g;
    };
    return mergeGeometries([
      part(0.3, 3.2, 0, 1.9, 0),
      part(0.2, 0.7, 0.65, 1.7, 0, Math.PI / 2),
      part(0.2, 1.1, 1.0, 2.35, 0),
      part(0.2, 0.6, -0.6, 2.2, 0, Math.PI / 2),
      part(0.2, 0.8, -0.9, 2.7, 0),
    ]);
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);
  useInstances(ref, items, (it, i, d, c) => {
    const sz = 0.7 + it.r * 0.9;
    d.position.set(it.x, 0, it.z);
    d.rotation.set(0, it.r * 12, 0);
    d.scale.set(sz, sz * (0.9 + it.r * 0.4), sz);
    c.setHSL(0.27 + it.r * 0.05, 0.42, 0.24 + it.r * 0.08);
  }, [items]);
  return (
    <instancedMesh ref={ref} args={[geo, null, items.length]} castShadow={shadows} frustumCulled={false}>
      <meshStandardMaterial roughness={0.85} />
    </instancedMesh>
  );
}

// Flat-topped rock towers with layered strata, kept clear of the road.
function Mesas({ track, count = 34, seed = 17 }) {
  const b = useMemo(() => bounds(track), [track]);
  const geo = useMemo(() => {
    const r = rng(seed);
    const geos = [];
    const bands = ['#b5613a', '#c97c4e', '#a2522f', '#d99a6c', '#8e4526'].map((h) => new THREE.Color(h));
    let guard = 0;
    while (geos.length < count && guard++ < count * 12) {
      const a = r() * Math.PI * 2;
      const dist = 140 + r() * r() * 1500;
      const x = b.cx + Math.cos(a) * dist;
      const z = b.cz + Math.sin(a) * dist;
      const rad = 45 + r() * 150 + dist * 0.06;
      if (nearest(track, x, z).dist < rad + 70) continue; // never on or over the track
      const h = 50 + r() * 150 + dist * 0.05;
      const g = new THREE.CylinderGeometry(rad * (0.62 + r() * 0.22), rad, h, 9 + Math.floor(r() * 5), 7);
      const p = g.attributes.position;
      const colors = [];
      for (let k = 0; k < p.count; k++) {
        const y = p.getY(k);
        const t = (y + h / 2) / h;
        const wob = 1 + (r() - 0.5) * 0.16 * (1 - t * 0.5);
        p.setXYZ(k, p.getX(k) * wob, y, p.getZ(k) * wob);
        // t can land a hair outside 0..1 from rounding: clamp before indexing
        const c = bands[Math.max(0, Math.min(6, Math.floor(t * 6.99))) % bands.length];
        const k2 = 0.92 + r() * 0.16;
        colors.push(c.r * k2, c.g * k2, c.b * k2);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      g.rotateY(r() * 3);
      g.computeVertexNormals();
      g.translate(x, h / 2 - 4, z);
      geos.push(g);
    }
    return mergeGeometries(geos);
  }, [b, track, count, seed]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial vertexColors flatShading roughness={0.95} />
    </mesh>
  );
}

// Beach life: striped parasols and little cabins beside the track.
function BeachProps({ track, count, seed, keep, shadows }) {
  const items = useMemo(
    () => scatterBeside(track, count, { minOff: 4, maxOff: 38, seed, clearance: 4 }).filter((it) => !keep || keep(it)),
    [track, count, seed, keep],
  );
  const parasols = useMemo(() => items.filter((_, i) => i % 4 !== 0), [items]);
  const huts = useMemo(() => items.filter((_, i) => i % 4 === 0), [items]);
  const top = useRef();
  const pole = useRef();
  const hut = useRef();
  const roof = useRef();
  const COLORS = ['#ff595e', '#ffca3a', '#1982c4', '#8ac926', '#ff924c', '#f15bb5', '#00bbf9'];
  useInstances(top, parasols, (it, i, d, c) => {
    d.position.set(it.x, 2.25, it.z);
    d.rotation.set((it.r - 0.5) * 0.25, it.r * 9, (it.r - 0.5) * 0.25);
    d.scale.setScalar(0.9 + it.r * 0.4);
    c.set(COLORS[i % COLORS.length]);
  }, [parasols]);
  useInstances(pole, parasols, (it, i, d) => {
    d.position.set(it.x, 1.15, it.z);
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 1, 1);
  }, [parasols]);
  useInstances(hut, huts, (it, i, d, c) => {
    d.position.set(it.x, 1.3, it.z);
    d.rotation.set(0, it.yaw + (it.side > 0 ? Math.PI / 2 : -Math.PI / 2), 0);
    d.scale.set(1, 1, 1);
    c.set(COLORS[(i * 3 + 2) % COLORS.length]).lerp(new THREE.Color('#ffffff'), 0.45);
  }, [huts]);
  useInstances(roof, huts, (it, i, d, c) => {
    d.position.set(it.x, 3.25, it.z);
    d.rotation.set(0, it.yaw + Math.PI / 4, 0);
    d.scale.set(1, 1, 1);
    c.set(COLORS[(i * 3) % COLORS.length]);
  }, [huts]);
  return (
    <group>
      <instancedMesh ref={top} args={[null, null, parasols.length]} castShadow={shadows} frustumCulled={false}>
        <coneGeometry args={[1.7, 0.7, 10]} />
        <meshStandardMaterial roughness={0.7} />
      </instancedMesh>
      <instancedMesh ref={pole} args={[null, null, parasols.length]} frustumCulled={false}>
        <cylinderGeometry args={[0.04, 0.04, 2.3, 6]} />
        <meshStandardMaterial color="#f4f1ea" roughness={0.5} />
      </instancedMesh>
      <instancedMesh ref={hut} args={[null, null, huts.length]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false}>
        <boxGeometry args={[3.2, 2.6, 2.6]} />
        <meshStandardMaterial roughness={0.85} />
      </instancedMesh>
      <instancedMesh ref={roof} args={[null, null, huts.length]} castShadow={shadows} frustumCulled={false}>
        <coneGeometry args={[2.7, 1.3, 4]} />
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
    </group>
  );
}

// ------------------------------------------------------------- grandstands
function Grandstands({ track }) {
  const tex = useMemo(() => crowdTexture(), []);
  const items = useMemo(() => {
    const out = [];
    const off = barrierOffset(track) + 9;
    for (const ds of [-60, -10, 40, 90]) {
      const k = (Math.round(ds / track.step) + track.samples.length) % track.samples.length;
      const s = track.samples[k];
      out.push({ x: s.x + s.rx * off, z: s.z + s.rz * off, yaw: s.yaw, side: 1 });
      out.push({ x: s.x - s.rx * off, z: s.z - s.rz * off, yaw: s.yaw, side: -1 });
    }
    return out;
  }, [track]);
  return (
    <group>
      {items.map((it, i) => (
        <group key={i} position={[it.x, 0, it.z]} rotation={[0, it.yaw + (it.side > 0 ? -Math.PI / 2 : Math.PI / 2), 0]}>
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <mesh key={row} position={[0, 0.6 + row * 1.1, row * 1.4]} castShadow receiveShadow>
              <boxGeometry args={[46, 1.2, 1.4]} />
              <meshStandardMaterial color="#9aa0a6" roughness={0.8} />
            </mesh>
          ))}
          <mesh position={[0, 4.4, 3.6]} rotation={[-Math.atan2(1.1, 1.4), 0, 0]}>
            <planeGeometry args={[45, 9.2]} />
            <meshStandardMaterial map={tex} roughness={0.9} />
          </mesh>
          <mesh position={[0, 9.5, 7.2]} castShadow>
            <boxGeometry args={[48, 0.4, 10]} />
            <meshStandardMaterial color="#e8e8e8" metalness={0.4} roughness={0.4} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ------------------------------------------------------------------ clouds
function Clouds({ track, amount, tint }) {
  const b = useMemo(() => bounds(track), [track]);
  const items = useMemo(() => {
    const r = rng(12);
    return Array.from({ length: Math.round(28 * amount) }, (_, i) => ({
      x: b.cx + (r() - 0.5) * 3600,
      z: b.cz + (r() - 0.5) * 3600,
      y: 320 + r() * 220,
      s: 260 + r() * 360,
      tex: i % 4,
    }));
  }, [b, amount]);
  const texs = useMemo(() => [0, 1, 2, 3].map((i) => cloudTexture(i + 1)), []);
  const group = useRef();
  useFrame((_, dt) => {
    if (group.current) group.current.position.x += dt * 2;
  });
  return (
    <group ref={group} userData={{ noMerge: true }}>
      {items.map((c, i) => (
        <sprite key={i} position={[c.x, c.y, c.z]} scale={[c.s, c.s * 0.5, 1]}>
          <spriteMaterial map={texs[c.tex]} transparent depthWrite={false} color={tint} fog={false} opacity={0.9} />
        </sprite>
      ))}
    </group>
  );
}

const coastKeepCache = new WeakMap();
function coastKeep(track) {
  if (!coastKeepCache.has(track)) {
    const minZ = bounds(track).minZ;
    coastKeepCache.set(track, (it) => it.z > minZ - 45);
  }
  return coastKeepCache.get(track);
}

// ------------------------------------------------------------------ main
export function Scenery({ track, theme, scenery, quality }) {
  const night = theme.time === 'night';
  const q = quality.scenery;
  const shadows = quality.shadows > 0;
  return (
    <group>
      <Ground track={track} theme={theme} southEdge={scenery === 'coast' || scenery === 'beach' ? shoreline(track) : undefined} />
      {theme.clouds > 0 && <Clouds track={track} amount={theme.clouds * Math.min(1, q + 0.3)} tint={theme.time === 'sunset' ? '#ffd0b0' : '#ffffff'} />}
      {scenery === 'city' && (
        <>
          <Buildings track={track} count={Math.round(140 * q)} seed={11} night={false} shadows={shadows} />
          <Trees track={track} kind="round" count={Math.round(160 * q)} seed={21} shadows={shadows} />
          <StreetLights track={track} night={false} />
          <Skyline track={track} night={false} count={Math.round(120 * q)} />
          <Mountains track={track} snow={false} count={18} radius={2300} color="#7d8a96" />
        </>
      )}
      {scenery === 'neon' && (
        <>
          <Buildings track={track} count={Math.round(180 * q)} seed={41} night neon shadows={false} />
          <NeonSigns track={track} count={Math.round(70 * q)} seed={42} />
          <StreetLights track={track} night spacing={38} />
          <Skyline track={track} night count={Math.round(160 * q)} />
        </>
      )}
      {scenery === 'mountain' && (
        <>
          <Trees track={track} kind="pine" count={Math.round(520 * q)} seed={31} shadows={shadows} />
          <Mountains track={track} snow count={30} radius={1500} color="#6b6f76" />
          <Mountains track={track} snow count={20} radius={2400} color="#7c8796" seed={9} />
        </>
      )}
      {scenery === 'circuit' && (
        <>
          <Grandstands track={track} />
          <Trees track={track} kind="round" count={Math.round(300 * q)} seed={51} shadows={shadows} />
          <StreetLights track={track} night={false} spacing={120} />
          <Mountains track={track} snow={false} count={16} radius={2200} color="#6f8a5e" />
        </>
      )}
      {scenery === 'coast' && (
        <>
          <Ocean track={track} />
          <Beach track={track} />
          <Trees track={track} kind="palm" count={Math.round(220 * q)} seed={61} shadows={shadows} keep={coastKeep(track)} />
          <StreetLights track={track} night={false} spacing={70} />
          <Mountains track={track} snow={false} count={30} radius={1700} color="#8a6f58" skipSouth />
        </>
      )}
      {scenery === 'beach' && (
        <>
          <Ocean track={track} color={theme.sea} />
          <Beach track={track} />
          <Trees track={track} kind="palm" count={Math.round(260 * q)} seed={71} shadows={shadows} keep={coastKeep(track)} />
          <BeachProps track={track} count={Math.round(80 * q)} seed={72} keep={coastKeep(track)} shadows={shadows} />
          <Rocks track={track} count={Math.round(70 * q)} color="#c9b896" seed={73} keep={coastKeep(track)} shadows={shadows} />
          <Mountains track={track} snow={false} count={22} radius={1900} color="#5f9a6c" skipSouth />
        </>
      )}
      {scenery === 'canyon' && (
        <>
          <Mesas track={track} count={34} />
          <Rocks track={track} count={Math.round(150 * q)} color="#a8623c" seed={81} shadows={shadows} />
          <Cacti track={track} count={Math.round(130 * q)} seed={83} shadows={shadows} />
          <Mountains track={track} snow={false} count={24} radius={2100} color="#b36a44" />
        </>
      )}
    </group>
  );
}

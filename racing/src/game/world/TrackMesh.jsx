// Road surface, curbs, barriers, start/finish line and gantry, generated from the
// shared track spline (so visuals match physics colliders exactly).
import { useMemo, useEffect } from 'react';
import * as THREE from 'three';
import { roadTextures, curbTexture, barrierTexture, checkerTexture, groundTexture } from './textures.js';
import { barrierOffset } from '../physics/PhysicsWorld.js';

function ribbon(track, offA, offB, y, vScale, filter) {
  // quad strip between lateral offsets offA..offB (metres, + = right)
  const n = track.samples.length;
  const pos = [];
  const uv = [];
  const idx = [];
  let v = 0;
  let runStart = -1;
  const pushVerts = (k, closing) => {
    const s = track.samples[k % n];
    pos.push(s.x + s.rx * offA, y, s.z + s.rz * offA, s.x + s.rx * offB, y, s.z + s.rz * offB);
    const vv = closing ? track.length / vScale : s.s / vScale;
    uv.push(0, vv, 1, vv);
  };
  if (!filter) {
    for (let k = 0; k <= n; k++) pushVerts(k, k === n);
    for (let k = 0; k < n; k++) {
      const a = k * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  } else {
    // only segments where filter(k) is true (e.g. curbs in corners)
    let vi = 0;
    for (let k = 0; k <= n; k++) {
      const on = k < n && filter(k);
      if (on && runStart < 0) runStart = k;
      if ((!on || k === n) && runStart >= 0) {
        const base = vi;
        for (let j = runStart; j <= k; j++) {
          pushVerts(j, false);
          vi += 2;
        }
        for (let j = 0; j < k - runStart; j++) {
          const a = base + j * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
        runStart = -1;
      }
    }
  }
  void v;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // force up normals (flat road)
  const nrm = g.attributes.normal;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  return g;
}

// Wall following the barrier line: inner face, top, outer face.
function wallGeometry(track, off, height, thick) {
  const n = track.samples.length;
  const pos = [];
  const uv = [];
  const idx = [];
  const profile = [
    [-thick / 2, 0],
    [-thick / 2, height],
    [thick / 2, height],
    [thick / 2, 0],
  ];
  const P = profile.length;
  for (let k = 0; k <= n; k++) {
    const s = track.samples[k % n];
    const vv = (k === n ? track.length : s.s) / 4;
    for (let p = 0; p < P; p++) {
      const lat = off + profile[p][0];
      pos.push(s.x + s.rx * lat, profile[p][1], s.z + s.rz * lat);
      uv.push(vv, p / (P - 1));
    }
  }
  for (let k = 0; k < n; k++) {
    for (let p = 0; p < P - 1; p++) {
      const a = k * P + p;
      const b = (k + 1) * P + p;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function TrackMesh({ track, theme, wet, quality }) {
  const geo = useMemo(() => {
    const w = track.width;
    const texLen = track.length / Math.round(track.length / 14);
    const curbFilter = (k) => {
      const c = Math.abs(track.samples[k].curv);
      return c > 0.0045;
    };
    const off = barrierOffset(track);
    return {
      road: ribbon(track, -w / 2, w / 2, 0.02, texLen),
      shoulderL: ribbon(track, -off, -w / 2, 0.012, 6),
      shoulderR: ribbon(track, w / 2, off, 0.012, 6),
      curbL: ribbon(track, -w / 2 - 1.3, -w / 2 + 0.15, 0.035, 4, curbFilter),
      curbR: ribbon(track, w / 2 - 0.15, w / 2 + 1.3, 0.035, 4, curbFilter),
      wallL: wallGeometry(track, -off, theme.barrier === 'steel' ? 0.85 : 1.15, theme.barrier === 'steel' ? 0.25 : 0.7),
      wallR: wallGeometry(track, off, theme.barrier === 'steel' ? 0.85 : 1.15, theme.barrier === 'steel' ? 0.25 : 0.7),
      neonL: theme.barrier === 'neon' ? wallGeometry(track, -off, 1.25, 0.72) : null,
      neonR: theme.barrier === 'neon' ? wallGeometry(track, off, 1.25, 0.72) : null,
    };
  }, [track, theme]);

  useEffect(() => () => Object.values(geo).forEach((g) => g?.dispose()), [geo]);

  const mats = useMemo(() => {
    const rt = roadTextures(theme.lanes, wet);
    const road = new THREE.MeshStandardMaterial({
      map: rt.map,
      roughnessMap: rt.roughness,
      bumpMap: rt.bump,
      bumpScale: 0.6,
      roughness: wet ? 0.35 : 0.92,
      metalness: wet ? 0.15 : 0.0,
      envMapIntensity: wet ? 1.4 : 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const curb = new THREE.MeshStandardMaterial({ map: curbTexture(), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4 });
    const gtex = groundTexture(theme.barrier === 'neon' ? 'urban' : theme.ground === 'sand' ? 'sand' : 'urban').clone();
    gtex.repeat.set(1, 1);
    gtex.needsUpdate = true;
    const shoulder = new THREE.MeshStandardMaterial({
      map: gtex,
      color: theme.time === 'night' ? '#555' : '#9a9890',
      roughness: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const bt = barrierTexture(theme.barrier).clone();
    bt.needsUpdate = true;
    const wall = new THREE.MeshStandardMaterial({
      map: bt,
      roughness: theme.barrier === 'steel' ? 0.3 : 0.8,
      metalness: theme.barrier === 'steel' ? 0.85 : 0,
      side: THREE.DoubleSide,
    });
    const neon = new THREE.MeshBasicMaterial({ color: new THREE.Color('#00e5ff').multiplyScalar(2.2), toneMapped: false });
    const neon2 = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2bd6').multiplyScalar(2.2), toneMapped: false });
    return { road, curb, shoulder, wall, neon, neon2 };
  }, [theme, wet]);

  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const shadows = quality.shadows > 0;

  return (
    <group>
      <mesh geometry={geo.road} material={mats.road} receiveShadow={shadows} />
      <mesh geometry={geo.shoulderL} material={mats.shoulder} receiveShadow={shadows} />
      <mesh geometry={geo.shoulderR} material={mats.shoulder} receiveShadow={shadows} />
      <mesh geometry={geo.curbL} material={mats.curb} receiveShadow={shadows} />
      <mesh geometry={geo.curbR} material={mats.curb} receiveShadow={shadows} />
      <mesh geometry={geo.wallL} material={mats.wall} castShadow={shadows} receiveShadow={shadows} />
      <mesh geometry={geo.wallR} material={mats.wall} castShadow={shadows} receiveShadow={shadows} />
      {geo.neonL && <NeonStrip track={track} side={-1} material={mats.neon} />}
      {geo.neonR && <NeonStrip track={track} side={1} material={mats.neon2} />}
      <StartLine track={track} theme={theme} />
    </group>
  );
}

function NeonStrip({ track, side, material }) {
  const geo = useMemo(() => {
    const off = barrierOffset(track) * side - side * 0.36;
    const n = track.samples.length;
    const pos = [];
    const idx = [];
    for (let k = 0; k <= n; k++) {
      const s = track.samples[k % n];
      pos.push(s.x + s.rx * off, 1.0, s.z + s.rz * off, s.x + s.rx * off, 1.12, s.z + s.rz * off);
    }
    for (let k = 0; k < n; k++) {
      const a = k * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  }, [track, side]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo}>
      <primitive object={material} attach="material" side={THREE.DoubleSide} />
    </mesh>
  );
}

function StartLine({ track, theme }) {
  const s = track.samples[0];
  const yaw = s.yaw;
  const w = track.width;
  const tex = useMemo(() => {
    const t = checkerTexture().clone();
    t.repeat.set(Math.round(w / 2), 1);
    t.needsUpdate = true;
    return t;
  }, [w]);
  const off = barrierOffset(track);
  const night = theme.time === 'night';
  return (
    <group position={[s.x, 0, s.z]} rotation={[0, yaw, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <planeGeometry args={[w, 2.2]} />
        <meshStandardMaterial map={tex} roughness={0.7} polygonOffset polygonOffsetFactor={-6} />
      </mesh>
      {/* gantry */}
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * (off + 0.6), 4.5, 0]} castShadow>
          <boxGeometry args={[0.8, 9, 0.8]} />
          <meshStandardMaterial color="#2b2d33" metalness={0.7} roughness={0.35} />
        </mesh>
      ))}
      <mesh position={[0, 8.6, 0]} castShadow>
        <boxGeometry args={[off * 2 + 2, 1.6, 0.9]} />
        <meshStandardMaterial color="#14161b" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0, 8.6, 0.46]}>
        <planeGeometry args={[off * 2, 1.1]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
      {/* start lights */}
      {[-3, -1.5, 0, 1.5, 3].map((x) => (
        <mesh key={x} position={[x, 7.5, 0.3]}>
          <sphereGeometry args={[0.28, 16, 12]} />
          <meshStandardMaterial color="#300" emissive="#ff1a1a" emissiveIntensity={night ? 4 : 2.5} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

// Procedural sports-car model. Body is an extruded side profile with real wheel
// arches; greenhouse, lights, wings, splitters and multi-part wheels are added
// per style. Driven every frame from a `render` state object (no React renders).
//
// Optional: drop a licensed GLB at /public/models/cars/<carId>.glb and it will be
// used for the body instead (wheels stay procedural and keep animating).
import { useMemo, useRef, useEffect, useState, Suspense } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { nameTagTexture } from '../world/textures.js';
import { MergeStatic } from '../world/MergeStatic.jsx';

const GROUND = -0.7; // ground height in body space at rest

// Side profiles: [z (−1 rear .. +1 front), y (m above ground)]
const PROFILES = {
  gt: {
    body: [[-1, 0.3], [-1.0, 0.72], [-0.93, 0.86], [-0.6, 0.9], [-0.2, 0.92], [0.25, 0.88], [0.62, 0.8], [0.9, 0.68], [1.0, 0.52], [1.0, 0.3]],
    cabin: [[-0.64, 0.88], [-0.36, 1.2], [0.0, 1.24], [0.18, 1.2], [0.44, 0.86]],
    cabinWidth: 0.8,
    wing: 'lip',
  },
  hyper: {
    body: [[-1, 0.3], [-1.0, 0.78], [-0.92, 0.84], [-0.55, 0.86], [-0.15, 0.86], [0.3, 0.8], [0.7, 0.66], [0.95, 0.52], [1.0, 0.4], [1.0, 0.28]],
    cabin: [[-0.5, 0.84], [-0.22, 1.1], [0.05, 1.12], [0.48, 0.8]],
    cabinWidth: 0.74,
    wing: 'big',
  },
  muscle: {
    body: [[-1, 0.32], [-1.0, 0.85], [-0.96, 0.92], [-0.62, 0.95], [0.3, 0.95], [0.85, 0.92], [0.98, 0.86], [1.0, 0.6], [1.0, 0.32]],
    cabin: [[-0.55, 0.94], [-0.3, 1.32], [0.1, 1.33], [0.32, 0.94]],
    cabinWidth: 0.82,
    wing: 'duck',
  },
  proto: {
    body: [[-1, 0.28], [-1.0, 0.74], [-0.8, 0.76], [-0.4, 0.8], [0.1, 0.78], [0.5, 0.68], [0.85, 0.5], [1.0, 0.36], [1.0, 0.24]],
    cabin: [[-0.36, 0.78], [-0.12, 1.05], [0.1, 1.07], [0.42, 0.72]],
    cabinWidth: 0.6,
    wing: 'big',
    fin: true,
  },
  ev: {
    body: [[-1, 0.32], [-1.0, 0.8], [-0.9, 0.88], [-0.5, 0.92], [0.3, 0.9], [0.75, 0.78], [0.97, 0.62], [1.0, 0.48], [1.0, 0.32]],
    cabin: [[-0.88, 0.88], [-0.45, 1.26], [0.05, 1.3], [0.22, 1.24], [0.6, 0.82]],
    cabinWidth: 0.82,
    wing: 'none',
  },
  // pickup: tall body, cab forward of an open load bed, high ground clearance
  truck: {
    body: [[-1, 0.5], [-1.0, 1.02], [-0.96, 1.08], [-0.2, 1.08], [-0.14, 1.14], [0.42, 1.16], [0.9, 1.08], [0.99, 0.98], [1.0, 0.7], [1.0, 0.5]],
    cabin: [[-0.2, 1.12], [-0.12, 1.68], [0.22, 1.7], [0.46, 1.14]],
    cabinWidth: 0.86,
    wing: 'none',
    bottom: 0.42,
    rugged: true,
    bed: true,
  },
  // dune buggy: narrow tub, no roof or doors, tubular roll cage, wheels out in the open
  buggy: {
    body: [[-1, 0.46], [-1.0, 0.84], [-0.9, 1.0], [-0.5, 1.02], [-0.4, 0.8], [0.3, 0.76], [0.62, 0.72], [0.95, 0.62], [1.0, 0.54], [1.0, 0.44]],
    cabin: null,
    bodyWidth: 0.6,
    wing: 'none',
    bottom: 0.38,
    rugged: true,
    arches: false,
    cage: true,
  },
};

function buildBodyShape(spec, prof) {
  const L = spec.dims.length / 2;
  const r = spec.wheelRadius;
  const hb = spec.wheelBase / 2;
  const wheelY = r; // wheel centre height above ground at rest
  const archR = r + 0.07;
  const shape = new THREE.Shape();
  const pts = prof.body.map(([z, y]) => [z * L, y]);
  // top profile from rear-bottom, over the body, to front-bottom
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i];
    const [px, py] = pts[i - 1];
    // gentle curves between points
    shape.quadraticCurveTo(px + (x - px) * 0.5, py + (y - py) * 0.5 + 0.01, x, y);
  }
  // bottom edge front -> rear with arches cut around wheels
  const bottom = prof.bottom ?? 0.16;
  shape.lineTo(L * 0.98, bottom);
  if (prof.arches !== false) {
    shape.lineTo(hb + archR, bottom);
    shape.absarc(hb, wheelY, archR, 0, Math.PI, false);
    shape.lineTo(-hb + archR, bottom);
    shape.absarc(-hb, wheelY, archR, 0, Math.PI, false);
  }
  shape.lineTo(-L * 0.98, bottom);
  shape.lineTo(pts[0][0], pts[0][1]);
  return shape;
}

// Sculpt an extruded slab into a car-like form: rounded plan-view corners and
// tumblehome (sides lean inward toward the roof).
function sculpt(g, { L, width, from, to, tumble, plan }) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const h = p.getY(i) - GROUND;
    const z = p.getZ(i);
    const zf = Math.min(1, Math.abs(z) / L);
    const kPlan = 1 - plan * Math.pow(zf, 3.2);
    const th = Math.min(1, Math.max(0, (h - from) / (to - from)));
    const kTumble = 1 - tumble * th * th;
    p.setX(i, x * kPlan * kTumble);
  }
  g.computeVertexNormals();
  return g;
}

function extrudeAcross(shape, width, bevel) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.8,
    bevelSegments: 5,
    curveSegments: 18,
  });
  // shape x -> car z, extrusion -> car x
  g.rotateY(-Math.PI / 2);
  g.translate((width - bevel * 2) / 2, GROUND, 0);
  g.computeVertexNormals();
  return g;
}

function buildCabinShape(spec, prof) {
  const L = spec.dims.length / 2;
  const s = new THREE.Shape();
  const pts = prof.cabin.map(([z, y]) => [z * L, y]);
  s.moveTo(pts[0][0], pts[0][1] - 0.04);
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    if (i === 0) s.lineTo(x, y);
    else {
      const [px, py] = pts[i - 1];
      s.quadraticCurveTo(px + (x - px) * 0.5, Math.max(py, y) + 0.02, x, y);
    }
  }
  s.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1] - 0.04);
  s.lineTo(pts[0][0], pts[0][1] - 0.04);
  return s;
}

// ------------------------------------------------------------------ wheel
function useWheelParts(spec) {
  return useMemo(() => {
    const r = spec.wheelRadius;
    const w = spec.tyreWidth || 0.28;
    // tyre via lathe profile (rounded sidewall)
    const prof = [];
    const rimR = r * 0.68;
    prof.push(new THREE.Vector2(rimR, -w / 2));
    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * Math.PI;
      prof.push(new THREE.Vector2(r - 0.05 + Math.cos(a) * 0.05, Math.sin(a) * (w / 2)));
    }
    prof.push(new THREE.Vector2(rimR, w / 2));
    const tyre = new THREE.LatheGeometry(prof, 36);
    tyre.rotateZ(Math.PI / 2);
    const rim = new THREE.CylinderGeometry(rimR, rimR, w * 0.9, 32, 1, true);
    rim.rotateZ(Math.PI / 2);
    const face = new THREE.CircleGeometry(rimR * 0.98, 32);
    face.rotateY(Math.PI / 2);
    const spoke = new THREE.BoxGeometry(0.03, rimR * 1.85, 0.07);
    const hub = new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12);
    hub.rotateZ(Math.PI / 2);
    const disc = new THREE.CylinderGeometry(rimR * 0.85, rimR * 0.85, 0.03, 28);
    disc.rotateZ(Math.PI / 2);
    const caliper = new THREE.BoxGeometry(0.08, 0.16, 0.24);
    return { tyre, rim, face, spoke, hub, disc, caliper, rimR, w };
  }, [spec]);
}

// Rim + spokes + hub merged into one geometry per (side, spoke count): one draw call
// instead of seven. Cached on the shared parts object.
function rimSet(parts, side, spokes) {
  const key = `rim${side}_${spokes}`;
  if (parts[key]) return parts[key];
  const out = side * (parts.w / 2 - 0.02);
  const m = new THREE.Matrix4();
  const pieces = [parts.rim.clone()];
  for (let i = 0; i < spokes; i++) {
    m.makeRotationX((i / spokes) * Math.PI).setPosition(out * 0.9, 0, 0);
    pieces.push(parts.spoke.clone().applyMatrix4(m));
  }
  pieces.push(parts.hub.clone().applyMatrix4(m.makeTranslation(out, 0, 0)));
  parts[key] = mergeGeometries(pieces);
  pieces.forEach((g) => g.dispose());
  return parts[key];
}

function Wheel({ parts, mats, side, spokes = 5 }) {
  // side: +1 left (+X), -1 right
  const out = side * (parts.w / 2 - 0.02);
  const rims = rimSet(parts, side, spokes);
  return (
    <group>
      <group name="spin">
        <mesh geometry={parts.tyre} material={mats.tyre} castShadow />
        <mesh geometry={rims} material={mats.rim} />
        <mesh geometry={parts.face} material={mats.rimDark} position={[out * 0.6, 0, 0]} rotation={[0, side > 0 ? 0 : Math.PI, 0]} />
        <mesh geometry={parts.disc} material={mats.disc} position={[-side * 0.03, 0, 0]} />
      </group>
      {/* caliper does not spin */}
      <mesh geometry={parts.caliper} material={mats.caliper} position={[side * 0.02, parts.rimR * 0.55, -0.12]} />
    </group>
  );
}

// ------------------------------------------------------------ materials
function useCarMaterials(color) {
  return useMemo(() => {
    const paint = new THREE.MeshPhysicalMaterial({
      color,
      metalness: 0.55,
      roughness: 0.32,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.3,
    });
    return {
      paint,
      glass: new THREE.MeshPhysicalMaterial({ color: '#06090d', metalness: 0.6, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0, envMapIntensity: 2.2 }),
      black: new THREE.MeshStandardMaterial({ color: '#0d0e10', roughness: 0.55, metalness: 0.2 }),
      carbon: new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.35, metalness: 0.5 }),
      chrome: new THREE.MeshStandardMaterial({ color: '#e6e9ec', roughness: 0.08, metalness: 1 }),
      tyre: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.92, metalness: 0 }),
      rim: new THREE.MeshStandardMaterial({ color: '#c9ccd1', roughness: 0.22, metalness: 1, envMapIntensity: 1.4 }),
      rimDark: new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.5, metalness: 0.8 }),
      disc: new THREE.MeshStandardMaterial({ color: '#5c5f63', roughness: 0.45, metalness: 0.9 }),
      caliper: new THREE.MeshStandardMaterial({ color: '#d11a2a', roughness: 0.35, metalness: 0.3 }),
      head: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#f4f8ff', emissiveIntensity: 2.5, toneMapped: false }),
      tail: new THREE.MeshStandardMaterial({ color: '#400', emissive: '#ff1010', emissiveIntensity: 1.2, toneMapped: false }),
      reverse: new THREE.MeshStandardMaterial({ color: '#222', emissive: '#ffffff', emissiveIntensity: 0, toneMapped: false }),
      flame: new THREE.MeshBasicMaterial({ color: '#66b3ff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      flameCore: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    };
  }, [color]);
}

// --------------------------------------------------------------- body
// A tube between two points (roll cages, bull bars, suspension arms).
function Tube({ a, b, r = 0.035, material, shadow = false }) {
  const t = useMemo(() => {
    const va = new THREE.Vector3(...a);
    const d = new THREE.Vector3(...b).sub(va);
    const len = d.length();
    return { pos: va.add(d.clone().multiplyScalar(0.5)), quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), len };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.join(), b.join()]);
  return (
    <mesh position={t.pos} quaternion={t.quat} material={material} castShadow={shadow}>
      <cylinderGeometry args={[r, r, t.len, 8]} />
    </mesh>
  );
}

function ProceduralBody({ spec, mats }) {
  const prof = PROFILES[spec.style] || PROFILES.gt;
  const { length } = spec.dims;
  const bw = prof.bodyWidth || 1; // buggies: a narrow tub between exposed wheels
  const width = spec.dims.width * bw;
  const L = length / 2;
  const lift = (prof.bottom ?? 0.16) - 0.16; // extra ground clearance of the body
  const geos = useMemo(() => {
    const L = spec.dims.length / 2;
    const body = sculpt(extrudeAcross(buildBodyShape(spec, prof), width, 0.12), { L, width, from: 0.45 + lift, to: 1.0 + lift, tumble: prof.cage ? 0.05 : 0.12, plan: 0.16 });
    let cabin = null;
    if (prof.cabin) {
      const top = Math.max(...prof.cabin.map((p) => p[1]));
      cabin = sculpt(extrudeAcross(buildCabinShape(spec, prof), width * prof.cabinWidth, 0.16), { L, width, from: prof.cabin[0][1], to: top, tumble: 0.3, plan: 0.05 });
    }
    return { body, cabin };
  }, [spec, prof, width, lift]);
  useEffect(() => () => {
    geos.body.dispose();
    geos.cabin?.dispose();
  }, [geos]);
  const B = 0.1; // bevel growth of the body outline
  const front = prof.body[prof.body.length - 2];
  const rear = prof.body[1];
  const yFront = GROUND + front[1] + 0.05;
  const yRear = GROUND + rear[1] - 0.08;
  const cab = prof.cabin;
  const roofTop = cab ? Math.max(...cab.map((p) => p[1])) : 0;
  const roofZ = cab ? cab.reduce((a, p) => (p[1] > a[1] ? p : a), cab[0])[0] * L : 0;
  const Y = (h) => GROUND + h; // height above the road -> body space
  return (
    <group>
      <mesh geometry={geos.body} material={mats.paint} castShadow receiveShadow />
      {cab && <mesh geometry={geos.cabin} material={mats.glass} castShadow />}
      {/* roof panel in body colour */}
      {cab && (
        <mesh position={[0, GROUND + roofTop + 0.012, roofZ - 0.05]} material={mats.paint} castShadow>
          <boxGeometry args={[width * prof.cabinWidth * 0.86, 0.04, L * 0.32]} />
        </mesh>
      )}
      {/* underbody / floor */}
      <mesh position={[0, GROUND + 0.2 + lift, 0]} material={mats.black}>
        <boxGeometry args={[width * 0.9, 0.1, length * 0.92]} />
      </mesh>
      {prof.rugged ? (
        <>
          {/* chunky bumpers instead of a splitter and diffuser */}
          <mesh position={[0, GROUND + 0.3 + lift, L + 0.06]} material={mats.black} castShadow>
            <boxGeometry args={[width * 0.98, 0.2, 0.18]} />
          </mesh>
          <mesh position={[0, GROUND + 0.3 + lift, -L - 0.04]} material={mats.black}>
            <boxGeometry args={[width * 0.98, 0.18, 0.16]} />
          </mesh>
        </>
      ) : (
        <>
          {/* front splitter & rear diffuser */}
          <mesh position={[0, GROUND + 0.17, L - 0.08]} material={mats.carbon} castShadow>
            <boxGeometry args={[width * 0.94, 0.04, 0.32]} />
          </mesh>
          <mesh position={[0, GROUND + 0.24, -L + 0.12]} material={mats.carbon}>
            <boxGeometry args={[width * 0.8, 0.16, 0.3]} />
          </mesh>
        </>
      )}
      {/* grille / intake */}
      {spec.style !== 'ev' && !prof.cage && (
        <mesh position={[0, GROUND + 0.34 + lift * 1.6, L + B + 0.002]} material={mats.black}>
          <boxGeometry args={[width * 0.55, prof.rugged ? 0.3 : 0.16, 0.06]} />
        </mesh>
      )}
      {/* headlights */}
      {spec.style === 'ev' ? (
        <mesh position={[0, yFront - 0.02, L + B - 0.02]} material={mats.head}>
          <boxGeometry args={[width * 0.86, 0.035, 0.06]} />
        </mesh>
      ) : (
        [-1, 1].map((s) => (
          <mesh key={s} position={[s * width * 0.33, yFront - 0.04, L + B - 0.04]} rotation={[0.25, 0, 0]} material={mats.head}>
            <boxGeometry args={[width * 0.24, prof.rugged ? 0.12 : 0.06, 0.12]} />
          </mesh>
        ))
      )}
      {/* tail lights */}
      {spec.style === 'ev' || spec.style === 'gt' ? (
        <mesh position={[0, yRear, -L - B]} material={mats.tail} name="tail">
          <boxGeometry args={[width * 0.84, 0.06, 0.04]} />
        </mesh>
      ) : (
        [-1, 1].map((s) => (
          <mesh key={s} position={[s * width * 0.32, yRear, -L - B]} material={mats.tail}>
            <boxGeometry args={[width * 0.26, 0.08, 0.04]} />
          </mesh>
        ))
      )}
      <mesh position={[0, yRear - 0.12, -L - B - 0.005]} material={mats.reverse}>
        <boxGeometry args={[0.24, 0.04, 0.03]} />
      </mesh>
      {/* mirrors */}
      {cab &&
        [-1, 1].map((s) => (
          <group key={s} position={[s * (width * 0.46), GROUND + cab[cab.length - 1][1] + 0.1, (cab[cab.length - 1][0] * L) - 0.15]}>
            <mesh material={mats.paint} castShadow>
              <boxGeometry args={[0.14, 0.1, 0.18]} />
            </mesh>
            <mesh position={[0, 0, -0.092]} material={mats.chrome}>
              <boxGeometry args={[0.12, 0.08, 0.005]} />
            </mesh>
          </group>
        ))}
      {/* side skirts */}
      {!prof.rugged &&
        [-1, 1].map((s) => (
          <mesh key={s} position={[s * (width / 2 - 0.03), GROUND + 0.22, 0]} material={mats.carbon}>
            <boxGeometry args={[0.06, 0.08, spec.wheelBase - spec.wheelRadius * 2.2]} />
          </mesh>
        ))}
      {/* exhausts */}
      {!spec.electric &&
        !prof.cage &&
        [-1, 1].map((s) => (
          <mesh key={s} position={[s * width * 0.22, GROUND + 0.27 + lift, -L - B - 0.02]} rotation={[Math.PI / 2, 0, 0]} material={mats.chrome}>
            <cylinderGeometry args={[0.055, 0.06, 0.18, 14, 1, true]} />
          </mesh>
        ))}
      {prof.bed && <TruckParts spec={spec} prof={prof} mats={mats} width={width} L={L} Y={Y} />}
      {prof.cage && <BuggyParts spec={spec} mats={mats} width={width} L={L} Y={Y} />}
      <Wing prof={prof} spec={spec} mats={mats} />
      {prof.fin && (
        <mesh position={[0, GROUND + 1.0, -L * 0.55]} material={mats.paint} castShadow>
          <boxGeometry args={[0.04, 0.32, L * 0.8]} />
        </mesh>
      )}
    </group>
  );
}

// Pickup extras: open load bed, roll bar with spotlights, bull bar.
function TruckParts({ mats, width, L, Y }) {
  const x = width * 0.4;
  return (
    <group>
      {/* load bed: a dark well sunk into the rear deck */}
      <mesh position={[0, Y(1.085), -L * 0.6]} material={mats.black}>
        <boxGeometry args={[width * 0.8, 0.03, L * 0.66]} />
      </mesh>
      {/* roll bar behind the cab */}
      <Tube a={[x, Y(1.08), -L * 0.28]} b={[x, Y(1.74), -L * 0.24]} r={0.045} material={mats.carbon} shadow />
      <Tube a={[-x, Y(1.08), -L * 0.28]} b={[-x, Y(1.74), -L * 0.24]} r={0.045} material={mats.carbon} shadow />
      <Tube a={[x, Y(1.74), -L * 0.24]} b={[-x, Y(1.74), -L * 0.24]} r={0.045} material={mats.carbon} shadow />
      {[-0.6, -0.2, 0.2, 0.6].map((k) => (
        <mesh key={k} position={[k * x, Y(1.83), -L * 0.24 + 0.03]} material={mats.head}>
          <boxGeometry args={[0.16, 0.11, 0.07]} />
        </mesh>
      ))}
      {/* bull bar */}
      <Tube a={[x, Y(0.62), L + 0.2]} b={[-x, Y(0.62), L + 0.2]} r={0.04} material={mats.chrome} />
      <Tube a={[x, Y(0.95), L + 0.2]} b={[-x, Y(0.95), L + 0.2]} r={0.04} material={mats.chrome} />
      {[-1, 1].map((s) => (
        <Tube key={s} a={[s * x * 0.55, Y(0.5), L + 0.2]} b={[s * x * 0.55, Y(1.02), L + 0.2]} r={0.04} material={mats.chrome} />
      ))}
    </group>
  );
}

// Buggy extras: roll cage, seats, rear engine, nerf bars, suspension arms.
function BuggyParts({ spec, mats, width, L, Y }) {
  const cx = width / 2 - 0.05; // cage half-width
  const hb = spec.wheelBase / 2;
  const ht = spec.track / 2;
  const A = [0.3 * L, 0.78]; // [z, height]: base of the windscreen hoop
  const Bp = [0.08 * L, 1.44]; // roof front
  const C = [-0.44 * L, 1.44]; // roof rear
  const D = [-0.62 * L, 1.0]; // rear deck
  const E = [-0.96 * L, 0.92]; // tail
  const pt = (s, p) => [s * cx, Y(p[1]), p[0]];
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s}>
          <Tube a={pt(s, A)} b={pt(s, Bp)} r={0.04} material={mats.carbon} shadow />
          <Tube a={pt(s, Bp)} b={pt(s, C)} r={0.04} material={mats.carbon} shadow />
          <Tube a={pt(s, C)} b={pt(s, D)} r={0.04} material={mats.carbon} shadow />
          <Tube a={pt(s, C)} b={pt(s, E)} r={0.035} material={mats.carbon} />
          {/* nerf bar between the wheels */}
          <Tube a={[s * (ht - 0.16), Y(0.46), hb - 0.55]} b={[s * (ht - 0.16), Y(0.46), -hb + 0.55]} r={0.04} material={mats.chrome} />
          <Tube a={[s * (ht - 0.16), Y(0.46), hb - 0.55]} b={[s * cx, Y(0.5), hb - 0.75]} r={0.035} material={mats.chrome} />
          <Tube a={[s * (ht - 0.16), Y(0.46), -hb + 0.55]} b={[s * cx, Y(0.5), -hb + 0.75]} r={0.035} material={mats.chrome} />
          {/* suspension arms out to the wheels */}
          {[hb, -hb].map((z) => (
            <group key={z}>
              <Tube a={[s * cx * 0.9, Y(0.52), z + 0.18]} b={[s * (ht - 0.12), Y(0.4), z]} r={0.028} material={mats.black} />
              <Tube a={[s * cx * 0.9, Y(0.52), z - 0.18]} b={[s * (ht - 0.12), Y(0.4), z]} r={0.028} material={mats.black} />
              <Tube a={[s * cx * 0.85, Y(0.86), z]} b={[s * (ht - 0.14), Y(0.5), z]} r={0.04} material={mats.caliper} />
            </group>
          ))}
          {/* seat */}
          <mesh position={[s * 0.27, Y(0.98), -0.3 * L]} rotation={[-0.2, 0, 0]} material={mats.black}>
            <boxGeometry args={[0.38, 0.62, 0.1]} />
          </mesh>
          {/* round headlight on the nose */}
          <mesh position={[s * 0.3, Y(0.72), L * 0.93]} rotation={[Math.PI / 2, 0, 0]} material={mats.head}>
            <cylinderGeometry args={[0.1, 0.1, 0.08, 14]} />
          </mesh>
          {/* exhaust stack */}
          <mesh position={[s * 0.22, Y(1.24), -0.82 * L]} material={mats.chrome}>
            <cylinderGeometry args={[0.045, 0.05, 0.42, 10]} />
          </mesh>
        </group>
      ))}
      {/* cross bars */}
      <Tube a={pt(1, A)} b={pt(-1, A)} r={0.035} material={mats.carbon} />
      <Tube a={pt(1, Bp)} b={pt(-1, Bp)} r={0.04} material={mats.carbon} />
      <Tube a={pt(1, C)} b={pt(-1, C)} r={0.04} material={mats.carbon} />
      {/* roof panel and a row of spotlights */}
      <mesh position={[0, Y(1.47), (Bp[0] + C[0]) / 2]} material={mats.paint} castShadow>
        <boxGeometry args={[cx * 2 + 0.06, 0.035, Bp[0] - C[0]]} />
      </mesh>
      {[-0.66, -0.22, 0.22, 0.66].map((k) => (
        <mesh key={k} position={[k * cx, Y(1.56), Bp[0] + 0.02]} material={mats.head}>
          <boxGeometry args={[0.15, 0.11, 0.07]} />
        </mesh>
      ))}
      {/* rear engine */}
      <mesh position={[0, Y(1.1), -0.78 * L]} material={mats.carbon} castShadow>
        <boxGeometry args={[cx * 1.5, 0.22, 0.52]} />
      </mesh>
      {/* front bumper bar */}
      <Tube a={[cx, Y(0.56), L + 0.16]} b={[-cx, Y(0.56), L + 0.16]} r={0.04} material={mats.chrome} />
    </group>
  );
}

function Wing({ prof, spec, mats }) {
  const { width, length } = spec.dims;
  const L = length / 2;
  const rearTop = prof.body[2][1];
  if (prof.wing === 'none') return null;
  if (prof.wing === 'lip' || prof.wing === 'duck') {
    return (
      <mesh position={[0, GROUND + rearTop + 0.03, -L + 0.18]} rotation={[prof.wing === 'duck' ? -0.35 : -0.15, 0, 0]} material={mats.paint} castShadow>
        <boxGeometry args={[width * 0.72, 0.04, 0.24]} />
      </mesh>
    );
  }
  return (
    <group position={[0, GROUND + rearTop, -L + 0.3]}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * width * 0.3, 0.17, 0]} material={mats.carbon}>
          <boxGeometry args={[0.04, 0.34, 0.16]} />
        </mesh>
      ))}
      <mesh position={[0, 0.36, -0.02]} rotation={[-0.12, 0, 0]} material={mats.carbon} castShadow>
        <boxGeometry args={[width * 0.9, 0.035, 0.36]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * width * 0.45, 0.36, -0.02]} material={mats.carbon}>
          <boxGeometry args={[0.02, 0.18, 0.4]} />
        </mesh>
      ))}
    </group>
  );
}

// Optional licensed GLB body (scaled to the car's dimensions).
function GLBBody({ url, spec }) {
  const gltf = useGLTF(url);
  const scene = useMemo(() => {
    const s = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(s);
    const size = box.getSize(new THREE.Vector3());
    const k = spec.dims.length / Math.max(size.z, size.x);
    s.scale.setScalar(k);
    const box2 = new THREE.Box3().setFromObject(s);
    const c = box2.getCenter(new THREE.Vector3());
    s.position.set(-c.x, GROUND - box2.min.y, -c.z);
    s.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        if (/wheel|tire|tyre|rim/i.test(o.name)) o.visible = false; // procedural wheels used instead
      }
    });
    return s;
  }, [gltf, spec]);
  return <primitive object={scene} />;
}

// Shield bubble (item): rim-lit shell, one material shared by every car.
const shieldMat = new THREE.ShaderMaterial({
  uniforms: { uTime: { value: 0 } },
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal);
      vV = normalize(-mv.xyz);
      vP = position;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() {
      float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
      float band = 0.5 + 0.5 * sin(vP.y * 9.0 - uTime * 5.0);
      vec3 col = vec3(0.13, 0.83, 0.93) * (0.25 + rim * 1.7 + band * 0.12);
      gl_FragColor = vec4(col, 0.1 + rim * 0.8);
    }`,
});
const shieldGeo = new THREE.SphereGeometry(1, 28, 18);

const glbAvailability = new Map();
function useGlbUrl(id) {
  const url = `/models/cars/${id}.glb`;
  const [ok, setOk] = useState(glbAvailability.get(url) ?? false);
  useEffect(() => {
    if (glbAvailability.has(url)) return;
    fetch(url, { method: 'HEAD' })
      .then((r) => {
        const yes = r.ok && !(r.headers.get('content-type') || '').includes('text/html');
        glbAvailability.set(url, yes);
        setOk(yes);
      })
      .catch(() => glbAvailability.set(url, false));
  }, [url]);
  return ok ? url : null;
}

// ------------------------------------------------------------ CarModel
export function CarModel({ spec, color, render, name, showName, headlights = false, shadows = true }) {
  const mats = useCarMaterials(color || spec.color);
  const parts = useWheelParts(spec);
  const root = useRef();
  const body = useRef();
  const wheels = useRef([]);
  const flames = useRef();
  const lights = useRef();
  const shield = useRef();
  const tagRef = useRef();
  const glb = useGlbUrl(spec.id);
  const hb = spec.wheelBase / 2;
  const ht = spec.track / 2;
  const wheelPos = useMemo(() => [[ht, hb], [-ht, hb], [ht, -hb], [-ht, -hb]], [ht, hb]);
  const baseColor = useMemo(() => new THREE.Color(color || spec.color), [color, spec]);
  const tag = useMemo(() => (showName && name ? nameTagTexture(name, color || spec.color) : null), [showName, name, color, spec]);
  useEffect(() => () => tag?.dispose(), [tag]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  useFrame((state) => {
    const r = render;
    if (!r || !root.current) return;
    root.current.visible = r.visible !== false;
    root.current.position.copy(r.pos);
    root.current.quaternion.copy(r.quat);
    // wheels: suspension travel, steering, spin
    for (let i = 0; i < 4; i++) {
      const w = wheels.current[i];
      if (!w) continue;
      const susp = r.suspension[i] ?? 0.2;
      w.position.set(wheelPos[i][0], -0.08 - susp, wheelPos[i][1]);
      w.rotation.y = i < 2 ? r.steer : 0;
      const spin = w.userData.spin || (w.userData.spin = w.getObjectByName('spin'));
      if (spin) spin.rotation.x = r.wheelSpin[i];
    }
    // brake / reverse lights
    mats.tail.emissiveIntensity = r.brake ? 10 : headlights ? 3.5 : 2.5;
    mats.reverse.emissiveIntensity = r.reverse ? 4 : 0;
    mats.head.emissiveIntensity = headlights ? 6 : 2.2;
    // damage: duller, darker paint
    const d = r.damage || 0;
    mats.paint.roughness = 0.32 + d * 0.5;
    mats.paint.clearcoat = 1 - d * 0.8;
    mats.paint.color.copy(baseColor).multiplyScalar(1 - d * 0.35);
    // nitro flames
    if (flames.current) {
      flames.current.visible = !!r.nitro;
      if (r.nitro) {
        const f = 0.8 + Math.sin(state.clock.elapsedTime * 60) * 0.2;
        flames.current.scale.set(1, f, 1);
      }
    }
    if (lights.current) lights.current.visible = headlights;
    if (tagRef.current) tagRef.current.visible = !r.hideTag; // menu photos are taken without name tags
    if (shield.current) {
      shield.current.visible = !!r.shield;
      if (r.shield) {
        shieldMat.uniforms.uTime.value = state.clock.elapsedTime;
        const k = 1 + Math.sin(state.clock.elapsedTime * 6) * 0.025;
        shield.current.scale.set(spec.dims.width * 0.82 * k, 1.15 * k, spec.dims.length * 0.62 * k);
      }
    }
  });

  const L = spec.dims.length / 2;
  return (
    <group ref={root}>
      <group ref={body}>
        {glb ? (
          <Suspense fallback={<ProceduralBody spec={spec} mats={mats} />}>
            <GLBBody url={glb} spec={spec} />
          </Suspense>
        ) : (
          <MergeStatic deps={[spec, mats]}>
            <ProceduralBody spec={spec} mats={mats} />
          </MergeStatic>
        )}
      </group>
      {wheelPos.map((p, i) => (
        <group key={i} ref={(el) => (wheels.current[i] = el)} position={[p[0], -0.3, p[1]]}>
          <group>
            <Wheel parts={parts} mats={mats} side={i % 2 === 0 ? 1 : -1} spokes={spec.style === 'muscle' ? 6 : 5} />
          </group>
        </group>
      ))}
      <mesh ref={shield} geometry={shieldGeo} material={shieldMat} position={[0, -0.05, 0]} visible={false} renderOrder={4} />
      {!spec.electric && (
        <group ref={flames} visible={false}>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * spec.dims.width * 0.22 * (PROFILES[spec.style]?.bodyWidth || 1), GROUND + 0.27 + ((PROFILES[spec.style]?.bottom ?? 0.16) - 0.16), -L - 0.38]} rotation={[-Math.PI / 2, 0, 0]}>
              <mesh material={mats.flame}>
                <coneGeometry args={[0.09, 0.6, 12, 1, true]} />
              </mesh>
              <mesh material={mats.flameCore} position={[0, 0.1, 0]}>
                <coneGeometry args={[0.04, 0.3, 10, 1, true]} />
              </mesh>
            </group>
          ))}
        </group>
      )}
      {headlights && (
        <group ref={lights}>
          {[-1, 1].map((s) => (
            <spotLight
              key={s}
              ref={(el) => {
                if (el && lights.current && el.target.parent !== lights.current) {
                  lights.current.add(el.target);
                  el.target.position.set(s * 0.5, -2.2, L + 22);
                }
              }}
              position={[s * spec.dims.width * 0.33, -0.05, L - 0.1]}
              angle={0.5}
              penumbra={0.6}
              intensity={60}
              distance={90}
              decay={1.2}
              color="#eef3ff"
              castShadow={false}
            />
          ))}
        </group>
      )}
      {tag && (
        <sprite ref={tagRef} position={[0, spec.dims.height > 1.4 ? 1.9 : 1.55, 0]} scale={[2.6, 0.65, 1]}>
          <spriteMaterial map={tag} depthTest={false} transparent sizeAttenuation />
        </sprite>
      )}
    </group>
  );
}

// The 3D scene: renderer setup, sky/lighting per theme, environment reflections,
// track, scenery, cars, particles, camera and post-processing.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Sky, Stars, Environment, Lightformer, PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';
import { TrackMesh } from './world/TrackMesh.jsx';
import { Scenery } from './world/Scenery.jsx';
import { CarModel } from './car/CarModel.jsx';
import { TyreSmoke, Sparks, SkidMarks, Rain } from './fx/Particles.jsx';
import { CameraRig } from './CameraRig.jsx';
import { PostFX } from './PostFX.jsx';

// Runs the game loop before anything else renders this frame.
function SessionDriver({ session, onFps }) {
  const fps = useRef({ frames: 0, t: 0 });
  useFrame((_, dt) => {
    session.update(Math.min(dt, 0.1));
    const f = fps.current;
    f.frames++;
    f.t += dt;
    if (f.t > 0.5) {
      onFps?.(Math.round(f.frames / f.t));
      f.frames = 0;
      f.t = 0;
    }
  }, -1);
  return null;
}

function SunAndShadows({ theme, session, quality, rain }) {
  const light = useRef();
  const sunDir = useMemo(() => new THREE.Vector3(...theme.sun).normalize(), [theme]);
  const { scene } = useThree();
  useEffect(() => {
    if (light.current) scene.add(light.current.target);
    return () => light.current && scene.remove(light.current.target);
  }, [scene]);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    const p = session.local.render.pos;
    // shadow frustum follows the player (snapped to reduce shimmering)
    const snap = 2;
    const cx = Math.round(p.x / snap) * snap;
    const cz = Math.round(p.z / snap) * snap;
    l.position.set(cx + sunDir.x * 150, sunDir.y * 150, cz + sunDir.z * 150);
    l.target.position.set(cx, 0, cz);
    l.target.updateMatrixWorld();
  });
  const size = 70;
  return (
    <directionalLight
      ref={light}
      color={theme.sunColor}
      intensity={theme.sunIntensity * (rain ? 0.35 : 1)}
      castShadow={quality.shadows > 0}
      shadow-mapSize-width={quality.shadows || 512}
      shadow-mapSize-height={quality.shadows || 512}
      shadow-camera-left={-size}
      shadow-camera-right={size}
      shadow-camera-top={size}
      shadow-camera-bottom={-size}
      shadow-camera-near={1}
      shadow-camera-far={400}
      shadow-bias={-0.0004}
      shadow-normalBias={0.04}
    />
  );
}

function Atmosphere({ theme, rain }) {
  const night = theme.time === 'night';
  const fogColor = rain ? (night ? '#07080d' : '#7d858f') : theme.fog[0];
  const near = rain ? 40 : theme.fog[1];
  const far = rain ? 520 : theme.fog[2];
  return (
    <>
      <fog attach="fog" args={[fogColor, near, far]} />
      {night ? (
        <>
          <color attach="background" args={['#04050b']} />
          {!rain && <Stars radius={1800} depth={200} count={5000} factor={7} saturation={0.2} fade speed={0.3} />}
          <mesh position={[900, 700, -1200]}>
            <sphereGeometry args={[40, 24, 16]} />
            <meshBasicMaterial color="#f2f4ff" fog={false} toneMapped={false} />
          </mesh>
        </>
      ) : rain ? (
        <color attach="background" args={['#7d858f']} />
      ) : (
        <Sky distance={4500} sunPosition={theme.sun} {...theme.sky} />
      )}
      <hemisphereLight args={[theme.hemi[0], theme.hemi[1], theme.hemi[2] * (rain ? 0.7 : 1)]} />
    </>
  );
}

function Reflections({ theme }) {
  const warm = theme.time === 'sunset';
  const night = theme.time === 'night';
  return (
    <Environment resolution={256} frames={1} environmentIntensity={night ? 0.45 : 1}>
      <color attach="background" args={[night ? '#05060a' : warm ? '#8a6a5a' : '#8fa6bd']} />
      <Lightformer form="rect" intensity={night ? 0.6 : 2.4} color={warm ? '#ffd2a0' : '#ffffff'} position={[0, 12, 0]} rotation-x={Math.PI / 2} scale={[30, 30, 1]} />
      {[-1, 1].map((s) => (
        <Lightformer key={s} form="rect" intensity={night ? 1.2 : 2} color={night ? '#7fa0ff' : '#ffffff'} position={[s * 14, 3, 0]} rotation-y={(s * Math.PI) / 2} scale={[40, 2.5, 1]} />
      ))}
      <Lightformer form="rect" intensity={night ? 1.5 : 3} color={warm ? '#ff9a50' : night ? '#ff4fd8' : '#ffffff'} position={[0, 2, -14]} scale={[40, 3, 1]} />
      <Lightformer form="rect" intensity={1} color={night ? '#00d0ff' : '#dfe8ff'} position={[0, 2, 14]} rotation-y={Math.PI} scale={[40, 4, 1]} />
      <Lightformer form="rect" intensity={0.3} color="#333" position={[0, -8, 0]} rotation-x={-Math.PI / 2} scale={[50, 50, 1]} />
    </Environment>
  );
}

function Cars({ session, night }) {
  const [cars, setCars] = useState(() => session.cars.slice());
  useEffect(() => session.on('cars', (c) => setCars(c.slice())), [session]);
  return cars.map((c) => (
    <CarModel
      key={c.id}
      spec={c.spec}
      render={c.render}
      name={c.name}
      showName={c.kind !== 'local'}
      headlights={night && c.kind === 'local'}
    />
  ));
}

function Renderer({ theme, quality }) {
  const { gl } = useThree();
  useEffect(() => {
    gl.toneMappingExposure = theme.exposure;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
  }, [gl, theme]);
  return null;
}

export function GameView({ session, quality, theme, scenery, onFps, onReady }) {
  const rain = session.weather === 'rain';
  const night = theme.time === 'night';
  const [dpr, setDpr] = useState(quality.dpr);
  return (
    <Canvas
      shadows={quality.shadows > 0}
      dpr={[1, dpr]}
      gl={{
        antialias: !quality.post && quality.antialias,
        powerPreference: 'high-performance',
        toneMapping: quality.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping,
        outputColorSpace: THREE.SRGBColorSpace,
        stencil: false,
      }}
      camera={{ fov: 62, near: 0.1, far: 6000, position: [session.local.render.pos.x, 5, session.local.render.pos.z - 10] }}
      onCreated={() => onReady?.()}
      style={{ position: 'absolute', inset: 0 }}
    >
      <PerformanceMonitor onDecline={() => setDpr((d) => Math.max(1, d - 0.25))} flipflops={3} />
      <Renderer theme={theme} quality={quality} />
      <SessionDriver session={session} onFps={onFps} />
      <Atmosphere theme={theme} rain={rain} />
      <SunAndShadows theme={theme} session={session} quality={quality} rain={rain} />
      <Reflections theme={theme} />
      <TrackMesh track={session.track} theme={theme} wet={rain} quality={quality} />
      <Scenery track={session.track} theme={theme} scenery={scenery} quality={quality} />
      <Cars session={session} night={night || rain} />
      <SkidMarks session={session} />
      <TyreSmoke session={session} night={night} />
      <Sparks session={session} />
      {rain && <Rain />}
      <CameraRig session={session} />
      <PostFX quality={quality} night={night} session={session} />
    </Canvas>
  );
}

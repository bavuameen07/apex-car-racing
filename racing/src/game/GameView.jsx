// The 3D scene: renderer setup, sky/lighting per theme, environment reflections,
// track, scenery, cars, particles, camera and post-processing.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Sky, Stars, Environment, Lightformer } from '@react-three/drei';
import { AUTO_TIERS } from '../state/settings.js';
import * as THREE from 'three';
import { TrackMesh } from './world/TrackMesh.jsx';
import { Scenery } from './world/Scenery.jsx';
import { CarModel } from './car/CarModel.jsx';
import { TyreSmoke, Sparks, SkidMarks, Rain } from './fx/Particles.jsx';
import { CameraRig } from './CameraRig.jsx';
import { PostFX } from './PostFX.jsx';
import { MergeStatic } from './world/MergeStatic.jsx';

// Runs the game loop before anything else renders this frame.
function SessionDriver({ session, onFps }) {
  const fps = useRef({ frames: 0, t: 0 });
  const { gl, scene } = useThree();
  useEffect(() => {
    // lightweight perf stats (read by the benchmark / FPS overlay)
    gl.info.autoReset = false; // count all passes of a frame together
    window.__perf = { frameTimes: [], calls: 0, triangles: 0, scene, gl };
  }, [gl, scene]);
  useFrame((_, dt) => {
    session.update(Math.min(dt, 0.1));
    const p = window.__perf;
    if (p) {
      p.calls = gl.info.render.calls;
      p.triangles = gl.info.render.triangles;
      gl.info.reset();
      p.frameTimes.push(dt * 1000);
      if (p.frameTimes.length > 3000) p.frameTimes.splice(0, 1000);
    }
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

// Auto quality: measure frame times in 1.5 s windows and step down one tier when
// the game can't hold ~60 FPS (average, or frequent hitches). Only steps down,
// so it never oscillates. Starts once loading is finished, so it normally
// settles during the start countdown rather than mid-race.
function AutoQuality({ tier, setTier }) {
  const st = useRef({ t: 0, n: 0, slow: 0, sum: 0, grace: 1 });
  useEffect(() => {
    st.current = { t: 0, n: 0, slow: 0, sum: 0, grace: 1 }; // skip the frames right after a switch
    if (window.__perf) window.__perf.tier = tier;
  }, [tier]);
  useFrame((_, dt) => {
    const s = st.current;
    if (document.hidden || dt > 0.5) return; // tab switches etc. are not the GPU's fault
    if (s.grace > 0) {
      s.grace -= dt;
      return;
    }
    s.t += dt;
    s.n++;
    s.sum += dt;
    if (dt > 1 / 40) s.slow++;
    if (s.t >= 1.5) {
      const fps = s.n / s.sum;
      const hitchy = s.slow / s.n > 0.08;
      if ((fps < 56 || hitchy) && tier < AUTO_TIERS.length - 1) setTier(tier + 1);
      s.t = s.n = s.slow = s.sum = 0;
    }
  });
  return null;
}

// Compile every shader before the race is shown, including objects that are
// hidden at first (nitro flames, brake/reverse states, ...). Otherwise each one
// compiles the first time it appears, which freezes the game mid-race (shader
// compilation is slow in Chrome on Windows). Uses the browser's parallel,
// non-blocking compile where available.
function Warmup({ onReady, post }) {
  const { gl, scene, camera } = useThree();
  const fired = useRef(false); // the race must be started exactly once
  useEffect(() => {
    let cancelled = false;
    let frames = 0;
    let raf = 0;
    const run = async () => {
      const shown = [];
      scene.traverse((o) => {
        if (!o.visible && !o.userData.merged) {
          o.visible = true;
          shown.push(o);
        }
      });
      // With post-processing the scene is drawn into an offscreen (linear, not
      // tone-mapped) buffer; shaders are compiled per target type, so match it.
      const prevTarget = gl.getRenderTarget();
      const rt = post ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }) : null;
      if (rt) gl.setRenderTarget(rt);
      // compile() gathers materials synchronously, so visibility can be restored right away
      const pending = gl.compileAsync ? gl.compileAsync(scene, camera) : (gl.compile(scene, camera), Promise.resolve());
      gl.setRenderTarget(prevTarget);
      rt?.dispose();
      for (const o of shown) o.visible = false;
      try {
        await Promise.race([pending, new Promise((r) => setTimeout(r, 15000))]);
      } catch {
        /* a failed compile shows up later as a normal render error */
      }
      if (!cancelled && !fired.current) {
        fired.current = true;
        onReady?.();
      }
    };
    // let everything mount and render twice (merging, textures, composer) first
    const tick = () => {
      if (++frames < 3) raf = requestAnimationFrame(tick);
      else run();
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, camera]);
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
  useEffect(() => {
    // shadow map size changed (auto quality): drop the old map so it is reallocated
    const l = light.current;
    if (l?.shadow.map) {
      l.shadow.map.dispose();
      l.shadow.map = null;
    }
  }, [quality.shadows]);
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
    // with post-processing, tone mapping happens in the composer; without it, here
    gl.toneMapping = quality.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  }, [gl, theme, quality.post]);
  return null;
}

// memo: the HUD's FPS/timer state lives in the parent; it must not re-render the 3D tree
export const GameView = memo(function GameView({ session, quality: preset, theme, scenery, onFps, onReady }) {
  const rain = session.weather === 'rain';
  const night = theme.time === 'night';
  const [tier, setTier] = useState(0);
  const [warm, setWarm] = useState(false); // shaders compiled, loading screen about to lift
  const handleReady = useMemo(() => () => {
    setWarm(true);
    onReady?.();
  }, [onReady]);
  const quality = useMemo(() => (preset.auto ? { ...preset, ...AUTO_TIERS[tier] } : preset), [preset, tier]);
  return (
    <Canvas
      shadows={quality.shadows > 0}
      dpr={preset.auto ? Math.min(quality.dpr, window.devicePixelRatio || 1) : quality.dpr}
      gl={{
        antialias: !quality.post && quality.antialias,
        powerPreference: 'high-performance',
        toneMapping: quality.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping,
        outputColorSpace: THREE.SRGBColorSpace,
        stencil: false,
      }}
      camera={{ fov: 62, near: 0.1, far: 6000, position: [session.local.render.pos.x, 5, session.local.render.pos.z - 10] }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <Warmup onReady={handleReady} post={quality.post} />
      {preset.auto && warm && <AutoQuality tier={tier} setTier={setTier} />}
      <Renderer theme={theme} quality={quality} />
      <SessionDriver session={session} onFps={onFps} />
      <Atmosphere theme={theme} rain={rain} />
      <SunAndShadows theme={theme} session={session} quality={quality} rain={rain} />
      <Reflections theme={theme} />
      <MergeStatic deps={[session.track, theme, rain, scenery, quality.shadows, quality.scenery]}>
        <TrackMesh track={session.track} theme={theme} wet={rain} quality={quality} />
        <Scenery track={session.track} theme={theme} scenery={scenery} quality={quality} />
      </MergeStatic>
      <Cars session={session} night={night || rain} />
      <SkidMarks session={session} />
      <TyreSmoke session={session} night={night} />
      <Sparks session={session} />
      {rain && <Rain />}
      <CameraRig session={session} />
      <PostFX quality={quality} night={night} session={session} />
    </Canvas>
  );
});

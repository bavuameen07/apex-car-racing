// Studio showroom: selected car on a slowly rotating turntable with reflective
// floor, softbox lighting and contact shadows. Used by the menu and garage.
import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Lightformer, ContactShadows, MeshReflectorMaterial } from '@react-three/drei';
import * as THREE from 'three';
import { CarModel } from '../game/car/CarModel.jsx';
import { getCar } from '../../shared/cars.js';

function Turntable({ carId, spin, startYaw = -0.6 }) {
  const spec = getCar(carId);
  const render = useMemo(
    () => ({
      pos: new THREE.Vector3(0, 0.7, 0),
      quat: new THREE.Quaternion(),
      steer: 0,
      wheelSpin: [0, 0, 0, 0],
      suspension: [0.28, 0.28, 0.28, 0.28],
      brake: false,
      nitro: false,
      skid: 0,
      damage: 0,
      speed: 0,
      rpm: 0,
      visible: true,
      contacts: [true, true, true, true],
    }),
    [],
  );
  const yaw = useRef(startYaw);
  useFrame((state, dt) => {
    yaw.current += dt * spin;
    render.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw.current);
    render.steer = Math.sin(state.clock.elapsedTime * 0.5) * 0.3;
  });
  return <CarModel key={carId} spec={spec} render={render} />;
}

export function Showroom({ carId, spin = 0.25, camera = [5.6, 2.1, 6.2], style, yaw = -0.6, background = '#07080c', fill = 0.25, exposure = 1.05 }) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.25]}
      camera={{ position: camera, fov: 34 }}
      gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: exposure }}
      style={style}
      onCreated={({ camera: cam }) => cam.lookAt(0, 0.5, 0)}
    >
      <color attach="background" args={[background]} />
      <fog attach="fog" args={[background, 12, 30]} />
      <ambientLight intensity={fill} />
      <spotLight position={[4, 9, 3]} angle={0.5} penumbra={0.8} intensity={180} castShadow shadow-mapSize={[1024, 1024]} />
      <spotLight position={[-6, 4, -4]} angle={0.6} penumbra={1} intensity={60} color="#ff3045" />
      <Turntable carId={carId} spin={spin} startYaw={yaw} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[60, 60]} />
        <MeshReflectorMaterial
          blur={[300, 80]}
          resolution={512}
          mixBlur={1}
          mixStrength={18}
          roughness={0.85}
          depthScale={1}
          minDepthThreshold={0.4}
          maxDepthThreshold={1.4}
          color="#0b0c10"
          metalness={0.6}
        />
      </mesh>
      <ContactShadows position={[0, 0.005, 0]} opacity={0.75} scale={10} blur={2.4} far={2} />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={3} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[10, 4, 1]} />
        <Lightformer form="rect" intensity={2.5} position={[-6, 2, 1]} rotation-y={Math.PI / 2} scale={[12, 1.2, 1]} />
        <Lightformer form="rect" intensity={2.5} position={[6, 2, -1]} rotation-y={-Math.PI / 2} scale={[12, 1.2, 1]} />
        <Lightformer form="ring" color="#ff2d3d" intensity={4} position={[0, 2, -8]} scale={3} />
        <Lightformer form="rect" intensity={1.2} color="#29e0ff" position={[0, 1, 8]} rotation-y={Math.PI} scale={[12, 1, 1]} />
      </Environment>
    </Canvas>
  );
}

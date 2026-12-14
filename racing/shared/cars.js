// Car specifications shared by client (physics/visuals) and server (validation).
// All units SI: kg, watts, newtons, m/s, metres.
// The car's local forward axis is +Z, up is +Y.
// offroad (0..1): how little loose surfaces (dirt, sand, mud) slow the car down.

export const CARS = [
  {
    id: 'vortex',
    name: 'Vortex GT',
    tagline: 'Balanced grand tourer. Forgiving and fast.',
    style: 'gt',
    color: '#c1121f',
    mass: 1380,
    power: 430000, // peak power (W)
    maxDriveForce: 15500, // traction-limited force cap (N)
    topSpeed: 64, // m/s (~230 km/h)
    grip: 2.6, // wheel friction slip
    rearGripBias: 1.0,
    steerMax: 0.55, // rad at standstill
    steerHighSpeed: 0.13, // rad at top speed
    brakeForce: 95,
    suspensionStiffness: 38,
    drive: 'rwd',
    dims: { width: 1.95, height: 1.22, length: 4.5 },
    wheelBase: 2.7,
    track: 1.66,
    wheelRadius: 0.36,
    nitroPowerMul: 1.55,
    gears: 6,
    redline: 7800,
  },
  {
    id: 'raptor',
    name: 'Raptor RS',
    tagline: 'Featherweight track weapon. Sharp, twitchy, brutal.',
    style: 'hyper',
    color: '#f4a261',
    mass: 1190,
    power: 500000,
    maxDriveForce: 15000,
    topSpeed: 69, // ~248 km/h
    grip: 2.75,
    rearGripBias: 0.94,
    steerMax: 0.6,
    steerHighSpeed: 0.12,
    brakeForce: 100,
    suspensionStiffness: 48,
    drive: 'rwd',
    dims: { width: 2.0, height: 1.1, length: 4.45 },
    wheelBase: 2.65,
    track: 1.7,
    wheelRadius: 0.35,
    nitroPowerMul: 1.5,
    gears: 7,
    redline: 9000,
  },
  {
    id: 'titan',
    name: 'Titan V8',
    tagline: 'Heavy muscle. Huge torque, loves to slide.',
    style: 'muscle',
    color: '#1d3557',
    mass: 1650,
    power: 480000,
    maxDriveForce: 17500,
    topSpeed: 62, // ~223 km/h
    grip: 2.35,
    rearGripBias: 0.86,
    steerMax: 0.52,
    steerHighSpeed: 0.12,
    brakeForce: 90,
    suspensionStiffness: 32,
    drive: 'rwd',
    dims: { width: 2.0, height: 1.32, length: 4.8 },
    wheelBase: 2.85,
    track: 1.68,
    wheelRadius: 0.37,
    nitroPowerMul: 1.6,
    gears: 6,
    redline: 6800,
  },
  {
    id: 'aero',
    name: 'Aero S',
    tagline: 'Downforce king. Glued to the road in corners.',
    style: 'proto',
    color: '#2a9d8f',
    mass: 1250,
    power: 390000,
    maxDriveForce: 15000,
    topSpeed: 61, // ~220 km/h
    grip: 3.0,
    rearGripBias: 1.06,
    steerMax: 0.58,
    steerHighSpeed: 0.15,
    brakeForce: 105,
    suspensionStiffness: 52,
    drive: 'awd',
    dims: { width: 1.98, height: 1.08, length: 4.6 },
    wheelBase: 2.75,
    track: 1.7,
    wheelRadius: 0.35,
    nitroPowerMul: 1.45,
    gears: 7,
    redline: 8500,
    offroad: 0.15,
  },
  {
    id: 'nova',
    name: 'Nova E',
    tagline: 'Electric AWD. Instant torque, silent menace.',
    style: 'ev',
    color: '#e9ecef',
    mass: 1720,
    power: 450000,
    maxDriveForce: 19000,
    topSpeed: 59, // ~212 km/h
    grip: 2.7,
    rearGripBias: 1.0,
    steerMax: 0.54,
    steerHighSpeed: 0.13,
    brakeForce: 100,
    suspensionStiffness: 40,
    drive: 'awd',
    dims: { width: 1.96, height: 1.3, length: 4.7 },
    wheelBase: 2.9,
    track: 1.68,
    wheelRadius: 0.36,
    nitroPowerMul: 1.4,
    gears: 1,
    redline: 16000,
    electric: true,
    offroad: 0.3,
  },
  {
    id: 'hopper',
    name: 'Dune Hopper',
    tagline: 'Featherweight buggy. Floats over sand and dirt, loves to jump.',
    style: 'buggy',
    color: '#ffb703',
    mass: 980,
    power: 305000,
    maxDriveForce: 12500,
    topSpeed: 55, // ~198 km/h
    grip: 2.7,
    rearGripBias: 0.95,
    steerMax: 0.62,
    steerHighSpeed: 0.16,
    brakeForce: 95,
    suspensionStiffness: 30,
    drive: 'rwd',
    dims: { width: 1.9, height: 1.45, length: 3.6 },
    wheelBase: 2.35,
    track: 1.56,
    wheelRadius: 0.4,
    tyreWidth: 0.34,
    nitroPowerMul: 1.5,
    gears: 5,
    redline: 8200,
    offroad: 0.85,
  },
  {
    id: 'brute',
    name: 'Brute 4x4',
    tagline: 'Big pickup. Shrugs off mud, bumps and rivals.',
    style: 'truck',
    color: '#3a7d44',
    mass: 1950,
    power: 480000,
    maxDriveForce: 21000,
    topSpeed: 57, // ~205 km/h
    grip: 2.5,
    rearGripBias: 1.0,
    steerMax: 0.52,
    steerHighSpeed: 0.13,
    brakeForce: 95,
    suspensionStiffness: 34,
    drive: 'awd',
    dims: { width: 2.05, height: 1.75, length: 4.9 },
    wheelBase: 3.0,
    track: 1.7,
    wheelRadius: 0.44,
    tyreWidth: 0.34,
    nitroPowerMul: 1.5,
    gears: 6,
    redline: 6200,
    offroad: 0.7,
  },
];

export const CAR_IDS = CARS.map((c) => c.id);

export function getCar(id) {
  return CARS.find((c) => c.id === id) || CARS[0];
}

// Normalised 0..1 stats for the garage UI.
export function carStats(car) {
  const all = CARS;
  const norm = (v, key) => {
    const vals = all.map((c) => c[key]);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    return 0.35 + 0.65 * ((v - min) / (max - min || 1));
  };
  return {
    speed: norm(car.topSpeed, 'topSpeed'),
    accel: norm(car.power / car.mass, 'powerToWeight'),
    handling: norm(car.grip + car.steerHighSpeed * 4, 'handlingScore'),
    drift: 1.2 - car.rearGripBias * 0.85,
    offroad: 0.25 + 0.75 * (car.offroad || 0),
  };
}

// precompute helper keys for carStats
for (const c of CARS) {
  c.powerToWeight = c.power / c.mass;
  c.handlingScore = c.grip + c.steerHighSpeed * 4;
}

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

// Auto: starts near High and steps down (see AUTO_TIERS) until the game holds 60 FPS.
// Order matters: resolution steps cost nothing to switch; turning effects off
// rebuilds shaders (a short hitch), so that happens in just two of the steps.
export const AUTO_TIERS = [
  { dpr: 1.25, shadows: 2048, post: true, ao: true, antialias: true, blur: true },
  { dpr: 1, shadows: 2048, post: true, ao: true, antialias: true, blur: true },
  { dpr: 1, shadows: 1024, post: true, ao: false, antialias: false, blur: false },
  { dpr: 0.85, shadows: 1024, post: true, ao: false, antialias: false, blur: false },
  { dpr: 0.75, shadows: 1024, post: true, ao: false, antialias: false, blur: false },
  // the lowest level keeps the (by now very cheap) post chain: switching it off
  // mid-race would recompile every shader, a freeze of several seconds
  { dpr: 0.6, shadows: 512, post: true, ao: false, antialias: false, blur: false },
];

// Auto remembers the level this device settled on, so the next race starts
// there instead of stepping down again in the first seconds.
const AUTO_TIER_KEY = 'apex-auto-tier';
export function savedAutoTier() {
  try {
    const n = Number(localStorage.getItem(AUTO_TIER_KEY));
    return Number.isInteger(n) ? Math.max(0, Math.min(AUTO_TIERS.length - 1, n)) : 0;
  } catch {
    return 0;
  }
}
// Where a race should start. Normally the remembered level; every fourth race
// it tries one level better, so a device is not left low for ever because of
// one bad moment (another program using the GPU, a hot laptop).
export function startAutoTier(floor = 0) {
  const saved = savedAutoTier();
  let races = 0;
  try {
    races = (Number(localStorage.getItem('apex-auto-races')) || 0) + 1;
    localStorage.setItem('apex-auto-races', String(races));
  } catch {
    /* ignore */
  }
  const probe = saved > floor && races % 4 === 0;
  return Math.max(floor, probe ? saved - 1 : saved);
}
export function saveAutoTier(n) {
  try {
    localStorage.setItem(AUTO_TIER_KEY, String(n));
  } catch {
    /* private mode: just not remembered */
  }
}

export const QUALITY = {
  auto: { ...AUTO_TIERS[0], scenery: 0.8, auto: true },
  low: { dpr: 1, shadows: 0, post: false, ao: false, scenery: 0.4, antialias: false, blur: false },
  medium: { dpr: 1, shadows: 1024, post: true, ao: false, scenery: 0.7, antialias: false, blur: true },
  high: { dpr: 1.5, shadows: 2048, post: true, ao: true, scenery: 1, antialias: true, blur: true },
  ultra: { dpr: 2, shadows: 4096, post: true, ao: true, scenery: 1.4, antialias: true, blur: true },
};

const defaultName = () => `Racer${Math.floor(100 + Math.random() * 900)}`;

export const useSettings = create(
  persist(
    (set) => ({
      playerName: defaultName(),
      carId: 'vortex',
      trackId: 'metro',
      laps: 3,
      aiCount: 5,
      weather: 'clear',
      items: true, // power-up boxes in races
      handling: 'arcade', // arcade | sim
      quality: 'auto',
      fpsLimit: 'smooth', // smooth (60 or just above, evenly paced) | max (every screen refresh)
      gearbox: 'auto', // auto | manual (Q/E)
      touchControls: 'auto', // auto (phones/tablets) | on | off
      autoGas: true, // touch: accelerate automatically, brake to slow down
      camera: 'chase', // chase | far | hood | cockpit
      showFps: false,
      volume: { master: 0.8, engine: 0.8, environment: 0.6, effects: 0.85, ui: 0.6 },
      muted: false,
      units: 'kmh',
      set: (patch) => set(patch),
      setVolume: (key, v) => set((s) => ({ volume: { ...s.volume, [key]: v } })),
    }),
    {
      name: 'apex-velocity-settings',
      version: 2,
      // v2: new default "auto" quality (holds 60 FPS); move old saves onto it once
      migrate: (state, version) => (version < 2 ? { ...state, quality: 'auto' } : state),
    },
  ),
);

export const getSettings = () => useSettings.getState();

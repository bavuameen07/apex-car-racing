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
  { dpr: 0.7, shadows: 512, post: false, ao: false, antialias: false, blur: false },
];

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
      quality: 'auto',
      gearbox: 'auto', // auto | manual (Q/E)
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

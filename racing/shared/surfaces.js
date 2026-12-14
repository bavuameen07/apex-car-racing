// Road surfaces. Shared by the client (physics, dust, sound, visuals) and by
// tests. `grip` multiplies tyre grip, `speed` scales the reachable top speed
// (soft ground drags), `loose` surfaces throw dust and sound like gravel.

export const SURFACES = {
  tarmac: { id: 'tarmac', code: 0, name: 'Tarmac', grip: 1.0, speed: 1, loose: false, dust: null },
  dirt: { id: 'dirt', code: 1, name: 'Dirt', grip: 0.86, speed: 0.95, loose: true, dust: '#b48c5e' },
  sand: { id: 'sand', code: 2, name: 'Sand', grip: 0.8, speed: 0.9, loose: true, dust: '#d6bb86' },
  mud: { id: 'mud', code: 3, name: 'Mud', grip: 0.64, speed: 0.72, loose: true, dust: '#5e4a34' },
};

// Off the road entirely (between road edge and barrier).
export const OFFROAD = { grip: 0.62 };

export const SURFACE_BY_CODE = Object.values(SURFACES).sort((a, b) => a.code - b.code);

export function getSurface(id) {
  return SURFACES[id] || SURFACES.tarmac;
}

// How much of a loose surface's grip/speed penalty a car feels.
// spec.offroad: 0 = road car (full penalty) .. 1 = unaffected.
export function surfaceFor(spec, surfaceId) {
  const s = getSurface(surfaceId);
  const keep = 1 - Math.max(0, Math.min(1, spec?.offroad || 0));
  return { grip: 1 - (1 - s.grip) * keep, speed: 1 - (1 - s.speed) * keep, loose: s.loose };
}

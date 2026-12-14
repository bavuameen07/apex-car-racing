// Applies the road surface under a car to its physics (grip, top-speed drag).
// Shared by the game session and the headless tests so both drive the same way.
import { surfaceFor, OFFROAD } from '../../../shared/surfaces.js';

// index/lateral come from the car's ProgressTracker (nearest track sample).
export function applySurface(vehicle, track, index, lateral, rain = false) {
  const sample = track.samples[index >= 0 ? index : 0];
  const id = sample?.surf || 'tarmac';
  const s = surfaceFor(vehicle.spec, id);
  const off = Math.abs(lateral) > track.width / 2 + 0.6; // beyond the road edge
  const offGrip = Math.min(s.grip, OFFROAD.grip + (vehicle.spec.offroad || 0) * 0.2);
  vehicle.surface = off ? 'offroad' : id;
  vehicle.surfaceGrip = (off ? offGrip : s.grip) * (rain ? 0.86 : 1);
  vehicle.surfaceSpeed = s.speed;
  vehicle.loose = off || s.loose; // throws dust / sounds like gravel
  return vehicle.surface;
}

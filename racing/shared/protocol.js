// Network protocol constants shared by client and server.

export const MAX_PLAYERS_LIMIT = 8;
export const MIN_LAPS = 1;
export const MAX_LAPS = 10;
export const SEND_RATE_HZ = 20; // client -> server state updates
export const SNAP_RATE_HZ = 20; // server -> clients snapshots
export const COUNTDOWN_MS = 4000; // single player: 3,2,1,GO after the view is ready
export const MP_COUNTDOWN_MS = 7000; // multiplayer: extra time for every client to load the track
export const RECONNECT_GRACE_MS = 60000;
export const FINISH_GRACE_MS = 45000; // after the first finisher
export const INTERP_DELAY_MS = 110;

// Compact state array layout sent by clients ("st" event).
// [seq, x, y, z, qx, qy, qz, qw, vx, vy, vz, steer, rpm, flags, damage]
export const ST = {
  SEQ: 0, X: 1, Y: 2, Z: 3, QX: 4, QY: 5, QZ: 6, QW: 7, VX: 8, VY: 9, VZ: 10,
  STEER: 11, RPM: 12, FLAGS: 13, DAMAGE: 14, LEN: 15,
};

export const FLAG = {
  THROTTLE: 1,
  BRAKE: 2,
  NITRO: 4,
  HANDBRAKE: 8,
  SKID: 16,
  REVERSE: 32,
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
export function isValidCode(code) {
  return typeof code === 'string' && code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c));
}
export function randomCode(rand = Math.random) {
  let s = '';
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

export function sanitizeName(name) {
  if (typeof name !== 'string') return 'Racer';
  const clean = name.replace(/[\u0000-\u001f<>&"'`\\]/g, '').trim().slice(0, 16);
  return clean || 'Racer';
}

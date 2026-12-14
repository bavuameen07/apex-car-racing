// Multiplayer client state (zustand) + an event bus for the in-race game loop.
import { create } from 'zustand';
import { getSocket, request } from './socket.js';
import { getSettings } from '../state/settings.js';

const tokenKey = (code) => `apex-session-${code}`;

// Non-React event bus: high-frequency data never goes through React state.
const handlers = new Map();
export const netBus = {
  on(ev, fn) {
    if (!handlers.has(ev)) handlers.set(ev, new Set());
    handlers.get(ev).add(fn);
    return () => handlers.get(ev)?.delete(fn);
  },
  emit(ev, data) {
    handlers.get(ev)?.forEach((fn) => fn(data));
  },
};

export const useMP = create((set, get) => ({
  connected: false,
  everConnected: false,
  room: null,
  playerId: null,
  error: null,
  busy: false,
  rejoining: false,
  replaced: false,

  async createRoom(settings) {
    set({ busy: true, error: null, replaced: false });
    const { playerName, carId } = getSettings();
    const res = await request('room:create', { name: playerName, car: carId, settings });
    if (!res.ok) return set({ busy: false, error: res.error }), null;
    sessionStorage.setItem(tokenKey(res.room.code), res.token);
    set({ busy: false, room: res.room, playerId: res.playerId });
    return res.room.code;
  },

  async joinRoom(code) {
    code = String(code || '').trim().toUpperCase();
    set({ busy: true, error: null, replaced: false });
    const { playerName, carId } = getSettings();
    const token = sessionStorage.getItem(tokenKey(code)) || undefined;
    const res = await request('room:join', { code, name: playerName, car: carId, token });
    if (!res.ok) {
      set({ busy: false, error: res.error });
      return false;
    }
    sessionStorage.setItem(tokenKey(code), res.token);
    set({ busy: false, room: res.room, playerId: res.playerId });
    return true;
  },

  async leaveRoom() {
    const { room } = get();
    if (room) sessionStorage.removeItem(tokenKey(room.code));
    set({ room: null, playerId: null, error: null });
    await request('room:leave', {}, 3000);
  },

  async action(event, data) {
    const res = await request(event, data);
    if (!res.ok) set({ error: res.error });
    return res;
  },

  clearError: () => set({ error: null }),
}));

let wired = false;
export function initMultiplayer() {
  if (wired) return;
  wired = true;
  const s = getSocket();
  s.on('connect', async () => {
    useMP.setState({ connected: true, everConnected: true });
    // automatic rejoin after a dropped connection
    const { room, replaced } = useMP.getState();
    if (room && !replaced) {
      useMP.setState({ rejoining: true });
      const token = sessionStorage.getItem(tokenKey(room.code));
      const res = await request('room:join', { code: room.code, token, name: getSettings().playerName, car: getSettings().carId });
      if (res.ok) useMP.setState({ room: res.room, playerId: res.playerId, rejoining: false, error: null });
      else useMP.setState({ rejoining: false, room: null, error: `Lost connection to the room: ${res.error}` });
    }
  });
  s.on('disconnect', () => useMP.setState({ connected: false }));
  s.on('room:state', (room) => {
    const cur = useMP.getState().room;
    if (cur && cur.code !== room.code) return;
    useMP.setState({ room });
  });
  s.on('session:replaced', () => {
    useMP.setState({ room: null, playerId: null, replaced: true, error: 'This room was opened in another tab or window.' });
  });
  for (const ev of ['snap', 'race:countdown', 'race:correct', 'race:checkpoint', 'race:finish', 'race:results', 'hit', 'item:ev', 'item:sync']) {
    s.on(ev, (d) => netBus.emit(ev, d));
  }
}

export function inviteLink(code, base) {
  return `${(base || window.location.origin).replace(/\/$/, '')}/multiplayer/${code}`;
}

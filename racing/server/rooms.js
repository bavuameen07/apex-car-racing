// Room, lobby and authoritative race management.
import crypto from 'node:crypto';
import { getCar, CAR_IDS } from '../shared/cars.js';
import { getTrackDef, TRACK_IDS } from '../shared/tracks.js';
import { buildTrack, gridSlot, ProgressTracker } from '../shared/trackMath.js';
import { ItemWorld } from '../shared/items.js';
import {
  MAX_PLAYERS_LIMIT, MIN_LAPS, MAX_LAPS, MP_COUNTDOWN_MS, RECONNECT_GRACE_MS, FINISH_GRACE_MS,
  SNAP_RATE_HZ, ST, randomCode, isValidCode, sanitizeName,
} from '../shared/protocol.js';

const ROOM_EMPTY_TTL_MS = 120000; // remove rooms with nobody connected after 2 min
const MAX_ROOMS = 500;

const now = () => Date.now();
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const clampInt = (v, a, b, d) => (Number.isInteger(v) ? Math.max(a, Math.min(b, v)) : d);

export class RoomManager {
  constructor(io, { log = console.log } = {}) {
    this.io = io;
    this.rooms = new Map();
    this.log = log;
    this.snapTimer = setInterval(() => this.tick(), 1000 / SNAP_RATE_HZ);
    this.cleanupTimer = setInterval(() => this.cleanup(), 5000);
  }

  stop() {
    clearInterval(this.snapTimer);
    clearInterval(this.cleanupTimer);
  }

  // ---------------------------------------------------------------- rooms
  createRoom(settings = {}) {
    if (this.rooms.size >= MAX_ROOMS) throw new Error('Server is full, try again later');
    let code;
    do code = randomCode(() => crypto.randomInt(0, 1 << 30) / (1 << 30));
    while (this.rooms.has(code));
    const room = {
      code,
      createdAt: now(),
      phase: 'lobby', // lobby | countdown | racing | results
      hostId: null,
      settings: sanitizeSettings(settings),
      players: new Map(), // id -> player
      race: null,
      emptySince: now(),
      raceNo: 0,
    };
    this.rooms.set(code, room);
    this.log(`[room] created ${code}`);
    return room;
  }

  getRoom(code) {
    return typeof code === 'string' ? this.rooms.get(code.toUpperCase()) : undefined;
  }

  addPlayer(room, socket, { name, car }) {
    const id = crypto.randomUUID().slice(0, 8);
    const token = crypto.randomBytes(18).toString('base64url');
    const player = {
      id,
      token,
      name: uniqueName(room, sanitizeName(name)),
      car: CAR_IDS.includes(car) ? car : CAR_IDS[0],
      ready: false,
      connected: true,
      socketId: socket.id,
      joinedAt: now(),
      disconnectedAt: 0,
      slot: nextSlot(room),
      state: null, // last accepted state array
      stateTime: 0,
      lastValid: null,
      tracker: null,
      finishTime: 0,
      place: 0,
      strikes: 0,
      respawnGrant: 0,
      lastCorrect: 0,
      dnf: false,
    };
    room.players.set(id, player);
    if (!room.hostId) {
      room.hostId = id;
    }
    room.emptySince = 0;
    return player;
  }

  removePlayer(room, playerId, reason = 'left') {
    const p = room.players.get(playerId);
    if (!p) return;
    room.players.delete(playerId);
    this.log(`[room] ${room.code}: ${p.name} ${reason}`);
    if (room.hostId === playerId) {
      const next = [...room.players.values()].sort((a, b) => b.connected - a.connected || a.joinedAt - b.joinedAt)[0];
      room.hostId = next ? next.id : null;
      if (next) next.ready = true;
    }
    if (room.players.size === 0) {
      this.rooms.delete(room.code);
      this.log(`[room] ${room.code} closed (empty)`);
      return;
    }
    if (room.phase === 'racing') this.checkRaceEnd(room);
    if (room.phase === 'countdown' && connectedPlayers(room).length === 0) room.phase = 'lobby';
    this.broadcastRoom(room);
  }

  // --------------------------------------------------------------- lobby
  setSettings(room, playerId, s) {
    if (room.hostId !== playerId) return 'Only the host can change settings';
    if (room.phase !== 'lobby') return 'Cannot change settings now';
    const next = sanitizeSettings({ ...room.settings, ...s });
    if (next.maxPlayers < room.players.size) next.maxPlayers = room.players.size;
    room.settings = next;
    // settings changed -> everyone must re-confirm
    for (const p of room.players.values()) if (p.id !== room.hostId) p.ready = false;
    this.broadcastRoom(room);
    return null;
  }

  updatePlayer(room, playerId, { car, ready, name }) {
    const p = room.players.get(playerId);
    if (!p) return 'Not in room';
    if (room.phase !== 'lobby') return 'Race in progress';
    if (car !== undefined) {
      if (!CAR_IDS.includes(car)) return 'Unknown car';
      p.car = car;
    }
    if (name !== undefined) p.name = uniqueName(room, sanitizeName(name), p.id);
    if (ready !== undefined) p.ready = !!ready;
    this.broadcastRoom(room);
    return null;
  }

  startRace(room, playerId) {
    if (room.hostId !== playerId) return 'Only the host can start the race';
    if (room.phase !== 'lobby') return 'Race already started';
    const players = connectedPlayers(room);
    if (players.length < 1) return 'No players';
    const notReady = players.filter((p) => p.id !== room.hostId && !p.ready);
    if (notReady.length) return `Waiting for ${notReady.map((p) => p.name).join(', ')} to be ready`;
    // drop disconnected players from the grid
    for (const p of [...room.players.values()]) if (!p.connected) room.players.delete(p.id);

    const track = buildTrack(getTrackDef(room.settings.track));
    room.raceNo++;
    room.phase = 'countdown';
    const startAt = now() + MP_COUNTDOWN_MS;
    room.race = {
      track, startAt, firstFinish: 0, finishOrder: [], endedAt: 0, raceNo: room.raceNo, lastTick: now(),
      // power-ups: the server owns the boxes, the rolls, the slicks, the rockets and the hits
      items: room.settings.items ? new ItemWorld(track) : null,
    };
    // grid order: join order
    const ordered = [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt);
    ordered.forEach((p, i) => {
      p.slot = i;
      const g = gridSlot(track, i);
      p.grid = g;
      p.tracker = new ProgressTracker(track, room.settings.laps);
      p.tracker.update(g.x, g.z, 0);
      p.lastValid = { x: g.x, y: g.y, z: g.z, t: now() };
      p.state = null;
      p.finishTime = 0;
      p.place = 0;
      p.dnf = false;
      p.strikes = 0;
      p.rank = i + 1;
      p.ready = p.id === room.hostId;
      room.race.items?.addPlayer(p.id);
    });
    this.log(`[race] ${room.code} countdown (${ordered.length} players, ${track.def.name}, ${room.settings.laps} laps)`);
    this.broadcastRoom(room);
    this.io.to(room.code).emit('race:countdown', { startAt, raceNo: room.raceNo });
    return null;
  }

  returnToLobby(room, playerId) {
    if (room.hostId !== playerId) return 'Only the host can do that';
    if (room.phase !== 'results') return 'Race not finished';
    room.phase = 'lobby';
    room.race = null;
    for (const p of room.players.values()) {
      p.ready = p.id === room.hostId;
      p.state = null;
      p.tracker = null;
    }
    this.broadcastRoom(room);
    return null;
  }

  // ---------------------------------------------------------------- race
  // Validate and accept a client state update. Returns a correction or null.
  handleState(room, player, arr) {
    if (!Array.isArray(arr) || arr.length !== ST.LEN || !arr.every(finite)) return;
    if (room.phase !== 'countdown' && room.phase !== 'racing') return;
    const race = room.race;
    const t = now();
    const x = arr[ST.X];
    const y = arr[ST.Y];
    const z = arr[ST.Z];
    // quaternion sanity
    const ql = Math.hypot(arr[ST.QX], arr[ST.QY], arr[ST.QZ], arr[ST.QW]);
    if (ql < 0.9 || ql > 1.1) return;
    const spec = getCar(player.car);
    const last = player.lastValid;
    let ok = y > -2 && y < 12;
    if (ok && room.phase === 'countdown') {
      // must stay on the grid
      ok = Math.hypot(x - player.grid.x, z - player.grid.z) < 6;
    }
    if (ok && last) {
      const dt = Math.max(0.001, (t - last.t) / 1000);
      const dist = Math.hypot(x - last.x, z - last.z);
      const vmax = spec.topSpeed * 1.14 * 1.3 + 5; // nitro + collision boosts + slack
      let allowed = vmax * dt + 8;
      if (player.respawnGrant > t) allowed += 45;
      const reportedSpeed = Math.hypot(arr[ST.VX], arr[ST.VZ]);
      if (dist > allowed || reportedSpeed > vmax + 15) ok = false;
    }
    if (!ok) {
      player.strikes++;
      if (t - player.lastCorrect > 400 && last) {
        player.lastCorrect = t;
        const sock = this.io.sockets.sockets.get(player.socketId);
        const yaw = player.grid && room.phase === 'countdown' ? player.grid.yaw : null;
        sock?.emit('race:correct', { x: last.x, y: Math.max(0.8, last.y), z: last.z, yaw });
      }
      return;
    }
    player.state = arr;
    player.stateTime = t;
    player.lastValid = { x, y, z, t };

    if (room.phase === 'racing' && player.tracker && !player.finishTime) {
      const raceMs = t - race.startAt;
      const ev = player.tracker.update(x, z, raceMs);
      // item boxes and slicks are judged from this validated position
      race.items?.move(player.id, x, z, player.tracker.lastS, player.tracker.lateral, t, player.rank || 1, race.items.players.size);
      if (ev.checkpoint >= 0) {
        const sock = this.io.sockets.sockets.get(player.socketId);
        sock?.emit('race:checkpoint', { cp: ev.checkpoint, lap: player.tracker.lap, lapTime: ev.lapTime, lapCompleted: ev.lapCompleted });
      }
      if (ev.finished) {
        player.finishTime = raceMs;
        race.items?.setActive(player.id, false);
        race.finishOrder.push(player.id);
        player.place = race.finishOrder.length;
        if (!race.firstFinish) race.firstFinish = t;
        this.log(`[race] ${room.code}: ${player.name} finished P${player.place} in ${(raceMs / 1000).toFixed(2)}s`);
        this.io.to(room.code).emit('race:finish', { id: player.id, name: player.name, place: player.place, time: raceMs, lapTimes: player.tracker.lapTimes });
        this.checkRaceEnd(room);
      }
    }
  }

  grantRespawn(room, player) {
    if (room.phase !== 'racing') return;
    player.respawnGrant = now() + 1500;
  }

  // ---------------------------------------------------------------- items
  // "Use item" from a client. The server checks the player really holds one.
  useItem(room, player) {
    const items = room.race?.items;
    if (!items || room.phase !== 'racing') return 'No items in this race';
    if (player.finishTime || !player.lastValid || !player.state) return 'Cannot use an item now';
    // heading from the last accepted orientation: forward = q * (0,0,1)
    const st = player.state;
    const fx = 2 * (st[ST.QX] * st[ST.QZ] + st[ST.QW] * st[ST.QY]);
    const fz = 1 - 2 * (st[ST.QX] * st[ST.QX] + st[ST.QY] * st[ST.QY]);
    const ok = items.use(player.id, now(), { x: player.lastValid.x, z: player.lastValid.z, yaw: Math.atan2(fx, fz) });
    this.flushItems(room);
    return ok ? null : 'No item ready';
  }

  flushItems(room) {
    const ev = room.race?.items?.drain();
    if (ev?.length) this.io.to(room.code).emit('item:ev', ev);
  }

  // Full item state for a client that (re)joins a running race.
  itemSync(room, socket) {
    const items = room.race?.items;
    if (items && (room.phase === 'racing' || room.phase === 'countdown')) socket.emit('item:sync', items.snapshot());
  }

  standings(room) {
    const list = [...room.players.values()].filter((p) => p.tracker);
    list.sort((a, b) => {
      if (a.finishTime && b.finishTime) return a.finishTime - b.finishTime;
      if (a.finishTime) return -1;
      if (b.finishTime) return 1;
      return b.tracker.progress - a.tracker.progress;
    });
    return list;
  }

  checkRaceEnd(room) {
    if (room.phase !== 'racing') return;
    const race = room.race;
    const active = [...room.players.values()].filter((p) => p.tracker);
    const stillRacing = active.filter((p) => !p.finishTime && p.connected);
    const graceOver = race.firstFinish && now() - race.firstFinish > FINISH_GRACE_MS;
    if (stillRacing.length === 0 || graceOver) {
      for (const p of active) if (!p.finishTime) p.dnf = true;
      room.phase = 'results';
      race.endedAt = now();
      const results = this.standings(room).map((p, i) => ({
        id: p.id, name: p.name, car: p.car, place: i + 1, time: p.finishTime, dnf: p.dnf,
        bestLap: p.tracker.lapTimes.length ? Math.min(...p.tracker.lapTimes) : 0,
      }));
      race.results = results;
      this.log(`[race] ${room.code} finished`);
      this.io.to(room.code).emit('race:results', { results });
      this.broadcastRoom(room);
    }
  }

  // 20 Hz: countdown transition, snapshots, end checks
  tick() {
    const t = now();
    for (const room of this.rooms.values()) {
      if (room.phase === 'countdown' && t >= room.race.startAt) {
        room.phase = 'racing';
        this.broadcastRoom(room);
      }
      if (room.phase === 'racing' || room.phase === 'countdown') {
        if (room.phase === 'racing') this.checkRaceEnd(room);
        if (!room.race) continue; // the race just ended
        const standings = room.phase === 'racing' ? this.standings(room) : [];
        const pos = new Map(standings.map((p, i) => [p.id, i + 1]));
        standings.forEach((p, i) => (p.rank = i + 1));
        const items = room.race.items;
        if (items && room.phase === 'racing') {
          items.tick(t, t - room.race.lastTick);
          this.flushItems(room);
        }
        room.race.lastTick = t;
        const players = [];
        for (const p of room.players.values()) {
          players.push({
            id: p.id,
            s: p.state,
            t: p.stateTime,
            c: p.connected ? 1 : 0,
            lap: p.tracker ? p.tracker.lap : 1,
            cp: p.tracker ? p.tracker.next : 1,
            pos: pos.get(p.id) || p.slot + 1,
            fin: p.finishTime || 0,
            pr: p.tracker ? Math.round(p.tracker.progress * 1000) / 1000 : 0,
          });
        }
        const snap = { t, players };
        const rk = items?.rocketStates();
        if (rk?.length) snap.rk = rk;
        this.io.to(room.code).volatile.emit('snap', snap);
      }
    }
  }

  cleanup() {
    const t = now();
    for (const room of [...this.rooms.values()]) {
      for (const p of [...room.players.values()]) {
        if (!p.connected && t - p.disconnectedAt > RECONNECT_GRACE_MS) this.removePlayer(room, p.id, 'timed out');
      }
      if (!this.rooms.has(room.code)) continue;
      const anyConnected = [...room.players.values()].some((p) => p.connected);
      if (!anyConnected) {
        if (!room.emptySince) room.emptySince = t;
        if (t - room.emptySince > ROOM_EMPTY_TTL_MS) {
          this.rooms.delete(room.code);
          this.log(`[room] ${room.code} removed (abandoned)`);
        }
      } else room.emptySince = 0;
    }
  }

  // --------------------------------------------------------------- views
  roomView(room) {
    return {
      code: room.code,
      phase: room.phase,
      hostId: room.hostId,
      settings: room.settings,
      raceNo: room.raceNo,
      startAt: room.race?.startAt || 0,
      results: room.race?.results || null,
      players: [...room.players.values()]
        .sort((a, b) => a.joinedAt - b.joinedAt)
        .map((p) => ({
          id: p.id,
          name: p.name,
          car: p.car,
          ready: p.ready || p.id === room.hostId,
          connected: p.connected,
          slot: p.slot,
          host: p.id === room.hostId,
          finishTime: p.finishTime,
          lastValid: p.lastValid ? { x: p.lastValid.x, y: p.lastValid.y, z: p.lastValid.z } : null,
          lap: p.tracker?.lap || 1,
          next: p.tracker?.next ?? 1,
        })),
    };
  }

  broadcastRoom(room) {
    this.io.to(room.code).emit('room:state', this.roomView(room));
  }
}

function connectedPlayers(room) {
  return [...room.players.values()].filter((p) => p.connected);
}

function nextSlot(room) {
  const used = new Set([...room.players.values()].map((p) => p.slot));
  let s = 0;
  while (used.has(s)) s++;
  return s;
}

function uniqueName(room, name, selfId) {
  const taken = new Set([...room.players.values()].filter((p) => p.id !== selfId).map((p) => p.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; i < 99; i++) {
    const n = `${name.slice(0, 13)} ${i}`;
    if (!taken.has(n.toLowerCase())) return n;
  }
  return name;
}

export function sanitizeSettings(s = {}) {
  return {
    track: TRACK_IDS.includes(s.track) ? s.track : TRACK_IDS[0],
    laps: clampInt(s.laps, MIN_LAPS, MAX_LAPS, 3),
    maxPlayers: clampInt(s.maxPlayers, 2, MAX_PLAYERS_LIMIT, 4),
    weather: s.weather === 'rain' ? 'rain' : 'clear',
    collisions: s.collisions !== false,
    items: s.items !== false, // power-up boxes on the track
    handling: s.handling === 'sim' ? 'sim' : 'arcade', // same for everyone in the room
  };
}

export { isValidCode };

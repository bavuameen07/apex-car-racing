// Apex Velocity game server: Express (static + API) and Socket.IO (multiplayer).
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { RoomManager, isValidCode } from './rooms.js';
import { RateLimiter } from './rateLimit.js';
import { loadEnv } from './env.js';
import { MAX_PLAYERS_LIMIT, SEND_RATE_HZ } from '../shared/protocol.js';
import { isSecretFile } from '../shared/secretFiles.js';

loadEnv();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';
// Public address of this server (used for invitation links). Set PUBLIC_URL
// yourself, or let the host provide it: Render sets RENDER_EXTERNAL_URL.
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
// Comma-separated list of extra browser origins allowed to connect (a client
// hosted somewhere else). Pages served by this server are always allowed.
const ALLOWED = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const QUIET = process.env.QUIET === '1';
const log = QUIET ? () => {} : (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

export function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

// A page that this very server served: the browser's Origin names the same host
// the request was sent to. That is every player of a hosted copy, whatever its
// address, so it needs no configuration. Another site's page (a different
// Origin) connecting to this server does not match and is checked below.
export function sameOrigin(origin, headers = {}) {
  if (!origin) return false;
  try {
    const host = new URL(origin).host.toLowerCase();
    const sent = [headers['x-forwarded-host'], headers.host]
      .filter(Boolean)
      .flatMap((h) => String(h).split(','))
      .map((h) => h.trim().toLowerCase());
    return sent.includes(host);
  } catch {
    return false;
  }
}

export function originAllowed(origin) {
  if (!origin) return true; // non-browser clients send no Origin
  if (ALLOWED.length) return ALLOWED.includes(origin) || (PUBLIC_URL && origin === PUBLIC_URL);
  // Default (no explicit list): allow localhost and private-network origins (LAN play / dev).
  try {
    const { hostname } = new URL(origin);
    return (
      hostname === 'localhost' || hostname === '127.0.0.1' || hostname.startsWith('192.168.') ||
      hostname.startsWith('10.') || /^172\.(1[6-9]|2\d|3[01])\./.test(hostname) ||
      (PUBLIC_URL && origin === PUBLIC_URL)
    );
  } catch {
    return false;
  }
}

export function createServer() {
  const app = express();
  app.disable('x-powered-by');
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: (origin, cb) => cb(null, originAllowed(origin)), methods: ['GET', 'POST'] },
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 5000,
    pingTimeout: 8000,
    connectionStateRecovery: { maxDisconnectionDuration: 0 },
  });
  const rooms = new RoomManager(io, { log });

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    // never hand out a key or credentials file, even if one ends up in the build
    if (isSecretFile(req.path)) return res.status(404).end();
    next();
  });

  app.get('/api/health', (req, res) => res.json({ ok: true, rooms: rooms.rooms.size, uptime: process.uptime() }));
  app.get('/api/info', (req, res) => {
    res.json({
      publicUrl: PUBLIC_URL || null,
      // home-network addresses only matter (and are only shown) when not hosted publicly
      lanIps: PUBLIC_URL ? [] : lanAddresses(),
      lanUrls: PUBLIC_URL ? [] : lanAddresses().map((ip) => `http://${ip}:${PORT}`),
      port: PORT,
      maxPlayers: MAX_PLAYERS_LIMIT,
    });
  });
  app.get('/api/room/:code', (req, res) => {
    const code = String(req.params.code || '').toUpperCase();
    if (!isValidCode(code)) return res.status(400).json({ ok: false, error: 'Invalid room code' });
    const room = rooms.getRoom(code);
    if (!room) return res.status(404).json({ ok: false, error: 'Room not found' });
    res.json({ ok: true, code, players: room.players.size, maxPlayers: room.settings.maxPlayers, phase: room.phase, track: room.settings.track });
  });

  // Production: serve the built client and fall back to index.html for SPA routes.
  const dist = path.resolve(__dirname, '../dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { maxAge: '1h', index: false, dotfiles: 'ignore' }));
    app.get(/^(?!\/api|\/socket\.io).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    app.get('/', (req, res) => res.type('text').send('Game server running. Build the client with "npm run build" or use the Vite dev server.'));
  }

  io.use((socket, next) => {
    const h = socket.handshake.headers;
    if (!sameOrigin(h.origin, h) && !originAllowed(h.origin)) return next(new Error('Origin not allowed'));
    next();
  });

  io.on('connection', (socket) => {
    const limiter = new RateLimiter({ events: 25, burst: 40 });
    const stateLimiter = new RateLimiter({ events: SEND_RATE_HZ * 2, burst: SEND_RATE_HZ * 3 });
    let room = null;
    let player = null;

    const guard = (fn) => (...args) => {
      const ack = typeof args[args.length - 1] === 'function' ? args.pop() : () => {};
      if (!limiter.take()) return ack({ ok: false, error: 'Too many requests, slow down' });
      try {
        fn(args[0] ?? {}, ack);
      } catch (err) {
        log('[error]', err);
        ack({ ok: false, error: 'Server error' });
      }
    };

    const attach = (r, p) => {
      room = r;
      player = p;
      socket.join(r.code);
      p.socketId = socket.id;
      p.connected = true;
      p.disconnectedAt = 0;
    };

    const detach = () => {
      if (room) socket.leave(room.code);
      room = null;
      player = null;
    };

    socket.on('time:ping', (t0, ack) => {
      if (typeof ack === 'function' && limiter.take()) ack({ t0, ts: Date.now() });
    });

    socket.on('room:create', guard((data, ack) => {
      if (room) rooms.removePlayer(room, player.id, 'left');
      detach();
      const r = rooms.createRoom(data.settings || {});
      const p = rooms.addPlayer(r, socket, { name: data.name, car: data.car });
      attach(r, p);
      log(`[room] ${r.code}: ${p.name} created (host)`);
      ack({ ok: true, playerId: p.id, token: p.token, room: rooms.roomView(r) });
      rooms.broadcastRoom(r);
    }));

    socket.on('room:join', guard((data, ack) => {
      const code = String(data.code || '').toUpperCase().trim();
      if (!isValidCode(code)) return ack({ ok: false, error: 'Invalid room code' });
      const r = rooms.getRoom(code);
      if (!r) return ack({ ok: false, error: 'Room not found. Check the code or ask the host for a new invite.' });

      // Reconnect with session token?
      if (typeof data.token === 'string' && data.token.length > 10) {
        const existing = [...r.players.values()].find((p) => p.token === data.token);
        if (existing) {
          if (existing.connected && existing.socketId !== socket.id) {
            // duplicate session: newest wins, old tab is told why
            const old = io.sockets.sockets.get(existing.socketId);
            old?.emit('session:replaced');
            old?.leave(r.code);
          }
          if (room && room !== r) rooms.removePlayer(room, player.id, 'left');
          attach(r, existing);
          log(`[room] ${r.code}: ${existing.name} reconnected`);
          ack({ ok: true, playerId: existing.id, token: existing.token, room: rooms.roomView(r), rejoined: true });
          rooms.broadcastRoom(r);
          // back in a running race: collect and be hit again, and get the current item state
          if (!existing.finishTime) r.race?.items?.setActive(existing.id, true);
          rooms.itemSync(r, socket);
          return;
        }
      }
      if (r.phase !== 'lobby') return ack({ ok: false, error: 'A race is in progress in this room. Wait for it to finish.' });
      if (r.players.size >= r.settings.maxPlayers) return ack({ ok: false, error: `Room is full (${r.settings.maxPlayers}/${r.settings.maxPlayers})` });
      if (room) rooms.removePlayer(room, player.id, 'left');
      detach();
      const p = rooms.addPlayer(r, socket, { name: data.name, car: data.car });
      attach(r, p);
      log(`[room] ${r.code}: ${p.name} joined`);
      ack({ ok: true, playerId: p.id, token: p.token, room: rooms.roomView(r) });
      rooms.broadcastRoom(r);
    }));

    socket.on('room:leave', guard((data, ack) => {
      if (room && player) rooms.removePlayer(room, player.id, 'left');
      detach();
      ack({ ok: true });
    }));

    const needRoom = (fn) => guard((data, ack) => {
      if (!room || !player || !room.players.has(player.id)) return ack({ ok: false, error: 'You are not in a room' });
      if (player.socketId !== socket.id) return ack({ ok: false, error: 'Session moved to another tab' });
      fn(data, ack);
    });

    socket.on('room:settings', needRoom((data, ack) => {
      const err = rooms.setSettings(room, player.id, data);
      ack(err ? { ok: false, error: err } : { ok: true });
    }));
    socket.on('player:update', needRoom((data, ack) => {
      const err = rooms.updatePlayer(room, player.id, data);
      ack(err ? { ok: false, error: err } : { ok: true });
    }));
    socket.on('race:start', needRoom((data, ack) => {
      const err = rooms.startRace(room, player.id);
      ack(err ? { ok: false, error: err } : { ok: true });
    }));
    socket.on('room:lobby', needRoom((data, ack) => {
      const err = rooms.returnToLobby(room, player.id);
      ack(err ? { ok: false, error: err } : { ok: true });
    }));
    socket.on('race:respawn', needRoom((data, ack) => {
      rooms.grantRespawn(room, player);
      ack({ ok: true });
    }));
    socket.on('item:use', needRoom((data, ack) => {
      const err = rooms.useItem(room, player);
      ack(err ? { ok: false, error: err } : { ok: true });
    }));

    // High-frequency state stream (no ack).
    socket.on('st', (arr) => {
      if (!room || !player || player.socketId !== socket.id) return;
      if (!stateLimiter.take()) return;
      rooms.handleState(room, player, arr);
    });

    // Collision notification relayed to the other driver (for sparks/sound/shake).
    socket.on('hit', (data) => {
      if (!room || !player || !limiter.take()) return;
      if (!room.settings.collisions) return;
      const target = data && typeof data.id === 'string' ? room.players.get(data.id) : null;
      const strength = Number(data?.s);
      if (!target || !Number.isFinite(strength)) return;
      const a = player.lastValid;
      const b = target.lastValid;
      if (!a || !b || Math.hypot(a.x - b.x, a.z - b.z) > 12) return; // must actually be close
      io.to(target.socketId).emit('hit', { from: player.id, s: Math.min(30, Math.max(0, strength)) });
    });

    socket.on('disconnect', (reason) => {
      if (room && player && player.socketId === socket.id) {
        player.connected = false;
        player.disconnectedAt = Date.now();
        room.race?.items?.setActive(player.id, false); // a ghost car neither collects nor gets hit
        log(`[room] ${room.code}: ${player.name} disconnected (${reason})`);
        if (room.hostId === player.id) {
          // hand host to a connected player, if any
          const next = [...room.players.values()].find((p) => p.connected);
          if (next) {
            room.hostId = next.id;
            next.ready = true;
          }
        }
        if (room.phase === 'racing') rooms.checkRaceEnd(room);
        rooms.broadcastRoom(room);
      }
    });
  });

  return { app, server, io, rooms };
}

// Run directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { server } = createServer();
  // If the port is busy (e.g. an old server still shutting down during a dev
  // restart), retry for a while, then exit loudly instead of lingering unbound.
  let attempts = 0;
  const MAX_ATTEMPTS = 20;
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempts < MAX_ATTEMPTS) {
      attempts++;
      if (attempts === 1) console.warn(`  Port ${PORT} is in use, waiting for it to become free...`);
      setTimeout(() => server.listen(PORT, HOST), 1000);
      return;
    }
    console.error(
      err.code === 'EADDRINUSE'
        ? `\n  ERROR: port ${PORT} is still in use by another program.\n  Close the other game server (or set PORT=xxxx in .env) and start again.\n`
        : `\n  ERROR: could not start the game server: ${err.message}\n`,
    );
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    console.log('\n  APEX VELOCITY game server');
    console.log(`  Local:     http://localhost:${PORT}`);
    for (const ip of lanAddresses()) console.log(`  LAN/WiFi:  http://${ip}:${PORT}`);
    if (PUBLIC_URL) console.log(`  Public:    ${PUBLIC_URL}`);
    if (ALLOWED.length) console.log(`  Also accepting pages from: ${ALLOWED.join(', ')}`);
    if (!fs.existsSync(path.resolve(__dirname, '../dist'))) console.log('  (client not built: run "npm run build", or use "npm run dev")');
    console.log('');
  });
  const shutdown = () => {
    console.log('Shutting down...');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
  process.on('uncaughtException', (e) => {
    console.error('[uncaughtException]', e);
    // never keep running as a zombie that accepts no connections
    if (!server.listening) process.exit(1);
  });
}

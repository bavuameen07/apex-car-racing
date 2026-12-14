// Socket.IO client singleton with server clock synchronisation.
import { io } from 'socket.io-client';

// In dev the Vite server proxies /socket.io to the game server, so same-origin works
// for localhost and LAN. VITE_SERVER_URL can point the client at a separate server.
const SERVER_URL = import.meta.env.VITE_SERVER_URL || undefined;

let socket = null;
const clock = { offset: 0, rtt: 0, samples: [] };

export function getSocket() {
  if (socket) return socket;
  socket = io(SERVER_URL, {
    autoConnect: true,
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
    timeout: 8000,
    transports: ['websocket', 'polling'],
  });
  socket.on('connect', () => {
    clock.samples = [];
    syncClock();
  });
  setInterval(() => socket.connected && syncClock(), 2000);
  return socket;
}

function syncClock() {
  const t0 = Date.now();
  socket.timeout(3000).emit('time:ping', t0, (err, res) => {
    if (err || !res) return;
    const t1 = Date.now();
    const rtt = t1 - t0;
    const offset = res.ts - (t0 + rtt / 2);
    clock.samples.push({ rtt, offset });
    if (clock.samples.length > 10) clock.samples.shift();
    // trust the lowest-RTT samples most
    const best = [...clock.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 4);
    clock.offset = best.reduce((s, x) => s + x.offset, 0) / best.length;
    clock.rtt = rtt;
  });
}

export const serverNow = () => Date.now() + clock.offset;
export const getPing = () => Math.round(clock.rtt);

// Emit with acknowledgement and timeout. Resolves {ok, error, ...}.
export function request(event, data = {}, ms = 6000) {
  const s = getSocket();
  return new Promise((resolve) => {
    if (!s.connected) {
      // wait briefly for the connection
      const timer = setTimeout(() => resolve({ ok: false, error: 'Cannot reach the game server. Is it running?' }), ms);
      s.once('connect', () => {
        clearTimeout(timer);
        s.timeout(ms).emit(event, data, (err, res) => resolve(err ? { ok: false, error: 'Server did not respond' } : res));
      });
      return;
    }
    s.timeout(ms).emit(event, data, (err, res) => resolve(err ? { ok: false, error: 'Server did not respond' } : res));
  });
}

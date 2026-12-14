# Apex Velocity — 3D multiplayer browser racing

React + React Three Fiber + Three.js front end, Rapier vehicle physics, and a Node.js
(Express + Socket.IO) server that owns rooms and race results.

## Quick start

```bash
npm install
npm run build     # build the client into dist/
npm start         # one Node server on port 3001 serves the game + multiplayer
```

Open <http://localhost:3001>.

For development with hot reload: `npm run dev`. This starts the game server on 3001 and Vite
on 5173 (Vite proxies `/socket.io` and `/api` to the server). Open <http://localhost:5173>.

## Playing with friends

### Same Wi-Fi (LAN)

1. On the host computer: `npm run build && npm start`. The console prints addresses like
   `LAN/WiFi: http://192.168.1.132:3001`.
2. Open the game, go to **Multiplayer → Create room**.
3. The lobby shows two links. Send your friends the **Same Wi-Fi (LAN) link**, or just tell
   them the 6-letter room code. `localhost` links only work on the host computer itself.
4. Friends open the link on their computers, pick a car and press **Ready**. The host presses **Start race**.

**Windows Firewall:** the first time Node.js listens on the network, Windows asks whether to
allow it. Tick **Private networks**. If you dismissed that prompt, run this once in an
Administrator PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Apex Velocity 3001" -Direction Inbound -Protocol TCP -LocalPort 3001 -Action Allow -Profile Private
```

Also make sure your Wi-Fi network is set to *Private*, not *Public*, in Windows settings.
Using `npm run dev` instead? Then share port **5173**, and allow that port too.

### Over the internet

Remote players cannot reach `localhost` or a LAN IP. The server must run somewhere with a public address:

- **A VPS or cloud VM** (any Node 18+ host): copy the project, run `npm ci && npm run build && npm start`,
  and put it behind a reverse proxy with HTTPS (Caddy or nginx). WebSockets need to be
  forwarded; Caddy does this automatically: `race.example.com { reverse_proxy localhost:3001 }`.
- **A PaaS** that supports long-lived WebSockets (Render, Railway, Fly.io): build command
  `npm ci && npm run build`, start command `npm start`. The platform sets `PORT`.
- **A quick test from home:** a tunnel such as `cloudflared tunnel --url http://localhost:3001`
  gives you a temporary public HTTPS URL.

Then set the environment (copy `.env.example` to `.env`):

```
PUBLIC_URL=https://race.example.com          # used for invitation links
ALLOWED_ORIGINS=https://race.example.com     # CORS / Socket.IO origin allow-list
```

Invitation links then look like `https://race.example.com/multiplayer/ABC123`. On HTTPS
the browser uses secure WebSockets (`wss://`) automatically. If you host the client
separately from the server, build the client with `VITE_SERVER_URL=https://your-server`.

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake, hold when stopped to reverse |
| A D / ← → | Steer |
| Space | Handbrake (drift) |
| Shift / N | Nitro |
| C | Camera: chase / far / hood / bumper |
| R | Reset car onto the track |
| M | Mute |
| Esc | Pause menu |

Gamepads use the standard mapping: stick steers, RT throttle, LT brake, A handbrake, X/RB nitro.

## Game modes

- **Quick Race:** you against 1–7 AI drivers that use the same physics and inputs as you.
- **Time Trial:** the best lap per track and car is saved locally.
- **Practice:** unlimited laps.
- **Private Multiplayer / Friends Racing:** 2–8 players in a private room, by invite link or code.

Five tracks: Metro Expressway (city highway, day), Alpine Pass (mountain road),
Neon Circuit (night city), Grand Prix Ring (racing circuit), Coastal Highway (sunset).
Optional rain is available in every mode.

## Architecture

```
shared/        track geometry, car specs, protocol (used by BOTH client and server)
server/        Express + Socket.IO: rooms, lobby, race state, validation, rate limiting
src/game/      RaceSession (game loop), physics/ (Rapier vehicle), ai/, world/, car/, fx/
src/net/       socket client, clock sync, snapshot interpolation, multiplayer store
src/audio/     procedural Web Audio engine
src/ui/        menus, lobby, HUD
tests/         headless physics, track, multiplayer and browser tests
```

**Physics:** each car is a Rapier rigid body driven by Rapier's raycast vehicle controller:
4-wheel suspension, tyre friction, a power-limited engine with gearbox, aerodynamic drag and
downforce, speed-sensitive steering, handbrake and power-oversteer drifting, off-track grip loss,
anti-flip stabilisation and damage. It runs on a fixed 60 Hz timestep with render interpolation.
The physics runs on the Rapier engine directly (the engine React Three Rapier wraps) so the identical
vehicle code also runs in headless Node tests.

**Multiplayer:** clients simulate their own car (instant response) and stream state at 20 Hz. The
server is authoritative for everything that decides a race:

- It rejects impossible movement (speed/teleport checks per car spec) and corrects the client.
- It holds cars on the grid during the countdown.
- It computes checkpoints, laps, positions and finish order from validated positions with its own clock.
- It broadcasts 20 Hz snapshots.

Remote cars are rendered 110 ms in the past with Hermite interpolation (brief extrapolation if
packets are late), so they move smoothly without teleporting. Remote cars are kinematic colliders
in your physics world, so contact is physical. Hits are relayed so both drivers get sparks, sound and camera shake.
Disconnected players keep their slot for 60 s and rejoin automatically (session token per tab).
If the same session is opened twice (for example a duplicated browser tab), the newest one takes over and the old tab is told why. Abandoned rooms are removed after 2 minutes.

## Tests

```bash
npm test                          # tracks + headless physics + server end-to-end
npm start                         # then, in another terminal:
node tests/browser.smoke.mjs      # drives the real game in Chrome, saves screenshots to test-results/
node tests/browser.multiplayer.mjs  # two separate browser sessions race each other
```

## Honest limitations

- **3D assets are procedural.** No licensed car or environment models were available offline, so the
  cars are generated from per-style profiles (extruded bodies with wheel arches, glass, lights, wings,
  multi-part wheels, clearcoat paint). Buildings, trees and mountains are stylised instanced geometry.
  To use real models, put licensed GLB files at `public/models/cars/<carId>.glb`
  (`vortex`, `raptor`, `titan`, `aero`, `nova`). They are picked up automatically, scaled to the car,
  and the procedural wheels keep animating.
- **There is no cockpit interior,** so the first-person options are hood and bumper cameras.
- **Audio is synthesised** with the Web Audio API (engine harmonics follow RPM and load, turbo, tyres,
  wind, impacts, UI), not recorded samples. That is why Howler.js is not used.
- **Motion blur** is a speed-driven radial blur (post effect), not per-object velocity blur.
- **The server validates but does not re-simulate physics.** It is authoritative for race results and
  rejects impossible movement, but a modified client could still drive slightly better than physics
  allows within those speed limits.
- **Tracks are flat.** Elevation is scenery, not road gradient.

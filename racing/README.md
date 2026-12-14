# Apex Velocity — 3D multiplayer arcade racing in the browser

Race friends in private rooms, on a computer or a phone. Seven tracks, seven cars,
power-ups, drift boosts and jumps. React + React Three Fiber + Three.js front end,
Rapier vehicle physics, and a Node.js (Express + Socket.IO) server that owns rooms,
race results and every power-up.

## Quick start

```bash
npm install
npm run build     # build the client into dist/
npm start         # one Node server on port 3001 serves the game + multiplayer
```

Open <http://localhost:3001>.

For development with hot reload: `npm run dev`. This starts the game server on 3001 and Vite
on 5173 (Vite proxies `/socket.io` and `/api` to the server). Open <http://localhost:5173>.
Run either `npm run dev` or `npm start`, not both: they share port 3001.

## What is in the game

- **Modes:** Quick Race against 1–7 AI drivers, Time Trial (best lap saved per track and car),
  Practice, and private multiplayer rooms for 2–8 players.
- **Tracks:** Metro Expressway, Alpine Pass, Neon Circuit (night), Grand Prix Ring,
  Coastal Highway (sunset), **Sunny Bay** (beach: sand and tarmac, two jumps) and
  **Dusty Canyon** (dirt, tarmac, a mud hole, two jumps). Optional rain everywhere.
- **Cars:** five sports cars, the **Dune Hopper** buggy and the **Brute 4x4** pickup. The last
  two lose far less grip and speed on sand, dirt and mud.
- **Handling:** Arcade by default (grippy, forgiving, light damage, drift boost).
  Simulation is one switch away in the race setup, in Settings and in the room settings.
- **Power-ups:** drive through a `?` box for a random item, shown as a roulette in the item slot.

| Item | What it does |
| --- | --- |
| Turbo | A hard shove of speed for a few seconds |
| Rocket | Flies up the road and spins out the first car it reaches |
| Cannonball | Rolls up the road bouncing off the walls; knocks out and damages the car it hits |
| Oil Slick | Dropped behind you; whoever drives over it spins |
| Sticky Slime | Dropped behind you; whoever drives into it crawls for a few seconds |
| Shield | Blocks the next thing that would hit you |

The odds lean with race position: leaders see more traps and shields, the back of the field
more ways to catch up. Every item can come up in every position.

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake, hold when stopped to reverse |
| A D / ← → | Steer |
| Space | Handbrake: hold through a corner to drift, release for a **drift boost** |
| Shift / N | Nitro |
| F / X | Use the power-up in your item slot |
| E / Q | Shift up / down (only with the Manual gearbox; Automatic is the default) |
| C | Camera: chase / far / hood / bumper |
| R | Reset car onto the track |
| M | Mute |
| Esc | Pause menu |

Gamepad (standard mapping): stick steers, RT throttle, LT brake, A/B handbrake, X/RB nitro, Y/LB power-up.

**Phones and tablets:** on-screen controls appear automatically. A steering slider under the
left thumb, BRAKE, DRIFT and NITRO under the right, and you tap the item slot to use a
power-up. The car accelerates by itself (switch off under Settings → Auto accelerate to get
a gas pedal). Races are played in landscape; the menus work either way.

## Playing with friends

### Same Wi-Fi (LAN)

1. On the host computer: `npm run build && npm start`. The console prints addresses like
   `LAN/WiFi: http://192.168.1.20:3001`.
2. Open the game, go to **Multiplayer**, choose your car and press **Create room**.
3. The lobby shows two links. Send your friends the **Same Wi-Fi (LAN) link**, or tell them
   the 6-letter room code. `localhost` links only work on the host computer itself.
4. Friends open the link on a computer or phone, pick a car and press **Ready**. The host presses **Start race**.

**Windows Firewall:** the first time Node.js listens on the network, Windows asks whether to
allow it. Tick **Private networks**. If you dismissed that prompt, run this once in an
Administrator PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Apex Velocity 3001" -Direction Inbound -Protocol TCP -LocalPort 3001 -Action Allow -Profile Private
```

Also make sure your Wi-Fi network is set to *Private*, not *Public*, in Windows settings.
Using `npm run dev` instead? Then share port **5173**, and allow that port too.

### Over the internet

Remote players cannot reach `localhost` or a home-network address. The server has to run
somewhere with a public address. It needs no configuration there: pages served by the server
itself are always allowed to connect, and on HTTPS the browser uses secure WebSockets
automatically.

- **Render (blueprint included):** the repository root contains `render.yaml`. Click the
  **Deploy to Render** button in the [top-level README](../README.md), or in Render choose
  *New → Blueprint* and pick this repository; press **Apply** and it builds and starts the game.
  Invitation links use the address Render assigns, and every push to `main` redeploys. On the
  free plan the service sleeps when nobody is using it, so the first visit after a pause takes
  up to a minute to wake it. The region is set in `render.yaml`.
- **Any other Node host (VPS, Railway, Fly.io…):** Node 22.12 or newer. Build with
  `npm ci --include=dev && npm run build` (the build tool is a development package), start
  with `npm start`. The host must forward WebSockets; the platform sets `PORT`.
- **A quick test from home:** a tunnel such as `cloudflared tunnel --url http://localhost:3001`
  gives you a temporary public HTTPS address.

Optional settings (copy `.env.example` to `.env`, or set them on the host):

```
PUBLIC_URL=https://race.example.com        # address used in invitation links (Render sets this itself)
ALLOWED_ORIGINS=https://other-site.example # only if the client is hosted on a different site than the server
```

If you do host the client separately, build it with `VITE_SERVER_URL=https://your-server`.

## Graphics and frame rate

- **Quality → Auto** (default) lowers resolution first and effects second until the game holds
  60 FPS, judging by the typical frame so one hiccup does not trigger it. It remembers the
  level for the device, and every fourth race tries one level better. Fixed Low / Medium / High / Ultra are also available.
- **Frame rate → Smooth** (default) draws evenly spaced frames at 60 FPS or just above: on a
  120/144/165 Hz screen that is every second refresh (60/72/82 FPS). **Maximum** draws every refresh.
- All shaders are compiled during the loading screen, so nothing compiles mid-race.

## Architecture

```
shared/        tracks, surfaces, cars, item rules, protocol (used by BOTH client and server)
server/        Express + Socket.IO: rooms, lobby, race state, items, validation, rate limiting
src/game/      RaceSession (game loop), physics/ (Rapier vehicle), ai/, world/, car/, fx/
src/net/       socket client, clock sync, snapshot interpolation, multiplayer store
src/audio/     procedural Web Audio engine
src/ui/        menus (picture cards), lobby, HUD, touch controls
scripts/       dev runner, make-thumbs (photographs tracks and cars for the menu cards)
tests/         headless rules, physics, multiplayer and browser tests
```

**Physics:** each car is a Rapier rigid body driven by Rapier's raycast vehicle controller:
4-wheel suspension, tyre friction, a power-limited engine with gearbox, drag and downforce,
speed-sensitive steering, handbrake drifting, surface grip (tarmac, dirt, sand, mud), jumps,
self-righting and damage. Fixed 60 Hz timestep with render interpolation. The physics runs on
the Rapier engine directly, so the identical vehicle code also runs in headless Node tests.

**Multiplayer:** clients simulate their own car (instant response) and stream state at 20 Hz. The
server is authoritative for everything that decides a race:

- It rejects impossible movement (speed/teleport checks per car) and corrects the client.
- It holds cars on the grid during the countdown.
- It computes checkpoints, laps, positions and finish order from validated positions with its own clock.
- It owns the power-ups: which box gives what, where slicks and slime lie, where rockets and
  cannonballs are, and who was hit. Clients only display that and apply hits to their own car.

Remote cars are rendered 110 ms in the past with Hermite interpolation, so they move smoothly.
They are kinematic colliders in your physics world, so contact is physical.
Disconnected players keep their slot for 60 s and rejoin automatically (session token per tab).
If the same session is opened twice, the newest one takes over and the old tab is told why.
Abandoned rooms are removed after 2 minutes.

## Tests

```bash
npm test                              # tracks + item rules + headless physics + server end-to-end
npm start                             # then, in another terminal:
node tests/browser.smoke.mjs          # drives the real game in Chrome, saves screenshots to test-results/
node tests/browser.multiplayer.mjs    # two separate browser sessions race each other, power-ups in sync
node tests/browser.mobile.mjs         # emulated phone: layouts fit, multi-touch driving works
node tests/browser.hosted.mjs         # starts its own server: a public-style address connects with no setup
CAPPED=1 node tests/browser.bench.mjs # frame rate on every track
node scripts/make-thumbs.mjs          # retake the menu pictures (then build again)
```

The browser tests need Google Chrome and a GPU.

## Honest limitations

- **3D assets are procedural.** No licensed car or environment models were available, so cars are
  generated from per-style profiles and scenery is stylised instanced geometry. To use real models,
  put licensed GLB files at `public/models/cars/<carId>.glb`
  (`vortex`, `raptor`, `titan`, `aero`, `nova`, `hopper`, `brute`). They are picked up automatically.
- **There is no cockpit interior,** so the first-person options are hood and bumper cameras.
- **Audio is synthesised** with the Web Audio API, not recorded samples.
- **Motion blur** is a speed-driven radial blur (post effect), not per-object velocity blur.
- **The server validates but does not re-simulate physics.** It decides results and power-ups and
  rejects impossible movement, but a modified client could still drive slightly better than physics
  allows within the speed limits, or ignore a spin-out on its own car.
- **Tracks are flat apart from the jump ramps.** Hills and mountains are scenery.
- **Phone support was tested in Chrome's phone emulation,** not yet on a physical phone.
- **Hosting on Render is set up but was not test-deployed from here.** The CI check on GitHub
  builds and starts the game on Linux with Render's commands, which covers the build and start.
- **Never put key or password files in `public/`.** That folder is served to every player. The
  build refuses to run if it finds one there, and such files are ignored by git.

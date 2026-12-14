// RaceSession: the game loop outside React. Owns physics, local/AI/remote cars,
// race logic, networking and feeds audio/HUD/visual effects.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CARS, getCar } from '../../shared/cars.js';
import { getTrackDef } from '../../shared/tracks.js';
import { buildTrack, gridSlot, respawnPose, ProgressTracker, sampleAt, nearest } from '../../shared/trackMath.js';
import { ItemWorld, itemBoxes, ITEMS, ITEM_CFG } from '../../shared/items.js';
import { getSurface } from '../../shared/surfaces.js';
import { applySurface } from './physics/surface.js';
import { ST, FLAG, SEND_RATE_HZ, COUNTDOWN_MS, INTERP_DELAY_MS } from '../../shared/protocol.js';
import { PhysicsWorld, FIXED_DT } from './physics/PhysicsWorld.js';
import { Vehicle, rotate } from './physics/Vehicle.js';
import { AIDriver } from './ai/AIDriver.js';
import { input } from '../input/Input.js';
import { audio } from '../audio/AudioEngine.js';
import { RemoteBuffer } from '../net/RemoteBuffer.js';
import { getSocket, serverNow, getPing } from '../net/socket.js';
import { netBus } from '../net/multiplayer.js';
import { getSettings } from '../state/settings.js';

let rapierPromise = null;
export function loadRapier() {
  if (!rapierPromise) rapierPromise = RAPIER.init({}).then(() => RAPIER);
  return rapierPromise;
}

const AI_NAMES = ['Kade Mercer', 'Rin Sato', 'Lena Voss', 'Marco Bellini', 'Ayo Okafor', 'Sven Dahl', 'Priya Nair'];
const tmpV = new THREE.Vector3();

function makeRender() {
  return {
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    steer: 0,
    wheelSpin: [0, 0, 0, 0],
    suspension: [0.2, 0.2, 0.2, 0.2],
    brake: false,
    nitro: false,
    skid: 0,
    damage: 0,
    speed: 0,
    rpm: 900,
    throttle: 0,
    reverse: false,
    visible: true,
    contacts: [true, true, true, true],
    loose: false, // on dirt / sand / mud / off the road: throws dust
    dust: null, // dust colour of the surface under the car
    shield: false,
    grounded: true,
  };
}

export class RaceSession {
  constructor(opts) {
    this.opts = opts;
    this.mode = opts.mode; // practice | quick | timetrial | multiplayer
    this.mp = opts.mode === 'multiplayer';
    this.track = buildTrack(getTrackDef(opts.trackId));
    this.totalLaps = this.mode === 'practice' ? 999 : opts.laps;
    this.physics = new PhysicsWorld(opts.RAPIER, this.track);
    // dust thrown up off the road depends on what the land is made of
    this.groundDust = { beach: '#d6bb86', canyon: '#b48c5e', coast: '#c9b98a', mountain: '#9a9a8c' }[this.track.def.scenery] || '#a8a595';
    this.weather = opts.weather || 'clear';
    this.rain = this.weather === 'rain';
    this.arcade = opts.handling !== 'sim'; // arcade handling is the default
    this.listeners = new Map();
    this.cars = []; // all car entries (local, ai, remote)
    this.fx = []; // queued one-shot effects for particle systems (sparks, bursts)
    this.fxSmoke = []; // queued soft puffs (dust, smoke)
    this.shake = 0;
    this.paused = false;
    this.disposed = false;
    this.messages = [];
    this.results = null;
    this.bestLap = 0;
    this.lastLap = 0;
    this.lapStart = 0;
    this.sendAcc = 0;
    this.seq = 0;
    this.hitCooldown = 0;
    this.finishedAt = 0;
    this.localPlace = 0;
    this.serverLap = 1;
    this.unsub = [];

    // ------------------------------------------------- local player car
    const spec = getCar(opts.carId);
    let pose;
    if (this.mp) {
      pose = opts.rejoinPose ? respawnPose(this.track, opts.rejoinPose.x, opts.rejoinPose.z) : gridSlot(this.track, opts.slot || 0);
    } else {
      pose = gridSlot(this.track, this.mode === 'quick' ? opts.aiCount : 0);
    }
    const vehicle = new Vehicle(opts.RAPIER, this.physics.world, spec, pose);
    vehicle.arcade = this.arcade;
    this.local = {
      id: opts.playerId || 'local',
      name: opts.playerName,
      spec,
      kind: 'local',
      vehicle,
      tracker: new ProgressTracker(this.track, this.totalLaps),
      render: makeRender(),
      prev: { p: new THREE.Vector3(pose.x, pose.y, pose.z), q: new THREE.Quaternion() },
      cur: { p: new THREE.Vector3(pose.x, pose.y, pose.z), q: new THREE.Quaternion() },
      position: (this.mp ? opts.slot || 0 : this.mode === 'quick' ? opts.aiCount : 0) + 1,
      finished: false,
      finishTime: 0,
      connected: true,
    };
    this.local.tracker.update(pose.x, pose.z, 0);
    if (opts.rejoinProgress) {
      this.local.tracker.lap = opts.rejoinProgress.lap;
      this.local.tracker.next = opts.rejoinProgress.next;
    }
    this.snapshotBody(this.local);
    this.local.prev.p.copy(this.local.cur.p);
    this.local.prev.q.copy(this.local.cur.q);
    this.cars.push(this.local);

    // --------------------------------------------------- AI opponents
    if (this.mode === 'quick') {
      const n = Math.min(opts.aiCount || 5, 7);
      for (let i = 0; i < n; i++) {
        const aiSpec = CARS[(i + 1 + CARS.indexOf(spec)) % CARS.length];
        const g = gridSlot(this.track, i);
        const v = new Vehicle(opts.RAPIER, this.physics.world, aiSpec, g);
        v.arcade = this.arcade;
        const skill = 0.86 + ((n - i) / n) * 0.12; // front of the grid = strongest
        const entry = {
          id: `ai${i}`,
          name: AI_NAMES[i % AI_NAMES.length],
          spec: aiSpec,
          kind: 'ai',
          vehicle: v,
          driver: new AIDriver(this.track, v, { skill: Math.min(1.02, skill), laneOffset: ((i % 3) - 1) * 0.5 }),
          tracker: new ProgressTracker(this.track, this.totalLaps),
          render: makeRender(),
          prev: { p: new THREE.Vector3(), q: new THREE.Quaternion() },
          cur: { p: new THREE.Vector3(), q: new THREE.Quaternion() },
          position: i + 1,
          finished: false,
          finishTime: 0,
          connected: true,
        };
        entry.tracker.update(g.x, g.z, 0);
        this.snapshotBody(entry);
        entry.prev.p.copy(entry.cur.p);
        entry.prev.q.copy(entry.cur.q);
        this.cars.push(entry);
      }
    }

    // ----------------------------------------------------------- timing
    this.clock = this.mp ? serverNow : () => Date.now();
    // single player: the countdown starts once the 3D view has rendered (begin())
    this.startAt = this.mp ? opts.startAt : Infinity;
    this.phase = this.clock() >= this.startAt ? 'racing' : 'countdown';
    this.lastCountdown = null;
    this.lapStart = 0;

    // hud data (read every frame by the HUD, never triggers React renders)
    this.hud = {
      speed: 0, rpm: 0, gear: 1, nitro: 1, lap: 1, totalLaps: this.totalLaps, position: 1, totalCars: this.cars.length,
      raceTime: 0, lapTime: 0, bestLap: 0, lastLap: 0, countdown: null, wrongWay: false, finished: false,
      damage: 0, ping: 0, standings: [], redline: spec.redline, gears: spec.gears, nitroActive: false, offroad: false,
      item: null, itemReady: false, shield: 0, drift: 0, surface: 'tarmac', items: false,
    };

    // power-ups (time trial never has them: the clock must be a fair comparison)
    this.items = null;
    this.itemWorld = null;
    this.itemClock = 0;
    this.itemBtn = false;
    if (opts.items && this.mode !== 'timetrial') this.setupItems();

    if (this.mp) this.wireNetwork();
    // gearbox: automatic (default) or manual with Q / E
    vehicle.manual = getSettings().gearbox === 'manual';
    this.keyUnsubs = [
      input.on('KeyR', () => this.respawn()),
      input.on('KeyE', () => vehicle.manual && vehicle.shift(1)),
      input.on('KeyQ', () => vehicle.manual && vehicle.shift(-1)),
    ];
    audio.startPlayerCar(spec);
    audio.setAmbient(getTrackDef(opts.trackId).scenery, this.weather === 'rain');
    for (const c of this.cars) if (c.kind === 'ai') audio.addRemote(c.id, c.spec);
  }

  begin() {
    if (!this.mp && this.startAt === Infinity) this.startAt = Date.now() + COUNTDOWN_MS;
  }

  on(ev, fn) {
    if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
    this.listeners.get(ev).add(fn);
    return () => this.listeners.get(ev)?.delete(fn);
  }
  emit(ev, d) {
    this.listeners.get(ev)?.forEach((fn) => fn(d));
  }

  message(text, kind = 'info', ms = 2500) {
    this.messages.push({ id: Math.random(), text, kind, until: performance.now() + ms });
    this.emit('messages', this.messages);
  }

  // --------------------------------------------------------- networking
  wireNetwork() {
    const sock = getSocket();
    this.sock = sock;
    this.remotes = new Map();
    this.unsub.push(
      netBus.on('snap', (snap) => this.onSnap(snap)),
      netBus.on('race:correct', (c) => {
        const v = this.local.vehicle;
        const q = v.body.rotation();
        const f = rotate(q, 0, 0, 1);
        const yaw = c.yaw ?? Math.atan2(f.x, f.z);
        v.reset({ x: c.x, y: c.y + 0.3, z: c.z, yaw });
        this.snapshotBody(this.local);
        this.local.prev.p.copy(this.local.cur.p);
        this.local.prev.q.copy(this.local.cur.q);
      }),
      netBus.on('race:checkpoint', (e) => {
        if (e.lapCompleted) {
          this.lastLap = e.lapTime;
          if (!this.bestLap || e.lapTime < this.bestLap) this.bestLap = e.lapTime;
          this.lapStart = this.clock() - this.startAt;
          if (e.lap <= this.totalLaps && !this.local.finished) {
            audio.lap();
            this.message(e.lap === this.totalLaps ? 'FINAL LAP' : `LAP ${e.lap}`, 'lap');
          }
        } else audio.checkpoint();
      }),
      netBus.on('race:finish', (e) => {
        if (e.id === this.local.id) this.localFinish(e.place, e.time);
        else this.message(`${e.name} finished P${e.place}`, 'info', 3000);
      }),
      netBus.on('item:ev', (list) => this.applyItemEvents(list)),
      netBus.on('item:sync', (snap) => this.syncItems(snap)),
      netBus.on('hit', (h) => {
        this.shake = Math.min(1, this.shake + h.s / 15);
        const r = this.remotes.get(h.from);
        const at = r ? tmpV.copy(r.render.pos).lerp(this.local.render.pos, 0.5).clone() : this.local.render.pos.clone();
        this.fx.push({ type: 'sparks', pos: at, strength: h.s });
        audio.impact(h.s);
      }),
    );
  }

  // roster from room view (names/cars/connection)
  setRoster(players) {
    if (!this.mp) return;
    const ids = new Set();
    for (const p of players) {
      if (p.id === this.local.id) continue;
      ids.add(p.id);
      let r = this.remotes.get(p.id);
      if (!r) {
        const spec = getCar(p.car);
        r = {
          id: p.id,
          name: p.name,
          spec,
          kind: 'remote',
          buffer: new RemoteBuffer(),
          render: makeRender(),
          position: p.slot + 1,
          finished: false,
          finishTime: 0,
          connected: p.connected,
          proxy: false,
          wheelAngle: 0,
          lap: 1,
        };
        r.render.visible = false;
        this.remotes.set(p.id, r);
        this.cars.push(r);
        audio.addRemote(p.id, spec);
      }
      r.name = p.name;
      r.connected = p.connected;
    }
    for (const [id, r] of this.remotes) {
      if (!ids.has(id)) {
        this.remotes.delete(id);
        this.cars = this.cars.filter((c) => c !== r);
        this.physics.removeProxy(id);
        audio.removeRemote(id);
      }
    }
    this.hud.totalCars = this.cars.length;
    this.emit('cars', this.cars);
  }

  onSnap(snap) {
    this.lastSnap = snap;
    // rockets fly on locally between snapshots; nudge them toward the server's position
    if (this.items && snap.rk) {
      const age = Math.max(0, serverNow() - snap.t) / 1000;
      const L = this.track.length;
      for (const [id, sv, lat, vlat] of snap.rk) {
        const r = this.items.rockets.get(id);
        if (!r) continue;
        const ball = r.kind === 'ball';
        let d = sv + (ball ? r.vs : ITEM_CFG.rocketSpeed) * age - r.s;
        d -= Math.round(d / L) * L;
        r.s += d * 0.5;
        if (ball) {
          r.vlat = vlat;
          r.lat += (lat + vlat * age - r.lat) * 0.5;
        } else r.lat = lat;
      }
    }
    for (const p of snap.players) {
      if (p.id === this.local.id) {
        this.local.position = p.pos;
        this.serverLap = p.lap;
        continue;
      }
      const r = this.remotes?.get(p.id);
      if (!r) continue;
      if (p.s) r.buffer.push(p.t, p.s);
      r.position = p.pos;
      r.lap = p.lap;
      r.finished = !!p.fin;
      r.finishTime = p.fin;
      r.connected = !!p.c;
      r.progress = p.pr;
    }
  }

  sendState(dt) {
    this.sendAcc += dt;
    if (this.sendAcc < 1 / SEND_RATE_HZ) return;
    this.sendAcc = 0;
    if (!this.sock?.connected) return;
    const v = this.local.vehicle;
    const b = v.body;
    const p = b.translation();
    const q = b.rotation();
    const lv = b.linvel();
    let flags = 0;
    if (v.throttle > 0.1) flags |= FLAG.THROTTLE;
    if (v.brake > 0.1) flags |= FLAG.BRAKE;
    if (v.nitroActive || v.boosting) flags |= FLAG.NITRO;
    if (v.handbrake) flags |= FLAG.HANDBRAKE;
    if (v.skid > 0.35) flags |= FLAG.SKID;
    if (v.forwardSpeed < -0.5) flags |= FLAG.REVERSE;
    const round = (x, k = 1000) => Math.round(x * k) / k;
    const arr = new Array(ST.LEN);
    arr[ST.SEQ] = ++this.seq;
    arr[ST.X] = round(p.x);
    arr[ST.Y] = round(p.y);
    arr[ST.Z] = round(p.z);
    arr[ST.QX] = round(q.x, 10000);
    arr[ST.QY] = round(q.y, 10000);
    arr[ST.QZ] = round(q.z, 10000);
    arr[ST.QW] = round(q.w, 10000);
    arr[ST.VX] = round(lv.x, 100);
    arr[ST.VY] = round(lv.y, 100);
    arr[ST.VZ] = round(lv.z, 100);
    arr[ST.STEER] = round(v.steer, 100);
    arr[ST.RPM] = Math.round(v.rpm);
    arr[ST.FLAGS] = flags;
    arr[ST.DAMAGE] = round(v.damage, 100);
    this.sock.emit('st', arr);
  }

  // -------------------------------------------------------------- race
  respawn() {
    if (this.paused || this.phase === 'countdown') return;
    const v = this.local.vehicle;
    const p = v.body.translation();
    const pose = respawnPose(this.track, p.x, p.z, this.local.tracker.hint);
    if (this.mp) this.sock?.emit('race:respawn', {}, () => {});
    v.reset(pose);
    v.damage = Math.max(0, v.damage - 0.05);
    this.snapshotBody(this.local);
    this.local.prev.p.copy(this.local.cur.p);
    this.local.prev.q.copy(this.local.cur.q);
  }

  localFinish(place, timeMs) {
    if (this.local.finished) return;
    this.local.finished = true;
    this.local.finishTime = timeMs;
    this.localPlace = place;
    this.finishedAt = performance.now();
    this.local.driver = new AIDriver(this.track, this.local.vehicle, { skill: 0.75 });
    audio.finish(place === 1);
    this.message(place ? `FINISHED  P${place}` : 'FINISHED', 'finish', 4000);
    this.emit('finished', { place, time: timeMs });
  }

  snapshotBody(c) {
    const b = c.vehicle.body;
    const p = b.translation();
    const q = b.rotation();
    c.cur.p.set(p.x, p.y, p.z);
    c.cur.q.set(q.x, q.y, q.z, q.w);
  }

  // called each render frame
  update(frameDt) {
    if (this.disposed) return;
    const now = this.clock();
    const raceMs = now - this.startAt;
    // countdown
    if (this.phase === 'countdown') {
      const remain = this.startAt - now;
      const n = remain > 3000 ? null : Math.ceil(remain / 1000);
      if (remain <= 0) {
        this.phase = 'racing';
        this.hud.countdown = 'GO';
        audio.countdownBeep(true);
        this.goUntil = performance.now() + 900;
        this.lapStart = 0;
      } else {
        if (n !== this.lastCountdown && n !== null) audio.countdownBeep(false);
        this.lastCountdown = n;
        this.hud.countdown = n;
      }
    } else if (this.goUntil && performance.now() > this.goUntil) {
      this.hud.countdown = null;
      this.goUntil = 0;
    }

    const locked = this.phase === 'countdown';
    let playerInput = input.read(frameDt);
    if (this.local.finished && this.local.driver) {
      playerInput = this.local.driver.getInput(frameDt);
      playerInput.throttle *= 0.5;
      playerInput.nitro = false;
    }
    // autopilot: an AI driver holds the wheel (automated tests and menu screenshots)
    if (this.autopilot && !this.local.finished) {
      this.autoDriver = this.autoDriver || new AIDriver(this.track, this.local.vehicle, { skill: 0.97 });
      playerInput = { ...this.autoDriver.getInput(frameDt), item: playerInput.item };
    }
    if (locked) playerInput = { ...playerInput, locked: true, steer: playerInput.steer, handbrake: false };
    // item button (F / X / gamepad Y): fire once per press
    if (playerInput.item && !this.itemBtn) this.useItem();
    this.itemBtn = !!playerInput.item;

    // remote proxies follow interpolated positions
    if (this.mp) this.updateRemotes();

    if (!this.paused || this.mp) {
      const alpha = this.physics.advance(
        frameDt,
        (dt) => {
          for (const c of this.cars) {
            if (!c.vehicle) continue;
            c.prev.p.copy(c.cur.p);
            c.prev.q.copy(c.cur.q);
            const tr = c.tracker;
            applySurface(c.vehicle, this.track, tr.hint, tr.lateral, this.rain);
            if (c.kind === 'local') c.vehicle.update(dt, this.paused ? { locked: true } : playerInput);
            else {
              const ai = locked ? { locked: true, throttle: Math.random() * 0.6 } : c.finished ? { brake: 0.3 } : c.driver.getInput(dt);
              c.vehicle.update(dt, ai);
            }
          }
        },
        (dt) => {
          for (const c of this.cars) {
            if (!c.vehicle) continue;
            c.vehicle.postStep(dt);
            this.snapshotBody(c);
            this.handleVehicleEvents(c);
          }
        },
      );
      for (const c of this.cars) {
        if (!c.vehicle) continue;
        const r = c.render;
        r.pos.lerpVectors(c.prev.p, c.cur.p, alpha);
        r.quat.slerpQuaternions(c.prev.q, c.cur.q, alpha);
        const v = c.vehicle;
        r.steer = v.steer;
        for (let i = 0; i < 4; i++) {
          const ws = v.wheelState(i);
          r.wheelSpin[i] = ws.rotation;
          r.suspension[i] = ws.suspension;
          r.contacts[i] = ws.contact;
        }
        r.brake = v.brake > 0.1 || (c.kind === 'local' && locked);
        r.nitro = v.nitroActive || v.boosting;
        r.grounded = v.grounded;
        r.loose = !!v.loose && v.grounded;
        r.dust = v.surface === 'offroad' ? this.groundDust : getSurface(v.surface).dust;
        r.skid = v.skid;
        r.damage = v.damage;
        r.speed = Math.abs(v.forwardSpeed);
        r.rpm = v.rpm;
        r.throttle = v.throttle;
        r.reverse = v.forwardSpeed < -0.5 && v.brake > 0;
        if (v.needsReset) {
          const p = v.body.translation();
          v.reset(respawnPose(this.track, p.x, p.z, c.tracker.hint));
          if (c.kind === 'local' && this.mp) this.sock?.emit('race:respawn', {}, () => {});
          this.snapshotBody(c);
          c.prev.p.copy(c.cur.p);
          c.prev.q.copy(c.cur.q);
        }
      }
    }

    // progress tracking (local trackers; server is authoritative in multiplayer)
    for (const c of this.cars) {
      if (!c.tracker) continue;
      const p = c.cur.p;
      const ev = c.tracker.update(p.x, p.z, Math.max(0, raceMs));
      if (this.phase !== 'racing' || this.mp) continue;
      if (c.kind === 'local' && ev.checkpoint >= 0 && !c.finished) {
        if (ev.lapCompleted) {
          this.lastLap = ev.lapTime;
          if (!this.bestLap || ev.lapTime < this.bestLap) this.bestLap = ev.lapTime;
          this.lapStart = raceMs;
          if (this.mode === 'timetrial' || this.mode === 'practice') this.saveBestLap(ev.lapTime);
          if (!ev.finished) {
            audio.lap();
            this.message(c.tracker.lap === this.totalLaps ? 'FINAL LAP' : `LAP ${c.tracker.lap}  ·  ${fmtTime(ev.lapTime)}`, 'lap');
          }
        } else audio.checkpoint();
      }
      if (ev.finished && !c.finished) {
        if (c.kind === 'local') {
          const place = this.cars.filter((o) => o.finished).length + 1;
          this.localFinish(place, raceMs);
        } else {
          c.finished = true;
          c.finishTime = raceMs;
        }
      }
    }
    // a tracker with progress=0 before the start must not count the grid as wrong way
    if (this.phase === 'racing' && !this.mp) {
      const ranked = [...this.cars].sort((a, b) => {
        if (a.finished && b.finished) return a.finishTime - b.finishTime;
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.tracker.progress - a.tracker.progress;
      });
      ranked.forEach((c, i) => (c.position = i + 1));
      if (this.local.finished && !this.results && performance.now() - this.finishedAt > 3500) this.buildSPResults(raceMs);
    }

    // local car effects / audio / network
    const v = this.local.vehicle;
    const r = this.local.render;
    if (!this.paused || this.mp) {
      audio.updatePlayerCar({
        rpm: v.rpm, throttle: v.throttle, speed: Math.abs(v.forwardSpeed), skid: v.skid, nitro: v.nitroActive,
        grounded: v.grounded, offroad: !!v.loose,
      });
    }
    for (const c of this.cars) {
      if (c.kind === 'ai') audio.updateRemote(c.id, c.render.pos, c.render.rpm, c.render.throttle, c.render.skid, c.render.speed);
    }
    if (this.items) this.updateItems(frameDt);
    if (this.mp && this.phase !== 'finished') this.sendState(frameDt);
    this.shake = Math.max(0, this.shake - frameDt * 2.2);
    if (this.hitCooldown > 0) this.hitCooldown -= frameDt;

    // hud
    const h = this.hud;
    h.speed = Math.abs(v.forwardSpeed);
    h.rpm = v.rpm;
    h.gear = v.forwardSpeed < -0.5 && v.brake > 0 ? 'R' : v.spec.gears === 1 ? 'D' : v.gear;
    h.nitro = v.nitro;
    h.nitroActive = v.nitroActive;
    h.damage = v.damage;
    h.offroad = v.surface === 'offroad';
    h.surface = v.surface || 'tarmac';
    h.drift = v.driftCharge;
    h.stuck = !!v.stuck;
    if (this.items) {
      const held = this.items.held.get(this.local.id);
      h.items = true;
      h.item = held ? held.item : null;
      h.itemReady = !!held && this.items.now >= held.readyAt;
      h.shield = Math.max(0, (this.items.shields.get(this.local.id) || 0) - this.items.now);
    }
    h.lap = this.mp ? Math.min(this.serverLap, this.totalLaps) : Math.min(this.local.tracker.lap, this.totalLaps);
    h.position = this.local.position;
    h.totalCars = this.cars.length;
    h.raceTime = this.phase === 'racing' ? (this.local.finished ? this.local.finishTime : raceMs) : 0;
    h.lapTime = this.phase === 'racing' && !this.local.finished ? raceMs - this.lapStart : 0;
    h.bestLap = this.bestLap;
    h.lastLap = this.lastLap;
    h.wrongWay = this.phase === 'racing' && this.local.tracker.wrongWay && h.speed > 5 && !this.local.finished;
    h.finished = this.local.finished;
    h.place = this.localPlace;
    h.ping = this.mp ? getPing() : 0;
    h.standings = this.cars
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((c) => ({ id: c.id, name: c.name, pos: c.position, local: c.kind === 'local', connected: c.connected !== false, finished: c.finished }));
    // prune messages
    const tnow = performance.now();
    if (this.messages.length && this.messages[0].until < tnow) {
      this.messages = this.messages.filter((m) => m.until > tnow);
      this.emit('messages', this.messages);
    }
  }

  updateRemotes() {
    const renderTime = serverNow() - INTERP_DELAY_MS;
    const collide = this.opts.collisions !== false;
    for (const r of this.remotes.values()) {
      const ok = r.buffer.sample(renderTime);
      const rr = r.render;
      rr.visible = ok;
      if (!ok) continue;
      const b = r.buffer;
      rr.pos.copy(b.pos);
      rr.quat.copy(b.quat);
      rr.steer = b.steer;
      const fwd = tmpV.set(0, 0, 1).applyQuaternion(b.quat);
      const fs = b.vel.dot(fwd);
      rr.speed = Math.abs(fs);
      r.wheelAngle += (fs / r.spec.wheelRadius) * (1 / 60);
      for (let i = 0; i < 4; i++) rr.wheelSpin[i] = r.wheelAngle;
      rr.rpm = b.rpm;
      rr.brake = !!(b.flags & FLAG.BRAKE);
      rr.nitro = !!(b.flags & FLAG.NITRO);
      rr.throttle = b.flags & FLAG.THROTTLE ? 1 : 0;
      rr.skid = b.flags & FLAG.SKID ? 0.8 : 0;
      rr.damage = b.damage;
      rr.reverse = !!(b.flags & FLAG.REVERSE);
      const nn = nearest(this.track, b.pos.x, b.pos.z, r.hint ?? -1);
      r.hint = nn.index;
      r.s = nn.s;
      r.lateral = nn.lateral;
      const off = Math.abs(nn.lateral) > this.track.width / 2 + 0.6;
      const surf = getSurface(this.track.samples[nn.index].surf);
      rr.grounded = b.pos.y < 1.1;
      rr.loose = (off || surf.loose) && rr.grounded;
      rr.dust = off ? this.groundDust : surf.dust;
      audio.updateRemote(r.id, rr.pos, rr.rpm, rr.throttle, rr.skid, rr.speed);
      // collision proxy (disabled for disconnected players so nobody hits a ghost)
      if (collide && r.connected) {
        if (!r.proxy) {
          this.physics.addProxy(r.id, r.spec, { x: b.pos.x, y: b.pos.y, z: b.pos.z, yaw: 0 });
          r.proxy = true;
        }
        this.physics.setProxyPose(r.id, b.pos, b.quat);
      } else if (r.proxy) {
        this.physics.removeProxy(r.id);
        r.proxy = false;
      }
    }
  }

  handleVehicleEvents(c) {
    const v = c.vehicle;
    for (const e of v.events) {
      if (e.type === 'shift' && c.kind === 'local') audio.shift(e.up);
      if (e.type === 'land') {
        const p = v.body.translation();
        const near = c.kind === 'local' || c.render.pos.distanceTo(this.local.render.pos) < 70;
        if (near) this.fxSmoke.push({ x: p.x, y: 0.3, z: p.z, color: c.render.dust || '#b9b4aa', n: 10, size: 1.6, life: 0.9, spread: 3.5 });
        if (c.kind === 'local') {
          audio.land(e.air);
          this.shake = Math.min(1, this.shake + Math.min(0.5, e.air * 0.35));
          if (e.air > 0.6) this.message(`AIR TIME  ${e.air.toFixed(1)}s`, 'info', 1500);
        }
      }
      if (e.type === 'driftBoost' && c.kind === 'local') {
        audio.driftBoost(e.level);
        this.message(e.level > 1 ? 'SUPER DRIFT BOOST' : 'DRIFT BOOST', 'boost', 1200);
      }
      if (e.type === 'impact') {
        const p = v.body.translation();
        const lv = v.body.linvel();
        const dv = { x: lv.x - v.prevVel.x, z: lv.z - v.prevVel.z };
        const l = Math.hypot(dv.x, dv.z) || 1;
        const half = c.spec.dims.width / 2;
        const at = new THREE.Vector3(p.x - (dv.x / l) * half, p.y + 0.1, p.z - (dv.z / l) * half);
        if (e.strength > 2.2) this.fx.push({ type: 'sparks', pos: at, strength: e.strength });
        const isLocal = c.kind === 'local';
        const dist = isLocal ? 0 : c.render.pos.distanceTo(this.local.render.pos);
        if (dist < 80) audio.impact(e.strength * (isLocal ? 1 : Math.max(0.2, 1 - dist / 80)));
        if (isLocal) {
          this.shake = Math.min(1, this.shake + e.strength / 14);
          if (this.mp && this.hitCooldown <= 0) {
            const other = this.physics.touchingProxy(v.collider);
            if (other) {
              this.hitCooldown = 0.25;
              this.sock?.emit('hit', { id: other, s: Math.round(e.strength * 10) / 10 });
            }
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- items
  // Client-side view of the item state, driven by events. In multiplayer the
  // events come from the server; in single player from a local ItemWorld that
  // runs the very same rules for the player and the AI cars.
  setupItems() {
    this.items = {
      boxes: itemBoxes(this.track).map((b) => ({ ...b, until: 0 })),
      hazards: new Map(), // id -> { id, kind, x, z, until, owner, born }
      rockets: new Map(), // id -> { id, owner, s, lat, x, z, yaw }
      held: new Map(), // car id -> { item, readyAt }
      shields: new Map(), // car id -> until
      now: 0, // item clock (ms): server time in multiplayer, race time when alone
    };
    if (!this.mp) {
      this.itemWorld = new ItemWorld(this.track);
      for (const c of this.cars) this.itemWorld.addPlayer(c.id);
    }
  }

  itemNow() {
    return this.mp ? serverNow() : this.itemClock;
  }

  carById(id) {
    return this.cars.find((c) => c.id === id);
  }

  carPose(c) {
    const p = c.vehicle.body.translation();
    const f = rotate(c.vehicle.body.rotation(), 0, 0, 1);
    return { x: p.x, z: p.z, yaw: Math.atan2(f.x, f.z) };
  }

  useItem() {
    if (!this.items || this.phase !== 'racing' || this.local.finished || (this.paused && !this.mp)) return;
    const held = this.items.held.get(this.local.id);
    if (!held || this.itemNow() < held.readyAt) return;
    if (this.mp) this.sock?.emit('item:use', {}, () => {});
    else this.itemWorld.use(this.local.id, this.itemClock, this.carPose(this.local));
  }

  updateItems(frameDt) {
    const it = this.items;
    if (!this.mp) {
      if (!this.paused && this.phase === 'racing') {
        const dtMs = frameDt * 1000;
        this.itemClock += dtMs;
        const t = this.itemClock;
        const w = this.itemWorld;
        for (const c of this.cars) {
          if (!c.vehicle) continue;
          if (c.finished) w.setActive(c.id, false);
          w.move(c.id, c.cur.p.x, c.cur.p.z, c.tracker.lastS, c.tracker.lateral, t, c.position, this.cars.length);
          if (c.kind === 'ai' && !c.finished) this.aiItem(c, t, frameDt);
        }
        w.tick(t, dtMs);
        this.applyItemEvents(w.drain());
        for (const r of w.rockets.values()) {
          const v = it.rockets.get(r.id);
          if (v) {
            v.s = r.s;
            v.lat = r.lat;
            v.vlat = r.vlat || 0;
          }
        }
      }
    } else {
      const wall = this.track.width / 2 + 3.6;
      for (const v of it.rockets.values()) {
        if (v.kind === 'ball') {
          v.s += v.vs * frameDt;
          v.lat += v.vlat * frameDt;
          if (Math.abs(v.lat) > wall) {
            v.lat = Math.sign(v.lat) * (2 * wall - Math.abs(v.lat));
            v.vlat = -v.vlat;
          }
        } else v.s += ITEM_CFG.rocketSpeed * frameDt;
      }
    }
    it.now = this.itemNow();
    // cars stuck in slime drip green goo (visual only)
    this.gooTick = (this.gooTick || 0) + frameDt;
    if (this.gooTick > 0.12) {
      this.gooTick = 0;
      for (const c of this.cars) {
        if ((c.stuckUntil || 0) > it.now && c.render.visible) this.fxSmoke.push({ x: c.render.pos.x, y: 0.3, z: c.render.pos.z, color: '#6fcf3c', n: 2, size: 0.9, life: 0.6, spread: 1.6 });
      }
    }
    for (const v of it.rockets.values()) {
      const p = sampleAt(this.track, v.s);
      v.x = p.x + p.rx * v.lat;
      v.z = p.z + p.rz * v.lat;
      v.yaw = p.yaw;
    }
    for (const c of this.cars) c.render.shield = (it.shields.get(c.id) || 0) > it.now;
  }

  // AI drivers use what they pick up (single player only).
  aiItem(c, t, dt) {
    const held = this.items.held.get(c.id);
    if (!held || t < held.readyAt) {
      c.itemHold = 0;
      return;
    }
    c.itemHold = (c.itemHold || 0) + dt;
    if (c.itemHold < 0.6) return;
    const L = this.track.length;
    const s = c.tracker.lastS;
    // nearest car ahead / behind along the road
    let ahead = Infinity;
    let behind = Infinity;
    for (const o of this.cars) {
      if (o === c || o.finished || !o.tracker) continue;
      const d = (((o.tracker.lastS - s) % L) + L) % L;
      if (d < ahead) ahead = d;
      if (L - d < behind) behind = L - d;
    }
    const straight = Math.abs(sampleAt(this.track, s + 25).curv) < 0.004 && Math.abs(sampleAt(this.track, s + 60).curv) < 0.005;
    let use = false;
    if (held.item === 'turbo') use = straight && c.vehicle.forwardSpeed > 14 && c.vehicle.grounded;
    else if (held.item === 'rocket') use = ahead < 160 || c.itemHold > 12;
    else if (held.item === 'ball') use = (ahead < 90 && straight) || c.itemHold > 12;
    else if (held.item === 'oil' || held.item === 'slime') use = behind < 30 || c.itemHold > 9;
    else if (held.item === 'shield') {
      let threat = false;
      for (const r of this.itemWorld.rockets.values()) {
        const d = (((s - r.s) % L) + L) % L;
        if (r.owner !== c.id && d < 140) threat = true;
      }
      use = threat || c.itemHold > 5;
    }
    if (use) {
      this.itemWorld.use(c.id, t, this.carPose(c));
      c.itemHold = 0;
    }
  }

  // how loud something is for the player, by distance (1 next to them .. 0 far away)
  nearVol(x, z, range = 90) {
    const p = this.local.render.pos;
    return Math.max(0, 1 - Math.hypot(p.x - x, p.z - z) / range);
  }

  applyItemEvents(list) {
    const it = this.items;
    if (!it || !Array.isArray(list)) return;
    const me = this.local.id;
    for (const e of list) {
      if (e.type === 'box') {
        const b = it.boxes[e.i];
        if (b) {
          b.until = e.until;
          this.fx.push({ type: 'burst', pos: new THREE.Vector3(b.x, 1.3, b.z), color: '#ffe38a', n: 14, speed: 5, size: 0.16, life: 0.5, grav: 4 });
        }
      } else if (e.type === 'got') {
        it.held.set(e.id, { item: e.item, readyAt: e.readyAt });
        if (e.id === me) audio.itemPickup();
      } else if (e.type === 'used') {
        it.held.delete(e.id);
        const car = this.carById(e.id);
        const pos = car?.render.pos;
        const vol = e.id === me ? 1 : pos ? this.nearVol(pos.x, pos.z) : 0;
        audio.itemUse(e.item, vol);
        if (e.item === 'turbo' && car?.vehicle) car.vehicle.addBoost(ITEM_CFG.turboSeconds);
        if (e.item === 'shield') it.shields.set(e.id, e.until);
        if (e.id === me) this.message(ITEMS[e.item].name.toUpperCase(), 'boost', 1100);
      } else if (e.type === 'hazard+') {
        it.hazards.set(e.h.id, { ...e.h, born: this.itemNow() });
      } else if (e.type === 'hazard-') {
        const h = it.hazards.get(e.id);
        if (h) this.fxSmoke.push({ x: h.x, y: 0.2, z: h.z, color: h.kind === 'slime' ? '#6fcf3c' : '#17161c', n: 8, size: 1.3, life: 0.7, spread: 2.5 });
        it.hazards.delete(e.id);
      } else if (e.type === 'bounce') {
        // cannonball off a wall: resync its path and ring the barrier
        const r = it.rockets.get(e.id);
        if (r) {
          r.s = e.s;
          r.lat = e.lat;
          r.vlat = e.vlat;
          const p = sampleAt(this.track, e.s);
          const x = p.x + p.rx * e.lat;
          const z = p.z + p.rz * e.lat;
          this.fx.push({ type: 'sparks', pos: new THREE.Vector3(x, 0.7, z), strength: 6 });
          audio.ballBounce(this.nearVol(x, z, 70));
        }
      } else if (e.type === 'rocket+') {
        it.rockets.set(e.r.id, { ...e.r, x: 0, z: 0, yaw: 0 });
      } else if (e.type === 'rocket-') {
        it.rockets.delete(e.id);
        const pos = new THREE.Vector3(e.x, 0.9, e.z);
        const vol = this.nearVol(e.x, e.z, 140);
        if (e.hit && e.kind === 'ball') {
          // iron on bodywork: sparks and a heavy clang, no fireball
          this.fx.push({ type: 'sparks', pos, strength: 14 });
          this.fx.push({ type: 'burst', pos, color: '#c3cad8', n: 26, speed: 11, size: 0.2, life: 0.6, grav: 12 });
          audio.impact(15 * vol, true);
          if (vol > 0.5) this.shake = Math.min(1, this.shake + (vol - 0.5) * 0.8);
        } else if (e.hit) {
          this.fx.push({ type: 'burst', pos, color: '#ffb347', n: 60, speed: 16, size: 0.22, life: 0.8, grav: 9 });
          this.fxSmoke.push({ x: e.x, y: 1, z: e.z, color: '#3a3532', n: 14, size: 2.4, life: 1.3, spread: 5 });
          audio.explosion(vol);
          if (vol > 0.5) this.shake = Math.min(1, this.shake + (vol - 0.5) * 0.8);
        } else this.fxSmoke.push({ x: e.x, y: 1, z: e.z, color: '#8a8580', n: 5, size: 1.2, life: 0.6, spread: 1.5 });
      } else if (e.type === 'hit') {
        const car = this.carById(e.id);
        const by = this.carById(e.by);
        const pos = car?.render.pos;
        const vol = e.id === me ? 1 : pos ? this.nearVol(pos.x, pos.z) : 0;
        if (e.blocked) {
          it.shields.delete(e.id);
          if (pos) this.fx.push({ type: 'burst', pos: pos.clone().setY(pos.y + 0.3), color: '#7ae7ff', n: 40, speed: 9, size: 0.18, life: 0.6, grav: 2 });
          audio.shieldBlock(vol);
          if (e.id === me) this.message('SHIELD BLOCKED IT', 'boost', 1600);
          else if (e.by === me) this.message(`${car?.name || 'Rival'} BLOCKED IT`, 'info', 1600);
          continue;
        }
        // The hit car's own physics reacts: every car here in single player, only our
        // own car in multiplayer (other cars react on their owners' machines).
        const mine = car?.vehicle && (!this.mp || e.id === me);
        if (e.kind === 'slime') {
          // slime does not spin the car: it holds it to a crawl
          if (mine) car.vehicle.slowDown(ITEM_CFG.slime);
          if (car) car.stuckUntil = this.itemNow() + ITEM_CFG.slime.seconds * 1000;
          audio.stuckInSlime(vol);
          if (pos) this.fxSmoke.push({ x: pos.x, y: 0.3, z: pos.z, color: '#6fcf3c', n: 12, size: 1.5, life: 0.8, spread: 3 });
        } else {
          if (mine) {
            car.vehicle.spinOut(ITEM_CFG.spin[e.kind] || ITEM_CFG.spin.oil);
            if (e.kind === 'ball') car.vehicle.damage = Math.min(1, car.vehicle.damage + ITEM_CFG.ballDamage);
          }
          audio.spinOut(vol);
          if (e.kind === 'oil' && pos) this.fxSmoke.push({ x: pos.x, y: 0.3, z: pos.z, color: '#17161c', n: 10, size: 1.5, life: 0.8, spread: 3 });
        }
        const what = { rocket: 'ROCKET', ball: 'CANNONBALL', slime: 'SLIME', oil: 'OIL SLICK' }[e.kind] || 'ITEM';
        if (e.id === me) {
          this.shake = 1;
          const verb = e.kind === 'slime' ? 'STUCK IN' : 'HIT BY';
          this.message(by && by !== car ? `${verb} ${by.name}'s ${what}` : `${what}!`, 'warn', 2200);
        } else if (e.by === me) this.message(e.kind === 'slime' ? `${car?.name || 'A rival'} IS STUCK IN YOUR SLIME` : `${what} HIT ${car?.name || 'a rival'}`, 'boost', 2000);
      }
    }
  }

  // Full state from the server after (re)joining a running race.
  syncItems(snap) {
    const it = this.items;
    if (!it || !snap) return;
    snap.boxes?.forEach((until, i) => it.boxes[i] && (it.boxes[i].until = until));
    it.hazards.clear();
    for (const h of snap.hazards || []) it.hazards.set(h.id, { ...h, born: 0 });
    it.rockets.clear();
    for (const r of snap.rockets || []) it.rockets.set(r.id, { ...r, x: 0, z: 0, yaw: 0 });
    it.held.clear();
    it.shields.clear();
    for (const p of snap.players || []) {
      if (p.item) it.held.set(p.id, { item: p.item, readyAt: p.readyAt });
      if (p.shieldUntil) it.shields.set(p.id, p.shieldUntil);
    }
  }

  saveBestLap(ms) {
    const key = `apex-best-${this.track.id}-${this.local.spec.id}`;
    const prev = Number(localStorage.getItem(key)) || 0;
    if (!prev || ms < prev) {
      localStorage.setItem(key, String(Math.round(ms)));
      if (prev) this.message(`NEW RECORD  ${fmtTime(ms)}`, 'finish', 3000);
    }
  }

  buildSPResults(raceMs) {
    const list = this.cars.map((c) => {
      let time = c.finishTime;
      let est = false;
      if (!c.finished) {
        // estimate remaining time from average pace
        const done = c.tracker.progress / (this.totalLaps * this.track.checkpoints.length);
        time = done > 0.05 ? raceMs / done : 0;
        est = true;
      }
      return { id: c.id, name: c.name, car: c.spec.id, time, est, local: c.kind === 'local', bestLap: c.tracker.lapTimes.length ? Math.min(...c.tracker.lapTimes) : 0 };
    });
    list.sort((a, b) => (a.time || 1e12) - (b.time || 1e12));
    list.forEach((x, i) => (x.place = i + 1));
    this.results = list;
    this.emit('results', list);
  }

  dispose() {
    this.disposed = true;
    this.unsub.forEach((u) => u());
    this.keyUnsubs.forEach((u) => u());
    for (const c of this.cars) c.vehicle?.dispose();
    audio.stopAllCars();
    audio.stopAmbient();
    this.physics.dispose();
    this.listeners.clear();
  }
}

export function fmtTime(ms) {
  if (!ms || ms < 0) return '--:--.---';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const x = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(x).padStart(3, '0')}`;
}

export { sampleAt };

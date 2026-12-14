// Power-up items: the complete rules, with no rendering and no networking.
// The Node server runs one ItemWorld per race (authoritative in multiplayer);
// single-player races run the same class locally. Callers feed it positions
// and a clock, and drain a list of events describing everything that happened.

import { sampleAt } from './trackMath.js';

export const ITEMS = {
  turbo: { id: 'turbo', name: 'Turbo', color: '#ffb703', desc: 'A hard shove of speed for a few seconds.' },
  rocket: { id: 'rocket', name: 'Rocket', color: '#ff4d4d', desc: 'Flies up the road and spins out the first car it reaches.' },
  ball: { id: 'ball', name: 'Cannonball', color: '#c3cad8', desc: 'Rolls up the road, bouncing off the walls. Flattens and damages the first car in its way.' },
  oil: { id: 'oil', name: 'Oil Slick', color: '#8e7bff', desc: 'Dropped behind you. Whoever drives over it spins.' },
  slime: { id: 'slime', name: 'Sticky Slime', color: '#7bd53a', desc: 'Dropped behind you. Whoever drives into it is stuck at a crawl for a few seconds.' },
  shield: { id: 'shield', name: 'Shield', color: '#22d3ee', desc: 'Protection: blocks the next thing that would hit you.' },
};
export const ITEM_IDS = Object.keys(ITEMS);

export const ITEM_CFG = {
  boxRespawnMs: 1500, // short, so a pack of cars does not leave the last ones with nothing
  pickupRadius: 2.5, // box centre to car centre (m)
  rollMs: 900, // roulette spin before a new item can be used
  turboSeconds: 2.6,
  shieldMs: 8000,
  oilLifeMs: 25000,
  oilRadius: 2.4,
  oilDropBehind: 4.5,
  oilArmMs: 250, // nobody triggers a slick in its first moments
  oilOwnerArmMs: 1500, // the car that dropped it gets a little longer
  rocketSpeed: 95, // m/s along the road
  rocketLifeMs: 5000,
  rocketSeekRange: 330, // how far ahead it can lock on (m)
  rocketLateralSpeed: 11, // how fast it slides across the road toward its target (m/s)
  rocketHitWidth: 3.0,
  ballSpeed: 74, // m/s: quicker than any car, slower than a rocket
  ballLifeMs: 7000,
  ballMaxBounces: 6,
  ballHitRadius: 2.7,
  ballOwnerArmMs: 700, // it cannot hit the car that fired it straight away
  ballDamage: 0.14, // added to the hit car's damage
  slime: { seconds: 2.8, factor: 0.4 }, // how long and how slow a slimed car is
  immuneMs: 2500, // after being hit
  maxHazards: 24,
  // spin-outs applied by the hit car's own physics
  spin: {
    rocket: { dur: 1.5, turns: 2, keep: 0.4, hop: 2.4 },
    oil: { dur: 1.1, turns: 1, keep: 0.55, hop: 0 },
    ball: { dur: 1.4, turns: 2, keep: 0.35, hop: 2.8 },
  },
};

// Item boxes: rows across the road, spread around the lap. Deterministic, so
// server and clients agree without sending positions.
export function itemBoxes(track) {
  const rows = Math.max(4, Math.round(track.length / 430));
  const n = track.samples.length;
  const boxes = [];
  for (let r = 0; r < rows; r++) {
    let idx = Math.round(((r + 0.62) / rows) * n) % n;
    // keep clear of ramps and their landing zones
    for (let guard = 0; guard < 80; guard++) {
      const s = track.samples[idx].s;
      const clash = (track.jumps || []).some((j) => {
        let d = s - j.s;
        if (d > track.length / 2) d -= track.length;
        if (d < -track.length / 2) d += track.length;
        return d > -35 && d < 95;
      });
      if (!clash) break;
      idx = (idx - 5 + n) % n;
    }
    const sm = track.samples[idx];
    const count = track.width >= 16 ? 5 : 4;
    const span = track.width * 0.7;
    for (let i = 0; i < count; i++) {
      const lat = -span / 2 + (span * i) / (count - 1);
      boxes.push({ i: boxes.length, row: r, sample: idx, s: sm.s, lat, x: sm.x + sm.rx * lat, z: sm.z + sm.rz * lat });
    }
  }
  return boxes;
}

// Which item a box gives: always a random one. Every item can come up for
// everyone; the odds lean with race position, so leaders see more traps and
// shields and the back of the field more ways to catch up. rank: 1 = leading.
export function rollItem(rank, total, rand = Math.random) {
  // driving alone (practice, or testing a room on your own): an even mix of everything
  if (total <= 1) return ITEM_IDS[Math.min(ITEM_IDS.length - 1, Math.floor(rand() * ITEM_IDS.length))];
  const back = Math.max(0, Math.min(1, (rank - 1) / (total - 1))); // 0 leader .. 1 last
  const weights = {
    turbo: 2 + 3 * back,
    rocket: rank === 1 ? 0.3 : 0.6 + 2.6 * back, // rare for the leader: nobody ahead to hit
    ball: rank === 1 ? 0.4 : 1.2 + 0.8 * back,
    oil: 2 - 1.5 * back,
    slime: 2 - 1.5 * back,
    shield: 2.4 - 1.4 * back,
  };
  let sum = 0;
  for (const k of ITEM_IDS) sum += weights[k];
  let x = rand() * sum;
  for (const k of ITEM_IDS) {
    x -= weights[k];
    if (x <= 0) return k;
  }
  return 'turbo';
}

// squared distance from point (px,pz) to segment (ax,az)-(bx,bz)
function segDist2(ax, az, bx, bz, px, pz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = ax + dx * t - px;
  const cz = az + dz * t - pz;
  return cx * cx + cz * cz;
}

export class ItemWorld {
  constructor(track, { rand = Math.random } = {}) {
    this.track = track;
    this.rand = rand;
    this.boxes = itemBoxes(track).map((b) => ({ ...b, availableAt: 0 }));
    this.players = new Map();
    this.hazards = new Map();
    this.rockets = new Map();
    this.events = [];
    this.nextId = 1;
  }

  addPlayer(id) {
    if (!this.players.has(id)) {
      this.players.set(id, { id, item: null, readyAt: 0, shieldUntil: 0, immuneUntil: 0, x: null, z: null, s: 0, lat: 0, active: true });
    }
  }

  removePlayer(id) {
    this.players.delete(id);
  }

  // Inactive players (finished, disconnected) neither collect nor get hit.
  setActive(id, active) {
    const p = this.players.get(id);
    if (p) p.active = !!active;
  }

  // A player's (validated) position. t = clock in ms; rank/total decide the roll.
  move(id, x, z, s, lat, t, rank = 1, total = 1) {
    const p = this.players.get(id);
    if (!p) return;
    // sweep from the previous position: at speed a car moves metres between updates.
    // A big jump is a respawn or correction, not driving: test the new point only.
    let ax = p.x ?? x;
    let az = p.z ?? z;
    if ((ax - x) ** 2 + (az - z) ** 2 > 14 * 14) {
      ax = x;
      az = z;
    }
    if (p.active) {
      if (!p.item) {
        const r2 = ITEM_CFG.pickupRadius ** 2;
        for (const b of this.boxes) {
          if (b.availableAt > t) continue;
          if (segDist2(ax, az, x, z, b.x, b.z) > r2) continue;
          b.availableAt = t + ITEM_CFG.boxRespawnMs;
          p.item = rollItem(rank, total, this.rand);
          p.readyAt = t + ITEM_CFG.rollMs;
          this.events.push({ type: 'box', i: b.i, until: b.availableAt }, { type: 'got', id, item: p.item, readyAt: p.readyAt });
          break;
        }
      }
      const h2 = ITEM_CFG.oilRadius ** 2;
      for (const h of this.hazards.values()) {
        if (t < h.armedAt || (h.owner === id && t < h.ownerArmedAt)) continue;
        if (segDist2(ax, az, x, z, h.x, h.z) > h2) continue;
        this.hazards.delete(h.id);
        this.events.push({ type: 'hazard-', id: h.id });
        this.hit(id, h.owner, h.kind, t);
        break;
      }
    }
    p.x = x;
    p.z = z;
    p.s = s;
    p.lat = lat;
  }

  // Player presses "use item". pose = { x, z, yaw } of the car.
  use(id, t, pose) {
    const p = this.players.get(id);
    if (!p || !p.item || !p.active || t < p.readyAt) return false;
    const item = p.item;
    p.item = null;
    if (item === 'turbo') {
      this.events.push({ type: 'used', id, item });
    } else if (item === 'shield') {
      p.shieldUntil = t + ITEM_CFG.shieldMs;
      this.events.push({ type: 'used', id, item, until: p.shieldUntil });
    } else if (item === 'oil' || item === 'slime') {
      const back = ITEM_CFG.oilDropBehind;
      const hz = {
        id: this.nextId++,
        kind: item,
        x: pose.x - Math.sin(pose.yaw) * back,
        z: pose.z - Math.cos(pose.yaw) * back,
        until: t + ITEM_CFG.oilLifeMs,
        armedAt: t + ITEM_CFG.oilArmMs,
        ownerArmedAt: t + ITEM_CFG.oilOwnerArmMs,
        owner: id,
      };
      if (this.hazards.size >= ITEM_CFG.maxHazards) {
        const oldest = this.hazards.keys().next().value;
        this.hazards.delete(oldest);
        this.events.push({ type: 'hazard-', id: oldest });
      }
      this.hazards.set(hz.id, hz);
      this.events.push({ type: 'used', id, item }, { type: 'hazard+', h: { id: hz.id, kind: hz.kind, x: hz.x, z: hz.z, until: hz.until, owner: id } });
    } else if (item === 'rocket') {
      const half = this.track.width / 2 + 3;
      const r = { id: this.nextId++, kind: 'rocket', owner: id, s: p.s + 3, lat: Math.max(-half, Math.min(half, p.lat)), vlat: 0, until: t + ITEM_CFG.rocketLifeMs };
      this.rockets.set(r.id, r);
      this.events.push({ type: 'used', id, item }, { type: 'rocket+', r: { id: r.id, kind: r.kind, owner: id, s: r.s, lat: r.lat, vlat: 0 } });
    } else if (item === 'ball') {
      // Fired the way the car points: it keeps that angle across the road and
      // bounces off the walls. No aiming help, unlike the rocket.
      const half = this.track.width / 2 + 3;
      let err = pose.yaw - sampleAt(this.track, p.s).yaw; // car heading relative to the road
      while (err > Math.PI) err -= Math.PI * 2;
      while (err < -Math.PI) err += Math.PI * 2;
      err = Math.max(-0.9, Math.min(0.9, err)); // always mostly up the road
      // lateral is measured to the right of travel; turning left (positive yaw) moves left
      const r = {
        id: this.nextId++, kind: 'ball', owner: id, s: p.s + 3, lat: Math.max(-half, Math.min(half, p.lat)),
        vlat: -Math.sin(err) * ITEM_CFG.ballSpeed, vs: Math.cos(err) * ITEM_CFG.ballSpeed,
        until: t + ITEM_CFG.ballLifeMs, armedAt: t + ITEM_CFG.ballOwnerArmMs, bounces: 0,
      };
      this.rockets.set(r.id, r);
      this.events.push({ type: 'used', id, item }, { type: 'rocket+', r: { id: r.id, kind: r.kind, owner: id, s: r.s, lat: r.lat, vlat: r.vlat, vs: r.vs } });
    }
    return true;
  }

  // Something struck a player. Shields absorb one hit.
  hit(id, by, kind, t) {
    const p = this.players.get(id);
    if (!p || !p.active || t < p.immuneUntil) return false;
    if (p.shieldUntil > t) {
      p.shieldUntil = 0;
      p.immuneUntil = t + 800;
      this.events.push({ type: 'hit', id, by, kind, blocked: true });
      return false;
    }
    p.immuneUntil = t + ITEM_CFG.immuneMs;
    this.events.push({ type: 'hit', id, by, kind, blocked: false });
    return true;
  }

  // Advance rockets and expire things. dtMs since the last tick.
  tick(t, dtMs) {
    const L = this.track.length;
    const dt = Math.min(dtMs, 250) / 1000;
    for (const r of [...this.rockets.values()]) {
      if (r.kind === 'ball') {
        this.tickBall(r, t, dt);
        continue;
      }
      const step = ITEM_CFG.rocketSpeed * dt;
      // lock onto the nearest car ahead (never its owner)
      let target = null;
      let best = ITEM_CFG.rocketSeekRange;
      for (const q of this.players.values()) {
        if (q.id === r.owner || !q.active || q.x === null) continue;
        const ahead = (((q.s - r.s) % L) + L) % L;
        if (ahead < best) {
          best = ahead;
          target = q;
        }
      }
      const maxLat = ITEM_CFG.rocketLateralSpeed * dt;
      const want = target ? target.lat : r.lat;
      r.lat += Math.max(-maxLat, Math.min(maxLat, want - r.lat));
      let struck = null;
      if (target && best <= step + 2 && Math.abs(target.lat - r.lat) < ITEM_CFG.rocketHitWidth) struck = target;
      r.s = (r.s + step) % L;
      if (struck) {
        const at = sampleAt(this.track, struck.s);
        this.rockets.delete(r.id);
        this.events.push({ type: 'rocket-', id: r.id, kind: 'rocket', hit: true, x: at.x + at.rx * struck.lat, z: at.z + at.rz * struck.lat });
        this.hit(struck.id, r.owner, 'rocket', t);
      } else if (t >= r.until) {
        const at = sampleAt(this.track, r.s);
        this.rockets.delete(r.id);
        this.events.push({ type: 'rocket-', id: r.id, kind: 'rocket', hit: false, x: at.x + at.rx * r.lat, z: at.z + at.rz * r.lat });
      }
    }
    for (const h of [...this.hazards.values()]) {
      if (t >= h.until) {
        this.hazards.delete(h.id);
        this.events.push({ type: 'hazard-', id: h.id });
      }
    }
  }

  // A cannonball: straight-line motion in road coordinates, reflecting off the
  // walls, hitting whichever car it reaches first.
  tickBall(r, t, dt) {
    const L = this.track.length;
    const wall = this.track.width / 2 + 3.6; // just inside the barriers
    const s0 = r.s;
    const lat0 = r.lat;
    r.s = (r.s + r.vs * dt) % L;
    r.lat += r.vlat * dt;
    if (Math.abs(r.lat) > wall) {
      r.lat = Math.sign(r.lat) * (2 * wall - Math.abs(r.lat));
      r.vlat = -r.vlat;
      r.bounces++;
      this.events.push({ type: 'bounce', id: r.id, s: r.s, lat: r.lat, vlat: r.vlat });
    }
    // swept test in road coordinates against every car
    const step = r.vs * dt;
    const rad = ITEM_CFG.ballHitRadius;
    let struck = null;
    for (const q of this.players.values()) {
      if (!q.active || q.x === null) continue;
      if (q.id === r.owner && t < r.armedAt) continue;
      const ahead = (((q.s - s0) % L) + L) % L; // car relative to where the ball was
      if (ahead > step + rad && ahead < L - rad) continue;
      const k = step > 0 ? Math.max(0, Math.min(1, ahead > L / 2 ? 0 : ahead / step)) : 0;
      const latAt = lat0 + (r.lat - lat0) * k;
      if (Math.abs(q.lat - latAt) < rad) {
        struck = q;
        break;
      }
    }
    if (struck || t >= r.until || r.bounces > ITEM_CFG.ballMaxBounces) {
      const at = sampleAt(this.track, struck ? struck.s : r.s);
      const lat = struck ? struck.lat : r.lat;
      this.rockets.delete(r.id);
      this.events.push({ type: 'rocket-', id: r.id, kind: 'ball', hit: !!struck, x: at.x + at.rx * lat, z: at.z + at.rz * lat });
      if (struck) this.hit(struck.id, r.owner, 'ball', t);
    }
  }

  // Compact projectile positions for snapshots: [[id, s, lat, lateral speed], ...]
  rocketStates() {
    const out = [];
    for (const r of this.rockets.values()) out.push([r.id, Math.round(r.s * 10) / 10, Math.round(r.lat * 10) / 10, Math.round((r.vlat || 0) * 10) / 10]);
    return out;
  }

  // Everything a (re)joining client needs to rebuild the current state.
  snapshot() {
    return {
      boxes: this.boxes.map((b) => b.availableAt),
      hazards: [...this.hazards.values()].map((h) => ({ id: h.id, kind: h.kind, x: h.x, z: h.z, until: h.until, owner: h.owner })),
      rockets: [...this.rockets.values()].map((r) => ({ id: r.id, kind: r.kind, owner: r.owner, s: r.s, lat: r.lat, vlat: r.vlat || 0, vs: r.vs })),
      players: [...this.players.values()].map((p) => ({ id: p.id, item: p.item, readyAt: p.readyAt, shieldUntil: p.shieldUntil })),
    };
  }

  drain() {
    if (!this.events.length) return [];
    const ev = this.events;
    this.events = [];
    return ev;
  }
}

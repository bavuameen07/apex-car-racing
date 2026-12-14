// Track geometry: closed centripetal Catmull-Rom spline resampled by arc length.
// Pure JS so the Node server can use the exact same geometry for validation.

const SAMPLE_STEP = 2; // metres between samples

function catmullRom(p0, p1, p2, p3, t, alpha = 0.5) {
  // centripetal Catmull-Rom (Barry-Goldman), 2D
  const d = (a, b) => Math.max(1e-4, Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), alpha));
  const t0 = 0;
  const t1 = t0 + d(p0, p1);
  const t2 = t1 + d(p1, p2);
  const t3 = t2 + d(p2, p3);
  const tt = t1 + (t2 - t1) * t;
  const lerp = (a, b, ta, tb) => {
    const k = (tt - ta) / (tb - ta);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

const cache = new Map();

export function buildTrack(def) {
  if (cache.has(def.id)) return cache.get(def.id);
  const pts = def.points;
  const n = pts.length;
  // dense sampling
  const dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(8, Math.ceil(segLen / 0.5));
    for (let s = 0; s < steps; s++) dense.push(catmullRom(p0, p1, p2, p3, s / steps));
  }
  // cumulative length
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[cum.length - 1];
  const count = Math.round(length / SAMPLE_STEP);
  const step = length / count;
  const samples = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const target = k * step;
    while (cum[j + 1] < target) j++;
    const a = dense[j];
    const b = dense[(j + 1) % dense.length];
    const f = (target - cum[j]) / (cum[j + 1] - cum[j] || 1);
    samples.push({ x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, s: target });
  }
  // tangents, right-hand normals, curvature
  for (let k = 0; k < count; k++) {
    const prev = samples[(k - 1 + count) % count];
    const next = samples[(k + 1) % count];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    const smp = samples[k];
    smp.tx = tx;
    smp.tz = tz;
    // right of travel direction when looking down -Y... with Y up and heading (tx,tz),
    // the right-hand side is (-tz, tx) rotated: right = (−tz, tx)?  For heading +Z (0,1) right is −X.
    smp.rx = -tz;
    smp.rz = tx;
    smp.yaw = Math.atan2(tx, tz); // rotation about +Y so that local +Z faces travel
  }
  for (let k = 0; k < count; k++) {
    const a = samples[(k - 3 + count) % count];
    const b = samples[(k + 3) % count];
    let dyaw = b.yaw - a.yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    samples[k].curv = dyaw / (6 * step); // 1/m, signed
  }

  // road surface per sample (base surface, overridden by zones)
  const base = def.surface || 'tarmac';
  for (let k = 0; k < count; k++) {
    const f = k / count;
    let surf = base;
    for (const [from, to, id] of def.zones || []) if (f >= from && f < to) surf = id;
    samples[k].surf = surf;
  }
  // jumps: ramps across the road
  const jumps = (def.jumps || []).map((j, i) => {
    const idx = Math.round(j.at * count) % count;
    const sm = samples[idx];
    return { index: i, sample: idx, s: sm.s, x: sm.x, z: sm.z, yaw: sm.yaw, tx: sm.tx, tz: sm.tz, rx: sm.rx, rz: sm.rz, length: j.length, height: j.height };
  });

  const width = def.roadWidth;
  const cpCount = def.checkpoints || 12;
  const checkpoints = [];
  for (let c = 0; c < cpCount; c++) {
    const idx = Math.round((c / cpCount) * count) % count;
    checkpoints.push({ index: c, sample: idx, s: samples[idx].s });
  }

  const track = {
    id: def.id,
    def,
    samples,
    length,
    step,
    width,
    checkpoints,
    segLen: length / cpCount,
    jumps,
    mixed: new Set(samples.map((sm) => sm.surf)).size > 1,
  };
  cache.set(def.id, track);
  return track;
}

// Nearest sample to (x,z). If hint given, searches a window around it first.
export function nearest(track, x, z, hint = -1) {
  const { samples } = track;
  const n = samples.length;
  let best = -1;
  let bestD = Infinity;
  const scan = (from, to) => {
    for (let i = from; i <= to; i++) {
      const k = ((i % n) + n) % n;
      const p = samples[k];
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
  };
  if (hint >= 0) {
    scan(hint - 40, hint + 40);
    if (bestD > 30 * 30) {
      best = -1;
      bestD = Infinity;
      scan(0, n - 1);
    }
  } else scan(0, n - 1);
  const p = samples[best];
  const lateral = (x - p.x) * p.rx + (z - p.z) * p.rz;
  const along = (x - p.x) * p.tx + (z - p.z) * p.tz;
  let s = p.s + along;
  if (s < 0) s += track.length;
  if (s >= track.length) s -= track.length;
  return { index: best, s, lateral, dist: Math.sqrt(bestD) };
}

// Sample at an arbitrary arc distance (wraps).
export function sampleAt(track, s) {
  const n = track.samples.length;
  let ss = s % track.length;
  if (ss < 0) ss += track.length;
  const i = Math.floor(ss / track.step) % n;
  const a = track.samples[i];
  const b = track.samples[(i + 1) % n];
  const f = (ss - a.s) / track.step;
  const tx = a.tx + (b.tx - a.tx) * f;
  const tz = a.tz + (b.tz - a.tz) * f;
  const l = Math.hypot(tx, tz) || 1;
  return {
    x: a.x + (b.x - a.x) * f,
    z: a.z + (b.z - a.z) * f,
    tx: tx / l,
    tz: tz / l,
    rx: -tz / l,
    rz: tx / l,
    yaw: Math.atan2(tx, tz),
    curv: a.curv,
  };
}

// Ramp profile shared by physics colliders and the visual mesh: rises smoothly
// from the road to `height` over `length` metres (gentle entry, no kerb to hit).
// Returns points [d, y] (d = metres along the ramp).
export function rampProfile(jump, segments = 4) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const f = i / segments;
    pts.push([f * jump.length, jump.height * Math.pow(f, 1.5)]);
  }
  return pts;
}

// Surface id of the road at a sample index ('tarmac' | 'dirt' | 'sand' | 'mud').
export function surfaceAtIndex(track, index) {
  return track.samples[index]?.surf || 'tarmac';
}

// Grid slot positions behind the start/finish line, two abreast, staggered.
export function gridSlot(track, slot) {
  const row = Math.floor(slot / 2);
  const side = slot % 2 === 0 ? -1 : 1;
  const back = 14 + row * 9 + (slot % 2) * 3;
  const p = sampleAt(track, track.length - back);
  const off = side * track.width * 0.22;
  return { x: p.x + p.rx * off, y: 0.9, z: p.z + p.rz * off, yaw: p.yaw };
}

// Respawn pose on the centre line near a position.
export function respawnPose(track, x, z, hint = -1) {
  const nn = nearest(track, x, z, hint);
  const p = sampleAt(track, nn.s);
  const lat = Math.max(-track.width * 0.25, Math.min(track.width * 0.25, nn.lateral));
  return { x: p.x + p.rx * lat, y: 1.0, z: p.z + p.rz * lat, yaw: p.yaw };
}

// ---------------------------------------------------------------------------
// Race progress tracker. Used authoritatively by the server and locally for
// single player. Checkpoint 0 is the start/finish line.
// ---------------------------------------------------------------------------
export class ProgressTracker {
  constructor(track, totalLaps) {
    this.track = track;
    this.totalLaps = totalLaps;
    this.lap = 1;
    this.next = 1; // next checkpoint index expected
    this.hint = -1;
    this.progress = 0;
    this.finished = false;
    this.lapStart = 0;
    this.lapTimes = [];
    this.lastS = 0;
    this.lateral = 0;
    this.wrongWay = false;
  }

  // returns { checkpoint, lapCompleted, finished } events
  update(x, z, timeMs) {
    const t = this.track;
    const nn = nearest(t, x, z, this.hint);
    this.hint = nn.index;
    this.lateral = nn.lateral;
    const ev = { checkpoint: -1, lapCompleted: false, finished: false, lapTime: 0 };
    if (this.finished) return ev;
    const K = t.checkpoints.length;
    const cp = t.checkpoints[this.next];
    const ahead = (nn.s - cp.s + t.length) % t.length;
    const withinWidth = Math.abs(nn.lateral) < t.width / 2 + 18;
    if (ahead < 45 && withinWidth) {
      ev.checkpoint = this.next;
      if (this.next === 0) {
        const lapTime = timeMs - this.lapStart;
        this.lapTimes.push(lapTime);
        this.lapStart = timeMs;
        ev.lapCompleted = true;
        ev.lapTime = lapTime;
        if (this.lap >= this.totalLaps) {
          this.finished = true;
          ev.finished = true;
        } else this.lap++;
        this.next = 1;
      } else {
        this.next = (this.next + 1) % K;
      }
    }
    // wrong-way detection: s moving backwards
    let ds = nn.s - this.lastS;
    if (ds > t.length / 2) ds -= t.length;
    if (ds < -t.length / 2) ds += t.length;
    this.wrongWay = ds < -0.05;
    this.lastS = nn.s;
    // continuous progress for ranking
    const passed = this.next === 0 ? K - 1 : this.next - 1;
    const nextCp = t.checkpoints[this.next];
    const dist = (nextCp.s - nn.s + t.length) % t.length;
    const frac = Math.max(0, Math.min(1, 1 - dist / t.segLen));
    this.progress = this.finished ? this.totalLaps * K + 1 : (this.lap - 1) * K + passed + frac;
    return ev;
  }
}

// Procedural racing audio on the Web Audio API. No sample files needed: engines,
// tyres, wind, impacts, turbo and UI sounds are synthesised in real time so the
// engine pitch can follow RPM and load continuously.
import { getSettings, useSettings } from '../state/settings.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buses = null;
    this.player = null;
    this.remotes = new Map();
    this.noise = null;
    this.ambient = null;
    this.unlocked = false;
  }

  // Must be called from a user gesture at least once.
  unlock() {
    if (!this.ctx) this.init();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.unlocked = true;
  }

  init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.connect(ctx.destination);
    const master = ctx.createGain();
    master.connect(comp);
    const mk = () => {
      const g = ctx.createGain();
      g.connect(master);
      return g;
    };
    this.buses = { master, engine: mk(), environment: mk(), effects: mk(), ui: mk() };
    // noise buffers
    this.noise = makeNoise(ctx, 2, 'white');
    this.brown = makeNoise(ctx, 2, 'brown');
    this.applyVolumes(getSettings());
    useSettings.subscribe((s) => this.applyVolumes(s));
    const unlock = () => this.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  applyVolumes(s) {
    if (!this.buses) return;
    const t = this.ctx.currentTime;
    const v = s.volume;
    this.buses.master.gain.setTargetAtTime(s.muted ? 0 : v.master, t, 0.05);
    for (const k of ['engine', 'environment', 'effects', 'ui']) this.buses[k].gain.setTargetAtTime(v[k], t, 0.05);
  }

  toggleMute() {
    const s = getSettings();
    s.set({ muted: !s.muted });
  }

  noiseSource(buffer = this.noise) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = Math.random();
    src.start(0, Math.random() * 1.5);
    return src;
  }

  // ------------------------------------------------------------- player car
  startPlayerCar(spec) {
    if (!this.ctx) this.init();
    if (!this.ctx) return;
    this.stopPlayerCar();
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.buses.engine);
    out.gain.setTargetAtTime(1, ctx.currentTime, 0.4);
    const engine = createEngineVoice(ctx, spec, out, true, this);

    // tyres: band-passed noise
    const tyreSrc = this.noiseSource();
    const tyreBp = ctx.createBiquadFilter();
    tyreBp.type = 'bandpass';
    tyreBp.frequency.value = 1300;
    tyreBp.Q.value = 6;
    const tyreBp2 = ctx.createBiquadFilter();
    tyreBp2.type = 'bandpass';
    tyreBp2.frequency.value = 2400;
    tyreBp2.Q.value = 8;
    const tyreGain = ctx.createGain();
    tyreGain.gain.value = 0;
    tyreSrc.connect(tyreBp).connect(tyreGain);
    tyreSrc.connect(tyreBp2).connect(tyreGain);
    tyreGain.connect(this.buses.effects);

    // wind
    const windSrc = this.noiseSource();
    const windLp = ctx.createBiquadFilter();
    windLp.type = 'lowpass';
    windLp.frequency.value = 600;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windLp).connect(windGain).connect(this.buses.environment);

    // road rumble
    const roadSrc = this.noiseSource(this.brown);
    const roadLp = ctx.createBiquadFilter();
    roadLp.type = 'lowpass';
    roadLp.frequency.value = 180;
    const roadGain = ctx.createGain();
    roadGain.gain.value = 0;
    roadSrc.connect(roadLp).connect(roadGain).connect(this.buses.environment);
    // gravel
    const gravSrc = this.noiseSource();
    const gravHp = ctx.createBiquadFilter();
    gravHp.type = 'bandpass';
    gravHp.frequency.value = 3500;
    gravHp.Q.value = 0.7;
    const gravGain = ctx.createGain();
    gravGain.gain.value = 0;
    gravSrc.connect(gravHp).connect(gravGain).connect(this.buses.environment);

    // nitro hiss
    const nitroSrc = this.noiseSource();
    const nitroBp = ctx.createBiquadFilter();
    nitroBp.type = 'bandpass';
    nitroBp.frequency.value = 900;
    nitroBp.Q.value = 1.2;
    const nitroGain = ctx.createGain();
    nitroGain.gain.value = 0;
    nitroSrc.connect(nitroBp).connect(nitroGain).connect(this.buses.effects);

    this.player = {
      spec, out, engine, tyreGain, tyreBp, windGain, windLp, roadGain, gravGain, nitroGain, nitroBp,
      sources: [tyreSrc, windSrc, roadSrc, gravSrc, nitroSrc], lastThrottle: 0, nitroWas: false,
    };
  }

  updatePlayerCar(st) {
    const p = this.player;
    if (!p || !this.ctx) return;
    const t = this.ctx.currentTime;
    p.engine.update(st.rpm, st.throttle, st.speed, t);
    const sp = st.speed;
    p.tyreGain.gain.setTargetAtTime(st.skid * 0.55 * clamp(sp / 8, 0.2, 1), t, 0.05);
    p.tyreBp.frequency.setTargetAtTime(1100 + st.skid * 500 + Math.sin(t * 13) * 120, t, 0.05);
    p.windGain.gain.setTargetAtTime(clamp((sp * sp) / 6400, 0, 1) * 0.45, t, 0.1);
    p.windLp.frequency.setTargetAtTime(400 + sp * 25, t, 0.1);
    p.roadGain.gain.setTargetAtTime(st.grounded ? clamp(sp / 50, 0, 1) * 0.5 : 0, t, 0.1);
    p.gravGain.gain.setTargetAtTime(st.offroad && st.grounded ? clamp(sp / 25, 0, 1) * 0.35 : 0, t, 0.08);
    p.nitroGain.gain.setTargetAtTime(st.nitro ? 0.35 : 0, t, st.nitro ? 0.05 : 0.25);
    p.nitroBp.frequency.setTargetAtTime(st.nitro ? 1400 : 700, t, 0.3);
    if (st.nitro && !p.nitroWas) this.whoosh();
    p.nitroWas = st.nitro;
    // turbo blow-off when lifting from high throttle
    if (!p.spec.electric && p.lastThrottle > 0.8 && st.throttle < 0.2 && st.rpm > p.spec.redline * 0.55) this.blowOff();
    p.lastThrottle = st.throttle;
  }

  shift(up) {
    const p = this.player;
    if (!p || p.spec.electric) return;
    const t = this.ctx.currentTime;
    // brief engine-cut dip
    p.out.gain.cancelScheduledValues(t);
    p.out.gain.setValueAtTime(p.out.gain.value, t);
    p.out.gain.linearRampToValueAtTime(up ? 0.45 : 0.75, t + 0.04);
    p.out.gain.linearRampToValueAtTime(1, t + 0.16);
    this.click(up ? 180 : 140, 0.08, 'effects', 0.25);
    if (up) this.blowOff(0.18);
  }

  stopPlayerCar() {
    const p = this.player;
    if (!p) return;
    const t = this.ctx.currentTime;
    p.out.gain.setTargetAtTime(0, t, 0.1);
    p.tyreGain.gain.setTargetAtTime(0, t, 0.05);
    p.windGain.gain.setTargetAtTime(0, t, 0.05);
    p.roadGain.gain.setTargetAtTime(0, t, 0.05);
    p.gravGain.gain.setTargetAtTime(0, t, 0.05);
    p.nitroGain.gain.setTargetAtTime(0, t, 0.05);
    setTimeout(() => {
      p.engine.stop();
      p.sources.forEach((s) => s.stop());
      p.out.disconnect();
    }, 500);
    this.player = null;
  }

  // --------------------------------------------------- remote / AI engines
  addRemote(id, spec) {
    if (!this.ctx || this.remotes.has(id) || this.remotes.size >= 7) return;
    const ctx = this.ctx;
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 8;
    panner.maxDistance = 400;
    panner.rolloffFactor = 1.4;
    const out = ctx.createGain();
    out.gain.value = 0.55;
    out.connect(panner).connect(this.buses.engine);
    const engine = createEngineVoice(ctx, spec, out, false, this);
    // remote tyres
    const tyreSrc = this.noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    bp.Q.value = 6;
    const tyreGain = ctx.createGain();
    tyreGain.gain.value = 0;
    tyreSrc.connect(bp).connect(tyreGain).connect(panner);
    this.remotes.set(id, { engine, panner, out, tyreGain, tyreSrc });
  }

  updateRemote(id, pos, rpm, throttle, skid, speed) {
    const r = this.remotes.get(id);
    if (!r) return;
    const t = this.ctx.currentTime;
    setPannerPos(r.panner, pos, t);
    r.engine.update(rpm, throttle, speed, t);
    r.tyreGain.gain.setTargetAtTime(skid * 0.5, t, 0.06);
  }

  removeRemote(id) {
    const r = this.remotes.get(id);
    if (!r) return;
    r.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    r.tyreGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    setTimeout(() => {
      r.engine.stop();
      r.tyreSrc.stop();
      r.panner.disconnect();
    }, 300);
    this.remotes.delete(id);
  }

  setListener(pos, fwd, up) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(pos.x, t, 0.02);
      l.positionY.setTargetAtTime(pos.y, t, 0.02);
      l.positionZ.setTargetAtTime(pos.z, t, 0.02);
      l.forwardX.setTargetAtTime(fwd.x, t, 0.02);
      l.forwardY.setTargetAtTime(fwd.y, t, 0.02);
      l.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
      l.upX.setTargetAtTime(up.x, t, 0.02);
      l.upY.setTargetAtTime(up.y, t, 0.02);
      l.upZ.setTargetAtTime(up.z, t, 0.02);
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }

  stopAllCars() {
    this.stopPlayerCar();
    for (const id of [...this.remotes.keys()]) this.removeRemote(id);
  }

  // --------------------------------------------------------- one-shot fx
  impact(strength, metal = true) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const vol = clamp(strength / 14, 0.15, 1);
    // noise crunch
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5000, t);
    lp.frequency.exponentialRampToValueAtTime(300, t + 0.35);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol * 0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4 + vol * 0.3);
    src.connect(lp).connect(g).connect(this.buses.effects);
    src.start(t, Math.random());
    src.stop(t + 0.8);
    // low thump
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.25);
    const og = ctx.createGain();
    og.gain.setValueAtTime(vol, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(og).connect(this.buses.effects);
    o.start(t);
    o.stop(t + 0.35);
    // metallic ring for heavier hits
    if (metal && strength > 4) {
      for (const f of [523, 1187, 1873]) {
        const m = ctx.createOscillator();
        m.type = 'triangle';
        m.frequency.value = f * (0.9 + Math.random() * 0.2);
        const mg = ctx.createGain();
        mg.gain.setValueAtTime(vol * 0.08, t);
        mg.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        m.connect(mg).connect(this.buses.effects);
        m.start(t);
        m.stop(t + 0.65);
      }
    }
  }

  whoosh() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2;
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(3000, t + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.6, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    src.connect(bp).connect(g).connect(this.buses.effects);
    src.start(t);
    src.stop(t + 0.75);
  }

  blowOff(vol = 0.3) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3;
    bp.frequency.setValueAtTime(4200, t);
    bp.frequency.exponentialRampToValueAtTime(1500, t + 0.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(bp).connect(g).connect(this.buses.effects);
    src.start(t, Math.random());
    src.stop(t + 0.4);
  }

  tone(freq, dur, bus = 'ui', vol = 0.3, type = 'sine', when = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.buses[bus]);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  click(freq = 900, dur = 0.04, bus = 'ui', vol = 0.15) {
    this.tone(freq, dur, bus, vol, 'triangle');
  }

  uiHover() {
    this.tone(1400, 0.035, 'ui', 0.05, 'sine');
  }
  uiClick() {
    this.tone(880, 0.05, 'ui', 0.14, 'triangle');
    this.tone(1320, 0.06, 'ui', 0.08, 'sine', 0.025);
  }
  countdownBeep(go) {
    if (go) {
      this.tone(988, 0.6, 'effects', 0.35, 'square');
      this.tone(1976, 0.5, 'effects', 0.1, 'sine');
    } else this.tone(587, 0.25, 'effects', 0.3, 'square');
  }
  checkpoint() {
    this.tone(1046, 0.12, 'effects', 0.12, 'sine');
  }
  lap() {
    this.tone(784, 0.18, 'effects', 0.22, 'triangle');
    this.tone(1175, 0.3, 'effects', 0.22, 'triangle', 0.14);
  }
  finish(win) {
    const notes = win ? [523, 659, 784, 1046, 1318] : [523, 659, 784];
    notes.forEach((f, i) => this.tone(f, 0.4, 'effects', 0.2, 'triangle', i * 0.12));
    if (win) [1046, 1318, 1568].forEach((f) => this.tone(f, 1.2, 'effects', 0.12, 'sawtooth', notes.length * 0.12));
  }
  wrong() {
    this.tone(220, 0.2, 'ui', 0.2, 'square');
  }

  // ------------------------------------------------------ items & jumps
  // vol scales with distance for things that happen to other cars (0..1)
  itemPickup() {
    [1318, 1568, 2093].forEach((f, i) => this.tone(f, 0.09, 'effects', 0.16, 'triangle', i * 0.05));
  }
  itemReady(kind) {
    const base = { turbo: 880, rocket: 660, oil: 440, shield: 990, slime: 392, ball: 523 }[kind] || 880;
    this.tone(base, 0.12, 'effects', 0.2, 'square');
    this.tone(base * 1.5, 0.2, 'effects', 0.16, 'triangle', 0.09);
  }
  itemUse(kind, vol = 1) {
    if (!this.ctx || vol <= 0.02) return;
    if (kind === 'turbo') {
      this.whoosh();
      this.tone(180, 0.5, 'effects', 0.25 * vol, 'sawtooth');
    } else if (kind === 'rocket') {
      this.sweep(900, 220, 0.45, 0.35 * vol, 'sawtooth');
      this.blowOff(0.4 * vol);
    } else if (kind === 'oil') {
      this.sweep(300, 90, 0.3, 0.3 * vol, 'sine');
      this.blowOff(0.2 * vol);
    } else if (kind === 'shield') {
      [523, 784, 1046].forEach((f, i) => this.tone(f, 0.5, 'effects', 0.12 * vol, 'sine', i * 0.04));
    } else if (kind === 'slime') {
      this.sweep(520, 140, 0.28, 0.3 * vol, 'triangle'); // wet splat
      this.blowOff(0.18 * vol);
    } else if (kind === 'ball') {
      this.impact(7 * vol, true); // heavy clang as it is launched
      this.sweep(120, 60, 0.5, 0.45 * vol, 'sine');
    }
  }
  // stuck in slime: a long squelch
  stuckInSlime(vol = 1) {
    if (vol <= 0.02) return;
    this.sweep(300, 90, 0.7, 0.35 * vol, 'triangle');
    this.blowOff(0.2 * vol);
  }
  // cannonball bouncing off a wall
  ballBounce(vol = 1) {
    if (vol <= 0.05) return;
    this.impact(5 * vol, true);
  }
  explosion(vol = 1) {
    if (vol <= 0.02) return;
    this.impact(16 * vol, false);
    this.sweep(160, 30, 0.7, 0.6 * vol, 'sine');
  }
  shieldBlock(vol = 1) {
    if (vol <= 0.02) return;
    [1568, 1175, 784].forEach((f, i) => this.tone(f, 0.25, 'effects', 0.16 * vol, 'triangle', i * 0.05));
    this.blowOff(0.25 * vol);
  }
  spinOut(vol = 1) {
    if (vol <= 0.02) return;
    this.sweep(1500, 500, 0.9, 0.16 * vol, 'sawtooth'); // long tyre squeal
  }
  land(airTime) {
    if (!this.ctx) return;
    const k = clamp(airTime / 1.2, 0.25, 1);
    this.sweep(95, 40, 0.22, 0.7 * k, 'sine');
    this.blowOff(0.12 * k);
  }
  driftBoost(level) {
    this.whoosh();
    this.tone(level > 1 ? 1320 : 990, 0.18, 'effects', 0.16, 'triangle');
  }
  // pitch sweep helper
  sweep(from, to, dur, vol = 0.3, type = 'sine', bus = 'effects') {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, vol), t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.buses[bus]);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // ambient bed (city hum / waves / rain)
  setAmbient(kind, rain) {
    if (!this.ctx) this.init();
    if (!this.ctx) return;
    this.stopAmbient();
    const ctx = this.ctx;
    const nodes = [];
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.buses.environment);
    out.gain.setTargetAtTime(1, ctx.currentTime, 1);
    const add = (buffer, type, freq, q, vol, lfo) => {
      const s = this.noiseSource(buffer);
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = vol;
      s.connect(f).connect(g).connect(out);
      nodes.push(s);
      if (lfo) {
        const o = ctx.createOscillator();
        o.frequency.value = lfo;
        const og = ctx.createGain();
        og.gain.value = vol * 0.8;
        o.connect(og).connect(g.gain);
        o.start();
        nodes.push(o);
      }
    };
    if (kind === 'coast') add(this.brown, 'lowpass', 500, 0.5, 0.25, 0.09); // waves
    if (kind === 'city' || kind === 'neon') add(this.brown, 'lowpass', 250, 0.7, 0.12); // city hum
    if (kind === 'mountain') add(this.noise, 'bandpass', 400, 0.4, 0.04, 0.05); // breeze
    if (kind === 'circuit') add(this.brown, 'bandpass', 700, 0.4, 0.05, 0.2); // crowd murmur
    if (rain) add(this.noise, 'highpass', 2500, 0.5, 0.18);
    this.ambient = { out, nodes };
  }

  stopAmbient() {
    const a = this.ambient;
    if (!a) return;
    a.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
    setTimeout(() => {
      a.nodes.forEach((n) => n.stop());
      a.out.disconnect();
    }, 800);
    this.ambient = null;
  }
}

// Engine voice: harmonics locked to the firing frequency, load-dependent filter,
// distortion for grit, sub rumble, and a turbo whistle. EVs get a motor whine.
function createEngineVoice(ctx, spec, out, detailed, ae) {
  const cyl = spec.style === 'muscle' ? 8 : spec.style === 'hyper' ? 10 : spec.style === 'gt' ? 8 : 6;
  const nodes = [];
  const mix = ctx.createGain();
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 1.5;
  const shaper = ctx.createWaveShaper();
  shaper.curve = distortionCurve(spec.style === 'muscle' ? 22 : 12);
  shaper.oversample = detailed ? '2x' : 'none';
  const level = ctx.createGain();
  level.gain.value = 0.3;
  mix.connect(shaper).connect(lp).connect(level).connect(out);

  const oscs = [];
  if (spec.electric) {
    const defs = [
      { type: 'sine', mul: 1, g: 0.35 },
      { type: 'triangle', mul: 2.01, g: 0.12 },
      { type: 'sine', mul: 3.5, g: 0.05 },
    ];
    for (const d of defs) {
      const o = ctx.createOscillator();
      o.type = d.type;
      const g = ctx.createGain();
      g.gain.value = d.g;
      o.connect(g).connect(mix);
      o.start();
      oscs.push({ o, mul: d.mul });
      nodes.push(o);
    }
    shaper.curve = distortionCurve(1);
  } else {
    const defs = detailed
      ? [
          { type: 'sawtooth', mul: 1, g: 0.5 },
          { type: 'square', mul: 0.5, g: 0.35 },
          { type: 'sawtooth', mul: 2.003, g: 0.18 },
          { type: 'triangle', mul: 3.01, g: 0.12 },
          { type: 'sine', mul: 0.25, g: 0.4 },
        ]
      : [
          { type: 'sawtooth', mul: 1, g: 0.5 },
          { type: 'square', mul: 0.5, g: 0.3 },
        ];
    for (const d of defs) {
      const o = ctx.createOscillator();
      o.type = d.type;
      const g = ctx.createGain();
      g.gain.value = d.g;
      o.connect(g).connect(mix);
      o.start();
      oscs.push({ o, mul: d.mul });
      nodes.push(o);
    }
  }
  // cylinder pulse "lumpiness" via amplitude modulation
  const am = ctx.createOscillator();
  am.type = 'sine';
  const amGain = ctx.createGain();
  amGain.gain.value = 0.15;
  am.connect(amGain).connect(mix.gain);
  am.start();
  nodes.push(am);

  // exhaust rasp: noise through band-pass tracking rpm
  let raspBp = null;
  let raspGain = null;
  if (detailed && !spec.electric) {
    const src = ae.noiseSource();
    raspBp = ctx.createBiquadFilter();
    raspBp.type = 'bandpass';
    raspBp.Q.value = 4;
    raspGain = ctx.createGain();
    raspGain.gain.value = 0;
    src.connect(raspBp).connect(raspGain).connect(out);
    nodes.push(src);
  }
  // turbo whistle
  let turbo = null;
  let turboGain = null;
  if (detailed && !spec.electric) {
    turbo = ctx.createOscillator();
    turbo.type = 'sine';
    turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turbo.connect(turboGain).connect(out);
    turbo.start();
    nodes.push(turbo);
  }
  let smoothThrottle = 0;
  return {
    update(rpm, throttle, speed, t) {
      smoothThrottle += (throttle - smoothThrottle) * 0.2;
      const r = Math.max(spec.electric ? 200 : 700, rpm);
      const f = spec.electric ? 40 + (r / spec.redline) * 900 : (r / 60) * (cyl / 2);
      for (const { o, mul } of oscs) o.frequency.setTargetAtTime(f * mul, t, 0.02);
      am.frequency.setTargetAtTime(f / (cyl / 2), t, 0.02);
      amGain.gain.setTargetAtTime(spec.electric ? 0 : 0.25 * (1 - r / spec.redline), t, 0.05);
      const load = 0.35 + smoothThrottle * 0.65;
      lp.frequency.setTargetAtTime(spec.electric ? 3500 : 300 + f * (2 + smoothThrottle * 5), t, 0.03);
      const lvl = spec.electric ? 0.06 + (r / spec.redline) * 0.22 : 0.17 + load * 0.2 * (0.6 + (0.4 * r) / spec.redline);
      level.gain.setTargetAtTime(lvl, t, 0.04);
      if (raspBp) {
        raspBp.frequency.setTargetAtTime(f * 3, t, 0.03);
        raspGain.gain.setTargetAtTime(smoothThrottle * 0.08 * (r / spec.redline), t, 0.05);
      }
      if (turbo) {
        turbo.frequency.setTargetAtTime(2200 + (r / spec.redline) * 4500, t, 0.1);
        turboGain.gain.setTargetAtTime(smoothThrottle * (r / spec.redline) ** 2 * 0.025, t, 0.15);
      }
    },
    stop() {
      for (const n of nodes) {
        try {
          n.stop();
        } catch {}
      }
      level.disconnect();
    },
  };
}

function setPannerPos(p, pos, t) {
  if (p.positionX) {
    p.positionX.setTargetAtTime(pos.x, t, 0.03);
    p.positionY.setTargetAtTime(pos.y, t, 0.03);
    p.positionZ.setTargetAtTime(pos.z, t, 0.03);
  } else p.setPosition(pos.x, pos.y, pos.z);
}

function distortionCurve(k) {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

function makeNoise(ctx, seconds, kind) {
  const len = ctx.sampleRate * seconds;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'brown') {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    } else d[i] = w;
  }
  return buf;
}

export const audio = new AudioEngine();

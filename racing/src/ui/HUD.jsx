// In-race HUD. Per-frame values are written straight to DOM nodes via refs
// (no React re-render per frame); lists update at a low rate.
import { useEffect, useRef, useState } from 'react';
import { fmtTime } from '../game/RaceSession.js';
import { useSettings } from '../state/settings.js';
import { ItemIcon } from './ItemIcon.jsx';
import { audio } from '../audio/AudioEngine.js';
import { ITEMS, ITEM_IDS, ITEM_CFG } from '../../shared/items.js';
import { getSurface } from '../../shared/surfaces.js';

const ARC_START = 135;
const ARC_SWEEP = 270;
const polar = (cx, cy, r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};
const arcPath = (cx, cy, r, a0, a1) => {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  return `M${x0},${y0} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1},${y1}`;
};

export function HUD({ session, fps, touch = false }) {
  const units = useSettings((s) => s.units);
  const showFps = useSettings((s) => s.showFps);
  const refs = {
    speed: useRef(), gear: useRef(), rpmArc: useRef(), lap: useRef(), pos: useRef(), time: useRef(), lapTime: useRef(),
    best: useRef(), last: useRef(), nitro: useRef(), nitroBar: useRef(), dmg: useRef(), ping: useRef(), mapDots: useRef(),
    drift: useRef(), slot: useRef(), itemName: useRef(), shieldBar: useRef(), surface: useRef(), root: useRef(),
  };
  const iconRefs = useRef({});
  const [countdown, setCountdown] = useState(null);
  const [wrongWay, setWrongWay] = useState(false);
  const [standings, setStandings] = useState([]);
  const [messages, setMessages] = useState([]);
  const hud = session.hud;
  const R = 112;
  const totalLen = (Math.PI * 2 * R * ARC_SWEEP) / 360;

  useEffect(() => session.on('messages', (m) => setMessages(m.slice(-3))), [session]);

  useEffect(() => {
    let raf;
    let slow = 0;
    let lastCd = undefined;
    let lastWW = false;
    const mul = units === 'mph' ? 2.23694 : 3.6;
    // Every DOM write costs style/layout/paint work on top of the 3D frame, so
    // values are written only when they change, and at the rate the eye needs.
    let frame = 0;
    const last = { sp: -1, gear: -1, f: -1, col: '', n: -1, na: null, d: -1, st: '', dr: -1, shown: '', cls: '', sh: -1, surf: '', stuck: false };
    const loop = () => {
      const r = refs;
      frame++;
      const sp = Math.round(hud.speed * mul);
      if (sp !== last.sp && r.speed.current) {
        r.speed.current.textContent = sp;
        last.sp = sp;
      }
      if (hud.gear !== last.gear && r.gear.current) {
        r.gear.current.textContent = hud.gear === 0 ? 'R' : hud.gear;
        last.gear = hud.gear;
      }
      if (frame % 2 === 0 && r.rpmArc.current) {
        // rev arc at 30 Hz
        const f = Math.min(1, hud.rpm / hud.redline);
        if (Math.abs(f - last.f) > 0.004) {
          r.rpmArc.current.style.strokeDashoffset = String(totalLen * (1 - f));
          last.f = f;
          const col = f > 0.9 ? '#ff2d3d' : f > 0.75 ? '#ff8a1f' : '#ffffff';
          if (col !== last.col) {
            r.rpmArc.current.style.stroke = col;
            last.col = col;
          }
        }
      }
      if (frame % 3 === 0) {
        // timers at 20 Hz
        if (r.time.current) r.time.current.textContent = fmtTime(hud.raceTime);
        if (r.lapTime.current) r.lapTime.current.textContent = fmtTime(hud.lapTime);
      }
      if (r.nitroBar.current) {
        const n = Math.round(hud.nitro * 200) / 200;
        if (n !== last.n) {
          r.nitroBar.current.style.transform = `scaleX(${n})`; // compositor-only, no layout
          last.n = n;
        }
        if (hud.nitroActive !== last.na) {
          r.nitro.current.className = `nitro-bar ${hud.nitroActive ? 'active' : ''}`;
          last.na = hud.nitroActive;
        }
      }
      const d = Math.round(hud.damage * 100) / 100;
      if (d !== last.d && r.dmg.current) {
        r.dmg.current.style.transform = `scaleX(${d})`;
        last.d = d;
      }
      // green glow round the screen while stuck in slime
      if (!!hud.stuck !== last.stuck && r.root.current) {
        last.stuck = !!hud.stuck;
        r.root.current.classList.toggle('slimed', last.stuck);
      }
      // drift-boost charge (arcade handling)
      if (r.drift.current) {
        const dr = Math.round(Math.min(1, hud.drift / 1.3) * 50) / 50;
        if (dr !== last.dr) {
          r.drift.current.style.transform = `scaleX(${dr})`;
          r.drift.current.parentNode.className = `drift-bar ${hud.drift > 1.3 ? 'super' : hud.drift > 0.45 ? 'ready' : ''}`;
          last.dr = dr;
        }
      }
      // item slot: empty, roulette spinning, or ready to use
      if (r.slot.current) {
        const rolling = hud.item && !hud.itemReady;
        const shown = !hud.item ? '' : rolling ? ITEM_IDS[Math.floor(frame / 4) % ITEM_IDS.length] : hud.item;
        if (shown !== last.shown) {
          for (const id of ITEM_IDS) if (iconRefs.current[id]) iconRefs.current[id].style.opacity = id === shown ? 1 : 0;
          last.shown = shown;
        }
        const cls = !hud.item ? 'empty' : rolling ? 'rolling' : 'ready';
        if (cls !== last.cls) {
          r.slot.current.className = `item-slot ${cls}`;
          r.slot.current.style.setProperty('--item', cls === 'ready' ? ITEMS[hud.item].color : '#8b93a7');
          if (r.itemName.current) r.itemName.current.textContent = cls === 'ready' ? ITEMS[hud.item].name : cls === 'rolling' ? '...' : 'Item';
          if (cls === 'ready') audioReady(hud.item);
          last.cls = cls;
        }
        const sh = Math.round(Math.min(1, hud.shield / ITEM_CFG.shieldMs) * 40) / 40;
        if (sh !== last.sh && r.shieldBar.current) {
          r.shieldBar.current.style.transform = `scaleX(${sh})`;
          r.shieldBar.current.parentNode.style.opacity = sh > 0 ? 1 : 0;
          last.sh = sh;
        }
      }
      if (hud.countdown !== lastCd) {
        lastCd = hud.countdown;
        setCountdown(hud.countdown);
      }
      if (hud.wrongWay !== lastWW) {
        lastWW = hud.wrongWay;
        setWrongWay(hud.wrongWay);
      }
      if (++slow % 10 === 0) {
        if (r.lap.current) r.lap.current.textContent = session.totalLaps > 100 ? `${hud.lap}` : `${hud.lap}/${hud.totalLaps}`;
        if (r.pos.current) r.pos.current.textContent = `${hud.position}`;
        if (r.best.current) r.best.current.textContent = fmtTime(hud.bestLap);
        if (r.last.current) r.last.current.textContent = fmtTime(hud.lastLap);
        if (r.ping.current) r.ping.current.textContent = hud.ping ? `${hud.ping} ms` : '';
        // what the tyres are on, when it is not plain tarmac
        const surf = hud.surface || 'tarmac';
        if (surf !== last.surf && r.surface.current) {
          const el = r.surface.current;
          el.textContent = surf === 'offroad' ? 'OFF ROAD' : getSurface(surf).name.toUpperCase();
          el.className = `surface-chip ${surf === 'tarmac' ? 'hidden' : surf}`;
          last.surf = surf;
        }
        // re-render the list only when the order or a status actually changed
        const sig = hud.standings.map((x) => `${x.id}${x.pos}${x.finished ? 'f' : ''}${x.connected ? '' : 'd'}${x.name}`).join('|');
        if (sig !== last.st) {
          last.st = sig;
          setStandings(hud.standings);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, units]);

  const practice = session.totalLaps > 100;
  const redFrom = ARC_START + ARC_SWEEP * 0.9;
  return (
    <div className={`hud ${touch ? 'touch' : ''}`} ref={refs.root}>
      <div className="tl">
        {!practice && session.cars.length > 1 && (
          <div className="hud-box">
            <div>
              <div className="hud-label">Position</div>
              <div className="hud-big">
                <span ref={refs.pos}>1</span>
                <small>/{hud.totalCars}</small>
              </div>
            </div>
          </div>
        )}
        <div className="hud-box">
          <div>
            <div className="hud-label">Lap</div>
            <div className="hud-mid" ref={refs.lap}>1</div>
          </div>
        </div>
        {standings.length > 1 && (
          <div className="standings">
            {standings.map((s) => (
              <div key={s.id} className={`s-row ${s.local ? 'me' : ''} ${s.connected ? '' : 'off'}`}>
                <div style={{ display: 'contents' }}>
                  <span className="s-pos">{s.pos}</span>
                  <span>
                    {s.name}
                    {s.finished ? ' 🏁' : ''}
                    {!s.connected ? ' (reconnecting…)' : ''}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="tr">
        <div className="hud-box">
          <div>
            <div className="hud-label">Race</div>
            <div className="hud-time" ref={refs.time}>--:--.---</div>
          </div>
        </div>
        <div className="hud-box">
          <div>
            <div className="hud-label">Lap time</div>
            <div className="hud-time" ref={refs.lapTime}>--:--.---</div>
            <div className="hud-small">
              Last <span ref={refs.last}>--:--.---</span>
            </div>
            <div className="hud-small">
              Best <span ref={refs.best}>--:--.---</span>
            </div>
          </div>
        </div>
        <div className="hud-small" ref={refs.ping} />
        <Minimap session={session} />
      </div>

      <div className="br">
        <div className="speedo">
          <svg viewBox="0 0 260 260">
            <defs>
              <linearGradient id="spdg" x1="0" x2="1">
                <stop offset="0" stopColor="#ffffff" />
                <stop offset="1" stopColor="#ffd0d4" />
              </linearGradient>
            </defs>
            <circle cx="130" cy="130" r="122" fill="rgba(5,6,10,0.6)" stroke="rgba(255,255,255,0.08)" />
            <path d={arcPath(130, 130, R, ARC_START, ARC_START + ARC_SWEEP)} stroke="rgba(255,255,255,0.12)" strokeWidth="10" fill="none" />
            <path d={arcPath(130, 130, R, redFrom, ARC_START + ARC_SWEEP)} stroke="rgba(255,45,61,0.55)" strokeWidth="10" fill="none" />
            <path
              ref={refs.rpmArc}
              d={arcPath(130, 130, R, ARC_START, ARC_START + ARC_SWEEP)}
              stroke="#fff"
              strokeWidth="10"
              fill="none"
              strokeDasharray={totalLen}
              strokeDashoffset={totalLen}
            />
            {Array.from({ length: 11 }, (_, i) => {
              const a = ARC_START + (ARC_SWEEP * i) / 10;
              const [x0, y0] = polar(130, 130, 98, a);
              const [x1, y1] = polar(130, 130, 90, a);
              return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} stroke="rgba(255,255,255,0.4)" strokeWidth="2" />;
            })}
            <text x="130" y="232" textAnchor="middle" fill="#aab2c5" fontSize="10" letterSpacing="3" fontFamily="Segoe UI" fontWeight="700">
              RPM ×1000
            </text>
          </svg>
          <div className="readout">
            <div className="kmh" ref={refs.speed}>0</div>
            <div className="unit">{units === 'mph' ? 'MPH' : 'KM/H'}</div>
          </div>
          <div className="gear" ref={refs.gear}>1</div>
        </div>
      </div>

      {session.items && (
        <div className="bc" onPointerDown={touch ? () => session.useItem() : undefined}>
          <div className="shield-timer">
            <i ref={refs.shieldBar} />
          </div>
          <div className="item-slot empty" ref={refs.slot}>
            {ITEM_IDS.map((id) => (
              <span key={id} className="item-icon" style={{ opacity: 0 }} ref={(el) => (iconRefs.current[id] = el)}>
                <ItemIcon item={id} size={58} />
              </span>
            ))}
            <kbd>{touch ? 'TAP' : 'F'}</kbd>
          </div>
          <div className="item-name" ref={refs.itemName}>Item</div>
        </div>
      )}

      <div className="bl">
        <div className="surface-chip hidden" ref={refs.surface} />
        {session.arcade && (
          <>
            <div className="hud-label" style={{ marginLeft: 20 }}>Drift boost</div>
            <div className="drift-bar">
              <i ref={refs.drift} />
            </div>
          </>
        )}
        <div className="hud-label" style={{ marginLeft: 20, marginTop: session.arcade ? 10 : 0 }}>Nitro</div>
        <div className="nitro-bar" ref={refs.nitro}>
          <i ref={refs.nitroBar} />
        </div>
        <div className="hud-label" style={{ marginLeft: 20, marginTop: 10 }}>Damage</div>
        <div className="dmg-bar">
          <i ref={refs.dmg} />
        </div>
      </div>

      {countdown !== null && countdown !== undefined && (
        <div className="countdown">
          <span key={String(countdown)} className={countdown === 'GO' ? 'go' : ''}>
            {countdown}
          </span>
        </div>
      )}
      <div className="center-msg">
        {wrongWay && <div className="wrong-way">WRONG WAY</div>}
        {messages.map((m) => (
          <div key={m.id} className={`m ${m.kind}`}>
            {m.text}
          </div>
        ))}
      </div>
      {showFps && <div className="fps">{fps} FPS</div>}
    </div>
  );
}

function audioReady(item) {
  audio.itemReady(item);
}

// Canvas minimap: track outline + every car as a dot.
function Minimap({ session }) {
  const canvas = useRef();
  useEffect(() => {
    const c = canvas.current;
    const ctx = c.getContext('2d');
    const size = 190;
    const dpr = window.devicePixelRatio || 1;
    c.width = size * dpr;
    c.height = size * dpr;
    ctx.scale(dpr, dpr);
    const t = session.track;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of t.samples) {
      minX = Math.min(minX, s.x);
      maxX = Math.max(maxX, s.x);
      minZ = Math.min(minZ, s.z);
      maxZ = Math.max(maxZ, s.z);
    }
    const span = Math.max(maxX - minX, maxZ - minZ);
    const pad = 22;
    const k = (size - pad * 2) / span;
    const ox = (size - (maxX - minX) * k) / 2;
    const oz = (size - (maxZ - minZ) * k) / 2;
    const px = (x) => size - (ox + (x - minX) * k);
    const pz = (z) => size - (oz + (z - minZ) * k);
    const path = new Path2D();
    t.samples.forEach((s, i) => (i ? path.lineTo(px(s.x), pz(s.z)) : path.moveTo(px(s.x), pz(s.z))));
    path.closePath();
    // The outline never changes: stroke it once into an offscreen canvas and
    // blit that, instead of re-stroking ~1200 segments twice every frame.
    const bg = document.createElement('canvas');
    bg.width = c.width;
    bg.height = c.height;
    const bctx = bg.getContext('2d');
    bctx.scale(dpr, dpr);
    bctx.lineJoin = 'round';
    bctx.strokeStyle = 'rgba(0,0,0,0.6)';
    bctx.lineWidth = 7;
    bctx.stroke(path);
    bctx.strokeStyle = 'rgba(255,255,255,0.85)';
    bctx.lineWidth = 3.5;
    bctx.stroke(path);
    const s0 = t.samples[0];
    bctx.fillStyle = '#fff';
    bctx.fillRect(px(s0.x) - 3, pz(s0.z) - 3, 6, 6);
    let raf;
    let frame = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (frame++ % 3) return; // 20 Hz is plenty for a map
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(bg, 0, 0, size, size);
      for (const car of session.cars) {
        const r = car.render;
        if (!r.visible && car.kind === 'remote') continue;
        const local = car.kind === 'local';
        ctx.beginPath();
        ctx.arc(px(r.pos.x), pz(r.pos.z), local ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = local ? '#ff2d3d' : car.spec.color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#000';
        ctx.stroke();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [session]);
  return <canvas ref={canvas} className="minimap" style={{ width: 190, height: 190 }} />;
}

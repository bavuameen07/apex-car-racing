// In-race HUD. Per-frame values are written straight to DOM nodes via refs
// (no React re-render per frame); lists update at a low rate.
import { useEffect, useRef, useState } from 'react';
import { fmtTime } from '../game/RaceSession.js';
import { useSettings } from '../state/settings.js';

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

export function HUD({ session, fps }) {
  const units = useSettings((s) => s.units);
  const showFps = useSettings((s) => s.showFps);
  const refs = {
    speed: useRef(), gear: useRef(), rpmArc: useRef(), lap: useRef(), pos: useRef(), time: useRef(), lapTime: useRef(),
    best: useRef(), last: useRef(), nitro: useRef(), nitroBar: useRef(), dmg: useRef(), ping: useRef(), mapDots: useRef(),
  };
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
    const loop = () => {
      const r = refs;
      if (r.speed.current) r.speed.current.textContent = Math.round(hud.speed * mul);
      if (r.gear.current) r.gear.current.textContent = hud.gear;
      if (r.rpmArc.current) {
        const f = Math.min(1, hud.rpm / hud.redline);
        r.rpmArc.current.style.strokeDashoffset = String(totalLen * (1 - f));
        r.rpmArc.current.style.stroke = f > 0.9 ? '#ff2d3d' : f > 0.75 ? '#ff8a1f' : '#ffffff';
      }
      if (r.time.current) r.time.current.textContent = fmtTime(hud.raceTime);
      if (r.lapTime.current) r.lapTime.current.textContent = fmtTime(hud.lapTime);
      if (r.nitroBar.current) {
        r.nitroBar.current.style.width = `${hud.nitro * 100}%`;
        r.nitro.current.className = `nitro-bar ${hud.nitroActive ? 'active' : ''}`;
      }
      if (r.dmg.current) r.dmg.current.style.width = `${hud.damage * 100}%`;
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
        setStandings(hud.standings);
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
    <div className="hud">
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
              style={{ filter: 'drop-shadow(0 0 6px rgba(255,255,255,0.5))' }}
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

      <div className="bl">
        <div className="hud-label" style={{ marginLeft: 20 }}>Nitro</div>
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
    let raf;
    const draw = () => {
      ctx.clearRect(0, 0, size, size);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 7;
      ctx.stroke(path);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 3.5;
      ctx.stroke(path);
      const s0 = t.samples[0];
      ctx.fillStyle = '#fff';
      ctx.fillRect(px(s0.x) - 3, pz(s0.z) - 3, 6, 6);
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
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [session]);
  return <canvas ref={canvas} className="minimap" style={{ width: 190, height: 190 }} />;
}

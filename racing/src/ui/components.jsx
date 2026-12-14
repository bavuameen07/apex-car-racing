import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { audio } from '../audio/AudioEngine.js';
import { buildTrack } from '../../shared/trackMath.js';

export function Button({ children, onClick, className = '', ...rest }) {
  return (
    <button
      className={`btn ${className}`}
      onMouseEnter={() => audio.uiHover()}
      onClick={(e) => {
        audio.unlock();
        audio.uiClick();
        onClick?.(e);
      }}
      {...rest}
    >
      <span>{children}</span>
    </button>
  );
}

export function Seg({ value, options, onChange }) {
  return (
    <div className="seg">
      {options.map((o) => {
        const v = typeof o === 'object' ? o.value : o;
        const label = typeof o === 'object' ? o.label : o;
        return (
          <button
            key={String(v)}
            className={value === v ? 'on' : ''}
            onClick={() => {
              audio.uiClick();
              onChange(v);
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function Slider({ label, value, onChange, min = 0, max = 1, step = 0.01, format = (v) => Math.round(v * 100) }) {
  return (
    <div className="slider">
      <span className="label">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="hud-small" style={{ textAlign: 'right' }}>{format(value)}</span>
    </div>
  );
}

export function TopBar({ children, back = true }) {
  const nav = useNavigate();
  return (
    <div className="topbar layer">
      <div className="brand" onClick={() => nav('/')}>
        <div className="mark" />
        <span>
          Apex <em>Velocity</em>
        </span>
      </div>
      <div className="spacer" />
      {children}
      {back && (
        <Button className="ghost small" onClick={() => nav(-1)}>
          ← Back
        </Button>
      )}
    </div>
  );
}

// SVG outline of a track (with start line)
export function TrackOutline({ def, size = 160, stroke = '#fff', width = 3, highlight }) {
  const path = useMemo(() => {
    const t = buildTrack(def);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of t.samples) {
      minX = Math.min(minX, s.x);
      maxX = Math.max(maxX, s.x);
      minZ = Math.min(minZ, s.z);
      maxZ = Math.max(maxZ, s.z);
    }
    const span = Math.max(maxX - minX, maxZ - minZ);
    const pad = 10;
    const k = (size - pad * 2) / span;
    const ox = (size - (maxX - minX) * k) / 2;
    const oz = (size - (maxZ - minZ) * k) / 2;
    // view from above with +X to the left (matches driving view): mirror X
    const px = (x) => size - (ox + (x - minX) * k);
    const pz = (z) => size - (oz + (z - minZ) * k);
    let d = '';
    t.samples.forEach((s, i) => {
      if (i % 3) return;
      d += `${i ? 'L' : 'M'}${px(s.x).toFixed(1)},${pz(s.z).toFixed(1)}`;
    });
    d += 'Z';
    const s0 = t.samples[0];
    return { d, sx: px(s0.x), sz: pz(s0.z) };
  }, [def, size]);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <path d={path.d} fill="none" stroke="rgba(0,0,0,0.6)" strokeWidth={width + 4} strokeLinejoin="round" />
      <path d={path.d} fill="none" stroke={highlight || stroke} strokeWidth={width} strokeLinejoin="round" />
      <circle cx={path.sx} cy={path.sz} r={width + 2} fill="#ff2d3d" />
    </svg>
  );
}

export const kmh = (ms) => Math.round(ms * 3.6);

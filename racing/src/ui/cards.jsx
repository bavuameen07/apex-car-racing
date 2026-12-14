// Picture cards used across the menus: tracks, cars, modes and power-ups.
// The pictures are real in-game shots made by scripts/make-thumbs.mjs.
import { audio } from '../audio/AudioEngine.js';
import { TrackOutline, kmh } from './components.jsx';
import { ItemIcon } from './ItemIcon.jsx';
import { buildTrack } from '../../shared/trackMath.js';
import { carStats } from '../../shared/cars.js';
import { ITEMS } from '../../shared/items.js';
import { getSurface } from '../../shared/surfaces.js';

export const trackImage = (id) => `/img/tracks/${id}.jpg`;
export const carImage = (id) => `/img/cars/${id}.jpg`;

// What a track is made of, for the chips on its card.
export function trackFacts(def) {
  const t = buildTrack(def);
  const surfaces = [...new Set(t.samples.map((s) => s.surf))];
  return { km: t.length / 1000, surfaces, jumps: t.jumps.length, built: t };
}

const press = (fn) => () => {
  audio.unlock();
  audio.uiClick();
  fn?.();
};

export function TrackCard({ def, selected, onClick, compact = false, children }) {
  const f = trackFacts(def);
  const mixed = f.surfaces.length > 1 || f.surfaces[0] !== 'tarmac';
  return (
    <button
      type="button"
      className={`tcard ${selected ? 'on' : ''} ${compact ? 'compact' : ''}`}
      style={{ backgroundImage: `url(${trackImage(def.id)})` }}
      onMouseEnter={() => audio.uiHover()}
      onClick={press(onClick)}
    >
      <div className="shade" />
      <div className="chips">
        <span className={`chip ${def.time}`}>{def.time}</span>
        {mixed && f.surfaces.map((s) => (
          <span key={s} className={`chip ${s}`}>{getSurface(s).name}</span>
        ))}
        {f.jumps > 0 && <span className="chip jump">{f.jumps} {f.jumps > 1 ? 'jumps' : 'jump'}</span>}
      </div>
      {!compact && (
        <div className="outline">
          <TrackOutline def={def} size={62} width={2} />
        </div>
      )}
      <div className="info">
        <div className="name">{def.name}</div>
        <div className="loc">
          {def.location} · {f.km.toFixed(1)} km
        </div>
        {children}
      </div>
      {selected && <div className="check">✓</div>}
    </button>
  );
}

const STATS = [
  ['Speed', 'speed'],
  ['Accel', 'accel'],
  ['Handling', 'handling'],
  ['Off-road', 'offroad'],
];

export function CarCard({ car, selected, onClick, compact = false }) {
  const st = carStats(car);
  return (
    <button type="button" className={`ccard ${selected ? 'on' : ''} ${compact ? 'compact' : ''}`} onMouseEnter={() => audio.uiHover()} onClick={press(onClick)}>
      <div className="pic" style={{ backgroundImage: `url(${carImage(car.id)})` }}>
        {selected && <div className="check">✓</div>}
      </div>
      <div className="body">
        <div className="name">{car.name}</div>
        {!compact && <div className="tagline">{car.tagline}</div>}
        <div className="stats">
          {STATS.map(([label, key]) => (
            <div className="stat mini" key={key}>
              <span>{label}</span>
              <div className="bar">
                <i style={{ width: `${Math.min(100, st[key] * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
        {!compact && (
          <div className="specs">
            {kmh(car.topSpeed)} km/h · {car.drive.toUpperCase()} · {car.mass} kg
          </div>
        )}
      </div>
    </button>
  );
}

export function ModeCard({ title, desc, icon, selected, onClick, tint = '#ff2d3d' }) {
  return (
    <button type="button" className={`mcard ${selected ? 'on' : ''}`} style={{ '--tint': tint }} onMouseEnter={() => audio.uiHover()} onClick={press(onClick)}>
      <div className="icon">{icon}</div>
      <div className="name">{title}</div>
      <p>{desc}</p>
    </button>
  );
}

export function ItemCard({ item }) {
  const def = ITEMS[item];
  return (
    <div className="icard" style={{ '--tint': def.color }}>
      <ItemIcon item={item} size={54} />
      <div>
        <div className="name">{def.name}</div>
        <p>{def.desc}</p>
      </div>
    </div>
  );
}

// Simple line icons for the mode cards.
export const ModeIcons = {
  quick: (
    <svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 42V6" />
      <path d="M10 8h26l-5 8 5 8H10" fill="currentColor" fillOpacity="0.25" />
    </svg>
  ),
  timetrial: (
    <svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="24" cy="27" r="15" fill="currentColor" fillOpacity="0.2" />
      <path d="M24 27V17M19 5h10M24 5v7" />
    </svg>
  ),
  practice: (
    <svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="24" cy="24" r="17" fill="currentColor" fillOpacity="0.2" />
      <circle cx="24" cy="24" r="4" />
      <path d="M24 28v13M20.5 22 8.5 18M27.5 22l12-4" />
    </svg>
  ),
};

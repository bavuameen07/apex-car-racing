import { useNavigate } from 'react-router-dom';
import { Showroom } from './Showroom.jsx';
import { useSettings } from '../state/settings.js';
import { getCar } from '../../shared/cars.js';
import { audio } from '../audio/AudioEngine.js';
import { TopBar } from './components.jsx';
import { useMP } from '../net/multiplayer.js';

const ITEMS = [
  { label: 'Play', sub: 'Quick race · Time trial · Practice', to: '/play', primary: true },
  { label: 'Multiplayer', sub: 'Private rooms · Race your friends', to: '/multiplayer' },
  { label: 'Garage', sub: 'Choose your car', to: '/garage' },
  { label: 'Tracks', sub: 'Five circuits', to: '/tracks' },
  { label: 'Settings', sub: 'Graphics · Audio · Camera', to: '/settings' },
  { label: 'How to Play', sub: 'Controls & tips', to: '/how-to-play' },
];

export function MainMenu() {
  const nav = useNavigate();
  const carId = useSettings((s) => s.carId);
  const name = useSettings((s) => s.playerName);
  const connected = useMP((s) => s.connected);
  const car = getCar(carId);
  return (
    <div className="screen">
      <div className="bg-cinematic" />
      <Showroom carId={carId} style={{ position: 'absolute', inset: 0, zIndex: 0 }} camera={[3.6, 1.7, 7.6]} />
      <div
        className="layer"
        style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(6,7,11,0.95) 0%, rgba(6,7,11,0.75) 34%, rgba(6,7,11,0) 62%)', pointerEvents: 'none' }}
      />
      <TopBar back={false}>
        <span className="label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="dot" style={{ background: connected ? 'var(--green)' : '#666' }} />
          {connected ? 'Server online' : 'Offline (single player only)'}
        </span>
      </TopBar>
      <div className="page layer" style={{ justifyContent: 'center' }}>
        <div className="label" style={{ marginBottom: 14, color: 'var(--accent)' }}>Browser racing · Real-time multiplayer</div>
        <div className="menu-list" style={{ paddingLeft: 22 }}>
          {ITEMS.map((it) => (
            <button
              key={it.to}
              className={`menu-item ${it.primary ? 'primary' : ''}`}
              onMouseEnter={() => audio.uiHover()}
              onClick={() => {
                audio.unlock();
                audio.uiClick();
                nav(it.to);
              }}
            >
              <span>{it.label}</span>
              <small>{it.sub}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="layer" style={{ position: 'absolute', right: 36, bottom: 30, textAlign: 'right' }}>
        <div className="label">Driver</div>
        <div style={{ fontFamily: 'var(--display)', fontStyle: 'italic', fontWeight: 800, fontSize: 26, textTransform: 'uppercase' }}>{name}</div>
        <div className="label" style={{ marginTop: 10 }}>Current car</div>
        <div style={{ fontFamily: 'var(--display)', fontStyle: 'italic', fontWeight: 800, fontSize: 30, textTransform: 'uppercase' }}>{car.name}</div>
        <div className="muted" style={{ fontSize: 13 }}>{car.tagline}</div>
      </div>
    </div>
  );
}

// Home screen: big picture cards. (No live 3D here on purpose: it keeps the
// menu light on laptop graphics; the garage has the 3D showroom.)
import { useNavigate } from 'react-router-dom';
import { useSettings } from '../state/settings.js';
import { getCar, CARS } from '../../shared/cars.js';
import { getTrackDef, TRACKS } from '../../shared/tracks.js';
import { audio } from '../audio/AudioEngine.js';
import { TopBar } from './components.jsx';
import { useMP } from '../net/multiplayer.js';
import { trackImage, carImage } from './cards.jsx';
import { enterImmersive } from './device.js';

export function MainMenu() {
  const nav = useNavigate();
  const carId = useSettings((s) => s.carId);
  const trackId = useSettings((s) => s.trackId);
  const name = useSettings((s) => s.playerName);
  const connected = useMP((s) => s.connected);
  const car = getCar(carId);
  const track = getTrackDef(trackId);
  // pictures for the other cards: two tracks that are not the selected one
  const others = TRACKS.filter((t) => t.id !== track.id);
  const mpPic = (others.find((t) => t.id === 'neon') || others[0]).id;
  const tracksPic = (others.find((t) => t.id === 'canyon') || others[1]).id;
  const settings = useSettings();
  const go = (to, state) => () => {
    audio.unlock();
    audio.uiClick();
    if (state) enterImmersive();
    nav(to, state ? { state } : undefined);
  };
  // straight into a race with the saved track, car and options
  const quick = { mode: 'quick', trackId: settings.trackId, laps: settings.laps, aiCount: settings.aiCount, weather: settings.weather, items: settings.items, handling: settings.handling };
  const Card = ({ to, state, k, title, sub, img, className = '', children }) => (
    <button type="button" className={`hcard ${className}`} style={img ? { backgroundImage: `url(${img})` } : undefined} onMouseEnter={() => audio.uiHover()} onClick={go(to, state)}>
      {img && <div className="shade" />}
      <div className="txt">
        {k && <span className="k">{k}</span>}
        <b>{title}</b>
        <small>{sub}</small>
        {children}
      </div>
    </button>
  );
  return (
    <div className="screen">
      <div className="menu-bg" style={{ backgroundImage: `url(${trackImage(track.id)})` }} />
      <TopBar back={false}>
        <span className="label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="dot" style={{ background: connected ? 'var(--green)' : '#666' }} />
          {connected ? 'Server online' : 'Offline (single player only)'}
        </span>
      </TopBar>
      <div className="page layer">
        <div className="home-grid">
          <Card to="/play" className="hero" k="Single player" title="Play" sub="Quick race · Time trial · Practice" img={trackImage(track.id)}>
            <small style={{ marginTop: 8 }}>
              Next up: <b style={{ display: 'inline', fontSize: 'inherit', fontStyle: 'normal' }}>{track.name}</b> in the {car.name}
            </small>
            <span className="go">Race now ▶</span>
          </Card>
          <Card to="/multiplayer" k="Online · LAN" title="Multiplayer" sub="Private rooms · race your friends" img={trackImage(mpPic)} />
          <Card to="/garage" k={`${CARS.length} cars`} title="Garage" sub="Sports cars, a buggy and a 4x4" img={carImage(car.id)} />
          <Card to="/tracks" k={`${TRACKS.length} tracks`} title="Tracks" sub="City · mountain · beach · canyon" img={trackImage(tracksPic)} />
          <Card to="/how-to-play" k="Controls · power-ups" title="How to play" sub="Drift boosts, items and jumps" img={trackImage(others.find((t) => t.id === 'sunnybay')?.id || others[2].id)} />
          <div className="home-foot">
            <Card to="/settings" className="flat" title="Settings" sub="Graphics · audio · handling" />
            <Card to="/race" state={quick} className="flat" title="Quick race ▶" sub={`Start now: ${track.name} · ${car.name}`} />
            <div className="driver-chip">
              <div className="pic" style={{ backgroundImage: `url(${carImage(car.id)})` }} />
              <div>
                <div className="label">Driver</div>
                <div style={{ fontFamily: 'var(--display)', fontStyle: 'italic', fontWeight: 800, fontSize: 22, textTransform: 'uppercase' }}>{name}</div>
                <div className="muted" style={{ fontSize: 12 }}>{car.name}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

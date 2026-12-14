import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TopBar, Button, Seg } from './components.jsx';
import { TrackCard, CarCard } from './cards.jsx';
import { useMP } from '../net/multiplayer.js';
import { useSettings } from '../state/settings.js';
import { TRACKS } from '../../shared/tracks.js';
import { CARS, getCar } from '../../shared/cars.js';
import { isValidCode, sanitizeName } from '../../shared/protocol.js';

export function MultiplayerMenu() {
  const nav = useNavigate();
  const mp = useMP();
  const s = useSettings();
  const [code, setCode] = useState('');
  const [track, setTrack] = useState(s.trackId);
  const [laps, setLaps] = useState(3);
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [weather, setWeather] = useState('clear');
  const [collisions, setCollisions] = useState(true);
  const [items, setItems] = useState(true);
  const [handling, setHandling] = useState(s.handling || 'arcade');
  const cleanCode = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

  const create = async () => {
    s.set({ playerName: sanitizeName(s.playerName) });
    const c = await mp.createRoom({ track, laps, maxPlayers, weather, collisions, items, handling });
    if (c) nav(`/multiplayer/${c}`);
  };
  const join = async () => {
    if (!isValidCode(cleanCode)) return useMP.setState({ error: 'Room codes are 6 characters (letters and numbers).' });
    s.set({ playerName: sanitizeName(s.playerName) });
    nav(`/multiplayer/${cleanCode}`);
  };

  return (
    <div className="screen">
      <div className="bg-cinematic" />
      <TopBar>
        <span className="label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="dot" style={{ background: mp.connected ? 'var(--green)' : 'var(--accent)' }} />
          {mp.connected ? 'Connected to game server' : 'Connecting to game server…'}
        </span>
      </TopBar>
      <div className="page layer scroll">
        <h1 className="page-title">
          Multi<span className="accent">player</span>
        </h1>
        <p className="page-sub">Private rooms · invite friends by link or code</p>
        {mp.error && (
          <div className="error" style={{ marginBottom: 16 }} onClick={mp.clearError}>
            {mp.error}
          </div>
        )}
        {!mp.connected && mp.everConnected === false && (
          <div className="notice" style={{ marginBottom: 16 }}>
            Can’t reach the game server yet. Make sure it is running (<code>npm run dev</code> or <code>npm start</code>) and that this page was opened from the server’s address.
          </div>
        )}
        {/* Your driver first: the name and car you bring into any room you join or create */}
        <div className="panel panel-pad driver-bar">
          <div className="col" style={{ gap: 8 }}>
            <h3 style={{ margin: 0 }}>Your driver</h3>
            <span className="label">Name</span>
            <input className="input" maxLength={16} value={s.playerName} onChange={(e) => s.set({ playerName: e.target.value })} />
            <span className="muted" style={{ fontSize: 13 }}>
              Car: <b style={{ color: '#fff' }}>{getCar(s.carId).name}</b>
            </span>
          </div>
          <div className="col" style={{ gap: 8, minWidth: 0 }}>
            <span className="label">Choose your car</span>
            <div className="car-strip">
              {CARS.map((c) => (
                <CarCard key={c.id} car={c} compact selected={s.carId === c.id} onClick={() => s.set({ carId: c.id })} />
              ))}
            </div>
          </div>
        </div>
        <div className="grid mp-grid" style={{ gap: 20, alignItems: 'start', marginTop: 20 }}>
          <div className="panel panel-pad col" style={{ gap: 14 }}>
            <h3>Join a room</h3>
            <span className="muted" style={{ fontSize: 13 }}>Enter the 6-letter code from your friend. You join with the car picked above and can still change it in the lobby.</span>
            <input
              className="input code-input"
              placeholder="CODE"
              value={cleanCode}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && join()}
              maxLength={6}
              spellCheck={false}
              autoComplete="off"
            />
            <Button className="primary block" disabled={cleanCode.length !== 6 || mp.busy} onClick={join}>
              Join room
            </Button>
          </div>

          <div className="panel panel-pad col" style={{ gap: 14 }}>
            <h3>Create a private room</h3>
            <span className="label">Track</span>
            <div className="tcards small">
              {TRACKS.map((t) => (
                <TrackCard key={t.id} def={t} compact selected={track === t.id} onClick={() => setTrack(t.id)} />
              ))}
            </div>
            <div className="row wrap" style={{ gap: 18 }}>
              <div className="col">
                <span className="label">Laps</span>
                <Seg value={laps} options={[1, 2, 3, 5]} onChange={setLaps} />
              </div>
              <div className="col">
                <span className="label">Max players</span>
                <Seg value={maxPlayers} options={[2, 4, 6, 8]} onChange={setMaxPlayers} />
              </div>
            </div>
            <div className="row wrap" style={{ gap: 18 }}>
              <div className="col">
                <span className="label">Weather</span>
                <Seg value={weather} options={[{ value: 'clear', label: 'Clear' }, { value: 'rain', label: 'Rain' }]} onChange={setWeather} />
              </div>
              <div className="col">
                <span className="label">Car collisions</span>
                <Seg value={collisions} options={[{ value: true, label: 'On' }, { value: false, label: 'Ghost' }]} onChange={setCollisions} />
              </div>
            </div>
            <div className="row wrap" style={{ gap: 18 }}>
              <div className="col">
                <span className="label">Power-ups</span>
                <Seg value={items} options={[{ value: true, label: 'On' }, { value: false, label: 'Off' }]} onChange={setItems} />
              </div>
              <div className="col">
                <span className="label">Handling</span>
                <Seg value={handling} options={[{ value: 'arcade', label: 'Arcade' }, { value: 'sim', label: 'Simulation' }]} onChange={setHandling} />
              </div>
            </div>
            <Button className="primary block" disabled={mp.busy} onClick={create}>
              {mp.busy ? 'Creating…' : 'Create room'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

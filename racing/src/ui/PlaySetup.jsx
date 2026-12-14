import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TopBar, Button, Seg } from './components.jsx';
import { TrackCard, CarCard, ModeCard, ModeIcons } from './cards.jsx';
import { useSettings } from '../state/settings.js';
import { TRACKS, getTrackDef } from '../../shared/tracks.js';
import { CARS, getCar } from '../../shared/cars.js';
import { fmtTime } from '../game/RaceSession.js';
import { enterImmersive } from './device.js';

const MODES = [
  { id: 'quick', name: 'Quick Race', tint: '#ff2d3d', desc: 'Race AI drivers from the back of the grid. Grab power-ups and fight to the front.' },
  { id: 'timetrial', name: 'Time Trial', tint: '#29e0ff', desc: 'Just you and the clock. No items. Your best lap per track and car is saved.' },
  { id: 'practice', name: 'Practice', tint: '#2bd97c', desc: 'Free driving, unlimited laps. Learn the lines, the jumps and the drift boost.' },
];

export function PlaySetup() {
  const nav = useNavigate();
  const s = useSettings();
  const [mode, setMode] = useState('quick');
  const best = Number(localStorage.getItem(`apex-best-${s.trackId}-${s.carId}`)) || 0;
  const track = getTrackDef(s.trackId);
  const car = getCar(s.carId);
  const start = () => {
    enterImmersive();
    nav('/race', { state: { mode, trackId: s.trackId, laps: s.laps, aiCount: s.aiCount, weather: s.weather, items: mode !== 'timetrial' && s.items, handling: s.handling } });
  };
  return (
    <div className="screen">
      <div className="bg-cinematic" />
      <TopBar />
      <div className="page layer">
        <h1 className="page-title">
          Single <span className="accent">Player</span>
        </h1>
        <p className="page-sub">Pick a mode, a track and a car</p>
        <div className="two-col">
          <div className="col scroll" style={{ gap: 14, minHeight: 0, paddingRight: 6 }}>
            <div className="mcards">
              {MODES.map((m) => (
                <ModeCard key={m.id} title={m.name} desc={m.desc} tint={m.tint} icon={ModeIcons[m.id]} selected={mode === m.id} onClick={() => setMode(m.id)} />
              ))}
            </div>
            <div className="label" style={{ marginTop: 6 }}>Track</div>
            <div className="tcards">
              {TRACKS.map((t) => (
                <TrackCard key={t.id} def={t} selected={s.trackId === t.id} onClick={() => s.set({ trackId: t.id })} />
              ))}
            </div>
            <div className="label" style={{ marginTop: 6 }}>Car</div>
            <div className="ccards small">
              {CARS.map((c) => (
                <CarCard key={c.id} car={c} compact selected={s.carId === c.id} onClick={() => s.set({ carId: c.id })} />
              ))}
            </div>
          </div>
          <div className="panel panel-pad col scroll" style={{ gap: 16, alignSelf: 'start', maxHeight: '100%' }}>
            <h3>Race setup</h3>
            <div className="summary-pic" style={{ backgroundImage: `url(/img/tracks/${track.id}.jpg)` }}>
              <div>
                <b>{track.name}</b>
                <span>{car.name}</span>
              </div>
            </div>
            {mode !== 'practice' && (
              <div className="col">
                <span className="label">Laps</span>
                <Seg value={s.laps} options={[1, 2, 3, 5, 8]} onChange={(v) => s.set({ laps: v })} />
              </div>
            )}
            {mode === 'quick' && (
              <div className="col">
                <span className="label">AI opponents</span>
                <Seg value={s.aiCount} options={[1, 3, 5, 7]} onChange={(v) => s.set({ aiCount: v })} />
              </div>
            )}
            {mode !== 'timetrial' && (
              <div className="col">
                <span className="label">Power-ups</span>
                <Seg value={s.items} options={[{ value: true, label: 'On' }, { value: false, label: 'Off' }]} onChange={(v) => s.set({ items: v })} />
              </div>
            )}
            <div className="col">
              <span className="label">Handling</span>
              <Seg value={s.handling} options={[{ value: 'arcade', label: 'Arcade' }, { value: 'sim', label: 'Simulation' }]} onChange={(v) => s.set({ handling: v })} />
              <span className="muted" style={{ fontSize: 12 }}>
                {s.handling === 'arcade' ? 'Grippy and forgiving, with drift boosts.' : 'Less grip, no assists. Cars can spin.'}
              </span>
            </div>
            <div className="col">
              <span className="label">Weather</span>
              <Seg value={s.weather} options={[{ value: 'clear', label: 'Clear' }, { value: 'rain', label: 'Rain' }]} onChange={(v) => s.set({ weather: v })} />
            </div>
            {(mode === 'timetrial' || mode === 'practice') && (
              <div className="notice">
                Best lap ({car.name}): <b>{best ? fmtTime(best) : 'no time yet'}</b>
              </div>
            )}
            <div className="sticky-start">
              <Button className="primary block" onClick={start}>
                Start race
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

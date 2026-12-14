import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TopBar, Button, Seg, TrackOutline } from './components.jsx';
import { useSettings } from '../state/settings.js';
import { TRACKS } from '../../shared/tracks.js';
import { CARS, getCar } from '../../shared/cars.js';
import { fmtTime } from '../game/RaceSession.js';

const MODES = [
  { id: 'quick', name: 'Quick Race', desc: 'Race against AI drivers. Start from the back of the grid and fight your way to the front.' },
  { id: 'timetrial', name: 'Time Trial', desc: 'Just you and the clock. Your best lap per track and car is saved.' },
  { id: 'practice', name: 'Practice', desc: 'Free driving with unlimited laps. Learn the lines, test the cars.' },
];

export function PlaySetup() {
  const nav = useNavigate();
  const s = useSettings();
  const [mode, setMode] = useState('quick');
  const best = Number(localStorage.getItem(`apex-best-${s.trackId}-${s.carId}`)) || 0;
  const start = () => nav('/race', { state: { mode, trackId: s.trackId, laps: s.laps, aiCount: s.aiCount, weather: s.weather } });
  return (
    <div className="screen">
      <div className="bg-cinematic" />
      <TopBar />
      <div className="page layer">
        <h1 className="page-title">
          Single <span className="accent">Player</span>
        </h1>
        <p className="page-sub">Choose a mode, track and conditions</p>
        <div className="two-col">
          <div className="col scroll" style={{ gap: 16, minHeight: 0 }}>
            <div className="cards" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              {MODES.map((m) => (
                <button key={m.id} className={`card ${mode === m.id ? 'on' : ''}`} onClick={() => setMode(m.id)}>
                  <div className="title">{m.name}</div>
                  <p>{m.desc}</p>
                </button>
              ))}
            </div>
            <div className="label">Track</div>
            <div className="cards">
              {TRACKS.map((t) => (
                <button key={t.id} className={`card ${s.trackId === t.id ? 'on' : ''}`} onClick={() => s.set({ trackId: t.id })}>
                  <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div className="title" style={{ fontSize: 17 }}>{t.name}</div>
                      <div className="meta">{t.location}</div>
                    </div>
                    <TrackOutline def={t} size={64} width={2} />
                  </div>
                </button>
              ))}
            </div>
          </div>
          <div className="panel panel-pad col" style={{ gap: 18, alignSelf: 'start' }}>
            <h3>Race setup</h3>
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
            <div className="col">
              <span className="label">Weather</span>
              <Seg value={s.weather} options={[{ value: 'clear', label: 'Clear' }, { value: 'rain', label: 'Rain' }]} onChange={(v) => s.set({ weather: v })} />
            </div>
            <div className="col">
              <span className="label">Car</span>
              <select className="select" value={s.carId} onChange={(e) => s.set({ carId: e.target.value })}>
                {CARS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <span className="muted" style={{ fontSize: 13 }}>{getCar(s.carId).tagline}</span>
            </div>
            {(mode === 'timetrial' || mode === 'practice') && (
              <div className="notice">Best lap ({getCar(s.carId).name}): <b>{best ? fmtTime(best) : 'no time yet'}</b></div>
            )}
            <Button className="primary block" onClick={start}>
              Start race
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { RaceView } from './RaceView.jsx';
import { useSettings } from '../state/settings.js';
import { Button } from './components.jsx';
import { fmtTime } from '../game/RaceSession.js';
import { getCar } from '../../shared/cars.js';

export default function SinglePlayerRace() {
  const loc = useLocation();
  const nav = useNavigate();
  const s = useSettings.getState();
  const st = loc.state || {};
  const [run, setRun] = useState(0);
  const options = {
    mode: st.mode || 'quick',
    trackId: st.trackId || s.trackId,
    laps: st.laps || s.laps,
    aiCount: st.aiCount ?? s.aiCount,
    weather: st.weather || s.weather,
    items: st.items ?? s.items,
    handling: st.handling || s.handling,
    carId: s.carId,
    playerName: s.playerName,
  };
  return (
    <RaceView
      key={run}
      options={options}
      onQuit={() => nav('/')}
      onRestart={() => setRun((r) => r + 1)}
      overlay={(session) => <SPResults session={session} onRestart={() => setRun((r) => r + 1)} onQuit={() => nav('/')} />}
    />
  );
}

function SPResults({ session, onRestart, onQuit }) {
  const [results, setResults] = useState(session.results);
  useEffect(() => session.on('results', setResults), [session]);
  if (!results) return null;
  const me = results.find((r) => r.local);
  const tt = session.mode !== 'quick';
  return (
    <div className="overlay">
      <div className="panel panel-pad modal col" style={{ gap: 14, width: 'min(640px, 94vw)' }}>
        <div className="label" style={{ color: 'var(--accent)' }}>{tt ? 'Time trial complete' : 'Race complete'}</div>
        <h1 className="page-title" style={{ fontSize: 46 }}>
          {tt ? fmtTime(me.time) : `P${me.place}`} <span className="accent">{!tt && me.place === 1 ? 'Victory' : ''}</span>
        </h1>
        <table className="results-table">
          <thead>
            <tr>
              <th>Pos</th>
              <th>Driver</th>
              <th>Car</th>
              <th>Time</th>
              <th>Best lap</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.id} className={r.local ? 'me' : ''}>
                <td className="p">{r.place}</td>
                <td>{r.name}</td>
                <td className="muted">{getCar(r.car).name}</td>
                <td className="t">{r.est ? `~${fmtTime(r.time)}` : fmtTime(r.time)}</td>
                <td className="t">{fmtTime(r.bestLap)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button onClick={onQuit}>Menu</Button>
          <Button className="primary" onClick={onRestart}>
            Race again
          </Button>
        </div>
      </div>
    </div>
  );
}

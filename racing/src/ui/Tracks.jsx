import { useNavigate } from 'react-router-dom';
import { TopBar, Button, TrackOutline } from './components.jsx';
import { TRACKS } from '../../shared/tracks.js';
import { buildTrack } from '../../shared/trackMath.js';
import { getTheme } from '../game/world/themes.js';
import { useSettings } from '../state/settings.js';
import { fmtTime } from '../game/RaceSession.js';

export function Tracks() {
  const trackId = useSettings((s) => s.trackId);
  const carId = useSettings((s) => s.carId);
  const set = useSettings((s) => s.set);
  const nav = useNavigate();
  return (
    <div className="screen">
      <div className="bg-cinematic" />
      <TopBar />
      <div className="page layer scroll">
        <h1 className="page-title">
          The <span className="accent">Tracks</span>
        </h1>
        <p className="page-sub">Five environments · every one a full racing circuit</p>
        <div className="cards" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {TRACKS.map((t) => {
            const built = buildTrack(t);
            const theme = getTheme(t.scenery);
            const best = Number(localStorage.getItem(`apex-best-${t.id}-${carId}`)) || 0;
            return (
              <div key={t.id} className={`card ${trackId === t.id ? 'on' : ''}`} onClick={() => set({ trackId: t.id })}>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div className="title">{t.name}</div>
                    <div className="meta">{t.location}</div>
                  </div>
                  <span className={`tag ${theme.time}`}>{theme.time}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', margin: '10px 0' }}>
                  <TrackOutline def={t} size={190} width={3} highlight={trackId === t.id ? '#ff2d3d' : '#fff'} />
                </div>
                <p>{t.description}</p>
                <div className="row wrap" style={{ gap: 16, marginTop: 10 }}>
                  <span className="label">{(built.length / 1000).toFixed(2)} km</span>
                  <span className="label">{t.roadWidth} m wide</span>
                  <span className="label">{built.checkpoints.length} checkpoints</span>
                  <span className="label">Best {best ? fmtTime(best) : '—'}</span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="row" style={{ marginTop: 20 }}>
          <Button className="primary" onClick={() => nav('/play')}>
            Race this track
          </Button>
        </div>
      </div>
    </div>
  );
}

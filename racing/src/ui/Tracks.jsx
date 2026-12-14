import { useNavigate } from 'react-router-dom';
import { TopBar, Button } from './components.jsx';
import { TrackCard, trackFacts } from './cards.jsx';
import { TRACKS } from '../../shared/tracks.js';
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
        <p className="page-sub">{TRACKS.length} tracks · tarmac, sand, dirt and mud</p>
        <div className="tcards" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 18 }}>
          {TRACKS.map((t) => {
            const f = trackFacts(t);
            const best = Number(localStorage.getItem(`apex-best-${t.id}-${carId}`)) || 0;
            return (
              <div key={t.id} className="col" style={{ gap: 8 }}>
                <TrackCard def={t} selected={trackId === t.id} onClick={() => set({ trackId: t.id })} />
                <div className="muted" style={{ fontSize: 13, lineHeight: 1.45 }}>{t.description}</div>
                <div className="row wrap" style={{ gap: 14 }}>
                  <span className="label">{f.km.toFixed(2)} km</span>
                  <span className="label">{t.roadWidth} m wide</span>
                  <span className="label">{f.built.checkpoints.length} checkpoints</span>
                  <span className="label" style={{ color: best ? 'var(--yellow)' : undefined }}>Best {best ? fmtTime(best) : '—'}</span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="row" style={{ marginTop: 22 }}>
          <Button className="primary" onClick={() => nav('/play')}>
            Race this track
          </Button>
        </div>
      </div>
    </div>
  );
}

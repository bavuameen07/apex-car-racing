import { TopBar, Button, kmh } from './components.jsx';
import { Showroom } from './Showroom.jsx';
import { useSettings } from '../state/settings.js';
import { CARS, getCar, carStats } from '../../shared/cars.js';
import { useNavigate } from 'react-router-dom';
import { CarCard } from './cards.jsx';

export function Garage() {
  const carId = useSettings((s) => s.carId);
  const set = useSettings((s) => s.set);
  const nav = useNavigate();
  const car = getCar(carId);
  const stats = carStats(car);
  const idx = CARS.findIndex((c) => c.id === carId);
  const cycle = (d) => set({ carId: CARS[(idx + d + CARS.length) % CARS.length].id });
  return (
    <div className="screen">
      <Showroom carId={carId} spin={0.35} style={{ position: 'absolute', inset: 0 }} camera={[5.2, 1.8, 6.4]} />
      <div className="layer" style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(6,7,11,0.9), rgba(6,7,11,0.1) 45%, rgba(6,7,11,0) 70%, rgba(6,7,11,0.85))', pointerEvents: 'none' }} />
      <TopBar />
      <div className="page layer" style={{ justifyContent: 'space-between', pointerEvents: 'none' }}>
        <div className="garage-info" style={{ maxWidth: 420, pointerEvents: 'auto' }}>
          <div className="label" style={{ color: 'var(--accent)' }}>Garage · {idx + 1} / {CARS.length}</div>
          <h1 className="page-title">{car.name}</h1>
          <p className="muted" style={{ fontSize: 15, marginTop: 6 }}>{car.tagline}</p>
          <div className="panel panel-pad col" style={{ gap: 12, marginTop: 18 }}>
            {Object.entries({ 'Top speed': stats.speed, Acceleration: stats.accel, Handling: stats.handling, Drift: stats.drift, 'Off-road': stats.offroad }).map(([k, v]) => (
              <div className="stat" key={k}>
                <span>{k}</span>
                <div className="bar">
                  <i style={{ width: `${Math.min(100, v * 100)}%` }} />
                </div>
              </div>
            ))}
            <div className="row wrap" style={{ gap: 18, marginTop: 6 }}>
              <Spec k="Power" v={`${Math.round(car.power / 745.7)} hp`} />
              <Spec k="Weight" v={`${car.mass} kg`} />
              <Spec k="Top" v={`${kmh(car.topSpeed)} km/h`} />
              <Spec k="Drive" v={car.drive.toUpperCase()} />
              <Spec k="Gears" v={car.electric ? 'EV' : car.gears} />
            </div>
          </div>
        </div>
        <div style={{ pointerEvents: 'auto' }}>
          <div className="car-strip">
            {CARS.map((c) => (
              <CarCard key={c.id} car={c} compact selected={c.id === carId} onClick={() => set({ carId: c.id })} />
            ))}
          </div>
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <div className="row">
              <Button onClick={() => cycle(-1)}>◀ Prev</Button>
              <Button onClick={() => cycle(1)}>Next ▶</Button>
            </div>
            <Button className="primary" onClick={() => nav(-1)}>
              Select {car.name}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Spec({ k, v }) {
  return (
    <div>
      <div className="label">{k}</div>
      <div style={{ fontFamily: 'var(--display)', fontStyle: 'italic', fontWeight: 800, fontSize: 20 }}>{v}</div>
    </div>
  );
}

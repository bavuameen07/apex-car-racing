import { TopBar, Seg, Slider, Button } from './components.jsx';
import { useSettings } from '../state/settings.js';
import { audio } from '../audio/AudioEngine.js';
import { sanitizeName } from '../../shared/protocol.js';

export function SettingsPanel({ compact = false }) {
  const s = useSettings();
  return (
    <div className="grid" style={{ gridTemplateColumns: compact ? '1fr' : 'repeat(auto-fit, minmax(340px, 1fr))', gap: 18 }}>
      {!compact && (
        <div className="panel panel-pad col" style={{ gap: 14 }}>
          <h3>Driver</h3>
          <span className="label">Name (shown to other players)</span>
          <input className="input" maxLength={16} value={s.playerName} onChange={(e) => s.set({ playerName: e.target.value })} onBlur={(e) => s.set({ playerName: sanitizeName(e.target.value) })} />
          <span className="label">Speed units</span>
          <Seg value={s.units} options={[{ value: 'kmh', label: 'km/h' }, { value: 'mph', label: 'mph' }]} onChange={(v) => s.set({ units: v })} />
        </div>
      )}
      <div className="panel panel-pad col" style={{ gap: 14 }}>
        <h3>Graphics</h3>
        <span className="label">Quality</span>
        <Seg value={s.quality} options={[{ value: 'auto', label: 'Auto (60 FPS)' }, { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }, { value: 'ultra', label: 'Ultra' }]} onChange={(v) => s.set({ quality: v })} />
        <span className="muted" style={{ fontSize: 13 }}>
          Auto: starts high and lowers resolution, then effects, until the game holds 60 FPS (recommended for laptops). Low: no shadows or post effects. Medium: shadows + bloom + speed blur. High: adds ambient occlusion, SMAA. Ultra: high-res shadows, denser scenery, 2× pixel ratio. {compact && 'Applies on next race.'}
        </span>
        <span className="label">Gearbox</span>
        <Seg value={s.gearbox || 'auto'} options={[{ value: 'auto', label: 'Automatic' }, { value: 'manual', label: 'Manual (Q / E)' }]} onChange={(v) => s.set({ gearbox: v })} />
        <span className="label">Camera</span>
        <Seg value={s.camera} options={[{ value: 'chase', label: 'Chase' }, { value: 'far', label: 'Far' }, { value: 'hood', label: 'Hood' }, { value: 'bumper', label: 'Bumper' }]} onChange={(v) => s.set({ camera: v })} />
        <span className="label">FPS counter</span>
        <Seg value={s.showFps} options={[{ value: false, label: 'Off' }, { value: true, label: 'On' }]} onChange={(v) => s.set({ showFps: v })} />
      </div>
      <div className="panel panel-pad col" style={{ gap: 14 }}>
        <h3>Audio</h3>
        <Slider label="Master" value={s.volume.master} onChange={(v) => s.setVolume('master', v)} />
        <Slider label="Engine" value={s.volume.engine} onChange={(v) => s.setVolume('engine', v)} />
        <Slider label="Environment" value={s.volume.environment} onChange={(v) => s.setVolume('environment', v)} />
        <Slider label="Effects" value={s.volume.effects} onChange={(v) => s.setVolume('effects', v)} />
        <Slider label="UI" value={s.volume.ui} onChange={(v) => s.setVolume('ui', v)} />
        <div className="row">
          <Button className={s.muted ? 'primary small' : 'small'} onClick={() => audio.toggleMute()}>
            {s.muted ? 'Unmute (M)' : 'Mute all (M)'}
          </Button>
          <Button className="small ghost" onClick={() => { audio.unlock(); audio.impact(8); }}>
            Test FX
          </Button>
          <Button className="small ghost" onClick={() => { audio.unlock(); audio.lap(); }}>
            Test UI
          </Button>
        </div>
      </div>
    </div>
  );
}

export function Settings() {
  return (
    <div className="screen">
      <div className="bg-cinematic" />
      <TopBar />
      <div className="page layer scroll">
        <h1 className="page-title">Settings</h1>
        <p className="page-sub">Saved automatically on this device</p>
        <SettingsPanel />
      </div>
    </div>
  );
}

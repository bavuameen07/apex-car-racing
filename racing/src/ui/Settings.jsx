import { TopBar, Seg, Slider, Button } from './components.jsx';
import { useState } from 'react';
import { useSettings, savedAutoTier, saveAutoTier, AUTO_TIERS } from '../state/settings.js';
import { audio } from '../audio/AudioEngine.js';
import { getRefreshRate, frameSkip } from './device.js';
import { sanitizeName } from '../../shared/protocol.js';

export function SettingsPanel({ compact = false }) {
  const s = useSettings();
  const [autoLevel, setAutoLevel] = useState(savedAutoTier);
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
          Auto: lowers resolution, then effects, until the game holds 60 FPS, and remembers the result for this device (recommended for laptops and phones). Low: no shadows or post effects. Medium: shadows + bloom + speed blur. High: adds ambient occlusion, SMAA. Ultra: high-res shadows, denser scenery, 2× pixel ratio. {compact && 'Applies on next race.'}
        </span>
        <span className="label">Handling (single player)</span>
        <Seg value={s.handling || 'arcade'} options={[{ value: 'arcade', label: 'Arcade' }, { value: 'sim', label: 'Simulation' }]} onChange={(v) => s.set({ handling: v })} />
        <span className="muted" style={{ fontSize: 13 }}>
          Arcade: grippy, forgiving, drift boosts, light damage. Simulation: less grip and no assists. In multiplayer the host chooses for the room.
        </span>
        <span className="label">Frame rate</span>
        <Seg
          value={s.fpsLimit || 'smooth'}
          options={[
            { value: 'smooth', label: `Smooth (${Math.round(getRefreshRate() / frameSkip('smooth'))} FPS)` },
            { value: 'max', label: `Maximum (${getRefreshRate()} FPS)` },
          ]}
          onChange={(v) => s.set({ fpsLimit: v })}
        />
        <span className="muted" style={{ fontSize: 13 }}>
          This screen refreshes {getRefreshRate()} times a second. Smooth draws evenly spaced frames at 60 FPS or just above, which keeps laptops and phones cool. Maximum draws every refresh.
        </span>
        {s.quality === 'auto' && (
          <div className="row wrap" style={{ gap: 10 }}>
            <span className="muted" style={{ fontSize: 13 }}>
              Auto is at level {AUTO_TIERS.length - autoLevel} of {AUTO_TIERS.length} on this device.
            </span>
            {autoLevel > 0 && (
              <Button
                className="small"
                onClick={() => {
                  saveAutoTier(0);
                  setAutoLevel(0);
                }}
              >
                Test again from the top
              </Button>
            )}
          </div>
        )}
        <span className="label">Touch controls</span>
        <Seg value={s.touchControls || 'auto'} options={[{ value: 'auto', label: 'Auto' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} onChange={(v) => s.set({ touchControls: v })} />
        <span className="label">Auto accelerate (touch)</span>
        <Seg value={s.autoGas !== false} options={[{ value: true, label: 'On' }, { value: false, label: 'Off (gas pedal)' }]} onChange={(v) => s.set({ autoGas: v })} />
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

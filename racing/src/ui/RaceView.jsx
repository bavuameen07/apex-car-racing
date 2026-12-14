// Shared race screen for single player and multiplayer: creates the
// RaceSession (after Rapier loads), renders the 3D view, HUD and pause menu.
import { Component, useCallback, useEffect, useMemo, useState } from 'react';
import { GameView } from '../game/GameView.jsx';
import { RaceSession, loadRapier } from '../game/RaceSession.js';
import { HUD } from './HUD.jsx';
import { Loading } from './Loading.jsx';
import { useSettings, QUALITY } from '../state/settings.js';
import { getTrackDef } from '../../shared/tracks.js';
import { getTheme } from '../game/world/themes.js';
import { input } from '../input/Input.js';
import { Button } from './components.jsx';
import { SettingsPanel } from './Settings.jsx';
import { audio } from '../audio/AudioEngine.js';
import { TouchControls } from './TouchControls.jsx';
import { isTouchDevice, wantsTouchControls } from './device.js';

// If anything in the 3D scene throws while rendering, show what happened
// instead of leaving a blank page.
class SceneBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    console.error('[race view]', error);
    this.props.onError?.(error);
  }
  render() {
    return this.state.error ? null : this.props.children;
  }
}

export function RaceView({ options, roster, onQuit, onRestart, overlay, mp = false }) {
  const [session, setSession] = useState(null);
  const [error, setError] = useState(null);
  const [paused, setPaused] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [fps, setFps] = useState(0);
  const [ready, setReady] = useState(false);
  const onViewReady = useCallback(() => {
    // shaders are compiled by now (GameView warm-up); start the countdown
    setTimeout(() => {
      setReady(true);
      session?.begin();
    }, 250);
  }, [session]);
  const quality = useMemo(() => {
    const q = QUALITY[useSettings.getState().quality] || QUALITY.auto;
    // phones: thinner scenery and a lower starting tier (see GameView), Auto adapts from there
    return q.auto && isTouchDevice() ? { ...q, scenery: 0.5, mobile: true } : q;
  }, []);
  const touchSetting = useSettings((s) => s.touchControls);
  const touch = wantsTouchControls(touchSetting);
  const def = getTrackDef(options.trackId);
  const theme = useMemo(() => getTheme(def.scenery), [def.scenery]);

  useEffect(() => {
    let s = null;
    let cancelled = false;
    audio.unlock();
    loadRapier()
      .then((RAPIER) => {
        if (cancelled) return;
        s = new RaceSession({ ...options, RAPIER });
        window.__race = s; // exposed for automated browser tests / debugging
        setSession(s);
      })
      .catch((e) => {
        console.error(e);
        setError(String(e?.message || e));
      });
    return () => {
      cancelled = true;
      s?.dispose();
    };
    // session is created once per mount (parent keys this component per race)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (session && roster) session.setRoster(roster);
  }, [session, roster]);

  useEffect(() => {
    if (!session) return;
    const off = input.on('Escape', () => {
      setPaused((p) => {
        const np = !p;
        if (!mp) session.paused = np;
        if (!np) setShowSettings(false);
        return np;
      });
    });
    return off;
  }, [session, mp]);

  const resume = () => {
    setPaused(false);
    setShowSettings(false);
    if (session) session.paused = false;
  };

  if (error) {
    return (
      <div className="loading">
        <div className="error">Could not start the race: {error}</div>
        <Button onClick={onQuit}>Back to menu</Button>
      </div>
    );
  }

  return (
    <div className="screen" style={{ background: '#000' }}>
      {session && (
        <SceneBoundary onError={(e) => setError(String(e?.message || e))}>
          <GameView session={session} quality={quality} theme={theme} scenery={def.scenery} onFps={setFps} onReady={onViewReady} />
        </SceneBoundary>
      )}
      {session && ready && <HUD session={session} fps={fps} touch={touch} />}
      {session && ready && touch && !paused && <TouchControls />}
      {touch && (
        <div className="rotate-hint">
          <div className="phone" />
          <b>Turn your phone sideways</b>
          <span>The race is played in landscape.</span>
        </div>
      )}
      {(!session || !ready) && <Loading text={`Loading ${def.name}`} />}
      {session && overlay?.(session)}
      {paused && (
        <div className="overlay">
          <div className="panel panel-pad modal col" style={{ gap: 12, width: showSettings ? 'min(720px, 94vw)' : undefined }}>
            <h3>{mp ? 'Menu (race continues)' : 'Paused'}</h3>
            {showSettings ? (
              <>
                <SettingsPanel compact />
                <Button onClick={() => setShowSettings(false)}>Done</Button>
              </>
            ) : (
              <>
                <Button className="primary block" onClick={resume}>
                  Resume
                </Button>
                {onRestart && (
                  <Button className="block" onClick={onRestart}>
                    Restart race
                  </Button>
                )}
                <Button className="block" onClick={() => session?.respawn()}>
                  Reset car (R)
                </Button>
                <Button className="block" onClick={() => setShowSettings(true)}>
                  Settings
                </Button>
                <Button className="block ghost" onClick={onQuit}>
                  {mp ? 'Leave room' : 'Quit to menu'}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

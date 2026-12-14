import { useEffect, useState } from 'react';
import { TopBar, Button, Seg } from './components.jsx';
import { TrackCard, CarCard, trackImage, carImage } from './cards.jsx';
import { useMP, inviteLink } from '../net/multiplayer.js';
import { useSettings } from '../state/settings.js';
import { CARS, getCar } from '../../shared/cars.js';
import { TRACKS, getTrackDef } from '../../shared/tracks.js';
import { sanitizeName } from '../../shared/protocol.js';
import { audio } from '../audio/AudioEngine.js';
import { enterImmersive } from './device.js';

function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  // http on LAN: clipboard API unavailable, fall back to execCommand
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
  } finally {
    document.body.removeChild(ta);
  }
  return Promise.resolve();
}

function useServerInfo() {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    fetch('/api/info')
      .then((r) => r.json())
      .then(setInfo)
      .catch(() => setInfo(null));
  }, []);
  return info;
}

export function Lobby({ room, me, onLeave }) {
  const action = useMP((s) => s.action);
  const error = useMP((s) => s.error);
  const settings = useSettings();
  const info = useServerInfo();
  const [copied, setCopied] = useState('');
  const [nameDraft, setNameDraft] = useState(me?.name || '');
  const isHost = me && room.hostId === me.id;
  const track = getTrackDef(room.settings.track);
  const connectedPlayers = room.players.filter((p) => p.connected);
  const notReady = connectedPlayers.filter((p) => !p.ready);
  const canStart = isHost && notReady.length === 0;

  useEffect(() => setNameDraft(me?.name || ''), [me?.name]);

  // Invitation links: public URL if configured, else this page's origin. When
  // opened on localhost also offer LAN addresses for friends on the same Wi-Fi.
  const host = window.location.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  const port = window.location.port ? `:${window.location.port}` : '';
  const primary = inviteLink(room.code, info?.publicUrl || undefined);
  const lanLinks = isLocal && info?.lanIps ? info.lanIps.map((ip) => inviteLink(room.code, `http://${ip}${port}`)) : [];

  const copy = (text, key) =>
    copyText(text).then(() => {
      audio.uiClick();
      setCopied(key);
      setTimeout(() => setCopied(''), 1600);
    });

  const pickCar = (id) => {
    settings.set({ carId: id });
    action('player:update', { car: id });
  };

  const openSlots = Math.max(0, room.settings.maxPlayers - room.players.length);
  const s = room.settings;

  return (
    <div className="screen">
      <div className="bg-cinematic" />
      <TopBar back={false}>
        <Button className="ghost small" onClick={onLeave}>
          Leave room
        </Button>
      </TopBar>
      <div className="page layer" style={{ minHeight: 0 }}>
        {/* Header: room code, what is being raced, and the one button that matters.
            Always on screen, whatever the window size. */}
        <div className="lobby-head">
          <div>
            <div className="label" style={{ color: 'var(--accent)' }}>Private room · lobby</div>
            <div className="room-code">{room.code}</div>
          </div>
          <div className="summary-pic" style={{ backgroundImage: `url(${trackImage(track.id)})` }}>
            <div>
              <b>{track.name}</b>
              <span>
                {s.laps} laps · {s.weather} · {s.items ? 'power-ups' : 'no power-ups'} · {s.handling === 'sim' ? 'simulation' : 'arcade'} · collisions {s.collisions ? 'on' : 'ghost'}
              </span>
            </div>
          </div>
          {me && (
            <div className="lobby-action">
              {isHost ? (
                <Button className="go" disabled={!canStart} onClick={() => (enterImmersive(), action('race:start', {}))}>
                  Start race
                </Button>
              ) : (
                <Button className={me.ready ? '' : 'go'} onClick={() => (me.ready || enterImmersive(), action('player:update', { ready: !me.ready }))}>
                  {me.ready ? 'Not ready' : 'Ready'}
                </Button>
              )}
              <span className="muted">
                {isHost
                  ? connectedPlayers.length < 2
                    ? 'You can start alone, or invite a friend first.'
                    : notReady.length
                      ? `Waiting for ${notReady.map((p) => p.name).join(', ')} to get ready`
                      : 'Everyone is ready. Go!'
                  : me.ready
                    ? 'Waiting for the host to start the race…'
                    : 'Pick your car, then press Ready.'}
              </span>
            </div>
          )}
        </div>
        {!me && <div className="error">You are no longer in this room.</div>}
        {error && (
          <div className="error" style={{ marginBottom: 12 }} onClick={() => useMP.getState().clearError()}>
            {error}
          </div>
        )}
        <div className="two-col">
          <div className="col scroll" style={{ gap: 16, minHeight: 0, paddingRight: 4 }}>
            {me && (
              <div className="panel panel-pad">
                <h3>Choose your car</h3>
                <div className="car-strip">
                  {CARS.map((c) => (
                    <CarCard key={c.id} car={c} compact selected={me.car === c.id} onClick={() => pickCar(c.id)} />
                  ))}
                </div>
                <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                  <b style={{ color: '#fff' }}>{getCar(me.car).name}</b> · {getCar(me.car).tagline}
                </div>
              </div>
            )}

            <div className="panel panel-pad">
              <h3>
                Players {room.players.length}/{s.maxPlayers}
              </h3>
              {room.players.map((p, i) => (
                <div key={p.id} className={`player-row ${me && p.id === me.id ? 'me' : ''}`}>
                  <span className="slot-num">{i + 1}</span>
                  <div className="pcarpic" style={{ backgroundImage: `url(${carImage(p.car)})` }} title={getCar(p.car).name} />
                  <div>
                    <div className="pname">
                      {p.name}
                      {me && p.id === me.id && <span className="muted" style={{ fontSize: 12 }}>(you)</span>}
                    </div>
                    <div className="pcar">{getCar(p.car).name}</div>
                  </div>
                  {p.host ? <span className="badge host">Host</span> : <span />}
                  {!p.connected ? (
                    <span className="badge off">Reconnecting</span>
                  ) : p.ready ? (
                    <span className="badge ready">Ready</span>
                  ) : (
                    <span className="badge wait">Not ready</span>
                  )}
                </div>
              ))}
              {openSlots > 0 && (
                <div className="player-row empty">
                  <span className="slot-num">+</span>
                  <div className="muted" style={{ gridColumn: '2 / -1' }}>
                    {openSlots} open {openSlots > 1 ? 'slots' : 'slot'} · share the link or the code to invite friends
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="col scroll" style={{ gap: 16, minHeight: 0 }}>
            <div className="panel panel-pad col" style={{ gap: 10 }}>
              <h3>Invite friends</h3>
              <span className="label">Invitation link</span>
              <div className="invite">
                <input className="input" readOnly value={primary} onFocus={(e) => e.target.select()} />
                <Button className="small" onClick={() => copy(primary, 'main')}>
                  {copied === 'main' ? 'Copied ✓' : 'Copy'}
                </Button>
              </div>
              {lanLinks.length > 0 && (
                <>
                  <span className="label" style={{ marginTop: 6 }}>Same Wi-Fi (LAN) link</span>
                  {lanLinks.map((l) => (
                    <div className="invite" key={l}>
                      <input className="input" readOnly value={l} onFocus={(e) => e.target.select()} />
                      <Button className="small" onClick={() => copy(l, l)}>
                        {copied === l ? 'Copied ✓' : 'Copy'}
                      </Button>
                    </div>
                  ))}
                  <span className="muted" style={{ fontSize: 12 }}>
                    “localhost” only works on this computer. Friends on your Wi-Fi should use the LAN link (allow Node.js through Windows Firewall if they can’t connect).
                  </span>
                </>
              )}
              <span className="muted" style={{ fontSize: 12 }}>
                Or tell them the room code <b style={{ color: '#fff', fontFamily: 'var(--mono)' }}>{room.code}</b> to enter under Multiplayer → Join.
              </span>
            </div>

            {me && (
              <div className="panel panel-pad col" style={{ gap: 10 }}>
                <h3>Driver name</h3>
                <div className="invite">
                  <input className="input" maxLength={16} value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} />
                  <Button
                    className="small"
                    disabled={sanitizeName(nameDraft) === me.name}
                    onClick={() => {
                      const n = sanitizeName(nameDraft);
                      settings.set({ playerName: n });
                      action('player:update', { name: n });
                    }}
                  >
                    Save
                  </Button>
                </div>
              </div>
            )}

            {isHost && (
              <div className="panel panel-pad col" style={{ gap: 12 }}>
                <h3>Room settings (host)</h3>
                <span className="label">Track</span>
                <div className="tcards small">
                  {TRACKS.map((t) => (
                    <TrackCard key={t.id} def={t} compact selected={s.track === t.id} onClick={() => action('room:settings', { track: t.id })} />
                  ))}
                </div>
                <div className="row wrap" style={{ gap: 16 }}>
                  <div className="col">
                    <span className="label">Laps</span>
                    <Seg value={s.laps} options={[1, 2, 3, 5]} onChange={(v) => action('room:settings', { laps: v })} />
                  </div>
                  <div className="col">
                    <span className="label">Max players</span>
                    <Seg value={s.maxPlayers} options={[2, 4, 6, 8].filter((n) => n >= room.players.length)} onChange={(v) => action('room:settings', { maxPlayers: v })} />
                  </div>
                </div>
                <div className="row wrap" style={{ gap: 16 }}>
                  <div className="col">
                    <span className="label">Power-ups</span>
                    <Seg value={s.items} options={[{ value: true, label: 'On' }, { value: false, label: 'Off' }]} onChange={(v) => action('room:settings', { items: v })} />
                  </div>
                  <div className="col">
                    <span className="label">Handling</span>
                    <Seg value={s.handling} options={[{ value: 'arcade', label: 'Arcade' }, { value: 'sim', label: 'Simulation' }]} onChange={(v) => action('room:settings', { handling: v })} />
                  </div>
                </div>
                <div className="row wrap" style={{ gap: 16 }}>
                  <div className="col">
                    <span className="label">Weather</span>
                    <Seg value={s.weather} options={[{ value: 'clear', label: 'Clear' }, { value: 'rain', label: 'Rain' }]} onChange={(v) => action('room:settings', { weather: v })} />
                  </div>
                  <div className="col">
                    <span className="label">Collisions</span>
                    <Seg value={s.collisions} options={[{ value: true, label: 'On' }, { value: false, label: 'Ghost' }]} onChange={(v) => action('room:settings', { collisions: v })} />
                  </div>
                </div>
                <span className="muted" style={{ fontSize: 12 }}>Changing settings resets everyone’s ready status.</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

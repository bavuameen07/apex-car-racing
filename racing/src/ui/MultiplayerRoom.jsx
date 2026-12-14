// /multiplayer/:code — joins the room (invitation links land here), shows the
// lobby, and switches to the race when the server starts it.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMP } from '../net/multiplayer.js';
import { Lobby } from './Lobby.jsx';
import { RaceView } from './RaceView.jsx';
import { Loading } from './Loading.jsx';
import { Button } from './components.jsx';
import { fmtTime } from '../game/RaceSession.js';
import { getCar } from '../../shared/cars.js';
import { isValidCode } from '../../shared/protocol.js';

export default function MultiplayerRoom() {
  const { code: rawCode } = useParams();
  const code = String(rawCode || '').toUpperCase();
  const nav = useNavigate();
  const room = useMP((s) => s.room);
  const playerId = useMP((s) => s.playerId);
  const connected = useMP((s) => s.connected);
  const error = useMP((s) => s.error);
  const rejoining = useMP((s) => s.rejoining);
  const [status, setStatus] = useState('joining');
  const tried = useRef(false);

  useEffect(() => {
    if (!isValidCode(code)) {
      setStatus('failed');
      useMP.setState({ error: 'That invitation link is not valid.' });
      return;
    }
    if (room && room.code === code) {
      setStatus('ok');
      return;
    }
    if (tried.current) return;
    tried.current = true;
    useMP
      .getState()
      .joinRoom(code)
      .then((ok) => setStatus(ok ? 'ok' : 'failed'));
  }, [code, room]);

  // kicked out (session replaced / room gone)
  useEffect(() => {
    if (status === 'ok' && !room) setStatus('failed');
  }, [room, status]);

  const leave = async () => {
    await useMP.getState().leaveRoom();
    nav('/multiplayer');
  };

  if (status === 'failed') {
    return (
      <div className="loading">
        <div className="page-title" style={{ fontSize: 36 }}>Can’t join room {code}</div>
        <div className="error">{error || 'Unknown error'}</div>
        <div className="row">
          <Button onClick={() => nav('/multiplayer')}>Multiplayer menu</Button>
          <Button
            className="primary"
            onClick={() => {
              tried.current = false;
              setStatus('joining');
              useMP.setState({ error: null, replaced: false });
              useMP.getState().joinRoom(code).then((ok) => setStatus(ok ? 'ok' : 'failed'));
            }}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (!room || room.code !== code) return <Loading text={connected ? `Joining room ${code}` : 'Connecting to game server'} />;

  const me = room.players.find((p) => p.id === playerId);
  const banner = !connected ? (
    <div className="banner warn">Connection lost — reconnecting…</div>
  ) : rejoining ? (
    <div className="banner warn">Rejoining room…</div>
  ) : null;

  if (room.phase === 'lobby' || !me) {
    return (
      <>
        {banner}
        <Lobby room={room} me={me} onLeave={leave} />
      </>
    );
  }

  return (
    <>
      {banner}
      <MPRace key={`${room.code}-${room.raceNo}`} room={room} me={me} playerId={playerId} onLeave={leave} />
    </>
  );
}

function MPRace({ room, me, playerId, onLeave }) {
  // options captured once when the race view mounts
  const [options] = useState(() => ({
    mode: 'multiplayer',
    trackId: room.settings.track,
    laps: room.settings.laps,
    weather: room.settings.weather,
    collisions: room.settings.collisions,
    items: room.settings.items,
    handling: room.settings.handling,
    carId: me.car,
    playerName: me.name,
    playerId,
    slot: me.slot,
    startAt: room.startAt,
    rejoinPose: room.phase === 'racing' && me.lastValid ? me.lastValid : null,
    rejoinProgress: room.phase === 'racing' ? { lap: me.lap, next: me.next } : null,
  }));
  return <RaceView mp options={options} roster={room.players} onQuit={onLeave} overlay={() => <MPResults room={room} me={me} onLeave={onLeave} />} />;
}

function MPResults({ room, me, onLeave }) {
  if (room.phase !== 'results' || !room.results) return null;
  const isHost = room.hostId === me.id;
  const mine = room.results.find((r) => r.id === me.id);
  return (
    <div className="overlay">
      <div className="panel panel-pad modal col" style={{ gap: 14, width: 'min(680px, 94vw)' }}>
        <div className="label" style={{ color: 'var(--accent)' }}>Race results · server verified</div>
        <h1 className="page-title" style={{ fontSize: 46 }}>
          {mine ? (mine.dnf ? 'DNF' : `P${mine.place}`) : 'Results'} <span className="accent">{mine?.place === 1 && !mine.dnf ? 'Victory' : ''}</span>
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
            {room.results.map((r) => (
              <tr key={r.id} className={r.id === me.id ? 'me' : ''}>
                <td className="p">{r.place}</td>
                <td>{r.name}</td>
                <td className="muted">{getCar(r.car).name}</td>
                <td className="t">{r.dnf ? 'DNF' : fmtTime(r.time)}</td>
                <td className="t">{fmtTime(r.bestLap)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button className="ghost" onClick={onLeave}>
            Leave room
          </Button>
          {isHost ? (
            <Button className="primary" onClick={() => useMP.getState().action('room:lobby', {})}>
              Back to lobby
            </Button>
          ) : (
            <span className="muted">Waiting for the host to return to the lobby…</span>
          )}
        </div>
      </div>
    </div>
  );
}

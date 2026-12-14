import { TopBar } from './components.jsx';

const CONTROLS = [
  [['W', '↑'], 'Accelerate'],
  [['S', '↓'], 'Brake · hold when stopped to reverse'],
  [['A', 'D', '←', '→'], 'Steer'],
  [['Space'], 'Handbrake · initiate drifts'],
  [['Shift', 'N'], 'Nitro boost'],
  [['E', 'Q'], 'Shift up / down (only with Manual gearbox in Settings; Automatic is default)'],
  [['C'], 'Change camera (chase / far / hood / bumper)'],
  [['R'], 'Reset car onto the track'],
  [['M'], 'Mute / unmute'],
  [['Esc'], 'Pause menu'],
];

export function HowToPlay() {
  return (
    <div className="screen">
      <div className="bg-cinematic" />
      <TopBar />
      <div className="page layer scroll">
        <h1 className="page-title">
          How to <span className="accent">Play</span>
        </h1>
        <p className="page-sub">Keyboard or gamepad</p>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 18 }}>
          <div className="panel panel-pad">
            <h3>Keyboard</h3>
            <table className="controls-table">
              <tbody>
                {CONTROLS.map(([keys, what]) => (
                  <tr key={what}>
                    <td>{keys.map((k) => <span key={k} className="kbd">{k}</span>)}</td>
                    <td>{what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3 style={{ marginTop: 20 }}>Gamepad</h3>
            <p className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>
              Left stick steers · RT throttle · LT brake/reverse · A/B handbrake · X or RB nitro.
            </p>
          </div>
          <div className="panel panel-pad">
            <h3>Driving tips</h3>
            <ul style={{ lineHeight: 1.7, color: '#c9cfdc', paddingLeft: 18, margin: 0, fontSize: 14 }}>
              <li>Brake <b>before</b> the corner in a straight line, then turn in. The cars carry real weight transfer.</li>
              <li>Steering gets less sensitive at speed. Smooth inputs are faster than sawing at the wheel.</li>
              <li>Tap the handbrake to rotate the car in hairpins, then catch the slide with throttle and counter-steer.</li>
              <li>Drifting refills your nitro faster. Save nitro for straights and exits.</li>
              <li>Leaving the asphalt costs grip and speed. Curbs are fine.</li>
              <li>Hard impacts cause damage: lower top speed and power. Reset (R) if you get stuck.</li>
            </ul>
          </div>
          <div className="panel panel-pad">
            <h3>Multiplayer</h3>
            <ol style={{ lineHeight: 1.7, color: '#c9cfdc', paddingLeft: 18, margin: 0, fontSize: 14 }}>
              <li>One player opens <b>Multiplayer → Create room</b>, chooses track and laps.</li>
              <li>Share the 6-letter room code or copy the invitation link.</li>
              <li>Friends open the link (or enter the code), pick a car and press <b>Ready</b>.</li>
              <li>The host starts the race when everyone is ready. The server validates every lap.</li>
              <li>Lost connection? The game reconnects you to your room automatically.</li>
            </ol>
            <p className="muted" style={{ fontSize: 13, marginTop: 14 }}>
              Same Wi-Fi: use the LAN link shown in the lobby. Over the internet the server must be hosted at a public address (see README).
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

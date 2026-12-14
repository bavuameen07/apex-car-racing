import { TopBar } from './components.jsx';
import { ItemCard } from './cards.jsx';
import { ITEM_IDS } from '../../shared/items.js';

const CONTROLS = [
  [['W', '↑'], 'Accelerate'],
  [['S', '↓'], 'Brake · hold when stopped to reverse'],
  [['A', 'D', '←', '→'], 'Steer'],
  [['Space'], 'Handbrake · hold through a corner to drift, release for a drift boost'],
  [['Shift', 'N'], 'Nitro boost'],
  [['F', 'X'], 'Use the power-up in your item slot'],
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
        <div className="label" style={{ marginBottom: 8 }}>Power-ups · drive through a box on the track to get one</div>
        <div className="icards" style={{ marginBottom: 18 }}>
          {ITEM_IDS.map((id) => (
            <ItemCard key={id} item={id} />
          ))}
        </div>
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
              Left stick steers · RT throttle · LT brake/reverse · A/B handbrake · X or RB nitro · Y or LB use power-up.
            </p>
          </div>
          <div className="panel panel-pad">
            <h3>Driving tips</h3>
            <ul style={{ lineHeight: 1.7, color: '#c9cfdc', paddingLeft: 18, margin: 0, fontSize: 14 }}>
              <li>Brake <b>before</b> the corner in a straight line, then turn in.</li>
              <li><b>Drift boost:</b> hold the handbrake through a corner until the drift bar fills, then let go for a burst of speed. Hold longer for a super boost.</li>
              <li>Drifting also refills your nitro faster. Save nitro for straights and exits.</li>
              <li><b>Surfaces matter:</b> sand and dirt have less grip, mud is slow and slippery. The Dune Hopper and Brute 4x4 hardly notice.</li>
              <li><b>Jumps:</b> hit ramps straight and stay on the power. The car levels itself in the air.</li>
              <li>The further back you are, the better the power-ups. The leader gets shields and oil, the back of the field gets rockets and turbos.</li>
              <li>Leaving the road costs grip and speed. Reset (R) if you get stuck.</li>
              <li>Prefer a tougher drive? Switch <b>Handling</b> to Simulation in Settings.</li>
            </ul>
          </div>
          <div className="panel panel-pad">
            <h3>Multiplayer</h3>
            <ol style={{ lineHeight: 1.7, color: '#c9cfdc', paddingLeft: 18, margin: 0, fontSize: 14 }}>
              <li>One player opens <b>Multiplayer → Create room</b>, chooses track, laps, power-ups and handling.</li>
              <li>Share the 6-letter room code or copy the invitation link.</li>
              <li>Friends open the link (or enter the code), pick a car and press <b>Ready</b>.</li>
              <li>The host starts the race when everyone is ready. The server validates every lap and decides every power-up and hit.</li>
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

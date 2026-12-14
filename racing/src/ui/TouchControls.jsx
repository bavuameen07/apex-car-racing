// On-screen driving controls for phones and tablets: a steering slider under
// the left thumb, pedals and boost buttons under the right. Every control
// tracks its own finger (pointer capture), so they all work at the same time.
import { useEffect, useRef } from 'react';
import { input } from '../input/Input.js';
import { audio } from '../audio/AudioEngine.js';
import { useSettings } from '../state/settings.js';
import { toggleFullscreen } from './device.js';

export function TouchControls() {
  const autoGas = useSettings((s) => s.autoGas);
  const pad = useRef();
  const knob = useRef();

  useEffect(() => {
    const t = input.touch;
    t.enabled = true;
    t.autoGas = !!autoGas;
    return () => {
      Object.assign(t, { enabled: false, steering: false, steer: 0, gas: false, brake: false, handbrake: false, nitro: false, item: false });
    };
  }, [autoGas]);

  // press-and-hold buttons
  const hold = (key) => {
    const set = (on) => (e) => {
      e.preventDefault();
      if (on) {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        audio.unlock();
      }
      input.touch[key] = on;
      e.currentTarget.classList.toggle('down', on);
    };
    return { onPointerDown: set(true), onPointerUp: set(false), onPointerCancel: set(false), onLostPointerCapture: set(false), onContextMenu: (e) => e.preventDefault() };
  };

  // steering slider: finger position across the pad = steering angle
  const steerTo = (e) => {
    const r = pad.current.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width * 0.4)));
    // gentle around the centre, full lock near the ends; game steering is positive to the left
    input.touch.steer = -Math.sign(x) * Math.pow(Math.abs(x), 1.25);
    if (knob.current) knob.current.style.transform = `translateX(${x * r.width * 0.34}px)`;
  };
  const steerStart = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    audio.unlock();
    input.touch.steering = true;
    steerTo(e);
  };
  const steerEnd = () => {
    input.touch.steering = false;
    input.touch.steer = 0;
    if (knob.current) knob.current.style.transform = 'translateX(0)';
  };

  return (
    <div className={`touch ${autoGas ? 'auto-gas' : ''}`}>
      <div className="t-top">
        <button type="button" aria-label="Pause" onClick={() => input.fire('Escape')}>
          ❚❚
        </button>
        <button type="button" aria-label="Change camera" onClick={() => input.fire('KeyC')}>
          CAM
        </button>
        <button type="button" aria-label="Reset car onto the track" onClick={() => input.fire('KeyR')}>
          ↺
        </button>
        <button type="button" aria-label="Full screen" onClick={toggleFullscreen}>
          ⛶
        </button>
      </div>
      <div
        className="t-steer"
        ref={pad}
        onPointerDown={steerStart}
        onPointerMove={(e) => input.touch.steering && steerTo(e)}
        onPointerUp={steerEnd}
        onPointerCancel={steerEnd}
        onLostPointerCapture={steerEnd}
        onContextMenu={(e) => e.preventDefault()}
      >
        <span>◀</span>
        <i className="knob" ref={knob} />
        <span>▶</span>
      </div>
      <div className="t-right">
        <button type="button" className="t-btn nitro" {...hold('nitro')}>
          NITRO
        </button>
        <button type="button" className="t-btn drift" {...hold('handbrake')}>
          DRIFT
        </button>
        <button type="button" className="t-btn brake" {...hold('brake')}>
          BRAKE
        </button>
        {!autoGas && (
          <button type="button" className="t-btn gas" {...hold('gas')}>
            GAS
          </button>
        )}
      </div>
    </div>
  );
}

// Keyboard + gamepad input with analog smoothing for keyboard steering.
const KEYS = {
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  nitro: ['ShiftLeft', 'ShiftRight', 'KeyN'],
  item: ['KeyF', 'KeyX'],
};

class InputManager {
  constructor() {
    this.down = new Set();
    this.steer = 0;
    this.listeners = new Map(); // code -> Set(fn) for one-shot actions
    this.attached = false;
    this.enabled = true;
    // on-screen controls (phones/tablets), written by ui/TouchControls.jsx
    this.touch = { enabled: false, autoGas: false, steering: false, steer: 0, gas: false, brake: false, handbrake: false, nitro: false, item: false };
  }

  // Trigger a one-shot key action from code (touch buttons for pause, camera, reset).
  fire(code) {
    this.listeners.get(code)?.forEach((fn) => fn({ code }));
  }

  attach() {
    if (this.attached) return;
    this.attached = true;
    this._kd = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.listeners.get(e.code)?.forEach((fn) => fn(e));
      this.down.add(e.code);
    };
    this._ku = (e) => this.down.delete(e.code);
    this._blur = () => this.down.clear();
    window.addEventListener('keydown', this._kd);
    window.addEventListener('keyup', this._ku);
    window.addEventListener('blur', this._blur);
  }

  detach() {
    if (!this.attached) return;
    this.attached = false;
    window.removeEventListener('keydown', this._kd);
    window.removeEventListener('keyup', this._ku);
    window.removeEventListener('blur', this._blur);
    this.down.clear();
  }

  on(code, fn) {
    if (!this.listeners.has(code)) this.listeners.set(code, new Set());
    this.listeners.get(code).add(fn);
    return () => this.listeners.get(code)?.delete(fn);
  }

  isDown(action) {
    return KEYS[action].some((k) => this.down.has(k));
  }

  // Returns the driving input for this frame.
  read(dt) {
    if (!this.enabled) return { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, item: false };
    let throttle = this.isDown('throttle') ? 1 : 0;
    let brake = this.isDown('brake') ? 1 : 0;
    let handbrake = this.isDown('handbrake');
    let nitro = this.isDown('nitro');
    let item = this.isDown('item');
    const target = (this.isDown('left') ? 1 : 0) - (this.isDown('right') ? 1 : 0);
    // keyboard steering ramps for smoothness
    const rate = target === 0 ? 7 : Math.sign(target) !== Math.sign(this.steer) ? 9 : 4.5;
    const d = target - this.steer;
    this.steer += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
    let steer = this.steer;

    // Gamepad (standard mapping)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const ax = gp.axes[0] || 0;
      if (Math.abs(ax) > 0.12) steer = -Math.sign(ax) * Math.pow((Math.abs(ax) - 0.12) / 0.88, 1.4);
      const rt = gp.buttons[7]?.value || 0;
      const lt = gp.buttons[6]?.value || 0;
      if (rt > 0.05) throttle = Math.max(throttle, rt);
      if (lt > 0.05) brake = Math.max(brake, lt);
      if (gp.buttons[0]?.pressed || gp.buttons[1]?.pressed) handbrake = true;
      if (gp.buttons[2]?.pressed || gp.buttons[5]?.pressed) nitro = true;
      if (gp.buttons[3]?.pressed || gp.buttons[4]?.pressed) item = true; // Y / LB
      break;
    }
    // On-screen controls. Auto-accelerate: the car drives unless you brake.
    const t = this.touch;
    if (t.enabled) {
      if (t.steering) steer = t.steer;
      if (t.brake) brake = 1;
      if (t.gas || (t.autoGas && !t.brake)) throttle = 1;
      if (t.handbrake) handbrake = true;
      if (t.nitro) nitro = true;
      if (t.item) item = true;
    }
    return { throttle, brake, steer, handbrake, nitro, item };
  }
}

export const input = new InputManager();

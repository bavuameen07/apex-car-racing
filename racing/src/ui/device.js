// Device helpers for phones and tablets.

// Primary input is a finger (phones, tablets). Touch-screen laptops report a
// fine pointer and keep keyboard controls; the setting can force either way.
export function isTouchDevice() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
}

// setting: 'auto' | 'on' | 'off'
export function wantsTouchControls(setting) {
  return setting === 'on' || (setting !== 'off' && isTouchDevice());
}

// Go full screen and, where the browser allows it, lock to landscape. Must be
// called from a tap. Browsers without the APIs (iPhone Safari) just ignore it.
export function enterImmersive() {
  if (!isTouchDevice()) return;
  try {
    const el = document.documentElement;
    const p = document.fullscreenElement || !el.requestFullscreen ? null : el.requestFullscreen({ navigationUI: 'hide' });
    Promise.resolve(p)
      .then(() => screen.orientation?.lock?.('landscape'))
      .catch(() => {});
  } catch {
    /* not supported: the rotate hint covers it */
  }
}

export function toggleFullscreen() {
  try {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {});
  } catch {
    /* not supported */
  }
}

// ------------------------------------------------------------ frame pacing
// The screen's refresh rate, measured from animation frames: once while a menu
// is up, and continuously by the race's frame pacer (which corrects it if the
// first guess was wrong, e.g. after moving the window to another monitor).
const COMMON_RATES = [60, 72, 75, 90, 100, 120, 144, 165, 180, 240];
let refreshHz = 60;
let measuring = false;
try {
  const saved = Number(localStorage.getItem('apex-refresh'));
  if (COMMON_RATES.includes(saved)) refreshHz = saved; // last known rate: a starting guess only
} catch {
  /* ignore */
}
// gaps: milliseconds between consecutive animation frames
export function refreshFromGaps(gaps) {
  const g = gaps.slice().sort((a, b) => a - b);
  // the quicker gaps are the true refresh interval; slow ones are just busy frames
  const hz = 1000 / g[Math.floor(g.length * 0.2)];
  return COMMON_RATES.reduce((a, b) => (Math.abs(b - hz) < Math.abs(a - hz) ? b : a));
}
export function noteRefreshRate(hz) {
  if (hz === refreshHz) return;
  refreshHz = hz;
  try {
    localStorage.setItem('apex-refresh', String(hz));
  } catch {
    /* ignore */
  }
}
export function measureRefreshRate() {
  if (measuring || typeof requestAnimationFrame === 'undefined') return;
  measuring = true;
  const gaps = [];
  let last = 0;
  const tick = (t) => {
    if (last) gaps.push(t - last);
    last = t;
    if (gaps.length < 60) return requestAnimationFrame(tick);
    noteRefreshRate(refreshFromGaps(gaps));
    return undefined;
  };
  requestAnimationFrame(tick);
}
export function getRefreshRate() {
  return (typeof window !== 'undefined' && window.__refreshOverride) || refreshHz;
}
// How many screen refreshes each game frame lasts. 'smooth' keeps the frame rate
// at 60 or just above, evenly paced: every 2nd refresh on a 120/144/165 Hz screen
// (60/72/82 FPS), every 4th at 240 Hz. Drawing 144 frames a second on laptop
// graphics only makes heat and uneven frames. 'max' draws on every refresh.
export function frameSkip(limit) {
  return limit === 'max' ? 1 : Math.max(1, Math.floor((getRefreshRate() + 1) / 60));
}

// Validates every track: closed, no self-intersection (road edges keep clear), sane corner radius.
import { TRACKS } from '../shared/tracks.js';
import { buildTrack, ProgressTracker, gridSlot, sampleAt } from '../shared/trackMath.js';
let fail = 0;
for (const def of TRACKS) {
  const t = buildTrack(def);
  const n = t.samples.length;
  // self-clearance: non-neighbouring samples must stay > width + 14 (barriers + run-off)
  let minClear = Infinity, where = null;
  for (let i = 0; i < n; i += 2) for (let j = i + 2; j < n; j += 2) {
    const sep = Math.min(j - i, n - (j - i)) * t.step;
    if (sep < 120) continue;
    const a = t.samples[i], b = t.samples[j];
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d < minClear) { minClear = d; where = [Math.round(a.x), Math.round(a.z)]; }
  }
  let maxCurv = 0, cw = null;
  for (const s of t.samples) if (Math.abs(s.curv) > maxCurv) { maxCurv = Math.abs(s.curv); cw = [Math.round(s.x), Math.round(s.z)]; }
  const minR = 1 / maxCurv;
  const okClear = minClear > t.width + 14;
  const okR = minR > 22;
  // simulate driving the centre line through the tracker
  const pt = new ProgressTracker(t, 2);
  const g = gridSlot(t, 0);
  pt.update(g.x, g.z, 0);
  let laps = 0, fin = false, time = 0;
  for (let s = t.length - 14; s < t.length * 3.3; s += 3) {
    const p = sampleAt(t, s); time += 50;
    const e = pt.update(p.x, p.z, time);
    if (e.lapCompleted) laps++;
    if (e.finished) { fin = true; break; }
  }
  const okRace = laps === 2 && fin;
  console.log(`${def.id.padEnd(10)} len=${t.length.toFixed(0)}m clear=${minClear.toFixed(1)}m@${where} minR=${minR.toFixed(1)}m@${cw} laps=${laps} finished=${fin} ${okClear && okR && okRace ? 'OK' : 'FAIL'}`);
  if (!(okClear && okR && okRace)) fail++;
}
process.exit(fail ? 1 : 0);

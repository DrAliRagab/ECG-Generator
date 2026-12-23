import { dot, rotHorizontal, rotFrontal, DEG } from '../engine/math.js';

export const hexAxes = { I: 0, II: 60, III: 120, aVR: -150, aVL: -30, aVF: 90 };

export function vectorView(xyz, yaw, tilt) {
  const [x, y, z] = rotHorizontal(xyz, yaw);
  const [vertical, depth] = rotFrontal([y,z,0], tilt);
  return [x, vertical, depth];
}

// Windows indicate timing, not isolated electrical sources. In overlaps give
// the QRS precedence over the atrial and repolarisation windows.
export function vectorWindows(ecg) {
  const codes = new Uint8Array(ecg.vector.xyz[0].length);
  const mark = (start, end, code) => codes.fill(code, Math.max(0, Math.ceil(start * ecg.fs)), Math.max(0, Math.ceil(end * ecg.fs)));
  for (const b of ecg.beats) {
    if (b.fast || b.torsadesPhase !== undefined || b.heart.conditions.hyperkalemia >= 4) continue;
    const t = b.components.find(c => c.tag === 't');
    if (t) mark(b.t + Math.max(b.qrsDuration, t.t - 2 * t.sl) / 1000, b.t + b.qt / 1000, 3);
  }
  for (const a of ecg.sim.atrial) {
    const { heart, rhythm } = ecg.sim.segments[a.seg];
    if (['fib','flutter'].includes(a.kind) || rhythm.ventricular.mechanism === 'vf' ||
        heart.conditions.hyperkalemia >= 3 || !heart.p.amplitude) continue;
    if (a.waveDuration) mark(a.t, a.t + a.waveDuration / 1000, 1);
  }
  for (const b of ecg.beats) mark(b.t, b.t + b.qrsDuration / 1000, 2);
  return codes;
}

export function vectorSample(ecg, sample, lead) {
  const { xyz, projection } = ecg.vector;
  const i = Math.max(0, Math.min(xyz[0].length - 1, Math.round(sample)));
  const v = [xyz[0][i], xyz[1][i], xyz[2][i]];
  const x = dot(v, projection.I), y = dot(v, projection.aVF);
  return { v, i, projected: dot(v, projection[lead]), recorded: ecg.leads[lead][i],
    angle: Math.hypot(x,y) < 0.005 ? null : Math.atan2(y,x) / DEG };
}

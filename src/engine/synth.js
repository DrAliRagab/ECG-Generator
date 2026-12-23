// Synthesis: place beat components on a time axis, sum them as a 3-D VCG, project to 12 leads.

import { agauss, plateau } from './math.js';
import { LEADS } from './leads.js';

/** Evaluate one component's scalar envelope at time t (ms, relative to its origin). */
export function envelope(c, t) {
  if (c.type === 'p') return plateau(t, c.t0, c.t1, c.e0, c.e1);
  if (c.cusp) {
    // cusp kernel: exp(-x²/2 - b|x|) → pointed apex, Gaussian tails (real R/S waves are sharp)
    const d = t - c.t;
    const x = d / (d < 0 ? c.sl : c.sr);
    return Math.exp(-0.5 * x * x - c.cusp * Math.abs(x));
  }
  return agauss(t, c.t, c.sl, c.sr);
}

/** Time window (ms, relative) outside which a component is negligible. */
export function extent(c) {
  if (c.type === 'p') return [c.t0 - 8 * c.e0, c.t1 + 8 * c.e1];
  return [c.t - 4.5 * c.sl, c.t + 4.5 * c.sr];
}

/**
 * Render placed components to lead signals.
 * placed: [{ origin: seconds, components: [...] }]
 * returns { vcg: [Float32Array x3], leads: {L: Float32Array} }
 */
export function renderPlaced(placed, { fs, t0, duration, projection }) {
  const n = Math.round(duration * fs);
  const vx = new Float32Array(n), vy = new Float32Array(n), vz = new Float32Array(n);
  const local = {};
  for (const L of LEADS) local[L] = null;

  for (const beat of placed) {
    for (const c of beat.components) {
      const [a, b] = extent(c);
      const sa = Math.max(0, Math.floor((beat.origin + a / 1000 - t0) * fs));
      const sb = Math.min(n - 1, Math.ceil((beat.origin + b / 1000 - t0) * fs));
      if (sb < 0 || sa >= n || sb < sa) continue;
      if (c.leads) {
        for (const L in c.leads) {
          if (!local[L]) local[L] = new Float32Array(n);
          const amp = c.leads[L];
          const arr = local[L];
          for (let i = sa; i <= sb; i++) {
            const tm = ((t0 + i / fs) - beat.origin) * 1000;
            arr[i] += amp * envelope(c, tm);
          }
        }
      } else {
        const [x, y, z] = c.v;
        for (let i = sa; i <= sb; i++) {
          const tm = ((t0 + i / fs) - beat.origin) * 1000;
          const e = envelope(c, tm);
          vx[i] += x * e; vy[i] += y * e; vz[i] += z * e;
        }
      }
    }
  }
  return { vcg: [vx, vy, vz], local, n };
}

/** Project VCG (+ continuous VCG sources) to the 12 leads and add lead-local terms. */
export function project(vcg, local, projection) {
  const [vx, vy, vz] = vcg;
  const n = vx.length;
  const out = {};
  for (const L of LEADS) {
    const [a, b, c] = projection[L];
    const arr = new Float32Array(n);
    for (let i = 0; i < n; i++) arr[i] = a * vx[i] + b * vy[i] + c * vz[i];
    out[L] = arr;
  }
  // Lead-local (non-dipolar) terms. Precordial leads take them directly. The six limb leads are
  // algebraically tied (only two are independent), so local terms given for I and II are applied and
  // III, aVR, aVL, aVF are re-derived: Einthoven (I + III = II) and Goldberger always hold.
  // A local term given only for III or aVF is mapped onto lead II (same inferior direction).
  const lI = local.I, lII = local.II || local.aVF || local.III;
  for (const L of ['V1', 'V2', 'V3', 'V4', 'V5', 'V6']) {
    const loc = local[L];
    if (loc) for (let i = 0; i < n; i++) out[L][i] += loc[i];
  }
  if (lI || lII) {
    for (let i = 0; i < n; i++) {
      const a = lI ? lI[i] : 0, b = lII ? lII[i] : 0;
      out.I[i] += a; out.II[i] += b; out.III[i] += b - a;
      out.aVR[i] -= (a + b) / 2; out.aVL[i] += a - b / 2; out.aVF[i] += b - a / 2;
    }
  }
  return out;
}

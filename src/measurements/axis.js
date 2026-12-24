import { add, scale } from '../engine/math.js';
import { PROJ, applyLeadReversal } from '../engine/leads.js';

export function netVector(components, filter) {
  let v = [0, 0, 0];
  for (const c of components) {
    if (c.leads || !filter(c)) continue;
    const area = c.type === 'p' ? (c.t1 - c.t0) : 1.2533 * (c.sl + c.sr);
    v = add(v, scale(c.v, area));
  }
  return v;
}

// Axis as the recorded limb leads show it: the vector is projected with the projection actually used
// (mirrored in dextrocardia) and passed through the same electrode swap as the signals, so the printed
// axis always agrees with the tracing (e.g. right axis and inverted P with LA/RA reversal).
export function hexAxis(v, projection = PROJ, reversal) {
  const on = (L) => [projection[L][0] * v[0] + projection[L][1] * v[1] + projection[L][2] * v[2]];
  let limb = {};
  for (const L of ['I', 'II', 'III', 'aVR', 'aVL', 'aVF']) limb[L] = on(L);
  limb = applyLeadReversal(limb, reversal);
  const a = limb.I[0], b = limb.aVF[0];
  if (Math.hypot(a, b) < 1e-6) return null;
  return Math.round(Math.atan2(b, a) * 180 / Math.PI);
}

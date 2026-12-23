// Small math helpers shared by every module. No dependencies.

export const DEG = Math.PI / 180;

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => {
  const n = norm(a);
  return n < 1e-12 ? [0, 0, 0] : scale(a, 1 / n);
};
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerpV = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * Direction vector in Frank coordinates (+X left, +Y inferior, +Z posterior) from
 * a frontal-plane angle (hexaxial degrees: 0 = lead I, +90 = aVF) and an
 * "anterior" angle (degrees; positive tilts the vector toward the chest wall, i.e. -Z).
 */
export function dirFromAngles(frontalDeg, anteriorDeg = 0) {
  // Convert the clinical hexaxial angle to a Frank X/Y direction such that the projections on
  // lead I and aVF (Dower rows) are proportional to cos/sin of the angle. Without this, the
  // Dower lead I's Y term (-0.235) would make every axis look ~15° more vertical than requested.
  const f = frontalDeg * DEG;
  const cs = Math.cos(f), sn = Math.sin(f);
  // [I; aVF] rows (X,Y): I = [0.632, -0.235], aVF = II - I/2 = [-0.081, 1.1835]
  const det = 0.632 * 1.1835 - 0.235 * 0.081;
  let x = (1.1835 * cs + 0.235 * sn) / det;
  let y = (0.081 * cs + 0.632 * sn) / det;
  const n = Math.hypot(x, y);
  x /= n; y /= n;
  const e = anteriorDeg * DEG;
  const c = Math.cos(e);
  return [x * c, y * c, -Math.sin(e)];
}

// Frontal-plane lead rows of the Dower transform (I and aVF = II - I/2), shared by dirFromAngles and
// frontalAngle so "the axis that was asked for" and "the axis the tracing shows" use one definition.
const ROW_I = [0.632, -0.235, 0.059];
const ROW_AVF = [-0.081, 1.1835, -0.1615];

/** Hexaxial angle (degrees, -180..180) that a vector shows in the limb leads; null for a null vector. */
export function frontalAngle(v) {
  const a = ROW_I[0] * v[0] + ROW_I[1] * v[1] + ROW_I[2] * v[2];
  const b = ROW_AVF[0] * v[0] + ROW_AVF[1] * v[1] + ROW_AVF[2] * v[2];
  if (Math.hypot(a, b) < 1e-9) return null;
  return Math.atan2(b, a) / DEG;
}

/** Smallest signed difference a - b between two angles in degrees (-180..180). */
export function angleDiff(a, b) {
  let d = (a - b) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

/** Rotate a vector about the Z axis (frontal-plane rotation, + = clockwise on hexaxial = toward aVF). */
export function rotFrontal(v, deg) {
  const a = deg * DEG, c = Math.cos(a), s = Math.sin(a);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
}

/** Rotate about the Y axis (horizontal plane). + = counter-clockwise viewed from below = moves vector anteriorly-left→ … */
export function rotHorizontal(v, deg) {
  // positive deg rotates X toward -Z (anterior): "counter-clockwise rotation" (early transition)
  const a = deg * DEG, c = Math.cos(a), s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

/** Seeded PRNG (mulberry32) so every ECG can be reproduced from its seed. */
export function makeRng(seed = 1) {
  let a = (typeof seed === 'string' ? hashString(seed) : seed >>> 0) || 1;
  const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.normal = () => {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  rng.range = (lo, hi) => lo + (hi - lo) * rng();
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  return rng;
}

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Asymmetric Gaussian: width sl before the peak, sr after. */
export function agauss(t, mu, sl, sr) {
  const d = t - mu;
  const s = d < 0 ? sl : sr;
  return Math.exp(-0.5 * (d * d) / (s * s));
}

/** Smooth plateau: ~1 between t0 and t1, with logistic edges of width e0 / e1. */
export function plateau(t, t0, t1, e0, e1) {
  return 1 / (1 + Math.exp(-(t - t0) / e0)) * (1 / (1 + Math.exp((t - t1) / e1)));
}

export function deepMerge(base, over) {
  if (over === undefined) return structuredCloneSafe(base);
  if (Array.isArray(over) || typeof over !== 'object' || over === null) return over;
  const out = { ...(base && typeof base === 'object' && !Array.isArray(base) ? base : {}) };
  for (const k of Object.keys(over)) {
    out[k] = deepMerge(out[k], over[k]);
  }
  return out;
}

function structuredCloneSafe(x) {
  return x === undefined ? undefined : JSON.parse(JSON.stringify(x));
}

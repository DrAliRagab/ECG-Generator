// Projection of the 3-D cardiac dipole (Frank X, Y, Z) onto the 12 standard leads.
//
// Dower transform (Dower 1980/1988). Rows: I, II, V1..V6; columns: X, Y, Z.
// Frank axes: +X = patient's left, +Y = inferior, +Z = posterior.
// Verified: pinv(DOWER) reproduces the published inverse-Dower matrix
// (Edenbrandt & Pahlm; Table 2 in Vondrak & Penhakert, IEEE JTEHM 2022, PMC9106114).

export const DOWER = {
  I:  [0.632, -0.235, 0.059],
  II: [0.235, 1.066, -0.132],
  V1: [-0.515, 0.157, -0.917],
  V2: [0.044, 0.164, -1.387],
  V3: [0.882, 0.098, -1.277],
  V4: [1.213, 0.127, -0.601],
  V5: [1.125, 0.127, -0.086],
  V6: [0.831, 0.076, 0.230],
};

export const INVERSE_DOWER_PUBLISHED = [
  [0.156, -0.010, -0.172, -0.074, 0.122, 0.231, 0.239, 0.194],
  [-0.227, 0.887, 0.057, -0.019, -0.106, -0.022, 0.041, 0.048],
  [0.022, 0.102, -0.229, -0.310, -0.246, -0.063, 0.055, 0.108],
];

export const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

// Full 12x3 projection matrix including the derived limb leads.
const I = DOWER.I, II = DOWER.II;
const III = [II[0] - I[0], II[1] - I[1], II[2] - I[2]];
export const PROJ = {
  I,
  II,
  III,
  aVR: I.map((v, k) => -(I[k] + II[k]) / 2),
  aVL: I.map((v, k) => I[k] - II[k] / 2),
  aVF: I.map((v, k) => II[k] - I[k] / 2),
  V1: DOWER.V1, V2: DOWER.V2, V3: DOWER.V3, V4: DOWER.V4, V5: DOWER.V5, V6: DOWER.V6,
};

/** Optionally modify the projection for anatomy / recording errors. */
export function buildProjection(opts = {}) {
  let P = {};
  for (const L of LEADS) P[L] = PROJ[L].slice();

  // V1/V2 placed too high (2nd/3rd intercostal space): they "look down" like aVR —
  // inverted P, rSr', T inversion.
  if (opts.highV1V2) {
    const avr = P.aVR;
    P.V1 = P.V1.map((v, k) => 0.7 * v + 0.75 * avr[k]);
    P.V2 = P.V2.map((v, k) => 0.75 * v + 0.6 * avr[k]);
  }
  // Dextrocardia: heart mirrored left↔right (X → -X) for every lead.
  if (opts.dextrocardia) {
    for (const L of LEADS) P[L] = [-P[L][0], P[L][1], P[L][2]];
    // The heart lies in the right chest, so the left-sided chest electrodes are progressively farther
    // from it: voltage falls from V1 to V6 (a dipole projection alone cannot show this distance effect).
    const far = { V2: 0.85, V3: 0.6, V4: 0.42, V5: 0.34, V6: 0.3 };
    for (const L in far) P[L] = P[L].map((v) => v * far[L]);
  }
  return P;
}

/**
 * Apply electrode misplacement to already-computed lead signals.
 * signals: { lead: Float32Array }
 */
export function applyLeadReversal(signals, kind) {
  if (!kind || kind === 'none') return signals;
  const s = { ...signals };
  const neg = (a) => a.map((v) => -v);
  switch (kind) {
    case 'LA-RA': // classic: I inverted, II<->III, aVR<->aVL, aVF unchanged
      s.I = neg(signals.I);
      s.II = signals.III;
      s.III = signals.II;
      s.aVR = signals.aVL;
      s.aVL = signals.aVR;
      break;
    case 'LA-LL':
      s.I = signals.II;
      s.II = signals.I;
      s.III = neg(signals.III);
      s.aVL = signals.aVF;
      s.aVF = signals.aVL;
      break;
    case 'RA-LL':
      s.I = neg(signals.III);
      s.II = neg(signals.II);
      s.III = neg(signals.I);
      s.aVR = signals.aVF;
      s.aVF = signals.aVR;
      break;
    case 'V1-V2':
      s.V1 = signals.V2;
      s.V2 = signals.V1;
      break;
    case 'precordial-reversed':
      for (let i = 1; i <= 6; i++) s['V' + i] = signals['V' + (7 - i)];
      break;
    default:
      break;
  }
  return s;
}

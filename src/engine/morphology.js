// Beat morphology: turns a "heart" description into 3-D vector components.
//
// A component is one of
//   { type: 'g', t, sl, sr, v:[x,y,z] }         asymmetric Gaussian (ms, ms, ms, mV)
//   { type: 'p', t0, t1, e0, e1, v:[x,y,z] }    smooth plateau (ST segment, PR segment)
//   { ...same, leads: { V1: 0.3, ... } }        lead-local (non-dipole) term, in mV per lead
// Times are in ms relative to the beat origin: QRS onset for ventricular beats, P onset for atrial.

import {
  DEG, add, sub, scale, dot, norm, unit, dirFromAngles, rotFrontal, rotHorizontal, clamp, deepMerge,
  frontalAngle, angleDiff, agauss,
} from './math.js';
import { PROJ } from './leads.js';

export const DEFAULT_HEART = {
  p: { axis: 60, amplitude: 1, duration: 100, morphology: 'normal' },
  qrs: { axis: 60, rotation: 0, amplitude: 1, duration: 90 },
  t: { amplitude: 1, axisShift: 0, anteriorShift: 0, width: 1, inverted: false },
  st: { vector: null },
  qt: { qtc: 410, formula: 'bazett' },
  u: { amplitude: 1 },
  conduction: { rbbb: false, lbbb: false, lafb: false, lpfb: false, wpw: false, ivcd: false },
  hypertrophy: { lvh: 0, lvhStrain: false, rvh: 0, rvhStrain: false, lae: false, rae: false },
  infarcts: [],
  conditions: {},
  extraComponents: [],
};

export function resolveHeart(h) {
  const out = deepMerge(DEFAULT_HEART, h || {});
  // Values the spec set itself, rather than inherited defaults. A condition (bundle branch block, raised
  // ICP, …) supplies its typical QRS width or QTc only where the spec left it open; a value the spec
  // gives is the one the tracing shows.
  out.explicit = { qrsDuration: h?.qrs?.duration != null, qtc: h?.qt?.qtc != null };
  return out;
}

// ---------------------------------------------------------------------------------------------
// Infarct territories: unit vectors pointing from the heart's centre toward the territory.
export const TERRITORIES = {
  septal: [-0.35, 0.05, -0.9],
  anteroseptal: [-0.1, -0.1, -1],
  // The anterior wall lies above the inferior wall, so anterior injury currents point slightly superiorly:
  // ST elevation in the chest leads comes with reciprocal ST depression in III and aVF, not elevation.
  anterior: [0.3, -0.3, -1],
  anterolateral: [0.9, -0.15, -0.4],
  'extensive-anterior': [0.5, -0.35, -0.9],
  // The lateral wall is leftward and somewhat posterior: I, aVL, V5-V6 rise, III and V1-V2 fall.
  lateral: [1, -0.3, 0.5],
  'high-lateral': [0.45, -0.7, -0.3],
  inferior: [-0.15, 1, 0.1],
  inferolateral: [0.55, 0.8, 0.1],
  inferoposterior: [-0.05, 0.8, 0.6],
  posterior: [0.1, 0.1, 1],
  'right-ventricular': [-0.75, 0.55, -0.35],
};

// Chest electrodes mostly see the wall directly beneath them, which a single dipole cannot express: an
// injury current of the (high) lateral wall hardly reaches V3-V4. Fraction of the dipole's ST-T change
// that is removed again in those leads for an acute infarct of the territory.
const TERRITORY_LOCAL = {
  lateral: { V3: 0.6, V4: 0.45 },
  'high-lateral': { V3: 0.75, V4: 0.8, V5: 0.6, V6: 0.4 },
};

// Ventricular ectopic / paced foci: direction the activation front travels (mean QRS vector).
export const FOCI = {
  'RVOT': { axis: 85, anterior: -25, width: 145 },          // LBBB-like, inferior axis
  'RV-apex': { axis: -65, anterior: -40, width: 155 },       // LBBB-like, superior axis (RV pacing)
  'RV-free-wall': { axis: 20, anterior: -50, width: 150 },   // LBBB-like, normal axis
  'LVOT': { axis: 95, anterior: 30, width: 140 },            // RBBB-like (tall R V1), inferior axis
  'LV-apex': { axis: -130, anterior: 35, width: 150 },       // RBBB-like, superior/right axis
  'LV-lateral': { axis: 150, anterior: 45, width: 150 },     // RBBB-like, negative in I
  // fascicular VT exits through the left fascicles, so the QRS is built like a conducted beat with
  // RBBB + the opposite hemiblock (posterior exit -> RBBB + LAFB pattern; anterior exit -> RBBB + LPFB)
  'LV-posterior-fascicle': { axis: -60, anterior: 40, width: 115, fascicular: 'lafb' }, // RBBB + LAD
  'LV-anterior-fascicle': { axis: 110, anterior: 40, width: 115, fascicular: 'lpfb' },  // RBBB + RAD
  'septal': { axis: 60, anterior: -10, width: 125 },
  'biventricular': { axis: -100, anterior: 10, width: 135 },
};

// ---------------------------------------------------------------------------------------------
// QT handling

export function qtFor(heart, rrSec, extra = 0) {
  const rr = clamp(rrSec || 1, 0.25, 2.5);
  const qtc = heart.qt.qtc;
  let qt;
  switch (heart.qt.formula) {
    case 'fridericia': qt = qtc * Math.cbrt(rr); break;
    case 'framingham': qt = qtc - 154 * (1 - rr); break;
    case 'hodges': qt = qtc - 1.75 * (60 / rr - 60); break;
    default: qt = qtc * Math.sqrt(rr);
  }
  return clamp(qt + extra, 200, 700);
}

/** Rate-correct a measured QT (ms) with the given formula; inverse of qtFor. */
export function correctQT(qt, rrSec, formula = 'bazett') {
  const rr = clamp(rrSec || 1, 0.25, 2.5);
  switch (formula) {
    case 'fridericia': return qt / Math.cbrt(rr);
    case 'framingham': return qt + 154 * (1 - rr);
    case 'hodges': return qt + 1.75 * (60 / rr - 60);
    default: return qt / Math.sqrt(rr);
  }
}

function effectiveQtc(heart) {
  const c = heart.conditions || {};
  let qtc = heart.qt.qtc;
  if (heart.explicit && heart.explicit.qtc) return qtc; // the spec's own QTc is the one measured
  if (c.hypercalcemia) qtc -= 60 * level(c.hypercalcemia, 2);
  if (c.hypocalcemia) qtc += 70 * level(c.hypocalcemia, 2);
  if (c.digoxin) qtc -= 40;
  if (c.hypothermia) qtc += 80;
  if (c.raisedICP) qtc += 150 * level(c.raisedICP, 1.5);
  if (c.hypothyroid) qtc += 35;
  return qtc;
}

// Severity of a condition: true = 1; numbers are clamped to the range the models were calibrated for.
const level = (x, max = 4) => clamp(x === true ? 1 : Number(x) || 0, 0, max);

// Low-voltage factor: a fraction below 1 is used as given; `true` (or 1 and above, "on") means 0.4.
const lowVoltageFactor = (x) => (!x ? 1 : typeof x === 'number' && x < 1 ? clamp(x, 0.15, 1) : 0.4);

const LIMB_ROWS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'].map((l) => PROJ[l]);
const CHEST_ROWS = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((l) => PROJ[l]);

/**
 * Physiological ceiling on QRS voltage. Settings multiply (amplitude x hypertrophy x rotation x axis),
 * and a product of individually reasonable values can ask for 7-8 mV complexes that no heart produces.
 * Complexes up to 4 mV in the chest leads / 2.4 mV in the limb leads are untouched; beyond that the
 * whole QRS is compressed smoothly toward ~5.2 mV / ~3.1 mV, keeping its shape and axis.
 */
function limitVoltage(comps, t0, t1) {
  let chest = 0, limb = 0;
  const hi = CHEST_ROWS.map(() => 0), lo = CHEST_ROWS.map(() => 0);
  for (let t = t0; t <= t1; t += 2) {
    let x = 0, y = 0, z = 0;
    for (const c of comps) {
      if (c.leads || c.type !== 'g') continue;
      const w = agauss(t, c.t, c.sl, c.sr);
      x += c.v[0] * w; y += c.v[1] * w; z += c.v[2] * w;
    }
    CHEST_ROWS.forEach((r, i) => {
      const u = r[0] * x + r[1] * y + r[2] * z;
      chest = Math.max(chest, Math.abs(u));
      hi[i] = Math.max(hi[i], u); lo[i] = Math.min(lo[i], u);
    });
    for (const r of LIMB_ROWS) limb = Math.max(limb, Math.abs(r[0] * x + r[1] * y + r[2] * z));
  }
  const soft = (p, knee, room) => (p <= knee ? p : knee + room * Math.tanh((p - knee) / room));
  const swing = Math.max(...hi.map((h, i) => h - lo[i])); // largest R + S in one chest lead
  const k = Math.min(chest > 0 ? soft(chest, 4.0, 1.2) / chest : 1, limb > 0 ? soft(limb, 2.4, 0.7) / limb : 1,
    swing > 0 ? soft(swing, 5.0, 1.5) / swing : 1);
  if (k < 0.999) for (const c of comps) if (!c.leads && c.type === 'g') c.v = scale(c.v, k);
  return k;
}

// ---------------------------------------------------------------------------------------------
// P wave

export function buildP(heart, opts = {}) {
  const c = heart.conditions || {};
  const kind = opts.kind || 'sinus';
  let Pd = heart.p.duration;
  let amp = heart.p.amplitude * 1.3; // calibrated against real tracings: P ≈ 0.12-0.15 mV in II
  let axis = opts.axis ?? heart.p.axis;
  let raAmp = 0.10, laAmp = 0.09, laT = 0.62, raT = 0.36, raW = 0.17, laW = 0.17;
  const morph = heart.p.morphology;

  // P pulmonale (LITFL): peaked P > 2.5 mm in II, the RA force larger, earlier and narrower.
  if (heart.hypertrophy.rae || morph === 'pulmonale') { raAmp *= 2.4; raW = 0.13; axis = Math.max(axis, 75); }
  // P mitrale (LITFL): broad (>120 ms) bifid P in II, peaks >40 ms apart; deep terminal negativity in V1.
  if (heart.hypertrophy.lae || morph === 'mitrale') { Pd = Math.max(Pd, 130); laAmp *= 2.5; laT = 0.74; raT = 0.27; raW = 0.12; laW = 0.13; }

  // Retrograde P (LITFL): inverted in II, III, aVF and upright in aVR; as large as a sinus P, narrow.
  if (kind === 'retrograde') { axis = opts.axis ?? -85; Pd = 75; amp *= 1.45; }
  if (kind === 'paced') { Pd = Math.max(Pd, 120); }
  if (kind === 'ectopic' && opts.pd) Pd = opts.pd;

  const hk = level(c.hyperkalemia);
  if (hk >= 3) amp *= 0; else if (hk >= 2) { amp *= 0.4; Pd *= 1.2; } else if (hk >= 1) amp *= 0.8;
  // P waves shrink less than the QRS when the voltage is low (the atria lie nearer the electrodes)
  if (c.lowVoltage) amp *= Math.max(0.6, Math.pow(lowVoltageFactor(c.lowVoltage), 0.25));
  const jitter = opts.variation?.amp ?? 1;
  amp *= jitter;

  const comps = [];
  if (amp > 0) {
    const ra = scale(dirFromAngles(axis + 15, 35), raAmp * amp);
    const la = scale(dirFromAngles(axis - 15, -45), laAmp * amp);
    comps.push({ type: 'g', t: raT * Pd, sl: raW * Pd, sr: raW * Pd, v: ra });
    comps.push({ type: 'g', t: laT * Pd, sl: laW * Pd, sr: laW * Pd, v: la });
    // Atrial repolarisation (Ta): small, broad, opposite polarity, mostly hidden in PR/QRS.
    const mean = add(ra, la);
    comps.push({ type: 'g', t: Pd + 60, sl: 60, sr: 80, v: scale(mean, -0.12) });
    // Atria activated from the AV junction: the wavefront runs up and forwards, so V1 records a small
    // positive wave (the pseudo-r' of AVNRT when it falls at the end of the QRS)
    if (kind === 'retrograde') comps.push({ type: 'g', t: 0.5 * Pd, sl: 0.2 * Pd, sr: 0.2 * Pd, leads: { V1: 0.065 * amp, V2: 0.03 * amp } });
  }
  // Pericarditis: PR-segment depression (atrial injury current), reciprocal in aVR.
  if (c.pericarditis) {
    comps.push({ type: 'p', t0: Pd * 0.8, t1: Pd + 70, e0: 10, e1: 10, v: scale(dirFromAngles(60, 10), -0.06) });
  }
  return { components: comps, duration: Pd };
}

// ---------------------------------------------------------------------------------------------
// Ventricular beats

/**
 * Build a QRS-ST-T(-U) complex.
 * opts.kind: 'conducted' | 'junctional' | 'aberrant' | 'ventricular' | 'paced' | 'fusion'
 * opts.rr: preceding RR (s) for QT adaptation.
 * opts.focus: key of FOCI or {axis, anterior, width}
 * opts.variation: { amp, frontal } small beat-to-beat changes
 * opts.torsadesPhase: for torsades beats (radians)
 */
export function buildQRST(heart, opts = {}) {
  const kind = opts.kind || 'conducted';
  if (kind === 'ventricular' || kind === 'paced') return buildVentricularOrigin(heart, opts);
  if (kind === 'fusion') {
    const f = opts.fusion ?? 0.5;
    const a = buildSupraventricular(heart, { ...opts, kind: 'conducted' });
    const b = buildVentricularOrigin(heart, { ...opts, kind: 'ventricular' });
    return {
      components: [
        ...a.components.map((c) => scaleComp(c, 1 - f)),
        ...b.components.map((c) => scaleComp(c, f)),
      ],
      qrsDuration: a.qrsDuration * (1 - f) + b.qrsDuration * f,
      qt: a.qt * (1 - f) + b.qt * f,
    };
  }
  return buildSupraventricular(heart, opts);
}

function scaleComp(c, k) {
  if (c.leads) {
    const leads = {};
    for (const L in c.leads) leads[L] = c.leads[L] * k;
    return { ...c, leads };
  }
  return { ...c, v: scale(c.v, k) };
}

// Peak of the main left-ventricular force (mV, Frank). Calibrated so a normal heart has SV1 ~1.8,
// RV5 ~1.4 mV (Sokolow-Lyon ~3.2 mV, below the 3.5 mV voltage criterion for LVH).
const MAIN_AMP = 1.76;

/**
 * Direction of the main LV force for a frontal axis. With a normal or leftward axis it points 38°
 * posteriorly. As the axis swings rightward or superiorly the force is no longer directed at the left
 * chest, and a real heart does not keep the same posterior force (that would add to the rightward one
 * in V3-V4 and give 3 mV S waves there): the posterior tilt is reduced with the loss of leftward
 * direction, and the amplitude tapers a little for a fully horizontal heart so plain left axis
 * deviation does not reach LVH voltage.
 */
function mainDirection(axisDeg) {
  const f = dirFromAngles(axisDeg, 0);
  const left = f[0];                                        // +1 = straight left, -1 = straight right
  const g = clamp(1 - 0.36 * (0.8 - left), 0.5, 1);         // posterior share: 1 at a normal axis
  const taper = 1 - 0.3 * Math.max(0, left - 0.5);
  const e = 38 * DEG;
  return scale([f[0] * Math.cos(e), f[1] * Math.cos(e), Math.sin(e) * g], taper);
}

function buildSupraventricular(heart, opts) {
  const c = heart.conditions || {};
  const cond = heart.conduction || {};
  const hyp = heart.hypertrophy || {};
  const var_ = opts.variation || {};
  const rr = opts.rr || 0.8;

  let D = heart.qrs.duration;
  let axis = heart.qrs.axis + (var_.frontal || 0);
  let rot = heart.qrs.rotation || 0;
  let ampScale = heart.qrs.amplitude * (var_.amp || 1);

  const aberrant = opts.kind === 'aberrant';
  const rbbb = cond.rbbb || aberrant ? (cond.rbbb === 'incomplete' ? 'incomplete' : 'complete') : false;
  const lbbb = !!cond.lbbb;
  const hk = level(c.hyperkalemia);

  if (cond.lafb) axis = typeof cond.lafb === 'number' ? cond.lafb : -60;
  if (cond.lpfb) axis = typeof cond.lpfb === 'number' ? cond.lpfb : 108;
  // Pure RVH swings the whole QRS rightward; with coexisting LVH (biventricular) the LV force keeps its axis.
  if (hyp.rvh && !hyp.lvh && !c.paediatric) { axis = Math.max(axis, 75 + 10 * hyp.rvh); rot -= 8 * hyp.rvh; }
  if (c.dextroAxis) axis = c.dextroAxis;

  // QRS widening. Without a width in the spec each block gets a typical one (LBBB 150, RBBB 135, IVCD
  // 125 ms). A width the spec gives is kept, raised if needed to the block's definition (AHA/ACCF/HRS
  // 2009: complete LBBB and RBBB >= 120 ms, non-specific IVCD > 110 ms): a block narrower than that is
  // not that block.
  const xD = !!(heart.explicit && heart.explicit.qrsDuration) && !aberrant;
  if (lbbb) D = xD ? Math.max(D, 120) : Math.max(D, 150);
  else if (rbbb === 'complete') D = xD ? Math.max(D, 120) : Math.max(D, 135);
  else if (rbbb === 'incomplete') D = Math.max(D, 105);
  if (cond.ivcd) D = xD ? Math.max(D, 111) : Math.max(D, 125);
  if (cond.lafb || cond.lpfb) D += 10;
  if (hyp.lvh) D += 10 * hyp.lvh;
  if (hk >= 4) D = Math.max(D * 2.2, 200);
  else if (hk >= 3) D = Math.max(D * 1.6, 160);
  else if (hk >= 2) D = Math.max(D * 1.25, 115);
  if (c.tca || c.sodiumChannel) D = Math.max(D, 120);
  // Fascicular VT uses the conduction system, so it is only modestly wide (about 120-140 ms)
  if (opts.fascicularVT) D = Math.min(D, 130);

  // Pre-excitation: the accessory pathway starts ventricular activation early (the delta wave), and
  // the normally conducted forces follow WPW_DELAY ms later. QRS onset (t = 0) is the delta onset, so
  // the reported PR and QRS duration (D + delay) are what the tracing actually shows.
  let preDelay = 0;
  // Degree of pre-excitation, 0-1. Left unset it is the fixed fusion of a manifest pathway in sinus rhythm
  // (0.5). In pre-excited AF the rhythm engine sets it per beat: near 1 for a beat carried entirely by the
  // pathway (widest QRS), lower for fusion with AV-nodal conduction, 0 for a purely AV-nodal (narrow) beat.
  const pex = cond.wpw ? clamp(opts.preexcitation ?? 0.5, 0, 1) : 0;
  if (pex > 0) preDelay = WPW_DELAY * (0.5 + pex);

  const comps = [];
  // MBBB: the left-sided activation is itself slow (diffuse LV conduction disease), so the LV forces
  // spread over most of the QRS instead of the normal narrow initial portion
  const Dn = cond.mbbb ? 0.9 * D : rbbb === 'complete' ? Math.min(heart.qrs.duration + (hyp.lvh ? 10 : 0), 100) : D;
  const S = (frac) => preDelay + frac * Dn;

  // --- Septal (initial) vector
  let septal = scale(unit([-0.45, 0.25, -0.85]), 0.22);
  if (cond.lafb) septal = scale(dirFromAngles(115, 25), 0.22);
  if (cond.lpfb) septal = scale(dirFromAngles(-50, 45), 0.26);

  // --- Early anterior/apical forces (R-wave progression in V2-V3)
  let early = scale(unit([0.62, 0.3, -0.55]), 0.62);

  // --- Terminal basal forces (posterior-superior)
  let terminal = scale(unit([-0.22, -0.12, 0.97]), 0.72 * (1 - 0.6 * Math.min(1, hyp.rvh || 0)));

  // --- Main LV free-wall vector
  // A hypertrophied RV cancels part of the LV force; much less so when the LV is hypertrophied too, or in
  // an infant (whose left-sided R waves are of normal size despite the RV dominance)
  let mainAmp = MAIN_AMP * (1 + 0.85 * (hyp.lvh || 0)) * (hyp.rvh ? 1 - (c.paediatric ? 0 : hyp.lvh ? RVL_BVH : RVL) * Math.min(1, hyp.rvh) : 1);
  const lafbTerm = cond.lafb ? scale(dirFromAngles(-80, -10), 0.35) : null;
  // LPFB: the late forces travel inferiorly and to the right. They carry the right axis, so the main LV
  // force stays directed at the left chest and V5-V6 keep a dominant R (deep S waves there mean RVH).
  const lpfbTerm = cond.lpfb ? scale(dirFromAngles(LPFB_TERM.axis, 0), LPFB_TERM.amp) : null;
  const mainFor = (ax) => {
    let d = rotHorizontal(mainDirection(ax), rot);
    if (hyp.lvh) d = rotHorizontal(d, -8 * hyp.lvh);
    return d;
  };
  // The requested axis is the axis the tracing shows for the ventricular activation itself (what a
  // reader measures in the limb leads), so the main force is steered until the area-weighted sum of
  // the septal, early, main and terminal forces has exactly that frontal angle. Bundle-branch block,
  // hypertrophy and infarction then shift it from there, as they do in a patient.
  const axisError = (a) => {
    const m = scale(mainFor(a), mainAmp);
    let net = add(add(scale(septal, 0.15), scale(early, 0.2)), scale(m, 0.22));
    if (rbbb !== 'complete') net = add(net, scale(terminal, 0.24));
    if (lafbTerm) net = add(net, scale(lafbTerm, 0.2));
    if (lpfbTerm) net = add(net, scale(lpfbTerm, 0.38));
    const shown = frontalAngle(net);
    return shown === null ? 0 : angleDiff(axis, shown);
  };
  let mainAxis = axis, err = axisError(mainAxis);
  let prevAxis = mainAxis, prevErr = err;
  for (let k = 0; k < 14 && Math.abs(err) > 0.2; k++) {
    // secant step once two points are known (the response is not 1:1 when the heart is rotated)
    const slope = k > 0 && Math.abs(mainAxis - prevAxis) > 1e-6 ? (err - prevErr) / (mainAxis - prevAxis) : -1;
    const step = clamp(slope < -0.05 ? -err / slope : err, -45, 45);
    prevAxis = mainAxis; prevErr = err;
    mainAxis += step;
    err = axisError(mainAxis);
  }
  let mainDir = mainFor(mainAxis);
  let main = scale(mainDir, mainAmp);

  // Rate dependent: none for now. Infarct modifications below.

  if (lbbb) {
    // Septum activated right→left: no septal q in I/V6, QS or rS in V1; broad notched R laterally.
    const ax = cond.lafb ? -45 : clamp(axis, -30, 60) - 20;
    // Calibrated to real LBBB tracings: deep QS V1-V3 (-2 to -3 mV), broad notched R in I/aVL/V5-V6.
    // Two leftward humps give the notched ("M") R in I/aVL/V5-V6; the posterior force is one broad
    // component so the QS in V1-V3 stays smooth (no W at its nadir).
    const d1 = rotHorizontal(dirFromAngles(ax + 10, -20), rot);
    const d2 = rotHorizontal(dirFromAngles(ax - 5, -25), rot);
    // slight inferior tilt: cancels lead II's small anterior-posterior sensitivity, so the big posterior
    // force does not flatten the inferior leads
    const post = rotHorizontal(unit([0.15, 0.2, 1]), rot);
    comps.push({ type: 'g', t: preDelay + 0.14 * D, sl: 0.058 * D, sr: 0.1 * D, v: scale(unit([0.5, 0.1, 0.55]), 0.45) });
    comps.push({ type: 'g', t: preDelay + 0.4 * D, sl: 0.14 * D, sr: 0.12 * D, v: scale(d1, LB.a1 * ampScale) });
    comps.push({ type: 'g', t: preDelay + 0.68 * D, sl: 0.12 * D, sr: 0.12 * D, v: scale(d2, LB.a2 * ampScale) });
    comps.push({ type: 'g', t: preDelay + 0.54 * D, sl: 0.21 * D, sr: 0.17 * D, v: scale(post, LB.p * ampScale) });
  } else {
    comps.push({ type: 'g', t: S(0.16), sl: 0.07 * Dn, sr: 0.08 * Dn, v: scale(septal, ampScale) });
    comps.push({ type: 'g', t: S(0.33), sl: 0.1 * Dn, sr: 0.1 * Dn, v: scale(early, ampScale) });
    comps.push({ type: 'g', t: S(0.5), sl: 0.12 * Dn, sr: 0.1 * Dn, v: scale(main, ampScale), tag: 'main' });
    if (rbbb !== 'complete') {
      comps.push({ type: 'g', t: S(0.66), sl: 0.12 * Dn, sr: 0.12 * Dn, v: scale(terminal, ampScale) });
    }
    if (cond.lafb) {
      // terminal superior-leftward forces give the qR in aVL
      comps.push({ type: 'g', t: S(0.72), sl: 0.1 * Dn, sr: 0.1 * Dn, v: scale(lafbTerm, ampScale) });
    }
    if (cond.lpfb) comps.push({ type: 'g', t: S(0.7), sl: 0.15 * Dn, sr: 0.15 * Dn, v: scale(lpfbTerm, ampScale) });
    if (c.peS1Q3T3) {
      // Q3: the first forces point up and to the left (a small q in III, r in I)
      comps.push({ type: 'g', t: S(0.13), sl: 0.06 * Dn, sr: 0.08 * Dn, v: scale(dirFromAngles(-40, 0), PE.q * ampScale), tag: 'q3' });
    }
    if (hyp.rvh) {
      // Synchronous with the main LV force (one dominant R in V1, not a separate late hump)
      // With LVH (biventricular) the RV force leads the LV force: large anterior R then deep
      // posterior S, giving the tall biphasic RS complexes of V2-V4 (Katz-Wachtel).
      const bvh = !!hyp.lvh || !!c.paediatric; // infants: physiological RV force, mainly anterior, leading the LV
      comps.push({ type: 'g', t: S(bvh ? 0.36 : 0.54), sl: (bvh ? 0.11 : 0.13) * Dn, sr: (bvh ? 0.1 : 0.12) * Dn,
        v: scale(c.paediatric ? dirFromAngles(95, 65) : bvh ? dirFromAngles(132, 70) : dirFromAngles(140, 52), (0.9 + 0.5 * hyp.rvh) * (c.paediatric ? 1.3 : bvh ? RVK_BVH : RVK) * ampScale), tag: 'rvh' });
      // Biventricular hypertrophy: the hypertrophied RV base is activated last, giving the S waves of
      // I and V5-V6 and the rightward axis beside the large LV voltages
      if (hyp.lvh && !c.paediatric) comps.push({ type: 'g', t: S(0.74), sl: 0.1 * Dn, sr: 0.11 * Dn, v: scale(dirFromAngles(170, 15), BVH_TERM * Math.min(1.2, hyp.rvh) * ampScale), tag: 'rvh' });
    }
  }

  if (rbbb) {
    // Late, slow, rightward-anterior RV activation: rsR' in V1, wide S in I, aVL, V5, V6.
    const full = rbbb === 'complete';
    // Slow cell-to-cell RV conduction: the terminal force is broad, so the lateral S is wide and slurred
    // rather than deep and sharp.
    const tR = preDelay + (full ? D - 38 : D - 22);
    // The force is rightward and anterior. Its small superior tilt cancels the inferior leads' sensitivity
    // to anterior forces, so RBBB adds a wide S to I/aVL/V5-V6 without swinging the frontal axis: isolated
    // RBBB keeps a normal axis (a marked axis shift means an added fascicular block).
    const rDir = cond.mbbb ? unit([-0.3, -0.55, -0.78]) : unit([-0.3, -0.135, -0.84]);
    comps.push({ type: 'g', t: tR, sl: full ? 20 : 11, sr: full ? 22 : 11, v: scale(rDir, (full ? 1.1 : 0.85) * ampScale), tag: 'rbbb' });
    // RV free-wall forces arrive late, so less of the LV posterior force goes unopposed in V1
    for (const cpt of comps) if (cpt.tag === 'main') cpt.v = add(cpt.v, scale(unit([0.1, -0.13, -1]), (full ? 0.95 : 0.5) * ampScale));
  }

  if (pex > 0) {
    const pw = cond.wpw === true ? 'left-lateral' : cond.wpw;
    const dirs = {
      'left-lateral': dirFromAngles(105, 50),
      'posteroseptal': dirFromAngles(-60, 45),
      'right-free-wall': dirFromAngles(10, -45),
      'anteroseptal': dirFromAngles(70, -20),
    };
    const d = dirs[pw] || dirs['left-lateral'];
    // Fusion: part of the ventricle is pre-excited, so the normally-conducted forces shrink.
    // The AV-node wavefront arrives ~30 ms after the pathway one, so the normal forces are also delayed;
    // the delta wave itself is a slow ramp (long upslope) that the faster normal QRS then rides on.
    for (const cpt of comps) if (!cpt.leads) cpt.v = scale(cpt.v, 1 - 0.7 * pex);
    // A left free-wall pathway pre-excites the very LV region whose late posterior force makes the V1 S wave,
    // so V1 becomes R-dominant ("type A" WPW).
    if (pw === 'left-lateral') for (const cpt of comps) if (cpt.tag === 'main') cpt.v = add(cpt.v, scale(unit([0, 0, -1]), Math.max(0, cpt.v[2]) * 1.5 * pex));
    // slow ramp that starts at QRS onset (t - 2.3*sl ≈ 0) and is overtaken by the normal forces
    const dw = 0.5 + pex;
    comps.push({ type: 'g', t: 58 * dw, sl: 25 * dw, sr: 42 * dw, v: scale(d, 0.8 * (0.6 + 0.8 * pex) * ampScale), tag: 'delta' });
  }

  // --- Infarcts (Q waves / loss of forces); ST & T handled later
  const infarcts = heart.infarcts || [];
  for (const mi of infarcts) {
    const dir = unit(TERRITORIES[mi.territory] || TERRITORIES.anterior);
    const size = clamp(mi.size ?? 1, 0, 2);
    const stage = mi.stage || 'acute';
    // Right-ventricular forces (the late R' of RBBB, the RVH force) do not come from an infarcted
    // left-ventricular wall, so LV infarcts leave them alone (RBBB + anteroseptal MI keeps its R': qR in V1).
    const spared = (cpt) => cpt.leads || (mi.territory !== 'right-ventricular' && (cpt.tag === 'rbbb' || cpt.tag === 'rvh'));
    if (stage === 'acute' && !mi.qWaves) {
      for (const cpt of comps) {
        if (spared(cpt)) continue;
        const p = dot(cpt.v, dir);
        if (p > 0) cpt.v = sub(cpt.v, scale(dir, p * 0.35 * size));
      }
    }
    if (stage === 'evolving' || stage === 'old' || stage === 'subacute' || stage === 'aneurysm' || mi.qWaves) {
      // Remove forces facing the territory and add an initial vector pointing away from it.
      for (const cpt of comps) {
        if (spared(cpt)) continue;
        const p = dot(cpt.v, dir);
        if (p > 0) cpt.v = sub(cpt.v, scale(dir, p * Math.min(0.9, 0.75 * size)));
      }
      // Broad enough to merge with the later S into one QS (no residual mid-QRS r -> "W").
      const qT = preDelay + 0.3 * Dn;
      comps.push({ type: 'g', t: qT, sl: 0.15 * Dn, sr: 0.15 * Dn, v: scale(dir, -0.75 * size * ampScale), tag: 'q' });
    }
  }

  // --- Septal hypertrophy (HCM): deep, narrow "dagger" Q waves in lateral and inferior leads
  if (hyp.septal) {
    comps.push({ type: 'g', t: S(0.13), sl: 0.06 * Dn, sr: 0.07 * Dn, v: scale(dirFromAngles(-135, 35), 0.55 * hyp.septal * ampScale), tag: 'septalQ' });
  }
  // --- Crochetage: notch near the apex of the R wave in the inferior leads (secundum ASD)
  if (c.crochetage) {
    // placed on the apex of the inferior R wave itself (found from the forces built so far), and deep
    // enough against the curvature of that R wave to split its summit into a visible notch
    let apex = S(0.5), peak = 0;
    for (let t = 0; t <= D + preDelay; t += 1) {
      let y = 0;
      for (const cpt of comps) if (!cpt.leads && cpt.type === 'g') y += cpt.v[1] * agauss(t, cpt.t, cpt.sl, cpt.sr);
      if (y > peak) { peak = y; apex = t; }
    }
    comps.push({ type: 'g', t: apex, sl: 3.6, sr: 3.6, v: scale(dirFromAngles(90, 0), -0.42 * peak), tag: 'notch', fine: true });
  }
  // --- Sodium-channel blockade: terminal rightward forces (R' in aVR, S in I/aVL)
  const na = level(c.sodiumChannel || c.tca, 2);
  if (na) {
    comps.push({ type: 'g', t: preDelay + D - 22, sl: 14, sr: 16, v: scale(dirFromAngles(-150, 5), 0.38 * na * ampScale), tag: 'na' });
  }
  // --- Patient-specific micro-notching / slurring (seeded): makes QRS look recorded, not drawn
  for (const m of opts.micro || []) {
    comps.push({ type: 'g', t: preDelay + m.frac * D, sl: m.s, sr: m.s, v: scale(m.v, ampScale), tag: 'micro', fine: true });
  }

  // NOTE: QRS components stay smooth Gaussians. A per-component cusp (pointed apex) was tried
  // and removed: overlapping pointed components sum to spurious W-shaped S waves and
  // double-peaked R waves (each component keeps its own apex), which real QRS complexes lack.

  // --- Electrolytes / global amplitude modifiers
  let vScale = 1;
  vScale *= lowVoltageFactor(c.lowVoltage);
  if (opts.alternans) vScale *= 0.72;
  if (vScale !== 1) for (const cpt of comps) if (!cpt.leads) cpt.v = scale(cpt.v, vScale);
  if (opts.alternans) for (const cpt of comps) if (!cpt.leads) cpt.v = rotFrontal(cpt.v, 12);

  const qrsDuration = D + preDelay;
  const J = qrsDuration;
  // Sine-wave hyperkalaemia: conduction is so slow that the QRS has no sharp deflection left; each lead
  // shows one broad rounded wave
  if (hk >= 4) for (const k of comps) if (k.t <= D + 10) { k.sl = Math.max(k.sl, 0.23 * D); k.sr = Math.max(k.sr, 0.26 * D); }
  limitVoltage(comps, -10, qrsDuration + 20);

  // ---------------- Repolarisation ----------------
  const qtc = effectiveQtc(heart);
  let qt = qtFor({ ...heart, qt: { ...heart.qt, qtc } }, rr, lbbb ? 40 : rbbb === 'complete' ? 20 : 0);
  if (hk >= 3) qt = Math.max(qt, J + 140);

  // Base T vector: near QRS axis, more anterior.
  // The normal T axis stays in the left-inferior quadrant (about +15..+80) and follows the QRS axis only
  // partially: with left or right axis deviation the T does not swing round with the QRS (which would
  // invert it in II/III/aVF or in I/aVL and mimic ischaemia). axisShift moves it explicitly.
  let tAxis = clamp(45 + 0.35 * angleDiff(heart.qrs.axis, 45), 15, 80) + (heart.t.axisShift || 0);
  if (cond.lafb || cond.lpfb) tAxis = 50 + (heart.t.axisShift || 0);
  let tDir = rotHorizontal(dirFromAngles(tAxis, 22 + (heart.t.anteriorShift || 0)), heart.qrs.rotation || 0);
  let tAmp = 0.42 * heart.t.amplitude * (c.lowVoltage ? 0.5 : 1);
  if (heart.t.inverted) tDir = scale(tDir, -1);

  let tVec = scale(tDir, tAmp);
  let stVec = [0, 0, 0];

  // Secondary repolarisation changes (discordant to the abnormal depolarisation)
  if (lbbb) {
    const qrsMean = unit(rotHorizontal(dirFromAngles(clamp(axis, -30, 60) - 20, -62), rot));
    tVec = scale(qrsMean, -0.55);
    stVec = add(stVec, scale(qrsMean, -0.2));
  } else if (rbbb === 'complete') {
    tVec = add(scale(tVec, 0.6), scale(unit([0.5, 0.1, 0.85]), 0.36));
    // MBBB: T discordant to the broad superior QS of the inferior leads (upright T in II, III, aVF)
    if (cond.mbbb) tVec = add(tVec, scale(dirFromAngles(95, 10), 0.28));
  }
  if (pex > 0) tVec = add(tVec, scale(dirFromAngles(105, 50), -0.24 * pex));
  if (hyp.lvh && (hyp.lvhStrain || hyp.lvh >= 1.2)) {
    tVec = add(scale(tVec, 0.15), scale(mainDir, -0.6));
    stVec = add(stVec, scale(mainDir, -0.15));
  }
  // RV strain (right precordial and inferior T inversion) is a repolarisation change of a pressure-loaded
  // RV: it comes with chronic RVH, but also on its own in acute RV dilatation (massive PE), without RVH.
  if (hyp.rvhStrain) {
    // RV strain: repolarisation discordant to the dominant RV (rightward-anterior-inferior) force, so T
    // inverts in V1-V3 and the inferior leads (II, III, aVF), with slight ST depression there
    const rvs = unit([0.4, -0.5, 0.75]);
    tVec = add(scale(tVec, 0.5), scale(rvs, 0.5));
    stVec = add(stVec, scale(rvs, 0.06));
  }

  // T timing (ms from QRS onset)
  let tSr = 0.11 * qt * (heart.t.width || 1);
  let tSl = 0.2 * qt * (heart.t.width || 1);
  let tPeak = qt - 2.3 * tSr;

  // Electrolytes
  if (hk >= 1) {
    const k = [1, 2.3, 2.6, 2.4, 2.0][Math.min(Math.floor(hk), 4)];
    tVec = scale(tVec, k);
    tSl *= hk >= 3 ? 0.9 : 0.55;
    tSr *= hk >= 3 ? 1.2 : 0.65;
    tPeak = qt - 2.3 * tSr;
    // stage 4: the T wave is an equally broad wave opposite to the QRS and continuous with it, so the
    // two form one sine-like undulation with no ST segment and no flat interval
    if (hk >= 4) { tVec = scale(mainDir, -0.62); tSl = 85; tSr = 105; tPeak = J + 105; qt = tPeak + 190; }
  }
  const hypoK = level(c.hypokalemia, 3);
  let uAmp = 0.035 * (heart.u.amplitude ?? 1);
  if (hypoK) {
    tVec = scale(tVec, Math.max(0.15, 1 - 0.45 * hypoK));
    stVec = add(stVec, scale(unit(tDir), -0.05 * hypoK));
    uAmp = 0.1 + 0.06 * hypoK;
  }
  if (c.digoxin) {
    tVec = scale(tVec, 0.35);
    // "reverse tick": sagging ST depression opposite the QRS (1-2 mm in the leads with tall R waves)
    comps.push({ type: 'g', t: J + 0.35 * (tPeak - J), sl: 55, sr: 45, v: scale(mainDir, -0.28), tag: 'dig' });
  }
  if (c.hypothermia) {
    // Osborn (J) wave
    comps.push({ type: 'g', t: J + 10, sl: 14, sr: 26, v: scale(dirFromAngles(50, 15), 0.45 * level(c.hypothermia, 2.5)), tag: 'osborn' }); // dome-shaped, maximal V3-V5 (real tracings)
  }

  if (c.apicalHCM) {
    // Yamaguchi: giant, symmetrical T inversion over the apex (V2-V6, I, II, aVF)
    tVec = scale(dirFromAngles(50, 40), -0.95 * level(c.apicalHCM, 1.5));
    stVec = add(stVec, scale(dirFromAngles(50, 40), -0.08));
    tSr = tSl * 0.85;
  }
  if (c.raisedICP) {
    // "cerebral" T waves: widespread, deep, broad inversion; prominent U waves
    tVec = scale(dirFromAngles(50, 12), -1.25 * level(c.raisedICP, 1.5)); // giant, deepest V3-V5 (real SAH tracings)
    tSl *= 1.15; tSr *= 1.25;
    // with a QTc set in the spec the broad T still ends at that QT instead of stretching past it
    if (heart.explicit && heart.explicit.qtc) tPeak = qt - 2.3 * tSr;
    uAmp = 0.12;
  }
  if (c.hypothyroid) tVec = scale(tVec, 0.35);
  if (c.bundgaard) {
    stVec = add(stVec, scale(unit([-0.8, -0.4, 0.45]), 0.28)); // ST depression in I, II, V3-V6; elevation in aVR
    comps.push({ type: 'g', t: J + 35, sl: 9, sr: 9, leads: { V3: 0.07, V4: 0.08, V5: 0.04 }, tag: 'bundgaard' });
  }

  // Global ST vector (e.g. left-main / diffuse subendocardial ischaemia, pericarditis)
  if (heart.st.vector) stVec = add(stVec, vecSpec(heart.st.vector));
  if (c.pericarditis) {
    stVec = add(stVec, scale(dirFromAngles(55, 20), 0.14));
    tVec = add(tVec, scale(dirFromAngles(55, 20), 0.08));
  }
  if (c.diffuseIschemia || c.leftMain) {
    // diffuse ST depression with ST elevation in aVR (and V1)
    // The vector points at aVR and hardly at V1 (ST elevation in aVR exceeds that in V1); the T wave is
    // blunted, so the depression stays horizontal instead of climbing straight into a tall T
    const lv = level(c.diffuseIschemia || c.leftMain, 2.5);
    stVec = add(stVec, scale(unit([-0.55, -0.55, 0.05]), 0.24 * lv));
    tVec = scale(tVec, 1 - 0.35 * Math.min(2, lv));
    tSl *= 1 - 0.1 * Math.min(2, lv);
  }
  if (c.peS1Q3T3) {
    tVec = add(tVec, scale(unit(PE.tDir), PE.t)); // T3: inverted T in III (and V1-V3)
    comps.push({ type: 'g', t: J - 18, sl: 12, sr: 12, v: scale(unit([-0.8, -0.1, -0.3]), 0.38), tag: 'pe-s' });
  }

  // Infarct ST / T changes
  const stLocal = {}, tLocal = {};
  let reperfusionShift = false;
  for (const mi of infarcts) {
    const dir = unit(TERRITORIES[mi.territory] || TERRITORIES.anterior);
    const size = clamp(mi.size ?? 1, 0, 2);
    const stage = mi.stage || 'acute';
    if (stage === 'hyperacute') {
      tVec = add(tVec, scale(dir, 0.55 * size));
      tSl *= 1.12;
      stVec = add(stVec, scale(dir, HYPERACUTE_ST * size));
    } else if (stage === 'acute') {
      // Calibrated to real acute STEMI: a raised, flat-to-convex ST plateau that merges into the T
      stVec = add(stVec, scale(dir, 0.42 * size));
      const loc = TERRITORY_LOCAL[mi.territory];
      for (const L in loc || {}) {
        const p = dot(PROJ[L], dir);
        stLocal[L] = (stLocal[L] || 0) - loc[L] * p * 0.42 * size;
        tLocal[L] = (tLocal[L] || 0) - loc[L] * p * 0.16 * size;
      }
      // Posterior MI is read from the anterior leads as a mirror image: horizontal ST depression
      // followed by an upright T in V1-V3 (LITFL), so its T points anteriorly.
      tVec = add(tVec, scale(dir, (mi.territory === 'posterior' ? -0.55 : 0.16) * size));
    } else if (stage === 'evolving' || stage === 'subacute') {
      stVec = add(stVec, scale(dir, 0.12 * size));
      tVec = add(scale(tVec, 0.6), scale(dir, -0.35 * size));
      tSl *= 0.85; tSr *= 1.15;
    } else if (stage === 'reperfused') {
      // Reperfusion T waves: after the culprit artery reopens the ST returns to near baseline, R waves are
      // preserved (no Q waves) and the T waves in the leads of that wall become biphasic with terminal
      // inversion, or deeply and symmetrically inverted. In the LAD territory (V2-V3) this is Wellens
      // syndrome (conditions.wellens); the same pattern follows reperfusion of the RCA or circumflex in
      // the inferior or lateral leads.
      stVec = add(stVec, scale(dir, 0.04 * size));
      if (mi.pattern === 'biphasic') {
        comps.push({ type: 'g', t: tPeak + 0.4 * tSr + 30, sl: 30, sr: 40, v: scale(dir, -0.45 * size), tag: 'reperfusionT' });
        tVec = add(tVec, scale(dir, 0.1 * size));
        if (!reperfusionShift) { tPeak -= 25; reperfusionShift = true; }
      } else {
        tVec = add(scale(tVec, 0.6), scale(dir, -0.6 * size));
        tSl *= 0.8; tSr *= 1.1;
      }
    } else if (stage === 'old') {
      tVec = add(scale(tVec, 0.8), scale(dir, -0.12 * size));
    } else if (stage === 'aneurysm') {
      // persistent ST elevation with deep Q waves; T small relative to the QRS
      // (T/QRS amplitude ratio below 0.36 in V1-V4 is what separates an aneurysm from an acute STEMI)
      stVec = add(stVec, scale(dir, ANEURYSM.st * size));
      tVec = add(scale(tVec, ANEURYSM.t), scale(dir, ANEURYSM.tDir * size));
    } else if (stage === 'nstemi' || stage === 'ischemia') {
      // Subendocardial ischaemia: horizontal ST depression in the leads facing the ischaemic wall (a blunted,
      // late T so the segment does not slope straight up into it). Unlike a transmural injury current it
      // has no mirror-image ST elevation in the opposite leads: ST depression does not localise, and the
      // only reciprocal elevation is in aVR. In the limb leads the ST vector of subendocardial ischaemia
      // points toward the ventricular cavity (aVR) whatever the wall, so I, II, aVL, aVF fall and aVR rises;
      // III is not raised (isolated aVL depression with III elevation is the mirror of an inferior STEMI).
      // The chest leads are depressed only where they face the territory (never raised, e.g. V1-V2 in
      // lateral ischaemia).
      const k = ISCH.st * size; // < 0
      const fr = [dir[0], dir[1], 0];
      const frN = norm(fr);
      const vf = frN > 1e-6 ? scale(dirFromAngles(-150, 0), -k * frN) : [0, 0, 0];
      stVec = add(stVec, vf);
      for (const L of ['V1', 'V2', 'V3', 'V4', 'V5', 'V6']) {
        const target = k * Math.max(0, dot(PROJ[L], dir));
        stLocal[L] = (stLocal[L] || 0) + target - dot(PROJ[L], vf);
      }
      // Fade T-wave changes with the dynamic ST ramp, including its clean endpoint.
      tVec = add(scale(tVec, mi.dynamic ? 1 + size * (ISCH.t - 1) : ISCH.t), scale(dir, ISCH.tDir * size));
      tSl *= mi.dynamic ? 1 - 0.2 * size : 0.8;
    }
  }

  if (c.wellens) {
    const ant = unit([0.15, 0.05, -1]);
    if (c.wellens === 'B' || c.wellens === true) {
      tVec = add(tVec, scale(ant, -0.75));
      tSl *= 0.75; tSr *= 1.1;
    } else {
      // Type A: biphasic (up then down) T in V2-V3
      comps.push({ type: 'g', t: tPeak + 0.4 * tSr + 30, sl: 30, sr: 40, v: scale(ant, -0.45), tag: 'wellensA' });
      tVec = add(tVec, scale(ant, 0.1));
      tPeak -= 25;
    }
  }
  if (c.deWinter) {
    const ant = unit([0.3, 0.05, -1]);
    comps.push({ type: 'g', t: J + 15, sl: 12, sr: 35, v: scale(ant, -0.2), tag: 'dewinter' });
    tVec = add(tVec, scale(ant, 0.75));
    tSl *= 0.8;
    stVec = add(stVec, scale(unit([-0.5, -0.5, -0.2]), 0.06));
  }

  // ST segment as a smooth plateau from J to T peak (merging into T)
  if (norm(stVec) > 1e-4) {
    comps.push({ type: 'p', t0: J - 14, t1: tPeak + 0.2 * tSr, e0: 8, e1: 0.55 * tSr, v: stVec, tag: 'st' });
  }

  // T wave
  comps.push({ type: 'g', t: tPeak, sl: tSl, sr: tSr, v: tVec, tag: 't' });
  if (Object.keys(stLocal).length) {
    comps.push({ type: 'p', t0: J - 14, t1: tPeak + 0.2 * tSr, e0: 8, e1: 0.55 * tSr, leads: stLocal, tag: 'st' });
    comps.push({ type: 'g', t: tPeak, sl: tSl, sr: tSr, leads: tLocal, tag: 't' });
  }

  // U wave (same direction as T, small)
  if (uAmp > 0 && hk < 3) {
    comps.push({ type: 'g', t: qt + (hypoK ? 70 : 90), sl: 40, sr: 45, v: scale(unit(tDir), uAmp), tag: 'u' });
  }

  // ---------------- Lead-local (non-dipole) phenomena ----------------
  if (c.brugada) {
    const type = c.brugada === 2 ? 2 : 1;
    if (type === 1) {
      comps.push({ type: 'g', t: J + 8, sl: 10, sr: 120, leads: { V1: 0.38, V2: 0.48, V3: 0.08 }, tag: 'brugada' });
      comps.push({ type: 'g', t: tPeak + 10, sl: tSl * 0.8, sr: tSr, leads: { V1: -0.35, V2: -0.6, V3: -0.1 } });
    } else {
      comps.push({ type: 'g', t: J + 2, sl: 8, sr: 20, leads: { V1: 0.2, V2: 0.32 } });
      comps.push({ type: 'p', t0: J + 10, t1: tPeak, e0: 8, e1: 30, leads: { V1: 0.08, V2: 0.15 } });
    }
  }
  if (c.earlyRepolarization) {
    comps.push({ type: 'g', t: J + 2, sl: 6, sr: 10, leads: { V3: 0.05, V4: 0.14, V5: 0.15, V6: 0.1, II: 0.08, III: 0.06, aVF: 0.07 } });
    comps.push({ type: 'p', t0: J + 5, t1: tPeak, e0: 15, e1: 40, leads: { V2: 0.08, V3: 0.12, V4: 0.14, V5: 0.1, V6: 0.06, II: 0.05, aVF: 0.04 } });
  }
  if (c.epsilon || c.arvc) {
    // in ARVC the slow terminal S upstroke would swallow the epsilon wave, so it sits later and larger
    const ek = c.arvc ? 1.8 : 1, et = c.arvc ? 8 : 0;
    comps.push({ type: 'g', t: J + 14 + et, sl: 4, sr: 4, leads: { V1: 0.1 * ek, V2: 0.08 * ek, V3: 0.04 * ek } });
    comps.push({ type: 'g', t: J + 26 + et, sl: 3, sr: 3, leads: { V1: 0.06 * ek, V2: 0.05 * ek } });
    comps.push({ type: 'g', t: tPeak, sl: tSl, sr: tSr, leads: { V1: -0.25, V2: -0.4, V3: -0.3 } });
  }
  if (c.arvc) {
    // Calibrated to LITFL's ARVD example: deep T inversion V1-V4 plus inferior leads,
    // prolonged S-wave upstroke (>55 ms) with localised QRS widening in V1-V3.
    comps.push({ type: 'g', t: tPeak, sl: tSl, sr: tSr, leads: { V1: -0.12, V2: -0.3, V3: -0.38, V4: -0.62, V5: -0.22 } });
    comps.push({ type: 'g', t: tPeak, sl: tSl, sr: tSr, v: scale(dirFromAngles(90, 20), -0.42), tag: 'arvcT' });
    comps.push({ type: 'g', t: J - 8, sl: 8, sr: 24, leads: { V1: -0.18, V2: -0.24, V3: -0.14 }, tag: 'slowS' });
  }

  for (const x of heart.extraComponents || []) comps.push({ ...x });

  // Conditions that broaden the T wave after its peak was placed (evolving MI, raised ICP, apical HCM,
  // Wellens B) genuinely lengthen the QT: report where the T wave really ends.
  if (norm(tVec) > 0.02) qt = Math.max(qt, tPeak + 2.3 * tSr);

  return { components: comps, qrsDuration, qt };
}


const WPW_DELAY = 45;
const RVK = 1.4;
const RVL = 0.55;
const RVL_BVH = 0, RVK_BVH = 2.3, BVH_TERM = 0.6;
const HYPERACUTE_ST = -0.02; // the J point stays below 1 mm: the sign is the T wave, not the ST level
const LPFB_TERM = { axis: 150, amp: 0.7 };
const PE = { q: 0.4, tDir: [0.3, -0.6, 0.7], t: 0.5 };
const ANEURYSM = { st: 0.14, t: 0.25, tDir: -0.1 };
const ISCH = { st: -0.2, t: 0.45, tDir: -0.22 };
const LB = { a1: 0.9, a2: 1.0, p: 1.65 }; // LBBB force amplitudes (lateral humps, posterior)

function buildVentricularOrigin(heart, opts) {
  const c = heart.conditions || {};
  const var_ = opts.variation || {};
  let f = typeof opts.focus === 'object' && opts.focus ? opts.focus : FOCI[opts.focus] || FOCI['RVOT'];
  if (opts.kind === 'paced' && !opts.focus) f = FOCI['RV-apex'];
  if (f.fascicular && opts.kind !== 'paced' && opts.torsadesPhase === undefined) {
    const h2 = { ...heart, conduction: { ...(heart.conduction || {}), rbbb: 'complete', lafb: f.fascicular === 'lafb', lpfb: f.fascicular === 'lpfb' } };
    const b = buildSupraventricular(h2, { ...opts, kind: 'conducted', fascicularVT: true });
    return { ...b, paced: false };
  }
  let axis = f.axis + (var_.frontal || 0);
  let ant = f.anterior;
  let amp = (opts.amplitude ?? 1) * (var_.amp || 1);
  if (opts.torsadesPhase !== undefined) {
    // Twisting of the points: amplitude waxes and wanes in spindles and the polarity reverses at
    // each low-amplitude node (the axis swings ~180° there), with a slower drift of the axis
    const s = Math.sin(opts.torsadesPhase);
    axis = f.axis + (s < 0 ? 180 : 0) + 35 * Math.sin(opts.torsadesPhase * 0.37);
    amp *= 0.2 + 0.95 * Math.pow(Math.abs(s), 0.8);
  }
  const D = opts.width || f.width || 150;
  const dir = dirFromAngles(axis, ant);
  const side = dirFromAngles(axis + 60, ant - 20);
  const comps = [];
  const pace = opts.kind === 'paced';
  // paced complexes in real tracings are smaller than spontaneous PVCs (~1 mV in the limb leads)
  // fast VT complexes in real tracings are ~1-1.5 mV in the limb leads (smaller than an isolated PVC)
  const k = (c.lowVoltage ? 0.5 : 1) * (pace ? 0.6 : 1) * (opts.fast ? 0.8 : 1);
  comps.push({ type: 'g', t: 0.22 * D, sl: 0.14 * D, sr: 0.12 * D, v: scale(side, 0.35 * amp * k) });
  // main deflection: two overlapping lobes give a broad, blunt-topped complex with a slurred
  // (slow) initial limb and a steeper terminal limb, as in real wide-complex beats, rather than a
  // single narrow peak
  comps.push({ type: 'g', t: 0.4 * D, sl: 0.2 * D, sr: 0.13 * D, v: scale(dir, 1.55 * amp * k), tag: 'main' });
  comps.push({ type: 'g', t: 0.62 * D, sl: 0.13 * D, sr: 0.13 * D, v: scale(dir, 1.6 * amp * k), tag: 'main' });
  // wide complexes in real tracings are rarely smooth: slurs / notches from heterogeneous activation
  for (const m of opts.micro || []) comps.push({ type: 'g', t: m.frac * D, sl: m.s * 1.8, sr: m.s * 1.8, v: scale(m.v, 1.6 * amp * k), tag: 'micro' });
  comps.push({ type: 'g', t: 0.78 * D, sl: 0.12 * D, sr: 0.12 * D, v: scale(dirFromAngles(axis - 50, ant + 10), 0.45 * amp * k) });
  const vk = limitVoltage(comps, -10, D + 20); // repolarisation below scales with the limited QRS

  const rr = opts.rr || 0.8;
  const qt = opts.fast ? D + 120 : qtFor(heart, rr, 50);
  if (!opts.fast) {
    const J = D;
    const tSr = 0.12 * qt, tSl = 0.2 * qt;
    const tPeak = qt - 2.3 * tSr;
    comps.push({ type: 'p', t0: J - 8, t1: tPeak, e0: 6, e1: 40, v: scale(dir, -0.12 * amp * k * vk) });
    comps.push({ type: 'g', t: tPeak, sl: tSl, sr: tSr, v: scale(dir, -0.62 * amp * k * vk), tag: 't' });
  } else {
    // in fast VT the T wave is fused into the next complex
    // (broad and discordant, filling the gap between complexes as in real VT tracings, while the
    // QRS keeps its steeper sides)
    comps.push({ type: 'g', t: D + 70, sl: 55, sr: 45, v: scale(dir, -0.5 * amp * k * vk), tag: 't' });
  }
  return { components: comps, qrsDuration: D, qt, paced: pace };
}

function vecSpec(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return scale(dirFromAngles(v.axis ?? 60, v.anterior ?? 0), v.mv ?? 0.1);
  return [0, 0, 0];
}

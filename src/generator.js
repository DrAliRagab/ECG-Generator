// generateECG(spec): the end-to-end pipeline
//   spec → rhythm simulation → beat morphology → VCG synthesis → 12-lead projection → artifacts

import { makeRng, scale, add } from './math.js';
import { buildProjection, applyLeadReversal, LEADS, PROJ } from './leads.js';
import { buildP, buildQRST, correctQT } from './morphology.js';
import { simulate } from './rhythm.js';
import { checkSpec } from './validate.js';
import { renderPlaced, project } from './synth.js';
import { addContinuous, addSpikes, addArtifacts } from './continuous.js';
import { profileInput, orientComponents, dynamicHeart } from './phys-profile.js';
import { chestPlacement, disturbRecording, recordingChain } from './phys-recording.js';

export const DEFAULT_NOISE = { baseline: 0.03, muscle: 0.004, powerline: 0, powerlineFreq: 50, motion: 0 };

export function generateECG(spec = {}, { includeVector = false } = {}) {
  spec = checkSpec(spec); // unknown or misspelled options throw instead of being silently ignored
  const fs = spec.fs ?? 1000;
  const duration = spec.duration ?? 10;
  const seed = spec.seed ?? Math.floor(Math.random() * 1e9);
  let rng = makeRng(seed);
  const input = { ...profileInput(spec), duration };
  let sim = simulate(input, rng);
  // Preserve seeded recordings which already demonstrate the requested origins.
  // Replay only when a visible segment fell short; carry the replay RNG forward
  // into morphology and noise so the entire signal remains deterministic.
  const missing = new Set();
  for (const seg of sim.segments) {
    if (seg.start >= duration || seg.end <= 0) continue;
    for (const [index, rule] of seg.rhythm.ectopy.entries()) {
      if (rule.type !== 'PVC' || rule.ensure === false || rule.probability === 0 ||
          !Array.isArray(rule.focus) || new Set(rule.focus).size < 2) continue;
      const events = sim.ventricular.filter((v) => v.seg === seg.index && v.ectopyIndex === index && v.t >= 0 && v.t < duration);
      if (new Set(events.map((v) => v.focus)).size < 2) missing.add(seg.index);
    }
  }
  if (missing.size) {
    rng = makeRng(seed);
    sim = simulate(input, rng, missing);
  }
  const segHeart = (i) => sim.segments[i].heart;
  const segRhythm = (i) => sim.segments[i].rhythm;

  const placed = [];
  const margin = 1.5;

  // ---- atrial waves
  for (const a of sim.atrial) {
    if (a.t < -margin || a.t > duration + 0.5) continue;
    if (a.kind === 'flutter' || a.kind === 'fib') continue;
    const r = segRhythm(a.seg);
    if (r.ventricular.mechanism === 'vf') continue;
    const heart = segHeart(a.seg);
    const kind = a.kind === 'sinus' ? 'sinus' : a.kind === 'retrograde' ? 'retrograde' : a.kind === 'paced' ? 'paced' : 'ectopic';
    const opts = { kind, axis: a.axis, variation: { amp: 1 + 0.03 * rng.normal() } };
    if (a.shape) { opts.pd = [100, 80, 120][a.shape]; opts.variation.amp *= [1, 0.75, 1.3][a.shape]; }
    const p = buildP(heart, opts);
    if (includeVector) a.waveDuration = p.duration;
    if (spec.physiology) orientComponents(p.components, spec.physiology, Math.sin(2*Math.PI*r.atrial.respRate*a.t/60));
    placed.push({ origin: a.t, components: p.components, type: 'P' });
  }

  // ---- patient-specific micro-structure of the QRS (fixed per segment, like a real patient's)
  const micro = sim.segments.map((sg) => {
    const n = sg.heart.realism?.micro ?? 3;
    const out = [];
    for (let k = 0; k < n; k++) {
      const th = rng() * Math.PI * 2, ph = (rng() - 0.5) * Math.PI;
      const amp = (0.035 + 0.045 * rng()) * (sg.heart.realism?.microScale ?? 1);
      out.push({ frac: 0.25 + 0.55 * rng(), s: 3 + 2.5 * rng(), v: [Math.cos(th) * Math.cos(ph) * amp, Math.sin(th) * Math.cos(ph) * amp, Math.sin(ph) * amp] });
    }
    return out;
  });

  // ---- ventricular complexes
  const beats = [];
  for (const v of sim.ventricular) {
    if (v.t < -margin || v.t > duration + 0.5) continue;
    const heart = spec.physiology ? dynamicHeart(segHeart(v.seg), v, spec.physiology, duration) : segHeart(v.seg);
    const phase = Math.sin(2 * Math.PI * (segRhythm(v.seg).atrial.respRate / 60) * v.t);
    const resp = phase * (spec.physiology?.breathing ?? 1);
    const variation = { frontal: 4 * resp, amp: 1 + 0.04 * resp + 0.012 * rng.normal() };
    let kind = v.kind;
    if (kind === 'junctional') kind = 'conducted';
    const b = buildQRST(heart, {
      kind,
      rr: v.rrQT ?? v.rr,
      focus: v.focus,
      fast: v.fast,
      fusion: v.fusion,
      preexcitation: v.preexcitation,
      torsadesPhase: v.torsadesPhase,
      amplitude: v.amplitude,
      alternans: v.alternans,
      micro: micro[v.seg],
      variation,
    });
    if (spec.leadReversal === 'V1V2-high' && (kind === 'conducted' || kind === 'aberrant')) {
      // Electrodes over the outflow tract also record its late activation as a small terminal r' and a
      // negative T wave, which a re-aimed dipole lead alone does not show
      const tw = b.components.find((c) => c.tag === 't' && !c.leads);
      b.components.push({ type: 'g', t: b.qrsDuration + 4, sl: 6, sr: 8, leads: { V1: 0.12, V2: 0.1 }, tag: 'high-r' });
      if (tw) b.components.push({ type: 'g', t: tw.t, sl: tw.sl, sr: tw.sr, leads: { V2: -0.17 }, tag: 't' });
    }
    if (spec.physiology) orientComponents(b.components, spec.physiology, phase);
    placed.push({ origin: v.t, components: b.components, type: 'QRS' });
    beats.push({ ...v, qrsDuration: b.qrsDuration, qt: b.qt, components: b.components, heart });
  }

  // ---- synthesis
  const t0 = 0;
  const projection = buildProjection({
    dextrocardia: sim.segments[0].heart.conditions.dextrocardia,
    highV1V2: spec.leadReversal === 'V1V2-high',
  });
  const { vcg, local } = renderPlaced(placed, { fs, t0, duration });
  addContinuous({ vcg, fs, t0, sim, rng });
  let leads = project(vcg, local, projection);
  addSpikes(leads, sim.spikes, { fs, t0, projection, pacing: (i) => segRhythm(i).pacing });
  const noise = spec.noise === false ? null : { ...DEFAULT_NOISE, ...(spec.noise || {}) };
  addArtifacts(leads, noise, { fs, t0, rng });
  if (spec.recording) {
    leads = chestPlacement(leads,spec.recording.placement);
    disturbRecording(leads,spec.recording,fs,seed);
  }
  leads = applyLeadReversal(leads, spec.leadReversal);
  if (spec.recording) recordingChain(leads,spec.recording,fs);

  const measurements = measure(sim, beats, duration, projection, spec.leadReversal, spec.physiology);
  const ecg = { leads, fs, duration, seed, sim, beats, measurements, spec };
  if (includeVector) {
    ecg.vector = { xyz: vcg, projection: applyLeadReversal(chestPlacement(projection,spec.recording?.placement), spec.leadReversal) };
  }
  return ecg;
}

// Reuse the machine measurement rules on the actual events from each time
// window. Rebase times and segment references, retaining the preceding RR.
export function segmentMeasurements(ecg) {
  const projection = buildProjection({
    dextrocardia: ecg.sim.segments[0].heart.conditions.dextrocardia,
    highV1V2: ecg.spec.leadReversal === 'V1V2-high',
  });
  return ecg.sim.segments.map(segment => {
    const start = Math.max(0, segment.start), end = Math.min(ecg.duration, segment.end);
    const windowed = events => events.filter(e => e.t >= start && e.t < end)
      .map(e => ({ ...e, t: e.t - start, seg: 0 }));
    const sim = { segments: [{ ...segment, index: 0, start: 0, end: end - start }],
      atrial: windowed(ecg.sim.atrial), ventricular: windowed(ecg.sim.ventricular) };
    return measure(sim, windowed(ecg.beats), end - start, projection, ecg.spec.leadReversal, ecg.spec.physiology, start);
  });
}

// ---------------------------------------------------------------------------------------------
// "Machine" measurements derived from the model (exact, not detected).

function netVector(components, filter) {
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
function hexAxis(v, projection = PROJ, reversal) {
  const on = (L) => [projection[L][0] * v[0] + projection[L][1] * v[1] + projection[L][2] * v[2]];
  let limb = {};
  for (const L of ['I', 'II', 'III', 'aVR', 'aVL', 'aVF']) limb[L] = on(L);
  limb = applyLeadReversal(limb, reversal);
  const a = limb.I[0], b = limb.aVF[0];
  if (Math.hypot(a, b) < 1e-6) return null;
  return Math.round(Math.atan2(b, a) * 180 / Math.PI);
}

function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

function measure(sim, beats, duration, projection, reversal, physiology, start = 0) {
  const vIn = sim.ventricular.filter((v) => v.t >= 0 && v.t <= duration);
  const aIn = sim.atrial.filter((a) => a.t >= 0 && a.t <= duration && a.kind !== 'retrograde');
  const rrs = [];
  for (let i = 1; i < vIn.length; i++) rrs.push(vIn[i].t - vIn[i - 1].t);
  const meanRR = rrs.length ? rrs.reduce((s, x) => s + x, 0) / rrs.length : null;
  let vRate = meanRR ? Math.round(60 / meanRR) : vIn.length ? Math.round(vIn.length * 60 / duration) : 0;
  // Continuous ventricular rhythms have no discrete beats to count: ventricular flutter has a rate
  // (that of its sine wave), fibrillation has none (it is not "0 bpm", which would mean asystole).
  if (!vIn.length) {
    const longest = [...sim.segments].sort((a, b) => (Math.min(b.end, duration) - Math.max(b.start, 0)) - (Math.min(a.end, duration) - Math.max(a.start, 0)))[0];
    const vm = longest.rhythm.ventricular;
    if (vm.mechanism === 'ventricular-flutter') vRate = Math.round(vm.rate);
    else if (vm.mechanism === 'vf') vRate = null;
  }
  const aR = [];
  for (let i = 1; i < aIn.length; i++) aR.push(aIn[i].t - aIn[i - 1].t);
  // no atrial rate when there is no organised atrial activity to count (junctional / idioventricular
  // rhythm, asystole) or when it cannot be seen (P waves are not drawn during VF)
  // VF and ventricular flutter: no P waves can be made out, so no atrial rate or P axis is reported
  const allVF = sim.segments.every((sg) => ['vf', 'ventricular-flutter'].includes(sg.rhythm.ventricular.mechanism));
  let aRate = aR.length && !allVF ? Math.round(60 / (aR.reduce((s, x) => s + x, 0) / aR.length)) : null;
  // Retrograde P waves are atrial activity too: with no other P waves, their rate is the atrial rate
  let retrogradeP = false;
  if (aRate === null && !allVF) {
    const retro = sim.atrial.filter((a) => a.t >= 0 && a.t <= duration && a.kind === 'retrograde');
    if (retro.length > 1) { aRate = Math.round(60 * (retro.length - 1) / (retro[retro.length - 1].t - retro[0].t)); retrogradeP = true; }
  }

  const inBeats = beats.filter((b) => b.t >= 0 && b.t <= duration);
  const kinds = {};
  for (const b of inBeats) kinds[b.kind] = (kinds[b.kind] || 0) + 1;
  const dominantKind = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0]?.[0];
  const dom = inBeats.filter((b) => b.kind === dominantKind);
  const ref = dom[Math.floor(dom.length / 2)];

  const prs = sim.atrial.filter((a) => a.conducted && ['sinus', 'ectopic', 'pac', 'paced'].includes(a.kind) && a.t >= 0 && a.t <= duration && a.pr).map((a) => a.pr);
  // A PR interval is only meaningful when P waves drive the ventricles: not for the odd capture beat
  // during VT / AV dissociation, and not when severe hyperkalaemia has abolished the P wave.
  const noP = (Number(sim.segments[0].heart.conditions.hyperkalemia) || 0) >= 3;
  let pr = prs.length && prs.length >= 0.3 * vIn.length && !noP ? median(prs) : null;
  if (noP) aRate = null; // no P waves are drawn, so there is no atrial rate to read
  // A strip that passes through different atrial rhythms has no single atrial rate or PR interval
  const mixedAtrial = new Set(sim.segments.filter((sg) => sg.end > 0 && sg.start < duration).map((sg) => sg.rhythm.atrial.mechanism)).size > 1;
  if (mixedAtrial) { aRate = null; pr = null; }
  let qrsAxis = null, tAxis = null, pAxis = null, qrsd = null, qt = null, qtc = null;
  if (ref) {
    // A component belongs to repolarisation when it is tagged as such or when it only begins after the
    // QRS has ended. Going by timing rather than by a list of names means a condition that adds its own
    // T-wave change (ARVC, for one) can never be counted into the QRS axis, and always counts in the T axis.
    const qrsEnd = ref.qrsDuration;
    const late = (c) => (c.type === 'g' ? c.t - 2 * c.sl : c.t0) > qrsEnd;
    const isRepol = (c) => ['t', 'u', 'st', 'dig', 'wellensA', 'dewinter', 'osborn'].includes(c.tag) || late(c);
    const isT = (c) => c.tag === 't' || (c.type === 'g' && !c.tag?.match(/^(u|st|dig|osborn)$/) && late(c) && c.t > qrsEnd + 80);
    qrsAxis = hexAxis(netVector(ref.components, (c) => !isRepol(c)), projection, reversal);
    tAxis = hexAxis(netVector(ref.components, isT), projection, reversal);
    qrsd = Math.round(ref.qrsDuration);
    qt = Math.round(ref.qt);
    // correct with the cycle length the measured beat's QT had adapted to, using the
    // spec's own formula, so a regular rhythm reports exactly the QTc that was asked for
    qtc = Math.round(correctQT(ref.qt, ref.rrQT || ref.rr || meanRR || 1, ref.heart.qt.formula));
    // No QT can be measured when the T wave is fused into the next complex (fast VT, polymorphic VT,
    // torsades) or into the QRS itself (sine-wave hyperkalaemia)
    if (ref.fast || ref.torsadesPhase !== undefined || (Number(ref.heart.conditions.hyperkalemia) || 0) >= 4) { qt = null; qtc = null; tAxis = null; }
  }
  const sinusP = sim.atrial.find((a) => a.t >= 0 && (a.kind === 'sinus' || a.kind === 'ectopic'));
  if (sinusP && !noP && !allVF) {
    const p = buildP(sim.segments[sinusP.seg].heart, { kind: sinusP.kind === 'sinus' ? 'sinus' : 'ectopic', axis: sinusP.axis });
    if (physiology) orientComponents(p.components, physiology, Math.sin(2*Math.PI*sim.segments[sinusP.seg].rhythm.atrial.respRate*(start+sinusP.t)/60));
    pAxis = hexAxis(netVector(p.components.slice(0, 2), () => true), projection, reversal);
  }
  return {
    ventricularRate: vRate,
    atrialRate: aRate,
    retrogradeP,
    mixedAtrial,
    pr: pr ? Math.round(pr) : null,
    qrs: qrsd,
    qt,
    qtc,
    qtcFormula: ref?.heart.qt.formula ?? sim.segments[0].heart.qt.formula,
    pAxis,
    qrsAxis,
    tAxis,
    beatCounts: kinds,
  };
}

export { LEADS };

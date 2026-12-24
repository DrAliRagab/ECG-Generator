// generateECG(spec): the end-to-end pipeline
//   spec → rhythm simulation → beat morphology → VCG synthesis → 12-lead projection → artifacts

import { makeRng } from './math.js';
import { buildProjection, applyLeadReversal } from './leads.js';
import { buildP, buildQRST, FOCI } from './morphology.js';
import { measure } from '../measurements/intervals.js';
import { modelLandmarks } from '../measurements/landmarks.js';
import { simulate } from './rhythm.js';
import { checkSpec } from '../validation/spec.js';
import { renderPlaced, project } from './synth.js';
import { addContinuous, addSpikes, addArtifacts } from './artifacts.js';
import { profileInput, orientComponents, dynamicHeart } from './phys-profile.js';
import { chestPlacement, disturbRecording, recordingChain } from './phys-recording.js';

export const DEFAULT_NOISE = { baseline: 0.03, muscle: 0.004, powerline: 0, powerlineFreq: 50, motion: 0 };

export function generateECG(spec = {}, { includeVector = false } = {}) {
  if (typeof includeVector !== 'boolean') throw Error('includeVector must be boolean');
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
      // Include the baseline and the full complex, even at the paper edges.
      const events = sim.ventricular.filter((v) => v.seg === seg.index && v.ectopyIndex === index &&
        v.t >= .02 && v.t + (FOCI[v.focus]?.width ?? v.focus.width ?? 150)/1000 <= duration);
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
    a.waveDuration = p.duration;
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
  ecg.landmarks = modelLandmarks(ecg);
  if (includeVector) {
    ecg.vector = { xyz: vcg, projection: applyLeadReversal(chestPlacement(projection,spec.recording?.placement), spec.leadReversal) };
  }
  return ecg;
}

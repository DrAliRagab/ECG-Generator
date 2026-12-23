import { buildProjection } from '../engine/leads.js';
import { correctQT, buildP } from '../engine/morphology.js';
import { orientComponents } from '../engine/phys-profile.js';
import { netVector, hexAxis } from './axis.js';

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

function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

export function measure(sim, beats, duration, projection, reversal, physiology, start = 0) {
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

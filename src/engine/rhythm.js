// Rhythm & conduction simulator.
//
// A 1-ms discrete-time model of the conduction system:
//   atrial pacemaker(s)  ──►  AV node (PR, refractoriness, block patterns)  ──►  ventricles
//   + ectopic foci (PAC / PJC / PVC), escape pacemakers (junctional, ventricular),
//   + ventricular override mechanisms (VT, AIVR, torsades, VF, junctional tachycardia),
//   + artificial pacing (AAI, VVI, DDD, AOO, VOO) with capture / sensing failures.
// Rhythm phenomena (compensatory pauses, blocked PACs, AV dissociation, capture & fusion beats,
// escape beats after pauses, irregular AF response, flutter ratios) EMERGE from the interaction
// instead of being drawn.

import { clamp, deepMerge } from './math.js';
import { qtFor, resolveHeart } from './morphology.js';

export const DEFAULT_RHYTHM = {
  atrial: {
    mechanism: 'sinus', // sinus | ectopic | wandering | mat | flutter | fibrillation | none
    rate: 72,
    variability: 0.015, // random RR variation (fraction, SD)
    rsa: 0.03,          // respiratory sinus arrhythmia (fraction)
    respRate: 15,       // breaths / min
    pAxis: null,        // override P axis (ectopic atrial, low atrial rhythm)
    foci: null,         // list of P axes for wandering pacemaker / MAT
    pause: null,        // { probability, duration (s) } sinus pauses / arrest
    exitBlock: 0,       // SA exit block: drop every Nth sinus impulse (0 = off)
    flutterRate: 300,
    flutterType: 'typical', // typical (counter-clockwise) | reverse
    flutterAmplitude: 0.2,
    fibAmplitude: 0.07,
    reentry: false,    // sinus mechanism only: label a fast segment as sinus node re-entrant tachycardia
    fibFrequency: 6.5,  // Hz of f-waves
  },
  av: {
    pr: 160,
    block: 'none', // none | first | wenckebach | mobitz2 | fixed | variable | high-grade | complete
    ratio: 2,      // N:1 for fixed / high-grade
    cycle: 4,      // Wenckebach / Mobitz II cycle: N P-waves per N-1 QRS
    increment: 90, // Wenckebach PR increment (ms) for the 2nd beat
    erp: 330,      // AV node effective refractory period (ms)
    afRate: 110,   // mean ventricular response in AF (sets AV refractoriness)
    afIrregularity: 0.32, // spread (log-SD) of the R-R intervals in AF
    dropProbability: 0,
  },
  escape: {
    junctional: 40, ventricular: 30,
    junctionalEnabled: true, ventricularEnabled: true,
    ventricularFocus: 'LV-apex',
    retrogradeP: false,
  },
  ectopy: [],
  ventricular: {
    mechanism: 'none', // none | vt | polymorphic-vt | torsades | aivr | junctional | vf | ventricular-flutter | asystole
    rate: 170,
    focus: 'LV-apex',
    retrogradeP: 'none', // for junctional: none | before | buried | after
    vfAmplitude: 0.5,
  },
  pacing: {
    mode: 'none', // none | AAI | VVI | DDD | AOO | VOO
    rate: 60,
    avDelay: 170,
    captureFailure: 0,
    ensureCaptureFailure: false,
    senseFailure: 0,
    spikeAmplitude: 1.2,
    bipolar: false,
  },
};

// AF: mean R-R ≈ AV-nodal refractory period + the wait for the next fibrillatory impulse to arrive.
// Calibrated so the mean ventricular rate matches `av.afRate`.
const AF_K = 85;
const FUSION_WINDOW = 0.06; // s: sinus and ectopic wavefronts closer than this collide inside the ventricles

export function resolveRhythm(r) {
  const out = deepMerge(DEFAULT_RHYTHM, r || {});
  // Subsidiary pacemakers are slower than the rhythm they back up. When the escape rates are left at
  // their defaults and a slow atrial rhythm is asked for (e.g. sinus bradycardia at 30/min), the
  // defaults step down below it, so the result is the requested bradycardia rather than an unrequested
  // escape-capture bigeminy. Escape rates given explicitly are always honoured.
  const a = out.atrial, given = (r && r.escape) || {};
  if (['sinus', 'ectopic', 'wandering'].includes(a.mechanism) && a.rate > 0) {
    if (given.junctional === undefined) out.escape.junctional = Math.min(out.escape.junctional, Math.max(15, Math.round(a.rate * 0.8)));
    if (given.ventricular === undefined) out.escape.ventricular = Math.min(out.escape.ventricular, Math.max(12, Math.round(out.escape.junctional * 0.75)));
  }
  return out;
}

/**
 * spec: { duration, rhythm, heart, segments: [{ duration, rhythm, heart }] }
 * returns { atrial, ventricular, spikes, segments, tStart, tEnd }
 */
export function simulate(spec, rng, requireMultiple = new Set()) {
  const duration = spec.duration ?? 10;
  const dynamics = spec.physiology || {};
  const adaptation = dynamics.qtAdaptation ?? 0.15;
  const pacedFocus = dynamics.pacingSite ?? 'RV-apex';
  let accessoryCount = 0;
  const warm = 3.0;
  const tStart = -warm, tEnd = duration + 1.0;

  // Segment table (times in s). The first segment also covers the warm-up period.
  const segs = [];
  const baseR = resolveRhythm(spec.rhythm);
  const baseH = resolveHeart(spec.heart);
  if (Array.isArray(spec.segments) && spec.segments.length) {
    let t = 0;
    spec.segments.forEach((s, i) => {
      const d = s.duration ?? duration / spec.segments.length;
      segs.push({
        index: i,
        start: i === 0 ? tStart : t,
        end: i === spec.segments.length - 1 ? tEnd : t + d,
        rhythm: resolveRhythm(deepMerge(spec.rhythm || {}, s.rhythm || {})),
        heart: resolveHeart(deepMerge(spec.heart || {}, s.heart || {})),
      });
      t += d;
    });
  } else {
    segs.push({ index: 0, start: tStart, end: tEnd, rhythm: baseR, heart: baseH });
  }
  const segAt = (t) => segs.find((s) => t >= s.start && t < s.end) || segs[segs.length - 1];

  const atrial = [];
  const ventricular = [];
  const spikes = [];
  const pendingV = []; // {t, kind, ...}
  const pendingA = []; // {t, kind, ...}

  const st = {
    sinusNext: tStart + 0.2 + rng() * 0.3,
    atrialRefUntil: -Infinity,
    avRefUntil: -Infinity,
    ventRefUntil: -Infinity,
    lastV: tStart,
    lastVsensed: tStart,
    lastA: tStart,
    lastRR: 0.8,
    lastQT: 0.38,
    qtRR: null,        // slowly adapting cycle length that the QT interval follows (QT hysteresis)
    normRR: 0.8,       // running estimate of the basic (non-ectopic) ventricular cycle
    lastNormal: false,
    sinusCount: 0,
    normalVCount: 0,
    wb: 0, m2: 0, fix: 0, varRatio: 2,
    exitCount: 0,
    overrideNext: null,
    torsadesPhase: rng() * Math.PI,
    flutterNext: null,
    fibNext: null,
    aPaceNext: null,
    vPaceNext: null,
    dddVdue: null,
    lastDDDSpike: -Infinity,
    alt: 0,
    segIndex: -1,
    vaRetro: null,
    shown: new Set(),  // random ectopy / pause rules that have already produced a visible event
    fociSeen: new Map(), // distinct PVC origins successfully activated in this segment
  };

  // Random phenomena (PVCs, PACs, sinus pauses) are drawn per beat, so a short strip can by chance
  // show none at all. A teaching strip named after the phenomenon must show it, so a rule that has
  // not produced anything by the middle of its (segment's) visible window is forced once.
  // Opt out with `ensure: false` on the rule.
  const mustShow = (rule, t, seg) => {
    if (rule.ensure === false || st.shown.has(rule) || (rule.probability ?? 0.1) <= 0) return false;
    const s0 = Math.max(0, seg.start), s1 = Math.min(duration, seg.end);
    return t >= s0 + 0.25 * (s1 - s0) && t <= s0 + 0.65 * (s1 - s0);
  };

  const sinusRR = (t, r) => {
    const a = r.atrial;
    const base = 60 / a.rate;
    const resp = Math.sin(2 * Math.PI * (a.respRate / 60) * t);
    const mayer = Math.sin(2 * Math.PI * 0.1 * t + 1.3);
    let rr = base * (1 + a.rsa * resp + 0.01 * mayer + a.variability * rng.normal());
    if (a.mechanism === 'mat' || a.mechanism === 'wandering') {
      rr = base * (1 + (a.mechanism === 'mat' ? 0.18 : 0.08) * rng.normal());
    }
    return clamp(rr, 0.22, 4);
  };

  function captures(pm,t,seg) {
    const missed = rng() < pm.captureFailure ||
      (pm.ensureCaptureFailure && pm.captureFailure>0 && mustShow(pm,t,seg));
    if (missed && t>=0 && t<duration) st.shown.add(pm);
    return !missed;
  }

  // ------------------------------------------------------------------ atrial depolarisation
  function atrialDepol(t, kind, extra = {}) {
    if (t < st.atrialRefUntil && kind !== 'flutter' && kind !== 'fib') return null;
    const seg = segAt(t);
    const r = seg.rhythm;
    const ev = { t, kind, seg: seg.index, conducted: false, ...extra };
    st.atrialRefUntil = t + 0.2;
    st.lastA = t;
    atrial.push(ev);
    if (r.pacing.mode === 'DDD' && kind !== 'retrograde') {
      const due = t + r.pacing.avDelay / 1000;
      // Illustrative upper-rate behaviour: drop a tracking request that
      // would pace the ventricles sooner than the programmed interval.
      const last = Math.max(st.lastDDDSpike,st.lastVsensed);
      if (!dynamics.trackingLimit || due - last >= 60 / dynamics.trackingLimit) st.dddVdue = due;
    }
    // Any non-sinus atrial depolarisation that reaches the SA node resets it
    if (kind === 'paced' || kind === 'retrograde' || kind === 'pac') st.sinusNext = t + sinusRR(t, r);
    if (kind !== 'retrograde') avArrive(t, ev, seg);
    return ev;
  }

  function avArrive(t, aEv, seg) {
    const r = seg.rhythm;
    const av = r.av;
    if (r.ventricular.mechanism === 'vf' || r.ventricular.mechanism === 'ventricular-flutter' || r.ventricular.mechanism === 'asystole') return;
    if (av.block === 'complete') return;

    const isFib = aEv.kind === 'fib';
    // Pre-excited AF: fibrillatory impulses reach the ventricles over the accessory pathway
    const viaAP = isFib && !!seg.heart.conduction.wpw;
    const isFlutter = aEv.kind === 'flutter';

    // Refractory → blocked (blocked PAC, AF). Patterned blocks (fixed ratio, Wenckebach, Mobitz II)
    // count every atrial impulse, so for them only premature impulses are blocked by refractoriness.
    const patterned = ['fixed', 'high-grade', 'variable', 'wenckebach', 'mobitz2'].includes(av.block);
    if (t < st.avRefUntil && (!patterned || aEv.kind === 'pac')) return;

    let pr = av.pr;
    const intermittent = dynamics.preExciteEvery && seg.heart.conduction.wpw && !isFib && !isFlutter;
    const active = !intermittent || accessoryCount++ % dynamics.preExciteEvery === 0;
    if (seg.heart.conduction.wpw && active) pr = Math.min(pr, 110);
    if (aEv.prOffset) pr += aEv.prOffset;

    switch (av.block) {
      case 'wenckebach': {
        if (st.wb >= av.cycle - 1) { st.wb = 0; return; }
        let inc = 0;
        for (let i = 0; i < st.wb; i++) inc += av.increment * Math.pow(0.5, i);
        pr += inc;
        st.wb++;
        break;
      }
      case 'mobitz2': {
        st.m2++;
        if (st.m2 % av.cycle === 0) return;
        if (av.dropProbability && rng() < av.dropProbability) return;
        break;
      }
      case 'fixed':
      case 'high-grade': {
        const n = Math.max(1, av.ratio | 0); // 1 = every impulse conducts (1:1 flutter)
        st.fix++;
        if (st.fix % n !== 1 && n > 1) return;
        break;
      }
      case 'variable': {
        st.fix++;
        if (st.fix < st.varRatio) return;
        st.fix = 0;
        st.varRatio = 2 + Math.floor(rng() * 3);
        break;
      }
      default:
        if (av.dropProbability && rng() < av.dropProbability) return;
    }

    // Decremental conduction: an impulse arriving soon after the AV node recovers conducts slowly
    if (aEv.kind === 'pac' && Number.isFinite(st.avRefUntil)) {
      const rec = (t - st.avRefUntil) * 1000;
      if (rec < 250) pr += 110 * Math.exp(-rec / 80);
    }
    if (isFib) pr = av.pr * 0.8 + 30 * rng();
    if (isFlutter) pr = av.pr + 40;

    let erp = av.erp;
    if (!isFib && !isFlutter && aEv.kind !== 'pac') {
      // AV nodal refractoriness shortens at faster atrial rates
      erp = Math.min(erp, 0.7 * 60000 / Math.max(30, r.atrial.rate));
    }
    if (isFib) {
      // AV-nodal refractoriness in AF varies with concealed conduction: a skewed (log-normal)
      // spread gives the characteristic irregularly irregular R-R histogram.
      // An accessory pathway lacks the AV node's decremental slowing: it conducts up to its own short
      // refractory period, so pre-excited AF reaches 200-300/min (shortest pre-excited R-R 160-250 ms).
      erp = Math.max(viaAP ? 150 : 250, (60000 / av.afRate - AF_K) * Math.exp((av.afIrregularity ?? 0.32) * rng.normal() - 0.05));
    } else if (isFlutter && (av.block === 'none' || av.block === 'first')) {
      erp = 330;
    }
    st.avRefUntil = t + erp / 1000;

    aEv.conducted = true;
    aEv.pr = pr;
    const rrPrev = t + pr / 1000 - st.lastV;
    // Pre-excited AF: short cycles are carried by the pathway alone (widest QRS); after a longer cycle the
    // AV node also takes part (fusion, narrower QRS), and now and then a beat is AV-nodal only (narrow).
    let preexcitation = intermittent ? (active ? 0.5 : 0) : undefined;
    if (viaAP) {
      const ms = rrPrev * 1000;
      preexcitation = ms < 300 ? 0.85 + 0.15 * rng() : clamp(1.25 - ms / 800 + 0.25 * rng.normal(), 0.2, 1);
      if (ms > 450 && rng() < 0.2) preexcitation = 0;
    }
    pendingV.push({ t: t + pr / 1000, kind: 'conducted', atrialRef: aEv, early: rrPrev < 0.62 * st.lastRR, aberrancy: aEv.aberrancy, preexcitation });
  }

  // Cycle length the ventricles have been running at before the recording starts (the QT has adapted to it).
  function steadyCycle(r) {
    const a = r.atrial, v = r.ventricular, av = r.av;
    let cyc;
    if (['vt', 'polymorphic-vt', 'torsades', 'junctional', 'aivr', 'bidirectional'].includes(v.mechanism)) cyc = 60 / v.rate;
    else if (a.mechanism === 'fibrillation') cyc = 60 / av.afRate;
    else if (a.mechanism === 'flutter') cyc = (60 / a.flutterRate) * (['fixed', 'high-grade'].includes(av.block) ? Math.max(1, av.ratio | 0) : av.block === 'variable' ? 3 : 2);
    else if (a.mechanism === 'none' || av.block === 'complete') cyc = 60 / (r.escape.junctionalEnabled ? r.escape.junctional || 40 : r.escape.ventricular || 30);
    else {
      cyc = 60 / a.rate;
      if (['fixed', 'high-grade'].includes(av.block)) cyc *= Math.max(1, av.ratio | 0);
      else if (['wenckebach', 'mobitz2'].includes(av.block)) cyc *= av.cycle / Math.max(1, av.cycle - 1);
    }
    if (r.pacing.mode !== 'none' && ['VVI', 'DDD', 'VOO'].includes(r.pacing.mode)) cyc = Math.min(cyc, 60 / r.pacing.rate);
    return clamp(cyc, 0.25, 2.5);
  }

  // ------------------------------------------------------------------ ventricular depolarisation
  function ventDepol(t, kind, extra = {}) {
    if (t < st.ventRefUntil) return null;
    const seg = segAt(t);
    const r = seg.rhythm;
    const rr = t - st.lastV;
    const ev = { t, kind, seg: seg.index, rr: clamp(rr, 0.2, 3), ...extra };
    if (kind === 'fusion' && dynamics.fusionShare != null) ev.fusion = dynamics.fusionShare;
    if (seg.heart.conditions.alternans && (kind === 'conducted' || kind === 'aberrant')) {
      ev.alternans = (st.alt++ % 2) === 1;
    }
    // The QT interval follows the heart rate with a lag of several beats and only a small immediate
    // response to the preceding R-R. Without this, every beat of AF (or the beat after a pause) would
    // get a QT recomputed from its own R-R and the T waves would jump about, which real tracings do not.
    if (st.qtRR === null) st.qtRR = steadyCycle(r);
    // An isolated ectopic beat and the pause after it do not reset this: the QT of the surrounding
    // sinus beats stays that of the sinus rate (so a set QTc is the QTc a reader measures on them).
    // A run of ectopic beats adapts on its own track.
    const ect = extra.ectopic === true;
    if (ect) {
      st.qtEct = (1-adaptation) * (st.prevEct ? st.qtEct : st.qtRR) + adaptation * ev.rr;
      ev.rrQT = (1-adaptation) * st.qtEct + adaptation * ev.rr;
    } else {
      if (!st.prevEct) st.qtRR = (1-adaptation) * st.qtRR + adaptation * ev.rr;
      ev.rrQT = st.prevEct ? st.qtRR : (1-adaptation) * st.qtRR + adaptation * ev.rr;
    }
    st.prevEct = ect;
    ventricular.push(ev);
    const qt = qtFor(seg.heart, ev.rrQT) / 1000;
    // Effective refractory period ends on the downslope of the T wave (~2/3 of the QT), so an early
    // ectopic can still land on the T wave (R-on-T) instead of being silently discarded.
    let vrp = clamp(qt * 0.68, 0.17, 0.36);
    const ov = r.ventricular.mechanism;
    if (['vt', 'polymorphic-vt', 'torsades', 'junctional', 'aivr', 'bidirectional'].includes(ov)) vrp = Math.min(vrp, 0.8 * 60 / r.ventricular.rate);
    st.ventRefUntil = t + vrp;
    const normal = kind === 'conducted' || kind === 'aberrant' || (kind === 'junctional' && !extra.ectopic) || kind === 'paced' || (kind === 'ventricular' && extra.ectopic === false);
    if (normal && st.lastNormal) st.normRR = 0.6 * st.normRR + 0.4 * ev.rr;
    st.lastNormal = normal;
    st.lastQT = qt;
    st.lastRR = ev.rr;
    st.lastV = t;
    if (kind !== 'paced' && ['VVI','DDD'].includes(r.pacing.mode) && r.pacing.senseFailure &&
        rng() < r.pacing.senseFailure) ev.unsensed = true;
    if (!ev.unsensed) { st.lastVsensed = t; st.dddVdue = null; }

    const ventricularOrigin = kind === 'ventricular' || kind === 'paced' || kind === 'escape-ventricular';
    if (ventricularOrigin || kind === 'junctional') {
      // Retrograde concealed conduction into the AV node → next P usually blocked (compensatory pause)
      let conceal = kind === 'junctional' ? 0.25 : extra.override ? 0.26 : 0.32;
      // In AF the AV node is already being bombarded; a retrograde impulse resets it, so the next
      // conducted beat follows after a good part of the usual cycle rather than immediately.
      if (r.atrial.mechanism === 'fibrillation') conceal = Math.max(conceal, Math.min(0.6, 0.4 * 60 / r.av.afRate));
      if (!extra.interpolated) st.avRefUntil = Math.max(st.avRefUntil, t + conceal);
    }
    if (kind === 'junctional' && extra.retrogradeP && extra.retrogradeP !== 'none') {
      const dt = { before: -0.035, buried: 0.055, after: 0.1 }[extra.retrogradeP] ?? 0.1;
      const ta = atrialDepol(t + dt, 'retrograde');
      if (ta) st.sinusNext = Math.max(st.sinusNext, t + dt + sinusRR(t, r));
    }

    // Override focus is reset by any captured beat
    if (st.overrideNext !== null && kind !== 'override') st.overrideNext = t + 60 / r.ventricular.rate;

    if (kind !== 'ventricular' || extra.ectopic === false) {
      if (kind !== 'paced') st.normalVCount++;
      schedulePVCs(t, seg);
    }
    return ev;
  }

  // ------------------------------------------------------------------ ectopy
  function patternHit(rule, count, t, seg) {
    switch (rule.pattern) {
      case 'bigeminy': return true;
      case 'trigeminy': return count % 2 === 0;
      case 'quadrigeminy': return count % 3 === 0;
      default: {
        const hit = rng() < (rule.probability ?? 0.12);
        return hit || mustShow(rule, t, seg);
      }
    }
  }

  // Basic cycle length the coupling interval refers to. It must NOT be the last R-R: after an ectopic
  // that interval is the (short or long) post-ectopic one, and feeding it back makes the coupling
  // collapse to its minimum (bigeminy degenerating into R-on-T at twice the sinus rate).
  function basicCycle(seg) {
    const a = seg.rhythm.atrial, pm = seg.rhythm.pacing;
    let rr = ['sinus', 'ectopic', 'wandering', 'mat'].includes(a.mechanism) ? 60 / a.rate : st.normRR;
    if (pm.mode !== 'none') rr = Math.min(rr, 60 / pm.rate);
    return rr;
  }

  function schedulePVCs(t, seg) {
    if (pendingV.some((p) => p.t > t && p.kind === 'ventricular')) return;
    for (const rule of seg.rhythm.ectopy) {
      if (rule.type !== 'PVC' && rule.type !== 'PJC') continue;
      if (!patternHit(rule, st.normalVCount, t, seg)) continue;
      // coupling: fraction of the basic cycle (≤ 2) or milliseconds (> 2). A fractional coupling never
      // falls inside the preceding T wave; give it in ms to ask for R-on-T explicitly.
      const cpl = rule.coupling ?? (rule.type === 'PJC' ? 0.7 : 0.58);
      const coupling = cpl > 2 ? cpl / 1000 : Math.max(0.28, cpl * basicCycle(seg), st.lastQT + 0.02);
      // A non-sustained run must be seen to stop: one that would still be running at the end of the
      // tracing (or leave no room for the next normal beat) is not started
      if ((rule.pattern === 'run' || rule.pattern === 'nsvt') && t + coupling <= duration &&
        t + coupling + (rule.runLength ?? 5) * 60 / (rule.runRate ?? 160) + 1.6 * basicCycle(seg) > duration) continue;
      // A junctional beat can itself schedule the next ectopic impulse during
      // ventDepol. Mark its scheduled event before that callback as usual.
      if (rule.type === 'PJC' && t + coupling >= 0 && t + coupling <= duration) st.shown.add(rule);
      const n = rule.pattern === 'couplet' ? 2 : rule.pattern === 'run' || rule.pattern === 'nsvt' ? (rule.runLength ?? 5) : 1;
      const runRR = 60 / (rule.runRate ?? 160);
      const foci = Array.isArray(rule.focus) ? rule.focus : [rule.focus || 'RVOT'];
      const planned = new Set(st.fociSeen.get(rule));
      for (let i = 0; i < n; i++) {
        // multifocal: every listed focus is shown once before any repeats, so a short tracing really
        // contains each of the morphologies it is described as having
        let focus = foci[0];
        if (rule.multifocal || foci.length > 1) {
          const pick = foci[Math.floor(rng() * foci.length)];
          const unseen = foci.filter((f) => !planned.has(f));
          focus = unseen.length ? unseen[0] : pick;
          if (t + coupling + i * runRR >= 0) planned.add(focus);
        }
        pendingV.push({
          rule, segment: seg.index,
          // Interpolation and an early impulse on the T wave are only
          // recognisable if the preceding complex is also on the paper.
          contextStart: rule.interpolated || coupling<st.lastQT ? t : t + coupling,
          t: t + coupling + i * runRR,
          kind: rule.type === 'PJC' ? 'junctional' : 'ventricular',
          focus,
          ectopic: true,
          interpolated: !!rule.interpolated,
          fast: n > 2,
        });
      }
      break;
    }
  }

  function schedulePACs(t, seg) {
    for (const rule of seg.rhythm.ectopy) {
      if (rule.type !== 'PAC') continue;
      if (!patternHit(rule, st.sinusCount, t, seg)) continue;
      if (t >= 0 && t <= duration - 0.5) st.shown.add(rule);
      const rr = 60 / seg.rhythm.atrial.rate;
      const coupling = rule.coupling > 2 ? rule.coupling / 1000 : (rule.coupling ?? 0.62) * rr;
      pendingA.push({
        t: t + Math.max(0.24, coupling),
        kind: 'pac',
        axis: rule.pAxis ?? (rule.focusAxis ?? [20, 75, -40, 100][Math.floor(rng() * 4)]),
        aberrancy: rule.aberrancy ?? 'auto',
      });
      break;
    }
  }

  // ------------------------------------------------------------------ main loop
  const dt = 0.001;
  for (let t = tStart; t < tEnd; t += dt) {
    const seg = segAt(t);
    const r = seg.rhythm;
    const a = r.atrial;
    if (seg.index !== st.segIndex) {
      // entering a new segment: (re)initialise mechanism timers
      const firstSeg = st.segIndex === undefined || st.segIndex === null || st.segIndex < 0;
      st.segIndex = seg.index;
      st.shown.clear();
      st.fociSeen.clear();
      st.flutterNext = a.mechanism === 'flutter' ? t : null;
      st.fibNext = a.mechanism === 'fibrillation' ? t : null;
      const ov = r.ventricular.mechanism;
      st.overrideNext = ['vt', 'polymorphic-vt', 'torsades', 'aivr', 'junctional', 'bidirectional'].includes(ov) ? t + 0.05 : null;
      st.aPaceNext = null;
      st.vPaceNext = null;
      if (['sinus', 'ectopic', 'wandering', 'mat'].includes(a.mechanism) && st.sinusNext < t) st.sinusNext = t + 0.05;
      // a faster atrial rhythm starts abruptly at the change, not one old cycle later
      else if (!firstSeg && ['sinus', 'ectopic'].includes(a.mechanism) && st.sinusNext > t + 60 / a.rate) st.sinusNext = t + 60 / a.rate;
    }

    // --- atrial mechanisms
    const pacedAtrium = r.pacing.mode === 'AAI' || r.pacing.mode === 'AOO' || r.pacing.mode === 'DDD';
    if (['sinus', 'ectopic', 'wandering', 'mat'].includes(a.mechanism) && t >= st.sinusNext) {
      let fire = true;
      if (a.exitBlock && a.mechanism === 'sinus') {
        st.exitCount++;
        if (st.exitCount % a.exitBlock === 0) fire = false;
      }
      let axis = a.pAxis ?? undefined;
      let prOffset = 0;
      if (a.mechanism === 'wandering' || a.mechanism === 'mat') {
        const foci = a.foci || [60, 30, -40, 85, 10];
        axis = foci[Math.floor(rng() * foci.length)];
        prOffset = (rng() - 0.5) * 70;
      }
      const kind = a.mechanism === 'sinus' ? 'sinus' : 'ectopic';
      if (fire) {
        const ev = atrialDepol(t, kind, { axis, prOffset, shape: a.mechanism === 'mat' ? Math.floor(rng() * 3) : 0 });
        if (ev) { st.sinusCount++; schedulePACs(t, seg); }
      }
      let next = sinusRR(t, r);
      if (a.pause) {
        const hit = rng() < (a.pause.probability ?? 0.1);
        if (hit || mustShow(a.pause, t, seg)) {
          // pause.duration is the length of the pause itself: the P-P interval across it
          next = Math.max(next + 0.2, a.pause.duration ?? 1.8);
          if (t >= 0 && t + next <= duration) st.shown.add(a.pause);
        }
      }
      st.sinusNext = t + next;
    }
    if (a.mechanism === 'flutter' && st.flutterNext !== null && t >= st.flutterNext) {
      atrialDepol(t, 'flutter');
      st.flutterNext = t + 60 / a.flutterRate;
    }
    if (a.mechanism === 'fibrillation' && st.fibNext !== null && t >= st.fibNext) {
      atrialDepol(t, 'fib');
      st.fibNext = t + 0.1 + rng() * 0.12;
    }

    // --- pending atrial ectopics
    for (let i = pendingA.length - 1; i >= 0; i--) {
      const p = pendingA[i];
      if (t >= p.t) {
        pendingA.splice(i, 1);
        const ev = atrialDepol(t, p.kind, { axis: p.axis, aberrancy: p.aberrancy });
        if (ev) st.sinusNext = t + sinusRR(t, r); // PAC resets the sinus node
      }
    }

    // --- pacing
    const pm = r.pacing;
    if (pm.mode !== 'none') {
      const interval = 60 / pm.rate;
      if (pm.mode === 'AAI' || pm.mode === 'DDD' || pm.mode === 'AOO') {
        const sensedA = pm.mode === 'AOO' ? -Infinity : st.lastA;
        if (st.aPaceNext === null) st.aPaceNext = t + interval;
        const due = pm.mode === 'AOO' ? st.aPaceNext : Math.max(sensedA + interval, st.aPaceNext);
        if (t >= due) {
          spikes.push({ t, chamber: 'A', seg: seg.index });
          if (captures(pm,t,seg)) {
            const ok = atrialDepol(t + 0.002, 'paced');
            if (!ok) st.lastA = t;
          } else st.lastA = t;
          st.aPaceNext = t + interval;
        }
      }
      if (pm.mode === 'VVI' || pm.mode === 'VOO') {
        const sensed = pm.mode === 'VOO' ? -Infinity : st.lastVsensed;
        if (st.vPaceNext === null) st.vPaceNext = t + interval;
        const due = pm.mode === 'VOO' ? st.vPaceNext : Math.max(sensed + interval, st.vPaceNext);
        if (t >= due) {
          spikes.push({ t, chamber: 'V', seg: seg.index });
          if (captures(pm,t,seg)) ventDepol(t + 0.002, 'paced', { focus: pacedFocus });
          st.vPaceNext = t + interval;
          if (pm.mode === 'VVI') st.lastVsensed = t;
        }
      }
      if (pm.mode === 'DDD' && st.dddVdue !== null && t >= st.dddVdue) {
        // no intrinsic ventricular event within the AV delay → pace the ventricle
        const conductedSoon = pendingV.some((p) => p.kind === 'conducted' && p.t <= t + 0.001);
        if (!conductedSoon) {
          spikes.push({ t, chamber: 'V', seg: seg.index });
          st.lastDDDSpike = t;
          // Failed capture leaves the slower intrinsic impulse intact.
          if (captures(pm,t,seg) && ventDepol(t + 0.002, 'paced', { focus: pacedFocus })) {
            for (let i = pendingV.length - 1; i >= 0; i--) {
              if (pendingV[i].kind !== 'conducted') continue;
              if (pendingV[i].atrialRef) pendingV[i].atrialRef.conducted = false;
              pendingV.splice(i, 1);
            }
          }
        }
        st.dddVdue = null;
      }
    }

    // --- ventricular override mechanisms
    const vm = r.ventricular;
    if (st.overrideNext !== null && t >= st.overrideNext) {
      const jitter = vm.mechanism === 'polymorphic-vt' ? 0.12 : vm.mechanism === 'torsades' ? 0.04 : 0.015;
      const interval = (60 / vm.rate) * (1 + jitter * rng.normal());
      if (vm.mechanism === 'junctional') {
        ventDepol(t, 'junctional', { retrogradeP: vm.retrogradeP, override: true });
      } else {
        // fusion if a conducted beat is arriving at the same moment
        const near = pendingV.findIndex((p) => p.kind === 'conducted' && Math.abs(p.t - t) < FUSION_WINDOW);
        const extra = { focus: vm.focus, override: true, fast: vm.mechanism !== 'aivr' };
        if (vm.mechanism === 'bidirectional') {
          // beat-to-beat 180° alternation of the frontal axis (digoxin toxicity, CPVT)
          st.bidi = !st.bidi;
          extra.focus = st.bidi ? { axis: -75, anterior: 40, width: 125 } : { axis: 105, anterior: 40, width: 125 };
        }
        if (vm.mechanism === 'polymorphic-vt') {
          // morphology drifts continuously from beat to beat (random walk of the activation vector)
          st.pvAxis = (st.pvAxis ?? rng() * 360 - 180) + 45 * rng.normal();
          st.pvAnt = Math.max(-45, Math.min(45, (st.pvAnt ?? 0) + 15 * rng.normal()));
          extra.focus = { axis: st.pvAxis, anterior: st.pvAnt, width: 140 };
          extra.amplitude = Math.max(0.6, Math.min(1.6, 1.2 + 0.25 * rng.normal()));
        }
        if (vm.mechanism === 'torsades') {
          st.torsadesPhase += 0.42;
          extra.torsadesPhase = st.torsadesPhase;
          extra.focus = { axis: 60, anterior: 0, width: 150 };
        }
        if (near >= 0) {
          // the later the supraventricular wavefront arrives, the more of the ventricle the ectopic
          // focus has already activated
          const lead = pendingV[near].t - t;
          pendingV.splice(near, 1);
          ventDepol(t, 'fusion', { ...extra, fusion: clamp(0.5 + lead / (2 * FUSION_WINDOW) * 0.6, 0.2, 0.8) });
        } else {
          ventDepol(t, 'ventricular', { ...extra, ectopic: false });
        }
      }
      st.overrideNext = t + Math.max(0.15, interval);
    }

    // --- pending ventricular activations
    for (let i = pendingV.length - 1; i >= 0; i--) {
      const p = pendingV[i];
      if (t >= p.t) {
        pendingV.splice(i, 1);
        if (vm.mechanism === 'vf' || vm.mechanism === 'ventricular-flutter' || vm.mechanism === 'asystole') {
          if (p.atrialRef) p.atrialRef.conducted = false;
          continue;
        }
        let kind = p.kind;
        const extra = { focus: p.focus, interpolated: p.interpolated, fast: p.fast };
        if (p.preexcitation !== undefined) extra.preexcitation = p.preexcitation;
        if (kind === 'conducted') {
          const ab = p.aberrancy;
          if (ab === true || (ab === 'auto' && p.early)) kind = 'aberrant';
          // Ashman phenomenon: short cycle after a long one → RBBB aberrancy (refractoriness ∝ previous RR)
          const curRR = t - st.lastV;
          // (the right bundle's refractory period lengthens with the preceding cycle: ~0.19 s + 30 % of it)
          if (r.av.ashman && ((st.lastRR > 0.6 && curRR < 0.72 * st.lastRR) || curRR < 0.19 + 0.3 * st.lastRR)) kind = 'aberrant';
          if (p.atrialRef) extra.pr = p.atrialRef.pr;
          const due = st.overrideNext === null ? Infinity : st.overrideNext - t;
          if (due < FUSION_WINDOW && ['vt', 'aivr'].includes(vm.mechanism) && t >= st.ventRefUntil) {
            kind = 'fusion';
            extra.focus = vm.focus;
            extra.fast = vm.mechanism !== 'aivr';
            extra.override = true;
            extra.fusion = clamp(0.5 - due / (2 * FUSION_WINDOW) * 0.6, 0.2, 0.5);
          }
        }
        if (kind === 'ventricular') extra.ectopic = true;
        if (p.kind === 'junctional') extra.ectopic = true; // premature junctional complex
        const done = ventDepol(t, kind, extra);
        // A scheduled impulse may be blocked, outside the recording or in another
        // segment. Only visible activations count towards the teaching target.
        if (done && p.rule && p.segment === seg.index && t >= 0 && t < duration) {
          done.ectopyIndex = r.ectopy.indexOf(p.rule);
          const seen = st.fociSeen.get(p.rule) || new Set();
          seen.add(p.focus);
          st.fociSeen.set(p.rule, seen);
          const multi = requireMultiple.has(seg.index) && p.rule.type === 'PVC' &&
            Array.isArray(p.rule.focus) && new Set(p.rule.focus).size > 1;
          // The tail of a warm-up run or couplet cannot demonstrate the series.
          if (p.contextStart>=0 && (!multi || seen.size >= 2)) st.shown.add(p.rule);
        }
        // an impulse that reaches refractory ventricles did not conduct: keep it out of the PR statistics
        if (!done && p.atrialRef) p.atrialRef.conducted = false;
      }
    }

    // --- escape pacemakers
    const esc = r.escape;
    const noVentricularActivity = vm.mechanism === 'vf' || vm.mechanism === 'ventricular-flutter' || vm.mechanism === 'asystole';
    if (!noVentricularActivity && t >= st.ventRefUntil) {
      const since = t - st.lastV;
      // A conducted beat already on its way, or a sinus impulse about to fire (that the AV node will
      // conduct), pre-empts the escape pacemaker.
      const atrialSoon = ['sinus', 'ectopic', 'wandering', 'mat'].includes(a.mechanism) &&
        r.av.block !== 'complete' && st.sinusNext - t < 0.12 && st.sinusNext + 0.05 > st.avRefUntil;
      const soon = atrialSoon || pendingV.some((p) => p.t - t < 0.25);
      // Escape pacemakers stay available under pacing: they only surface when the pacemaker fails to
      // capture for longer than the escape interval (otherwise the faster pacing rate suppresses them).
      if (!soon) {
        if (esc.junctionalEnabled && esc.junctional > 0 && since >= 60 / esc.junctional) {
          ventDepol(t, 'junctional', { escape: true, retrogradeP: esc.retrogradeP ? 'after' : 'none' });
        } else if (esc.ventricularEnabled && esc.ventricular > 0 && since >= 60 / esc.ventricular) {
          ventDepol(t, 'ventricular', { escape: true, focus: esc.ventricularFocus, ectopic: false });
        }
      }
    }
  }

  return { atrial, ventricular, spikes, segments: segs, tStart, tEnd };
}

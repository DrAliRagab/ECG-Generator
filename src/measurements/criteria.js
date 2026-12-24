// "What this tracing was built with": plain-language findings read from the generator's own model
// (ecg.sim.segments: the fully merged heart + rhythm for each time segment). Because they come from the
// model that drew the tracing, they always match it, for presets and custom ECGs alike.
//
// describeTracing(ecg) -> [ { label: '' | '0–6 s', groups: [ { name, items: [string] } ] } ]

import { ageProfiles } from '../engine/phys-profile.js';

const FD_TERR = {
  septal: 'septal', anteroseptal: 'anteroseptal', anterior: 'anterior', anterolateral: 'anterolateral',
  'extensive-anterior': 'extensive anterior', lateral: 'lateral', 'high-lateral': 'high lateral', inferior: 'inferior',
  inferolateral: 'inferolateral', inferoposterior: 'inferoposterior', posterior: 'posterior', 'right-ventricular': 'right ventricular',
};
const FD_FOCUS = (f) => (Array.isArray(f) ? f.map((x) => FD_FOCUS(x)).join('; ') : String(f || '')).replace(/-/g, ' ').replace(/\bLV\b/, 'left ventricle,').replace(/\bRV\b/, 'right ventricle,').replace(/\bRVOT\b/, 'right ventricular outflow tract').replace(/\bLVOT\b/, 'left ventricular outflow tract').replace(/,\s*$/, '').trim();
const FD_LEVEL = (v, max) => (typeof v === 'number' && max ? (v >= max * 0.75 ? 'marked' : v >= max * 0.4 ? 'moderate' : 'mild') : '');

const FD_CONDITIONS = {
  hyperkalemia: (v) => {
    const s = Math.min(4, Math.max(1, Number(v) || 1));
    return `Hyperkalaemia, stage ${s} of 4 (${['', 'peaked T waves', 'flattened P, wider QRS', 'no P waves, very wide QRS', 'sine-wave pattern'][Math.floor(s)]})`;
  },
  hypokalemia: () => 'Hypokalaemia (T flattening, ST depression, prominent U waves)',
  hypercalcemia: () => 'Hypercalcaemia (short ST segment and QT)',
  hypocalcemia: () => 'Hypocalcaemia (long ST segment, prolonged QT)',
  digoxin: () => 'Digoxin effect (scooped "reverse tick" ST depression)',
  tca: () => 'Tricyclic antidepressant toxicity (sodium-channel blockade: broad QRS, tall terminal R in aVR)',
  sodiumChannel: () => 'Sodium-channel blockade (broad QRS)',
  pericarditis: () => 'Acute pericarditis (diffuse concave ST elevation, PR depression)',
  lowVoltage: () => 'Low QRS voltage',
  alternans: () => 'Electrical alternans',
  peS1Q3T3: () => 'Right heart strain pattern (S1Q3T3), as in pulmonary embolism',
  brugada: (v) => `Brugada pattern type ${v === 2 ? '2 (saddleback)' : '1 (coved ST elevation in V1–V2)'}`,
  earlyRepolarization: () => 'Benign early repolarisation (J-point notching, concave ST elevation)',
  hypothermia: () => 'Hypothermia (Osborn / J waves, bradycardia, long QT)',
  arvc: () => 'Arrhythmogenic right ventricular cardiomyopathy (T inversion V1–V3, epsilon wave)',
  epsilon: () => 'Epsilon waves',
  dextrocardia: () => 'Dextrocardia',
  apicalHCM: () => 'Apical hypertrophic cardiomyopathy (giant precordial T inversion)',
  crochetage: () => 'Crochetage sign (notched inferior R waves, as in secundum ASD)',
  paediatric: () => 'Paediatric pattern (right-ventricular dominance, juvenile T waves)',
  bundgaard: () => 'Bundgaard pattern (widespread concave ST depression with a small notch on the ascending ST segment in V3–V5, ST elevation in aVR)',
  diffuseIschemia: (v) => `Diffuse subendocardial ischaemia${FD_LEVEL(v, 2.5) ? ` (${FD_LEVEL(v, 2.5)})` : ''}: widespread ST depression with ST elevation in aVR`,
  leftMain: (v) => `Left main / multivessel ischaemia pattern${FD_LEVEL(v, 2.5) ? ` (${FD_LEVEL(v, 2.5)})` : ''}: widespread ST depression, ST elevation in aVR`,
  wellens: (v) => `Wellens syndrome type ${v === 'A' ? 'A (biphasic T waves in V2–V3)' : 'B (deep symmetric T inversion in V2–V3)'}`,
  deWinter: () => 'De Winter T waves (upsloping ST depression with tall symmetric T waves)',
  raisedICP: () => 'Raised intracranial pressure (giant inverted "cerebral" T waves, long QT)',
  hypothyroid: () => 'Hypothyroidism (bradycardia, low voltage, flat T waves)',
  dextroAxis: () => 'Rightward axis shift',
};

const FD_STAGE = {
  hyperacute: (t) => `Hyperacute T waves in the ${t} leads (very early infarction)`,
  acute: (t) => `Acute ${t} STEMI (ST elevation with reciprocal change)`,
  evolving: (t) => `Evolving ${t} infarction (Q waves, ST elevation settling, T inversion)`,
  reperfused: (t) => `Reperfusion T waves in the ${t} leads (ST back near baseline, preserved R waves, biphasic or deeply inverted T waves)`,
  old: (t) => `Old ${t} infarction (pathological Q waves)`,
  ischemia: (t) => `${t[0].toUpperCase() + t.slice(1)} ischaemia (ST depression / T-wave inversion)`,
  aneurysm: (t) => `${t[0].toUpperCase() + t.slice(1)} left ventricular aneurysm (persistent ST elevation with Q waves)`,
};

function fdRhythm(r, heart, m, single, ev, age) {
  const out = [];
  const a = r.atrial, av = r.av, v = r.ventricular, pace = r.pacing;
  const vm = v.mechanism;
  const vName = {
    vt: `Monomorphic ventricular tachycardia, about ${Math.round(v.rate)} bpm`,
    'polymorphic-vt': `Polymorphic ventricular tachycardia, about ${Math.round(v.rate)} bpm`,
    torsades: `Torsades de pointes (twisting polymorphic VT), about ${Math.round(v.rate)} bpm`,
    bidirectional: `Bidirectional ventricular tachycardia, about ${Math.round(v.rate)} bpm`,
    vf: 'Ventricular fibrillation (no organised QRS complexes)',
    'ventricular-flutter': 'Ventricular flutter (sine-wave appearance, no distinct QRS or T)',
    asystole: a.mechanism === 'sinus' ? `Ventricular standstill (P-wave asystole): P waves at about ${Math.round(a.rate)}/min with no QRS complexes` : 'Asystole (no atrial or ventricular activity)',
    aivr: `Accelerated idioventricular rhythm, about ${Math.round(v.rate)} bpm`,
    junctional: (() => {
      const rt = Math.round(v.rate);
      const hk = Number((heart.conditions || {}).hyperkalemia) || 0;
      if (hk >= 4) return `Sine-wave rhythm of severe hyperkalaemia (QRS and T merged into one wave, no P waves), about ${rt}/min`;
      const cx = (heart.conduction || {}).lbbb || (heart.conduction || {}).rbbb === true || hk >= 3 ? 'broad-complex' : 'narrow-complex';
      const kind = v.rate > 100 ? 'Junctional tachycardia' : v.rate >= 60 ? 'Accelerated junctional rhythm' : 'Junctional rhythm';
      // A re-entrant SVT is named only at rates where that is the usual reading; slower rhythms with the
      // same P-QRS relation are junctional rhythms
      if (v.retrogradeP === 'buried' && v.rate >= 140) return `Regular ${cx} tachycardia, about ${rt} bpm, with P waves hidden in the QRS (typical AVNRT pattern; pseudo-r′ in V1)`;
      if (v.retrogradeP === 'after' && v.rate >= 150) return `Regular ${cx} tachycardia, about ${rt} bpm, with retrograde P waves in the ST segment (orthodromic AVRT pattern)`;
      if (v.retrogradeP === 'after' || v.retrogradeP === 'before') return `${kind}, about ${rt} bpm, with retrograde P waves just ${v.retrogradeP} each QRS`;
      return `${kind}, about ${rt} bpm`;
    })(),
  }[vm];
  if (vName) {
    out.push(vName + (['vt', 'aivr', 'bidirectional'].includes(vm) && v.focus ? `; origin: ${FD_FOCUS(v.focus)}` : ''));
    if (['vt', 'polymorphic-vt', 'torsades', 'aivr', 'bidirectional', 'junctional'].includes(vm) && a.mechanism === 'sinus') out.push(`Sinus P waves continue independently (AV dissociation), atrial rate ${Math.round(a.rate)}/min`);
    if (['vf', 'ventricular-flutter', 'asystole'].includes(vm)) return out;
  }

  // atrial mechanism
  const rate = single && m.atrialRate ? m.atrialRate : Math.round(a.rate);
  if (!vName || a.mechanism !== 'sinus') {
    switch (a.mechanism) {
      case 'sinus': {
        const cd = heart.conditions || {};
        if ((Number(cd.hyperkalemia) || 0) >= 3) { out.push(`No visible P waves (sinoventricular rhythm of severe hyperkalaemia), ${m.ventricularRate ?? Math.round(a.rate)} bpm`); break; }
        if (pace && (pace.mode === 'AAI' || pace.mode === 'DDD') && pace.rate >= a.rate) break; // the atria are paced: described under pacing
        if (age) { out.push(`Sinus rhythm, ${rate} bpm`); break; }
        if (cd.paediatric) { out.push(`Sinus rhythm, ${rate} bpm (a normal rate for an infant)`); break; }
        if ((a.pause && a.pause.probability) || a.exitBlock) { out.push(`Sinus rhythm, underlying rate about ${Math.round(a.rate)} bpm`); break; }
        if (a.reentry && a.rate > 100) { out.push(`Sinus node re-entrant tachycardia, ${Math.round(a.rate)} bpm (abrupt onset, P waves identical to sinus P waves)`); break; }
        const kind = rate < 60 ? 'Sinus bradycardia' : rate > 100 ? 'Sinus tachycardia' : 'Sinus rhythm';
        out.push(`${kind}, ${rate} bpm${a.rsa >= 0.08 ? ', with marked respiratory sinus arrhythmia' : ''}`);
        break;
      }
      case 'fibrillation': out.push(`Atrial fibrillation: no P waves, ${a.fibAmplitude >= 0.1 ? 'coarse' : 'fine'} fibrillatory waves, irregularly irregular ventricular response (${pace && pace.mode && pace.mode !== 'none' ? `intrinsic rate about ${Math.round(av.afRate)}` : `mean about ${single && m.ventricularRate ? m.ventricularRate : Math.round(av.afRate)}`} bpm)`); break;
      case 'flutter': {
        const ratio = av.block === 'fixed' || av.block === 'high-grade' ? `${Math.max(1, av.ratio | 0)}:1` : av.block === 'variable' ? 'variable' : '2:1';
        out.push(`Atrial flutter (${a.flutterType || 'typical'}), flutter waves at ${Math.round(a.flutterRate)}/min with ${ratio} AV conduction`);
        break;
      }
      case 'ectopic': out.push(`${rate > 100 ? 'Ectopic atrial tachycardia' : 'Ectopic atrial rhythm'}, atrial rate ${rate}/min${a.pAxis !== null && a.pAxis !== undefined ? (a.pAxis < 0 || a.pAxis > 75 ? `, abnormal P axis (${a.pAxis}°)` : `, P waves similar to sinus (P axis ${a.pAxis}°)`) : ''}`); break;
      case 'mat': out.push(`Multifocal atrial tachycardia: at least three P-wave shapes, irregular rate about ${rate} bpm`); break;
      case 'wandering': out.push(`Wandering atrial pacemaker: changing P-wave shapes, about ${rate} bpm`); break;
      case 'none': {
        const e = r.escape;
        if (!vName) out.push(e.junctionalEnabled
          ? `Junctional escape rhythm, about ${Math.round(e.junctional)} bpm (narrow QRS, no preceding P waves${e.retrogradeP ? ', retrograde P waves' : ''})`
          : e.ventricularEnabled === false ? 'Pause: no atrial or ventricular activity (no escape rhythm)'
          : `Ventricular escape (idioventricular) rhythm, about ${Math.round(e.ventricular)} bpm (broad QRS, no P waves)`);
        else if (!(vm === 'junctional' && ['after', 'buried'].includes(v.retrogradeP))) out.push('No visible atrial activity');
        break;
      }
      default: break;
    }
  }
  if (a.pause && a.pause.probability) out.push(`Sinus pauses${a.pause.duration ? ` of about ${a.pause.duration} s` : ''}`);
  if (a.exitBlock) out.push('Sinoatrial exit block (dropped P waves)');

  // AV conduction
  if (!vName || vm === 'junctional') {
    const pr = Math.round(av.pr);
    switch (av.block) {
      case 'first': out.push(`First-degree AV block (PR ${pr} ms)`); break;
      case 'wenckebach': out.push('Second-degree AV block, Mobitz I (Wenckebach): progressive PR lengthening until a P wave is not conducted'); break;
      case 'mobitz2': out.push('Second-degree AV block, Mobitz II: constant PR with sudden non-conducted P waves'); break;
      case 'fixed': if (a.mechanism !== 'flutter') out.push(`${Math.max(1, av.ratio | 0)}:1 AV conduction (every ${ordinal(av.ratio | 0)} P wave conducted)`); break;
      case 'high-grade': if (a.mechanism !== 'flutter') out.push(`High-grade AV block, ${Math.max(1, av.ratio | 0)}:1`); break;
      case 'variable': if (a.mechanism !== 'flutter') out.push('Variable AV conduction'); break;
      case 'complete': {
        const e = r.escape;
        if (pace && pace.mode && pace.mode !== 'none' && !pace.captureFailure) { out.push('Underlying complete (third-degree) heart block; the ventricles are paced'); break; }
        const esc = e.junctionalEnabled ? `narrow junctional escape about ${Math.round(e.junctional)} bpm` : `broad ventricular escape about ${Math.round(e.ventricular)} bpm`;
        out.push(`Complete (third-degree) heart block: P waves and QRS complexes independent, ${esc}`);
        break;
      }
      default:
        if (a.mechanism !== 'fibrillation' && a.mechanism !== 'flutter' && a.mechanism !== 'none') {
          if (pr < 120 && !heart.conduction.wpw && !(heart.conditions || {}).paediatric) out.push(`Short PR interval (${pr} ms)`);
          else if (pr > 200) out.push(`Prolonged PR (${pr} ms)`);
        }
    }
    if (av.ashman) out.push('Ashman phenomenon (aberrant RBBB-type beat after a long–short cycle)');
  }

  // ectopy
  for (const [index, e] of (r.ectopy || []).entries()) {
    const type = { PVC: 'Premature ventricular complexes', PAC: 'Premature atrial complexes', PJC: 'Premature junctional complexes' }[e.type] || e.type;
    const pat = { bigeminy: 'in bigeminy', trigeminy: 'in trigeminy', quadrigeminy: 'in quadrigeminy', couplet: 'as couplets', run: 'with short runs', random: '(scattered)' }[e.pattern] || '';
    let extra = '';
    if (e.type === 'PAC' && ev) {
      if (ev.pacBlocked && !ev.pacConducted) extra = ', all non-conducted (early P wave in the T wave, no QRS, pause)';
      else if (ev.pacBlocked) extra = `, ${ev.pacBlocked} of them non-conducted`;
      if (ev.aberrantN && ev.aberrantN < ev.pacConducted) extra += `, ${ev.aberrantN} of them conducted with RBBB-type aberrancy`;
      else if (e.aberrancy === true || ev.aberrantN) extra += ', conducted with RBBB-type aberrancy';
    }
    if (e.type === 'PVC') {
      const origins = [...new Set(ev.pvcs.filter((v) => v.ectopyIndex === index).map((v) => v.focus))];
      if (!origins.length) { out.push('No PVC visible in this interval'); continue; }
      const multi = origins.length > 1;
      if (!multi && (e.multifocal || (Array.isArray(e.focus) && e.focus.length > 1))) extra = '; only one origin visible';
      out.push(`${multi ? 'Multifocal ' + type.toLowerCase() : type} ${pat}${extra}; origin${multi ? 's' : ''} ${FD_FOCUS(origins)}`.replace(/\s+;/, ';'));
    } else out.push(`${type} ${pat}${extra}`.trim());
  }

  // pacing
  if (pace && pace.mode && pace.mode !== 'none') {
    const desc = { AAI: 'atrial (AAI)', VVI: 'ventricular demand (VVI)', DDD: 'dual-chamber (DDD)', VOO: 'asynchronous ventricular (VOO)' }[pace.mode] || pace.mode;
    out.push(`Paced rhythm: ${desc} pacing at ${Math.round(pace.rate)}/min${pace.mode === 'DDD' ? `, AV delay ${pace.avDelay} ms` : ''}`);
    if (pace.captureFailure) out.push('Pacemaker failure to capture (spikes without a following complex)');
    if (pace.senseFailure) out.push('Pacemaker failure to sense (spikes falling regardless of intrinsic beats)');
  }
  return out;
}

function ordinal(n) { return n === 2 ? 'second' : n === 3 ? 'third' : n === 4 ? 'fourth' : `${n}th`; }

function fdHeart(h, r) {
  const cdn = h.conditions || {};
  const fastSVT = r && r.ventricular.mechanism === 'junctional' && r.ventricular.rate >= 140;
  const cond = [], hyp = [], isch = [], other = [];
  const c = h.conduction || {};
  if (c.mbbb) cond.push('Masquerading bundle branch block: RBBB pattern in V1 with LBBB-like limb leads');
  else {
    if (c.lbbb) cond.push('Left bundle branch block (broad QRS, dominant S in V1, broad notched R in I, aVL, V5–V6)');
    if (c.rbbb) cond.push(c.rbbb === 'incomplete' ? (cdn.tca || cdn.sodiumChannel ? 'Right ventricular conduction delay (terminal r′ in V1)' : (h.hypertrophy || {}).rvh ? 'Incomplete right bundle branch block (terminal conduction delay; with RV hypertrophy V1 shows a dominant R)' : 'Incomplete right bundle branch block (rSr′ in V1, QRS < 120 ms)') : 'Right bundle branch block (rsR′ in V1, wide slurred S in I and V6)');
  }
  if (c.lafb) cond.push('Left anterior fascicular block (left axis deviation, qR in aVL)');
  if (c.lpfb) cond.push('Left posterior fascicular block (right axis deviation)');
  if (c.ivcd) cond.push('Non-specific intraventricular conduction delay');
  if (c.wpw) cond.push(`Wolff–Parkinson–White pre-excitation: short PR and delta wave${typeof c.wpw === 'string' ? ` (accessory pathway: ${c.wpw.replace(/-/g, ' ')})` : ''}`);
  if (c.rbbb && c.lafb && !c.mbbb) cond.push('Together these form a bifascicular block');

  const y = h.hypertrophy || {};
  if (y.lvh) hyp.push(`Left ventricular hypertrophy (increased voltage)${y.lvhStrain ? ' with strain pattern (lateral ST depression and T inversion)' : ''}`);
  if (y.rvh && !cdn.paediatric) hyp.push(`Right ventricular hypertrophy (right axis, dominant R in V1)${y.rvhStrain ? ' with RV strain (T inversion V1–V3 and inferior leads)' : ''}`);
  else if (y.rvhStrain) hyp.push('Right ventricular strain pattern without hypertrophy (T inversion V1–V3 and inferior leads), as in acute RV pressure overload such as pulmonary embolism');
  if (y.septal) hyp.push('Septal hypertrophy (deep narrow septal Q waves)');
  if (y.lae) hyp.push('Left atrial enlargement (broad notched P in II, biphasic P in V1)');
  if (y.rae) hyp.push('Right atrial enlargement (tall peaked P in II)');

  for (const inf of h.infarcts || []) {
    const t = FD_TERR[inf.territory] || String(inf.territory || '').replace(/-/g, ' ');
    const stage = inf.stage || 'acute'; // same default as buildSupraventricular
    const f = FD_STAGE[stage] || ((x) => `${x} infarction (${stage})`);
    const chest = ['anteroseptal', 'anterior'].includes(inf.territory);
    if (inf.pseudo) other.push(`Pseudo-infarct pattern (${chest ? 'QS complexes in V1–V2' : `Q waves in the ${t} leads`} without infarction)`);
    // a small old anterior scar leaves small r waves, not Q waves
    else if (inf.stage === 'old' && chest && (inf.size ?? 1) < 0.4) other.push('Poor R-wave progression (r of 3 mm or less in V3, late transition)');
    else isch.push(f(t));
  }
  if (h.st && h.st.vector) {
    const vs = Array.isArray(h.st.vector) ? h.st.vector : [h.st.vector];
    const up = vs.some((x) => (x.mv ?? 0) > 0), down = vs.some((x) => (x.mv ?? 0) < 0);
    isch.push(Array.isArray(h.st.vector) ? 'Regional ST-segment shift (elevation in the leads facing it, depression in the opposite leads)' : up && down ? 'Regional ST elevation with ST depression elsewhere' : down ? 'Regional ST depression' : 'Regional ST elevation');
  }

  for (const [k, val] of Object.entries(h.conditions || {})) {
    if (!val) continue;
    const f = FD_CONDITIONS[k];
    if (k === 'diffuseIschemia' && fastSVT) { other.push('Rate-related ST depression (widespread, with slight ST elevation in aVR)'); continue; }
    (['diffuseIschemia', 'leftMain', 'wellens', 'deWinter'].includes(k) ? isch : other).push(f ? f(val) : k);
  }
  if (h.qt && h.qt.qtc && h.qt.qtc >= 470 && !(h.conditions || {}).hypothermia && !(h.conditions || {}).raisedICP) other.push(`Long QT (QTc set to about ${h.qt.qtc} ms)`);
  if (h.qt && h.qt.qtc && h.qt.qtc <= 340) other.push(`Short QT (QTc set to about ${h.qt.qtc} ms)`);
  return { cond, hyp, isch, other };
}

/** Plain-language list of what the tracing contains, grouped, per time segment when there are several. */
export function describeTracing(ecg) {
  const segs = (ecg.sim && ecg.sim.segments) || [];
  const m = ecg.measurements || {};
  const fmtS = (x) => (Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1));
  const single = segs.length <= 1;
  const result = [];
  segs.forEach((sg) => {
    const start = Math.max(0, sg.start ?? 0), end = Math.min(ecg.duration, sg.end ?? ecg.duration);
    if (end <= start) return;
    const groups = [];
    const segIdx = segs.indexOf(sg);
    const inWin = (x) => x.t >= start && x.t < end && (x.seg === undefined || x.seg === segIdx);
    const atr = ((ecg.sim && ecg.sim.atrial) || []).filter(inWin);
    const ven = ((ecg.sim && ecg.sim.ventricular) || []).filter(inWin);
    const ev = {
      pvcs: ven.filter((v) => v.kind === 'ventricular' && v.ectopic),
      pacBlocked: atr.filter((a) => a.kind === 'pac' && a.conducted === false).length,
      pacConducted: atr.filter((a) => a.kind === 'pac' && a.conducted !== false).length,
      aberrant: ven.some((v) => v.kind === 'aberrant'),
      aberrantN: ven.filter((v) => v.kind === 'aberrant').length,
    };
    const profile = ecg.spec?.physiology;
    const age = ageProfiles[profile?.age];
    const rhythm = fdRhythm(sg.rhythm, sg.heart, m, single, ev, age);
    const h = fdHeart(sg.heart, sg.rhythm);
    if (age) {
      h.other = h.other.filter(s => !s.startsWith('Paediatric pattern'));
      h.other.unshift(`${age.label} teaching profile · reference rate ${age.hr.join('–')} bpm`);
    }
    if (profile?.habitus) h.other.push(`Simulated ${profile.habitus} body habitus`);
    if (profile?.orientation) h.other.push(`Frontal rotation ${profile.orientation}°`);
    if (profile?.qtAdaptation != null) h.other.push(`QT adaptation weight ${profile.qtAdaptation}`);
    if (profile?.ischaemia) h.isch.push(`Simulated lateral ischaemia: ${profile.ischaemia} over the recording`);
    if (profile?.preExciteEvery && sg.heart.conduction.wpw && !['fibrillation','flutter'].includes(sg.rhythm.atrial.mechanism)) {
      h.cond = h.cond.filter(s => !s.startsWith('Wolff'));
      h.cond.push(`Intermittent pre-excitation: ${ven.filter(v => v.preexcitation > 0).length} pre-excited activations`);
    }
    if (profile?.blockRate && !sg.heart.conduction.rbbb && !sg.heart.conduction.lbbb) {
      const n = ven.filter(v => v.kind === 'conducted' && 60/v.rr >= profile.blockRate).length;
      h.cond.push(`Rate-dependent ${profile.blockSide || 'RBBB'} at ≥${profile.blockRate} bpm: ${n} affected beats`);
    }
    if (profile?.fusionShare && ven.some(v => v.kind === 'fusion')) h.cond.push(`Ventricular contribution to fusion: ${Math.round(profile.fusionShare * 100)}%`);
    if (profile?.trackingLimit && sg.rhythm.pacing.mode === 'DDD') h.cond.push(`DDD tracking ceiling ${profile.trackingLimit} bpm`);
    if (profile?.pacingSite && ven.some(v => v.kind === 'paced')) h.cond.push(`Ventricular pacing from ${profile.pacingSite}`);
    if (ven.some(v => v.unsensed)) h.cond.push('Ventricular undersensing');
    // Axis: from the measured frontal QRS axis, when it is abnormal and the rhythm has organised QRS complexes
    const ax = m.qrsAxis;
    if (!age && single && typeof ax === 'number' && !['vf', 'ventricular-flutter', 'asystole'].includes(sg.rhythm.ventricular.mechanism)) {
      const a = ((ax + 180) % 360 + 360) % 360 - 180;
      let axTxt = '';
      if (a <= -90 || a > 180) axTxt = `Extreme axis deviation ("northwest" axis, ${Math.round(ax)}°)`;
      else if (a < -30) axTxt = `Left axis deviation (QRS axis ${Math.round(ax)}°)`;
      else if (a > 90) axTxt = `Right axis deviation (QRS axis ${Math.round(ax)}°)`;
      if (axTxt && !h.cond.some((c) => /axis deviation/.test(c)) && !h.hyp.some((c) => /right axis/.test(c))) h.axis = axTxt;
    }
    if (rhythm.length) groups.push({ name: 'Rhythm', items: rhythm });
    if (h.axis) groups.push({ name: 'Axis', items: [h.axis] });
    if (h.cond.length) groups.push({ name: 'Conduction', items: h.cond });
    if (h.hyp.length) groups.push({ name: 'Chambers', items: h.hyp });
    if (h.isch.length) groups.push({ name: 'Ischaemia / infarction', items: h.isch });
    if (h.other.length) groups.push({ name: 'Other findings', items: h.other });
    result.push({ label: single ? '' : `${fmtS(start)}–${fmtS(end)} s`, groups });
  });
  // A group that is the same in every segment (e.g. a long QT before and during torsades) is listed once
  if (result.length > 1) {
    const key = (g) => g.name + '|' + g.items.join('|');
    const common = result[0].groups.filter((g) => result.every((sg) => sg.groups.some((x) => key(x) === key(g))));
    if (common.length) {
      for (const sg of result) sg.groups = sg.groups.filter((g) => !common.some((c) => key(c) === key(g)));
      result.unshift({ label: 'Throughout', groups: common });
    }
  }
  // Lead problems apply to the whole recording
  const lr = ecg.spec && ecg.spec.leadReversal;
  if (lr && lr !== 'none' && result.length) {
    const txt = { 'LA-RA': 'Limb lead reversal: left and right arm electrodes swapped (inverted I, P and QRS; aVR and aVL exchanged)', 'LA-LL': 'Limb lead reversal: left arm and left leg electrodes swapped', 'V1V2-high': 'V1–V2 electrodes placed too high (rSr′ and inverted P in V1–V2)' }[lr] || `Lead misplacement (${lr})`;
    result[result.length - 1].groups.push({ name: 'Recording', items: [txt] });
  }
  const recording = ecg.spec?.recording;
  if (recording && result.length) {
    const {contact,electrode,movement,placement,start=0,end=ecg.duration} = recording;
    const items = [];
    if (placement) items.push(`Chest placement: ${placement}`);
    if (contact) items.push(`${electrode} contact: ${contact} (${start}–${end} s)`);
    if (movement) items.push(`${movement} artefact (${start}–${end} s)`);
    if (recording.gainError) items.push(`Input calibration ×${recording.gainError} (paper scale unchanged)`);
    if (recording.offset) items.push(`Baseline offset ${recording.offset} mV`);
    if (recording.clip) items.push(`Input clipping at ±${recording.clip} mV`);
    if (recording.highPass) items.push(`High-pass filter ${recording.highPass} Hz`);
    if (recording.lowPass) items.push(`Low-pass filter ${recording.lowPass} Hz`);
    if (items.length) result[result.length-1].groups.push({name:'Recording effects',items});
  }
  const noise = ecg.spec && ecg.spec.noise;
  if (noise && (noise.powerline || noise.motion || noise.tremor || noise.muscle >= 0.03 || noise.baseline >= 0.05) && result.length) {
    const parts = [noise.powerline && 'mains (50/60 Hz) interference', noise.motion && 'motion artefact', noise.tremor && 'tremor artefact',
      noise.muscle >= 0.03 && 'muscle (EMG) artefact, as with shivering', noise.baseline >= 0.05 && 'baseline wander'].filter(Boolean);
    const last = result[result.length - 1].groups;
    const rec = last.find((g) => g.name === 'Recording');
    const item = `Artefact: ${parts.join(', ')}`;
    if (rec) rec.items.push(item); else last.push({ name: 'Recording', items: [item] });
  }
  return result;
}

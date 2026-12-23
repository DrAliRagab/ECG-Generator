// Named starting points. Every preset is just a spec, so presets can be combined or edited
// (e.g. take "Acute inferior STEMI" and add `av.block: 'wenckebach'`).

import { DIAGNOSES } from './litfl.js';

// Stable ids outlive revisions. Increment only the affected entry when its
// teaching content, simulation or paper defaults change. Legacy saves are v1.
const presetRevisions = new Map([
  ['af-slow',2], ['pacing-fail-capture',2], ['nsvt',2], ['pvc-couplet',2], ['pvc-multifocal',2],
  ['pvc-interpolated',2], ['r-on-t',2],
]);
const P = (id, name, category, spec, display = {}, description = '') => ({
  id, version:presetRevisions.get(id) ?? 1, name, category, spec, display, description,
});

export const PRESETS = [
  // ------------------------------------------------------------------ Normal & sinus
  P('normal', 'Normal sinus rhythm', 'Sinus', { rhythm: { atrial: { rate: 72 } } }),
  P('sinus-brady', 'Sinus bradycardia', 'Sinus', { rhythm: { atrial: { rate: 46 } } }),
  P('sinus-tachy', 'Sinus tachycardia', 'Sinus', { rhythm: { atrial: { rate: 125, rsa: 0.01 } }, heart: { qrs: { axis: 70 } } }),
  P('sinus-arrhythmia', 'Sinus arrhythmia (respiratory)', 'Sinus', { rhythm: { atrial: { rate: 66, rsa: 0.16, respRate: 11 } } }),
  P('sinus-pause', 'Sinus pause / arrest with junctional escape', 'Sinus', { rhythm: { atrial: { rate: 70, pause: { probability: 0.12, duration: 2.2 } } } }, { layout: 'strip', rowDuration: 10 }),
  P('sa-exit-block', 'SA exit block (2nd degree type II)', 'Sinus', { rhythm: { atrial: { rate: 80, exitBlock: 4, rsa: 0.005, variability: 0.004 }, escape: { junctional: 36 } } }),

  // ------------------------------------------------------------------ Atrial
  P('af', 'Atrial fibrillation (controlled)', 'Atrial', { rhythm: { atrial: { mechanism: 'fibrillation' }, av: { afRate: 85 } } }),
  P('af-rvr', 'Atrial fibrillation with rapid ventricular response', 'Atrial', { rhythm: { atrial: { mechanism: 'fibrillation', fibAmplitude: 0.05 }, av: { afRate: 150 } } }),
  P('af-coarse', 'Coarse atrial fibrillation', 'Atrial', { rhythm: { atrial: { mechanism: 'fibrillation', fibAmplitude: 0.16, fibFrequency: 5.5 }, av: { afRate: 95 } } }),
  P('af-slow', 'Atrial fibrillation with slow ventricular response', 'Atrial', { rhythm: { atrial: { mechanism: 'fibrillation', fibAmplitude: 0.06 }, av: { afRate: 46, afIrregularity: 0.18 }, escape: { junctional: 32 } } }),
  P('flutter-2to1', 'Atrial flutter with 2:1 block', 'Atrial', { heart: { t: { amplitude: 0.55 } }, rhythm: { atrial: { mechanism: 'flutter', flutterRate: 300, flutterAmplitude: 0.32 }, av: { block: 'fixed', ratio: 2 } } }),
  P('flutter-4to1', 'Atrial flutter with 4:1 block', 'Atrial', { rhythm: { atrial: { mechanism: 'flutter', flutterRate: 300 }, av: { block: 'fixed', ratio: 4 } } }),
  P('flutter-variable', 'Atrial flutter with variable block', 'Atrial', { rhythm: { atrial: { mechanism: 'flutter', flutterRate: 290 }, av: { block: 'variable' } } }),
  P('atrial-tachy', 'Focal atrial tachycardia', 'Atrial', { rhythm: { atrial: { mechanism: 'ectopic', rate: 165, pAxis: -60, rsa: 0, variability: 0.004 }, av: { pr: 150 } } }),
  P('atrial-tachy-block', 'Atrial tachycardia with 2:1 block (digoxin toxicity)', 'Atrial', { rhythm: { atrial: { mechanism: 'ectopic', rate: 190, pAxis: 70, rsa: 0, variability: 0.003 }, av: { block: 'fixed', ratio: 2 } }, heart: { conditions: { digoxin: true } } }),
  P('mat', 'Multifocal atrial tachycardia', 'Atrial', { rhythm: { atrial: { mechanism: 'mat', rate: 118 } } }),
  P('wap', 'Wandering atrial pacemaker', 'Atrial', { rhythm: { atrial: { mechanism: 'wandering', rate: 72 } } }, {}, 'Wandering atrial pacemaker: the pacemaker site shifts between the sinus node, the atria and the AV junction, so at least three P-wave shapes appear with slightly varying PR and P-P intervals at a rate below 100 bpm (above 100 bpm the same picture is multifocal atrial tachycardia). Usually benign.'),
  P('low-atrial', 'Ectopic (low) atrial rhythm', 'Atrial', { rhythm: { atrial: { mechanism: 'ectopic', rate: 68, pAxis: -65 }, av: { pr: 130 } } }, {}, 'Ectopic (low) atrial rhythm: a focus low in the atrium paces the heart at a normal rate. The atria are activated from below, so the P wave is inverted in II, III and aVF and upright in aVR, with a PR interval of 120 ms or a little more and a normal QRS.'),
  P('pacs', 'Sinus rhythm with PACs', 'Atrial', { rhythm: { ectopy: [{ type: 'PAC', pattern: 'random', probability: 0.22 }] } }),
  P('pac-bigeminy', 'Atrial bigeminy', 'Atrial', { rhythm: { ectopy: [{ type: 'PAC', pattern: 'bigeminy', coupling: 0.6 }] } }),
  P('blocked-pacs', 'Blocked (non-conducted) PACs', 'Atrial', { rhythm: { atrial: { rate: 70 }, ectopy: [{ type: 'PAC', pattern: 'random', probability: 0.25, coupling: 0.33 }] } }),
  P('pac-aberrant', 'PACs with aberrant (RBBB) conduction', 'Atrial', { rhythm: { atrial: { rate: 75 }, ectopy: [{ type: 'PAC', pattern: 'trigeminy', coupling: 0.48, aberrancy: true }] } }),

  // ------------------------------------------------------------------ Junctional / SVT
  P('junctional', 'Junctional escape rhythm', 'Junctional / SVT', { rhythm: { atrial: { mechanism: 'none' }, escape: { junctional: 48, retrogradeP: true } } }),
  P('accel-junctional', 'Accelerated junctional rhythm', 'Junctional / SVT', { rhythm: { atrial: { mechanism: 'none' }, ventricular: { mechanism: 'junctional', rate: 85, retrogradeP: 'after' } } }),
  P('avnrt', 'SVT (typical AVNRT)', 'Junctional / SVT', { rhythm: { atrial: { mechanism: 'none' }, ventricular: { mechanism: 'junctional', rate: 180, retrogradeP: 'buried' } }, heart: { conditions: { diffuseIschemia: 0.5 } } }),
  P('avrt', 'SVT (orthodromic AVRT, retrograde P in ST)', 'Junctional / SVT', { rhythm: { atrial: { mechanism: 'none' }, ventricular: { mechanism: 'junctional', rate: 195, retrogradeP: 'after' } } }),
  P('pjcs', 'Premature junctional complexes', 'Junctional / SVT', { rhythm: { ectopy: [{ type: 'PJC', pattern: 'random', probability: 0.2, coupling: 0.7 }] } }),

  // ------------------------------------------------------------------ AV block
  P('avb1', 'First-degree AV block', 'AV block', { rhythm: { atrial: { rate: 68 }, av: { pr: 290, block: 'first' } } }),
  P('wenckebach', 'Second-degree AV block, Mobitz I (Wenckebach)', 'AV block', { rhythm: { atrial: { rate: 82, rsa: 0.005, variability: 0.004 }, av: { pr: 180, block: 'wenckebach', cycle: 4, increment: 110 } } }, { layout: 'strip' }),
  P('mobitz2', 'Second-degree AV block, Mobitz II', 'AV block', { rhythm: { atrial: { rate: 80, rsa: 0.005, variability: 0.004 }, av: { pr: 170, block: 'mobitz2', cycle: 4 }, escape: { junctional: 36 } }, heart: { conduction: { rbbb: true } } }),
  P('avb-2to1', '2:1 AV block', 'AV block', { rhythm: { atrial: { rate: 88, rsa: 0.005 }, av: { block: 'fixed', ratio: 2, pr: 190 } } }),
  P('high-grade', 'High-grade (advanced) AV block 3:1', 'AV block', { rhythm: { atrial: { rate: 96, rsa: 0.005 }, av: { block: 'high-grade', ratio: 3, pr: 190 }, escape: { junctional: 0, junctionalEnabled: false } } }),
  P('chb-narrow', 'Complete heart block, junctional escape', 'AV block', { rhythm: { atrial: { rate: 82 }, av: { block: 'complete' }, escape: { junctional: 44 } } }),
  P('chb-wide', 'Complete heart block, ventricular escape', 'AV block', { rhythm: { atrial: { rate: 76 }, av: { block: 'complete' }, escape: { junctionalEnabled: false, ventricular: 34, ventricularFocus: 'LV-apex' } } }),

  // ------------------------------------------------------------------ Ventricular ectopy & arrhythmias
  P('pvcs', 'Sinus rhythm with unifocal PVCs', 'Ventricular', { rhythm: { ectopy: [{ type: 'PVC', pattern: 'random', probability: 0.18, focus: 'RVOT' }] } }, { rhythmLeads: ['V1', 'II'] }),
  P('pvc-bigeminy', 'Ventricular bigeminy', 'Ventricular', { rhythm: { atrial: { rate: 70 }, ectopy: [{ type: 'PVC', pattern: 'bigeminy', focus: 'RVOT', coupling: 0.52 }] } }),
  P('pvc-trigeminy', 'Ventricular trigeminy', 'Ventricular', { rhythm: { ectopy: [{ type: 'PVC', pattern: 'trigeminy', focus: 'LV-lateral' }] } }),
  P('pvc-multifocal', 'Multifocal PVCs', 'Ventricular', { rhythm: { ectopy: [{ type: 'PVC', pattern: 'random', probability: 0.28, focus: ['RVOT', 'LV-apex', 'LV-lateral'], multifocal: true }] } }),
  P('pvc-couplet', 'PVC couplets', 'Ventricular', { rhythm: { ectopy: [{ type: 'PVC', pattern: 'couplet', probability: 0.15, focus: 'LV-apex' }] } }),
  P('pvc-interpolated', 'Interpolated PVCs', 'Ventricular', { rhythm: { atrial: { rate: 55 }, ectopy: [{ type: 'PVC', pattern: 'random', probability: 0.25, focus: 'RVOT', coupling: 0.45, interpolated: true }] } }),
  P('r-on-t', 'R-on-T PVC', 'Ventricular', { rhythm: { ectopy: [{ type: 'PVC', pattern: 'random', probability: 0.12, focus: 'LV-apex', coupling: 320 }] }, heart: { qt: { qtc: 470 } } }),
  P('nsvt', 'Non-sustained VT', 'Ventricular', { duration: 10, rhythm: { ectopy: [{ type: 'PVC', pattern: 'run', probability: 0.08, runLength: 6, runRate: 170, focus: 'LV-apex' }] } }, { layout: 'strip' }),
  P('vt', 'Monomorphic ventricular tachycardia', 'Ventricular', { rhythm: { atrial: { rate: 85 }, ventricular: { mechanism: 'vt', rate: 165, focus: 'LV-apex' } } }),
  P('vt-rvot', 'Monomorphic VT (RVOT, LBBB-inferior axis)', 'Ventricular', { rhythm: { atrial: { rate: 80 }, ventricular: { mechanism: 'vt', rate: 180, focus: 'RVOT' } } }),
  P('vt-fascicular', 'Fascicular VT (RBBB + left axis)', 'Ventricular', { rhythm: { atrial: { rate: 80 }, ventricular: { mechanism: 'vt', rate: 170, focus: 'LV-posterior-fascicle' } } }),
  P('vt-slow-capture', 'Slow VT with AV dissociation, capture & fusion beats', 'Ventricular', { rhythm: { atrial: { rate: 88 }, ventricular: { mechanism: 'vt', rate: 118, focus: 'LV-apex' } } }, { layout: 'strip', stripLeads: ['II', 'V1'] }),
  P('polymorphic-vt', 'Polymorphic VT', 'Ventricular', { rhythm: { ventricular: { mechanism: 'polymorphic-vt', rate: 220 } } }, { layout: 'strip' }),
  P('torsades', 'Torsades de pointes', 'Ventricular', { duration: 10, segments: [{ duration: 3.5, heart: { qt: { qtc: 560 } }, rhythm: { atrial: { rate: 62 }, ectopy: [{ type: 'PVC', pattern: 'random', probability: 0.3, coupling: 0.6 }] } }, { duration: 6.5, heart: { qt: { qtc: 560 } }, rhythm: { ventricular: { mechanism: 'torsades', rate: 235 } } }] }, { layout: 'strip' }),
  P('vf-coarse', 'Ventricular fibrillation (coarse)', 'Ventricular', { rhythm: { ventricular: { mechanism: 'vf', vfAmplitude: 0.55 } }, noise: { baseline: 0.05 } }, { layout: 'strip' }),
  P('vf-fine', 'Ventricular fibrillation (fine)', 'Ventricular', { rhythm: { ventricular: { mechanism: 'vf', vfAmplitude: 0.18 } } }, { layout: 'strip' }),
  P('v-flutter', 'Ventricular flutter', 'Ventricular', { rhythm: { ventricular: { mechanism: 'ventricular-flutter', rate: 290 } } }, { layout: 'strip' }),
  P('vt-to-vf', 'VT degenerating into VF', 'Ventricular', { duration: 12, segments: [{ duration: 5, rhythm: { ventricular: { mechanism: 'vt', rate: 190, focus: 'LV-apex' } } }, { duration: 7, rhythm: { ventricular: { mechanism: 'vf', vfAmplitude: 0.5 } } }] }, { layout: 'strip', rowDuration: 12 }),
  P('aivr', 'Accelerated idioventricular rhythm', 'Ventricular', { segments: [
    { duration: 3.2, rhythm: { atrial: { rate: 70 } } },
    { duration: 6.8, rhythm: { atrial: { rate: 70 }, ventricular: { mechanism: 'aivr', rate: 84, focus: 'RVOT' } } },
  ] }),
  P('idioventricular', 'Idioventricular rhythm', 'Ventricular', { rhythm: { atrial: { mechanism: 'none' }, escape: { junctionalEnabled: false, ventricular: 36 } } }),
  P('asystole', 'Asystole', 'Ventricular', { rhythm: { atrial: { mechanism: 'none' }, ventricular: { mechanism: 'asystole' } }, noise: { baseline: 0.06 } }, { layout: 'strip' }, 'Asystole: no atrial or ventricular electrical activity, only a flat or slowly wandering baseline. A cardiac-arrest rhythm that is not shockable. Check the leads, the gain and a second lead to exclude fine VF or a disconnected electrode.'),
  P('p-wave-asystole', 'Ventricular standstill (P-wave asystole)', 'Ventricular', { rhythm: { atrial: { rate: 75 }, ventricular: { mechanism: 'asystole' } } }, { layout: 'strip' }, 'Ventricular standstill (P-wave asystole): P waves continue at their own rate but no QRS complexes follow, because nothing conducts to the ventricles and no escape pacemaker fires. There is no cardiac output; it may respond to pacing.'),

  // ------------------------------------------------------------------ Pacing
  P('paced-aai', 'Atrial paced rhythm (AAI)', 'Pacing', { rhythm: { atrial: { rate: 50 }, pacing: { mode: 'AAI', rate: 70 } } }),
  P('paced-vvi', 'Ventricular paced rhythm (VVI)', 'Pacing', { rhythm: { atrial: { mechanism: 'fibrillation', fibAmplitude: 0.07 }, av: { afRate: 52, afIrregularity: 0.55 }, pacing: { mode: 'VVI', rate: 70 } } }),
  P('paced-ddd', 'Dual-chamber paced rhythm (DDD)', 'Pacing', { rhythm: { atrial: { rate: 50 }, av: { block: 'complete' }, escape: { junctional: 30 }, pacing: { mode: 'DDD', rate: 70, avDelay: 160 } } }),
  P('pacing-fail-capture', 'Pacemaker failure to capture', 'Pacing', { rhythm: { atrial: { rate: 75 }, av: { block: 'complete' }, escape: { junctionalEnabled: false, ventricular: 30 }, pacing: { mode: 'VVI', rate: 72, captureFailure: 0.4, ensureCaptureFailure: true } } }, { layout: 'strip' }),
  P('pacing-fail-sense', 'Pacemaker failure to sense (asynchronous)', 'Pacing', { rhythm: { atrial: { rate: 78 }, pacing: { mode: 'VOO', rate: 66 } } }, { layout: 'strip' }),

  // ------------------------------------------------------------------ Conduction
  P('rbbb', 'Right bundle branch block', 'Conduction', { heart: { conduction: { rbbb: true } } }),
  P('irbbb', 'Incomplete RBBB', 'Conduction', { heart: { conduction: { rbbb: 'incomplete' } } }),
  P('lbbb', 'Left bundle branch block', 'Conduction', { heart: { conduction: { lbbb: true }, qrs: { axis: 15 } } }),
  P('lafb', 'Left anterior fascicular block', 'Conduction', { heart: { conduction: { lafb: true } } }),
  P('lpfb', 'Left posterior fascicular block', 'Conduction', { heart: { conduction: { lpfb: true } } }),
  P('bifascicular', 'Bifascicular block (RBBB + LAFB)', 'Conduction', { heart: { conduction: { rbbb: true, lafb: true } } }),
  P('trifascicular', 'RBBB + LAFB + 1st-degree AV block', 'Conduction', { heart: { conduction: { rbbb: true, lafb: true } }, rhythm: { av: { pr: 270, block: 'first' } } }),
  P('ivcd', 'Non-specific intraventricular conduction delay', 'Conduction', { heart: { conduction: { ivcd: true } } }),
  P('wpw', 'Wolff-Parkinson-White (left lateral pathway)', 'Conduction', { heart: { conduction: { wpw: 'left-lateral' } } }),
  P('wpw-posteroseptal', 'WPW (posteroseptal pathway)', 'Conduction', { heart: { conduction: { wpw: 'posteroseptal' } } }),
  P('lad', 'Left axis deviation', 'Conduction', { heart: { qrs: { axis: -40 } } }),
  P('rad', 'Right axis deviation', 'Conduction', { heart: { qrs: { axis: 120 } } }),

  // ------------------------------------------------------------------ Chamber enlargement
  P('lvh', 'Left ventricular hypertrophy (voltage)', 'Hypertrophy', { heart: { hypertrophy: { lvh: 1 }, qrs: { axis: 20 } } }),
  P('lvh-strain', 'LVH with strain pattern', 'Hypertrophy', { heart: { hypertrophy: { lvh: 1.3, lvhStrain: true, lae: true }, qrs: { axis: 0 } } }),
  P('rvh', 'Right ventricular hypertrophy', 'Hypertrophy', { heart: { hypertrophy: { rvh: 1, rvhStrain: true, rae: true } } }),
  P('lae', 'Left atrial enlargement (P mitrale)', 'Hypertrophy', { heart: { hypertrophy: { lae: true } } }),
  P('rae', 'Right atrial enlargement (P pulmonale)', 'Hypertrophy', { heart: { hypertrophy: { rae: true } } }),

  // ------------------------------------------------------------------ Ischaemia & infarction
  P('stemi-anterior', 'Acute anterior STEMI', 'Ischaemia', { heart: { infarcts: [{ territory: 'anterior', stage: 'acute' }] }, rhythm: { atrial: { rate: 88 } } }),
  P('stemi-anteroseptal', 'Acute anteroseptal STEMI', 'Ischaemia', { heart: { infarcts: [{ territory: 'anteroseptal', stage: 'acute' }] } }),
  P('stemi-extensive-anterior', 'Acute extensive anterior STEMI (proximal LAD)', 'Ischaemia', { heart: { infarcts: [{ territory: 'extensive-anterior', stage: 'acute', size: 1.2 }] }, rhythm: { atrial: { rate: 96 } } }),
  P('stemi-lateral', 'Acute lateral STEMI', 'Ischaemia', { heart: { infarcts: [{ territory: 'lateral', stage: 'acute' }] } }),
  P('stemi-high-lateral', 'Acute high lateral STEMI', 'Ischaemia', { heart: { infarcts: [{ territory: 'high-lateral', stage: 'acute' }] } }),
  P('stemi-inferior', 'Acute inferior STEMI', 'Ischaemia', { heart: { infarcts: [{ territory: 'inferior', stage: 'acute' }] }, rhythm: { atrial: { rate: 62 } } }),
  P('stemi-inferoposterior', 'Acute inferoposterior STEMI', 'Ischaemia', { heart: { infarcts: [{ territory: 'inferoposterior', stage: 'acute' }] } }),
  P('stemi-posterior', 'Acute posterior STEMI', 'Ischaemia', { heart: { infarcts: [{ territory: 'posterior', stage: 'acute', qWaves: true }] } }),
  P('stemi-inferior-chb', 'Inferior STEMI with complete heart block', 'Ischaemia', { heart: { infarcts: [{ territory: 'inferior', stage: 'acute' }] }, rhythm: { atrial: { rate: 78 }, av: { block: 'complete' }, escape: { junctional: 42 } } }),
  P('hyperacute-t', 'Hyperacute T waves (early anterior MI)', 'Ischaemia', { heart: { infarcts: [{ territory: 'anterior', stage: 'hyperacute' }] } }),
  P('evolving-anterior', 'Evolving anterior MI (Q waves, T inversion)', 'Ischaemia', { heart: { infarcts: [{ territory: 'anterior', stage: 'evolving' }] } }),
  P('old-inferior', 'Old inferior MI (pathological Q waves)', 'Ischaemia', { heart: { infarcts: [{ territory: 'inferior', stage: 'old' }] } }, {}, 'Old inferior infarction: pathological Q waves (at least 40 ms wide or a quarter of the R wave deep) in II, III and aVF, often with left axis deviation, and no acute ST elevation. A Q wave in lead III alone is a normal variant.'),
  P('old-anterior', 'Old anterior MI (poor R-wave progression)', 'Ischaemia', { heart: { infarcts: [{ territory: 'anteroseptal', stage: 'old' }] } }, {}, 'Old anterior infarction: QS complexes (loss of the R wave) in V1-V3 with the R wave returning late, in V4, and no acute ST elevation.'),
  P('nstemi', 'Subendocardial ischaemia (ST depression)', 'Ischaemia', { heart: { infarcts: [{ territory: 'anterolateral', stage: 'ischemia' }] }, rhythm: { atrial: { rate: 98 } } }),
  P('left-main', 'Diffuse ST depression with STE in aVR (left main / 3-vessel)', 'Ischaemia', { heart: { conditions: { leftMain: 1.2 } }, rhythm: { atrial: { rate: 105 } } }),
  P('wellens-a', "Wellens' syndrome type A", 'Ischaemia', { heart: { conditions: { wellens: 'A' } } }),
  P('wellens-b', "Wellens' syndrome type B", 'Ischaemia', { heart: { conditions: { wellens: 'B' } } }),
  P('de-winter', 'de Winter T waves', 'Ischaemia', { heart: { conditions: { deWinter: true } }, rhythm: { atrial: { rate: 85 } } }),
  P('stemi-lbbb', 'LBBB with concordant ST elevation (Sgarbossa)', 'Ischaemia', { heart: { conduction: { lbbb: true }, qrs: { axis: -10 }, infarcts: [{ territory: 'inferolateral', stage: 'acute', size: 1.3 }] } }),

  // ------------------------------------------------------------------ Electrolytes, drugs, other
  P('hyperk-mild', 'Hyperkalaemia (peaked T waves)', 'Electrolytes & drugs', { heart: { conditions: { hyperkalemia: 1 } } }),
  P('hyperk-moderate', 'Hyperkalaemia (flat P, wide QRS)', 'Electrolytes & drugs', { heart: { conditions: { hyperkalemia: 2 } }, rhythm: { av: { pr: 230 } } }),
  P('hyperk-severe', 'Severe hyperkalaemia (no P, very wide QRS)', 'Electrolytes & drugs', { heart: { conditions: { hyperkalemia: 3 } }, rhythm: { atrial: { rate: 70 } } }),
  P('hyperk-sine', 'Hyperkalaemia – sine wave pattern', 'Electrolytes & drugs', { heart: { conditions: { hyperkalemia: 4 } }, rhythm: { atrial: { mechanism: 'none' }, ventricular: { mechanism: 'junctional', rate: 105 } } }),
  P('hypok', 'Hypokalaemia (flat T, prominent U)', 'Electrolytes & drugs', { heart: { conditions: { hypokalemia: 2 } } }),
  P('hyperca', 'Hypercalcaemia (short QT)', 'Electrolytes & drugs', { heart: { conditions: { hypercalcemia: 1 } } }),
  P('hypoca', 'Hypocalcaemia (long QT)', 'Electrolytes & drugs', { heart: { conditions: { hypocalcemia: 1 } } }),
  P('digoxin', 'Digoxin effect (reverse tick)', 'Electrolytes & drugs', { heart: { conditions: { digoxin: true } }, rhythm: { atrial: { mechanism: 'fibrillation', fibAmplitude: 0.04 }, av: { afRate: 70 } } }),
  P('lqts', 'Long QT', 'Electrolytes & drugs', { heart: { qt: { qtc: 540 }, t: { width: 1.25, amplitude: 0.8 } }, rhythm: { atrial: { rate: 62 } } }),
  P('short-qt', 'Short QT', 'Electrolytes & drugs', { heart: { qt: { qtc: 310 }, t: { amplitude: 1.9, width: 0.62 } } }),
  P('tca', 'Sodium-channel blockade (TCA overdose)', 'Electrolytes & drugs', { heart: { conditions: { tca: true }, qrs: { axis: 100 }, conduction: { rbbb: 'incomplete' } }, rhythm: { atrial: { rate: 122 } } }),

  P('pericarditis', 'Acute pericarditis', 'Other', { heart: { conditions: { pericarditis: true } }, rhythm: { atrial: { rate: 95 } } }),
  P('effusion', 'Pericardial effusion (low voltage, alternans)', 'Other', { heart: { conditions: { lowVoltage: 0.4, alternans: true } }, rhythm: { atrial: { rate: 112, rsa: 0.005 } } }),
  P('low-voltage', 'Low QRS voltage', 'Other', { heart: { conditions: { lowVoltage: 0.4 } } }),
  P('pe', 'Pulmonary embolism (S1Q3T3, sinus tachycardia)', 'Other', { heart: { conditions: { peS1Q3T3: true }, conduction: { rbbb: 'incomplete' }, qrs: { axis: 95 } }, rhythm: { atrial: { rate: 115 } } }),
  P('brugada1', 'Brugada pattern type 1', 'Other', { heart: { conditions: { brugada: 1 } } }),
  P('brugada2', 'Brugada pattern type 2 (saddleback)', 'Other', { heart: { conditions: { brugada: 2 } } }),
  P('early-repol', 'Benign early repolarisation', 'Other', { heart: { conditions: { earlyRepolarization: true }, t: { amplitude: 1.3 } }, rhythm: { atrial: { rate: 58 } } }),
  P('hypothermia', 'Hypothermia (Osborn waves)', 'Other', { heart: { conditions: { hypothermia: 1 } }, rhythm: { atrial: { rate: 42 }, escape: { junctional: 34 } }, noise: { muscle: 0.006 } }),
  P('arvc', 'ARVC (epsilon waves, T inversion V1-V3)', 'Other', { heart: { conditions: { arvc: true } } }),
  P('dextrocardia', 'Dextrocardia', 'Other', { heart: { conditions: { dextrocardia: true } } }),
  P('la-ra-reversal', 'Limb lead reversal (LA/RA)', 'Other', { leadReversal: 'LA-RA' }),
  P('artifact', 'Sinus rhythm with artifact (tremor, wander, mains hum)', 'Other', { noise: { baseline: 0.25, muscle: 0.03, powerline: 0.03, motion: 3 } }),
];

// ---- Merge the LITFL-aligned diagnosis catalogue: attach summary + source link to existing presets,
// and add new presets for diagnoses not yet covered.
for (const d of DIAGNOSES) {
  const source = { title: `LITFL ECG Library – ${d.title}`, url: d.url, license: 'CC BY-NC-SA 4.0' };
  if (d.base) {
    const p = PRESETS.find((x) => x.id === d.base);
    if (p && !p.summary) { p.summary = d.summary; p.source = source; }
  } else {
    PRESETS.push({ ...P(d.id, d.name, d.category, d.spec, d.display || {}), summary: d.summary, source });
  }
}

// A preset may also carry `features`: a short list of key ECG features shown under "About this ECG".
// Only add lists written for this project (MIT): never copy or condense text from a third-party source.

export function getPreset(id) {
  return PRESETS.find((p) => p.id === id);
}

// A stale reference keeps its provenance through undo and re-saving, but it
// cannot attach the current catalogue entry's title or teaching material.
export function savedPreset(id,version=1) {
  if (!id) return null;
  const current = getPreset(id);
  return current?.version===version ? current : {id,version};
}

// Keep the starting preset for the editor, but only attach its teaching material
// to the original case. A new seed or reordering JSON keys does not change it.
export function caseMetadata(preset, spec) {
  if (!preset) return { title: 'Synthetic ECG' };
  const canonical = ({ seed, duration = 10, fs = 1000, ...rest }) => JSON.stringify({ duration, fs, ...rest }, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
  if (!preset.spec || canonical(spec) !== canonical(preset.spec)) return { title: 'Custom ECG' };
  const { id, name, category, description, summary, source, features } = preset;
  return { title: name, presetId: id, presetVersion:preset.version, category, description,
    notes: summary || features ? { summary, source, features } : undefined };
}

export function presetCategories() {
  const out = {};
  for (const p of PRESETS) (out[p.category] ||= []).push(p);
  return out;
}

// Verification suite: node test/verify.mjs
import { DOWER, INVERSE_DOWER_PUBLISHED, LEADS } from '../src/engine/leads.js';
import { createECG, PRESETS, generateECG, renderSVG } from '../src/index.js';

let fails = 0, passes = 0;
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.log('FAIL', msg); } };

// 1. Dower matrix: its pseudo-inverse must equal the published inverse-Dower matrix
{
  const D = ['I', 'II', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((l) => DOWER[l]);
  const Dt = D[0].map((_, j) => D.map((r) => r[j]));
  const M = Dt.map((r) => Dt.map((c) => r.reduce((s, v, i) => s + v * c[i], 0)));
  const [a, b, c] = M[0], [d, e, f] = M[1], [g, h, i] = M[2];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  const inv = [[A, -(b * i - c * h), b * f - c * e], [B, a * i - c * g, -(a * f - c * d)], [C, -(a * h - b * g), a * e - b * d]].map((r) => r.map((v) => v / det));
  const P = inv.map((r) => Dt[0].map((_, k) => r.reduce((s, v, j) => s + v * Dt[j][k], 0)));
  let maxErr = 0;
  for (let r = 0; r < 3; r++) for (let k = 0; k < 8; k++) maxErr = Math.max(maxErr, Math.abs(P[r][k] - INVERSE_DOWER_PUBLISHED[r][k]));
  ok(maxErr < 0.0015, `pinv(Dower) vs published inverse Dower, max err ${maxErr}`);
}

// 2. Einthoven & Goldberger identities hold on a clean signal
{
  const e = generateECG({ seed: 3, noise: false });
  const L = e.leads;
  let m1 = 0, m2 = 0;
  for (let i = 0; i < L.I.length; i++) {
    m1 = Math.max(m1, Math.abs(L.I[i] + L.III[i] - L.II[i]));
    m2 = Math.max(m2, Math.abs(L.aVR[i] + L.aVL[i] + L.aVF[i]));
  }
  ok(m1 < 1e-4, `Einthoven I + III = II (max ${m1})`);
  ok(m2 < 1e-4, `aVR + aVL + aVF = 0 (max ${m2})`);
}
// ... and still hold with electrode-level artifacts
{
  const e = generateECG({ seed: 3, noise: { baseline: 0.3, muscle: 0.03 } });
  const L = e.leads;
  let m1 = 0;
  for (let i = 0; i < L.I.length; i++) m1 = Math.max(m1, Math.abs(L.I[i] + L.III[i] - L.II[i]));
  ok(m1 < 1e-4, `Einthoven holds with artifacts (max ${m1})`);
}

// 3. Determinism by seed
{
  const a = createECG({ preset: 'af', seed: 99 }).svg;
  const b = createECG({ preset: 'af', seed: 99 }).svg;
  const c = createECG({ preset: 'af', seed: 100 }).svg;
  ok(a === b, 'same seed → identical SVG');
  ok(a !== c, 'different seed → different SVG');
}

// 4. Every preset renders, with finite samples, in every layout
for (const p of PRESETS) {
  const { ecg, svg } = createECG({ preset: p.id, seed: 5 });
  const finite = LEADS.every((l) => ecg.leads[l].every(Number.isFinite));
  ok(finite, `${p.id}: finite samples`);
  ok(svg.startsWith('<svg') && svg.endsWith('</svg>') && !svg.includes('NaN'), `${p.id}: valid SVG`);
}
for (const layout of ['3x4', 'cabrera', '6x2', '12x1', 'strip']) {
  const { svg } = createECG({ preset: 'normal', layout, seed: 1, rhythmLeads: ['II', 'V1', 'V5'] });
  ok(svg.includes('<polyline') && !svg.includes('NaN'), `layout ${layout}`);
}

// 5. Physiology checks on measurements
const M = (id, extra) => createECG({ preset: id, seed: 11, ...extra }).ecg.measurements;
const within = (v, lo, hi) => v !== null && v >= lo && v <= hi;
const checks = [
  ['normal', (m) => within(m.ventricularRate, 66, 78) && m.pr === 160 && m.qrs === 90 && within(m.qrsAxis, 45, 75)],
  ['sinus-brady', (m) => m.ventricularRate < 50],
  ['sinus-tachy', (m) => m.ventricularRate > 115],
  ['af', (m) => m.pr === null && m.atrialRate > 300 && within(m.ventricularRate, 60, 110)],
  ['flutter-2to1', (m) => within(m.ventricularRate, 145, 155)],
  ['flutter-4to1', (m) => within(m.ventricularRate, 70, 80)],
  ['avb1', (m) => m.pr >= 280],
  ['avb-2to1', (m) => Math.abs(m.ventricularRate * 2 - m.atrialRate) < 6],
  ['chb-narrow', (m) => m.pr === null && m.ventricularRate < 50 && m.atrialRate > 70 && m.qrs < 110],
  ['chb-wide', (m) => m.qrs >= 140 && m.ventricularRate < 40],
  ['wenckebach', (m) => within(m.ventricularRate / m.atrialRate, 0.7, 0.8)],
  ['rbbb', (m) => m.qrs >= 120],
  ['lbbb', (m) => m.qrs >= 140],
  ['lafb', (m) => m.qrsAxis <= -45],
  ['lpfb', (m) => m.qrsAxis >= 100],
  ['rvh', (m) => m.qrsAxis >= 100],
  ['wpw', (m) => m.pr <= 120 && m.qrs >= 110],
  ['vt', (m) => m.ventricularRate > 140 && m.qrs >= 120],
  ['lqts', (m) => m.qtc >= 500],
  ['short-qt', (m) => m.qtc <= 340],
  ['hyperk-severe', (m) => m.qrs >= 150],
  ['paced-ddd', (m) => (m.beatCounts.paced || 0) >= 8],
  ['pvc-bigeminy', (m) => Math.abs((m.beatCounts.ventricular || 0) - (m.beatCounts.conducted || 0)) <= 1],
];
for (const [id, fn] of checks) {
  const m = M(id);
  ok(fn(m), `${id}: ${JSON.stringify(m)}`);
}

// 6. Lead-level morphology checks on clean beats
function peakIn(id, lead, fromMs, toMs, kind = 'max', extraSpec = {}) {
  const { ecg } = createECG({ preset: id, seed: 2, spec: { noise: false, ...extraSpec } });
  const b = ecg.beats.find((x) => x.t > 1 && (x.kind === 'conducted' || x.kind === 'junctional'));
  const a = ecg.leads[lead];
  const i0 = Math.round((b.t + fromMs / 1000) * ecg.fs), i1 = Math.round((b.t + toMs / 1000) * ecg.fs);
  let v = kind === 'max' ? -Infinity : Infinity;
  for (let i = i0; i <= i1; i++) v = kind === 'max' ? Math.max(v, a[i]) : Math.min(v, a[i]);
  return v;
}
ok(peakIn('stemi-inferior', 'III', 130, 160) > 0.25, 'inferior STEMI: ST elevation in III');
ok(peakIn('stemi-inferior', 'aVL', 130, 160, 'min') < -0.1, 'inferior STEMI: reciprocal ST depression in aVL');
ok(peakIn('stemi-anterior', 'V3', 130, 160) > 0.3, 'anterior STEMI: ST elevation in V3');
ok(peakIn('normal', 'aVR', 0, 100, 'min') < -0.5, 'normal: negative QRS in aVR');
ok(peakIn('normal', 'V1', 0, 100, 'min') < -0.6 && peakIn('normal', 'V6', 0, 100) > 0.8, 'normal: rS in V1, R in V6');
ok(peakIn('lbbb', 'V1', 0, 150, 'min') < -1.0 && peakIn('lbbb', 'V6', 0, 150, 'min') > -0.2, 'LBBB: deep QS V1, no septal q V6');
ok(peakIn('rbbb', 'V1', 90, 140) > 0.5, "RBBB: terminal R' in V1");
ok(peakIn('pericarditis', 'aVR', 130, 170, 'min') < -0.05 && peakIn('pericarditis', 'II', 130, 170) > 0.08, 'pericarditis: diffuse STE, STD aVR');
ok(peakIn('wpw', 'V1', 0, 120) > 0.6, 'WPW left lateral: dominant R in V1');
ok(peakIn('brugada1', 'V2', 95, 140) > 0.25, 'Brugada 1: J/ST elevation in V2');

// ---- LITFL diagnosis catalogue: every diagnosis page is covered, every entry is attributed
{
  const { DIAGNOSES } = await import('../src/litfl.js');
  const LITFL_SLUGS = ['accelerated-idioventricular-rhythm-aivr','accelerated-junctional-rhythm-ajr','anterior-myocardial-infarction-ecg-library','apical-hypertrophic-cardiomyopathy-ahc','arrhythmogenic-right-ventricular-cardiomyopathy-arvc','ashman-phenomenon','aslanger-pattern','atrial-flutter-ecg-library','atrial-fibrillation-ecg-library','premature-atrial-complex-pac','atrial-tachycardia-ecg-library','first-degree-heart-block-ecg-library','av-block-2nd-degree-mobitz-i-wenckebach-phenomenon','av-block-2nd-degree-mobitz-ii-hay-block','av-block-2nd-degree-fixed-ratio-blocks','av-block-2nd-degree-high-grade-av-block','av-block-3rd-degree-complete-heart-block','supraventricular-tachycardia-svt-ecg-library','pre-excitation-syndromes-ecg-library','ecg-axis-interpretation','idiopathic-fascicular-left-ventricular-tachycardia','benign-early-repolarisation-ecg-library','beta-blocker-and-calcium-channel-blocker-toxicity','bidirectional-ventricular-tachycardia-bvt-ecg-library','bifascicular-block-ecg-library','biventricular-hypertrophy-ecg-library','biatrial-enlargement-ecg-library','brugada-syndrome-ecg-library','bundgaard-syndrome','carbamazepine-cardiotoxicity-ecg-library','dilated-cardiomyopathy-dcm-ecg-library','hypertrophic-cardiomyopathy-hcm-ecg-library','restrictive-cardiomyopathy-ecg-library','ecg-in-chronic-obstructive-pulmonary-disease','crochetage-sign-ecg-library','delta-wave-ecg-library','de-winter-t-wave-ecg-library','dextrocardia-ecg-library','digoxin-effect-ecg-library','digoxin-toxicity-ecg-library','ecg-in-toxicology','ecg-findings-in-massive-pericardial-effusion','epsilon-wave-ecg-library','junctional-escape-rhythm-ecg-library','ventricular-escape-rhythm-ecg-library','fusion-beat-dressler-beat-ecg-library','hypercalcaemia-ecg-library','hyperkalaemia-ecg-library','hyperthyroidism-ecg-library','hypocalcaemia-ecg-library','hypokalaemia-ecg-library','hypomagnesaemia-ecg-library','hypothermia-ecg-library','hypothyroidism-ecg-library','interventricular-conduction-delay-qrs-widening','raised-intracranial-pressure-ecg-library','r-wave-peak-time-rwpt-ecg-library','jervell-and-lange-nielsen-syndrome','premature-junctional-complex-pjc','katz-wachtel-phenomenon','killer-ecg-patterns','kounis-syndrome','lateral-stemi-ecg-library','ecg-limb-lead-reversal-ecg-library','lead-reversal-left-arm-right-arm-ecg-library','left-atrial-enlargement-ecg-library','left-anterior-fascicular-block-lafb-ecg-library','left-axis-deviation-lad-ecg-library','left-bundle-branch-block-lbbb-ecg-library','sgarbossa-criteria-ecg-library','lmca-occlusion-st-elevation-in-avr','left-posterior-fascicular-block-lpfb-ecg-library','left-ventricular-aneursym-ecg-library','left-ventricular-hypertrophy-lvh-ecg-library','lenegre-lev-disease','lown-ganong-levine-syndrome','low-qrs-voltage-ecg-library','masquerading-bundle-branch-block-mbbb','ecg-motion-artefacts-ecg-library','multifocal-atrial-tachycardia-mat-ecg-library','myocardial-ischaemia-ecg-library','myocarditis-ecg-library','omi-replacing-the-stemi-misnomer','osborn-wave-j-wave-ecg-library','pacemaker-rhythms-normal-patterns','pacemaker-malfunction-ecg-library','paediatric-ecg-interpretation-ecg-library','pericarditis-ecg-library','polymorphic-vt-and-torsades-de-pointes-tdp','poor-r-wave-progression-prwp-ecg-library','posterior-myocardial-infarction-ecg-library','premature-ventricular-complex-pvc-ecg-library','ecg-changes-in-pulmonary-embolism','romano-ward-syndrome','short-qt-syndrome-ecg-library','quetiapine-toxicity-ecg-library','right-atrial-enlargement-ecg-library','right-axis-deviation-rad-ecg-library','right-bundle-branch-block-rbbb-ecg-library','right-ventricular-hypertrophy-rvh-ecg-library','right-ventricular-infarction-ecg-library','right-ventricular-outflow-tract-rvot-tachycardia','right-ventricular-strain-ecg-library','normal-sinus-rhythm-ecg-library','sinus-arrhythmia-ecg-library','sinus-bradycardia-ecg-library','sinus-node-dysfunction-sick-sinus-syndrome','sinoatrial-exit-block-ecg-library','sinus-tachycardia-ecg-library','tricyclic-overdose-sodium-channel-blocker-toxicity','high-lateral-stemi-ecg-library','inferior-stemi-ecg-library','tako-tsubo-cardiomyopathy-ecg-library','trifascicular-block-ecg-library','misplacement-of-v1-and-v2','ventricular-fibrillation-vf-ecg-library','ventricular-flutter-ecg-library','ventricular-tachycardia-monomorphic-ecg-library','vt-versus-svt-ecg-library','wellens-syndrome-ecg-library'];
  const covered = new Set(DIAGNOSES.map((d) => d.url.replace('https://litfl.com/', '').replace(/\/$/, '')));
  const missing = LITFL_SLUGS.filter((s) => !covered.has(s));
  ok(missing.length === 0, `LITFL catalogue covers all ${LITFL_SLUGS.length} diagnosis pages` + (missing.length ? ' — missing: ' + missing.join(', ') : ''));
  ok(DIAGNOSES.every((d) => d.summary && d.summary.length > 60 && d.summary.length < 600 && /^https:\/\/litfl\.com\//.test(d.url)), 'every diagnosis has a summary and a LITFL link');
  const withSrc = PRESETS.filter((p) => p.source);
  ok(withSrc.every((p) => p.summary && p.source.license === 'CC BY-NC-SA 4.0'), `${withSrc.length} presets carry summary + attribution`);
  const svg = createECG({ preset: 'brugada1', seed: 1 }).svg;
  ok(svg.includes('href="https://litfl.com/brugada-syndrome-ecg-library/"') && svg.includes('CC BY-NC-SA 4.0'), 'SVG embeds summary block with clickable source link');
  ok(!createECG({ preset: 'brugada1', seed: 1, notes: false }).svg.includes('litfl.com'), 'notes can be turned off');
  const a = createECG({ preset: 'ashman', seed: 7 }).ecg.measurements.beatCounts;
  ok((a.aberrant || 0) >= 1, 'Ashman: long-short cycles produce aberrant beats');
  ok(peakIn('osborn-wave', 'V4', 95, 135) > 0.3, 'Osborn wave: J-wave > 0.3 mV in V4');
}

// 7. Regression checks from the engine / renderer review
{
  const SEEDS = [1, 2, 3, 5, 7, 11, 42, 77];
  const run = (id, seed, extra = {}) => createECG({ preset: id, seed, ...extra }).ecg;

  // Einthoven / Goldberger must hold for EVERY preset on a clean signal (lead-local terms, pacing spikes)
  let worst = 0, worstId = '';
  for (const p of PRESETS) {
    const L = run(p.id, 4, { spec: { noise: false } }).leads;
    for (let i = 0; i < L.I.length; i += 3) {
      const d = Math.max(Math.abs(L.I[i] + L.III[i] - L.II[i]), Math.abs(L.aVR[i] + L.aVL[i] + L.aVF[i]));
      if (d > worst) { worst = d; worstId = p.id; }
    }
  }
  ok(worst < 1e-3, `Einthoven/Goldberger hold for all presets (worst ${worst.toFixed(4)} in ${worstId})`);

  // Ventricular bigeminy: one PVC per sinus beat with a compensatory pause, at about the sinus rate
  for (const seed of SEEDS) {
    const e = run('pvc-bigeminy', seed);
    const m = e.measurements;
    const v = e.beats.filter((b) => b.t >= 0 && b.t <= e.duration);
    let onT = 0;
    for (let i = 1; i < v.length; i++) if (v[i].kind === 'ventricular' && (v[i].t - v[i - 1].t) * 1000 < v[i - 1].qt) onT++;
    ok(within(m.ventricularRate, 62, 80) && onT === 0, `bigeminy seed ${seed}: rate ${m.ventricularRate}, ${onT} PVCs on T`);
  }

  // Random phenomena always show at least once in the window
  const shows = (id, test) => SEEDS.every((seed) => test(run(id, seed)));
  const count = (e, kind) => e.beats.filter((b) => b.t >= 0 && b.t <= e.duration && b.kind === kind).length;
  ok(shows('r-on-t', (e) => {
    const v = e.beats.filter((b) => b.t >= 0 && b.t <= e.duration);
    return v.some((b, i) => i > 0 && b.kind === 'ventricular' && (b.t - v[i - 1].t) * 1000 < v[i - 1].qt);
  }), 'R-on-T: a PVC lands inside the preceding QT for every seed');
  for (const id of ['pvcs', 'pvc-couplet', 'nsvt', 'pvc-interpolated', 'pvc-multifocal']) ok(shows(id, (e) => count(e, 'ventricular') >= 1), `${id}: ectopy visible for every seed`);
  ok(shows('pacs', (e) => e.sim.atrial.some((a) => a.kind === 'pac' && a.t >= 0 && a.t <= e.duration)), 'pacs: a PAC is visible for every seed');
  ok(shows('sinus-pause', (e) => {
    const v = e.beats.filter((b) => b.t >= 0 && b.t <= e.duration);
    return v.some((b, i) => i > 0 && b.t - v[i - 1].t > 1.3);
  }), 'sinus-pause: a pause is visible for every seed');
  ok(shows('fusion-beats', (e) => count(e, 'fusion') >= 1), 'fusion-beats: fusion visible for every seed');

  // AF: mean ventricular rate tracks av.afRate
  for (const [id, target] of [['af', 85], ['af-rvr', 150], ['af-coarse', 95]]) {
    let sum = 0;
    for (const seed of SEEDS) sum += run(id, seed, { duration: 30 }).measurements.ventricularRate;
    const mean = sum / SEEDS.length;
    ok(Math.abs(mean - target) / target < 0.1, `${id}: mean ventricular rate ${mean.toFixed(0)} vs target ${target}`);
  }

  // Pacemaker failure to capture: the ventricular escape focus limits the pause to its own interval
  ok(SEEDS.every((seed) => {
    const v = run('pacing-fail-capture', seed).beats;
    return v.every((b, i) => i === 0 || b.t - v[i - 1].t < 2.1);
  }), 'pacing-fail-capture: no pause longer than the escape interval');

  // Header values describe the tracing: QTc as requested, no PR during VT, QRS duration as drawn
  ok(M('normal').qtc === 410 && M('lqts').qtc === 540 && M('sinus-tachy').qtc === 410, 'reported QTc equals the requested QTc in regular rhythms');
  ok(M('vt').pr === null && M('vt-slow-capture').pr === null && M('hyperk-severe').pr === null, 'no PR interval for VT / absent P waves');
  const drawnQRS = (id) => {
    const e = run(id, 2, { spec: { noise: false } });
    const b = e.beats.find((x) => x.t > 1 && x.kind === 'conducted');
    const lead = ['I', 'II', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
    const slope = (i) => Math.hypot(...lead.map((l) => (e.leads[l][i + 1] - e.leads[l][i - 1]) * e.fs / 2));
    const i0 = Math.round((b.t - 0.06) * e.fs), i1 = Math.round((b.t + b.qrsDuration / 1000 + 0.06) * e.fs);
    let mx = 0;
    for (let i = i0; i <= i1; i++) mx = Math.max(mx, slope(i));
    let on = null, off = null;
    for (let i = i0; i <= i1; i++) if (slope(i) > 0.1 * mx) { if (on === null) on = i; off = i; }
    return { onset: (on / e.fs - b.t) * 1000, dur: off - on, reported: e.measurements.qrs };
  };
  for (const id of ['normal', 'rbbb', 'lbbb', 'wpw', 'wpw-posteroseptal', 'lafb']) {
    const q = drawnQRS(id);
    ok(Math.abs(q.onset) <= 12 && Math.abs(q.dur - q.reported) <= 22, `${id}: drawn QRS ${q.dur} ms from ${q.onset.toFixed(0)} ms vs reported ${q.reported} ms`);
  }
  ok(peakIn('lbbb', 'II', 0, 150) > 0.3, 'LBBB preset: lead II keeps a visible R wave');

  // Renderer: labels are painted over the traces, pattern ids differ between themes, bad leads are reported
  const svgA = createECG({ preset: 'normal', seed: 1 }).svg, svgB = createECG({ preset: 'normal', seed: 1, theme: 'green' }).svg;
  const idOf = (svg) => svg.match(/<pattern id="(ecgMinor[^"]*)"/)[1];
  ok(idOf(svgA) !== idOf(svgB), 'grid pattern ids are unique per theme (safe to inline several SVGs)');
  ok(svgA.lastIndexOf('<polyline') < svgA.indexOf('>V2</text>'), 'lead labels are drawn above the traces');
  let threw = '';
  try { createECG({ preset: 'normal', seed: 1, rhythmLeads: ['V7'] }); } catch (err) { threw = String(err.message); }
  ok(threw.includes('Unknown lead'), 'unknown lead name gives a clear error');
}

// ---- 8. Engine guarantees for ARBITRARY configurations (not just the presets) ---------------------
// Whatever a user asks for, the result must stay a physically and clinically coherent ECG.
{
  const G = (spec, seed = 7) => generateECG({ noise: false, seed, ...spec });
  const peaks = (e) => {
    let limb = 0, chest = 0, bad = false, ein = 0;
    const N = e.leads.I.length;
    for (const l of LEADS) {
      const a = e.leads[l];
      for (let i = 0; i < N; i++) {
        const v = a[i];
        if (!Number.isFinite(v)) bad = true;
        const m = Math.abs(v);
        if (l[0] === 'V') { if (m > chest) chest = m; } else if (m > limb) limb = m;
      }
    }
    for (let i = 0; i < N; i += 4) ein = Math.max(ein, Math.abs(e.leads.I[i] + e.leads.III[i] - e.leads.II[i]), Math.abs(e.leads.aVR[i] + e.leads.aVL[i] + e.leads.aVF[i]));
    return { limb, chest, bad, ein };
  };
  const adiff = (a, b) => { let d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  const sound = (name, e) => {
    const p = peaks(e);
    ok(!p.bad, name + ': every sample is finite');
    ok(p.ein < 1e-3, name + ': Einthoven and Goldberger relations hold');
    ok(p.limb <= 4.2 && p.chest <= 5.6, name + ': voltages stay within the physiological ceiling (limb ' + p.limb.toFixed(1) + ', chest ' + p.chest.toFixed(1) + ' mV)');
    return p;
  };

  // the requested QRS axis is the axis the limb leads actually show, all round the clock
  for (let ax = -180; ax < 180; ax += 15) {
    const e = G({ heart: { qrs: { axis: ax } } });
    sound('axis ' + ax, e);
    ok(adiff(e.measurements.qrsAxis, ax) <= 6, 'axis ' + ax + ': measured ' + e.measurements.qrsAxis);
    // and the trace agrees with the number: net QRS area in I and aVF has the sign the axis implies
    const b = e.beats.find((x) => x.t > 2 && x.kind === 'conducted');
    const area = (lead) => { let s = 0; for (let i = Math.round(b.t * e.fs); i < Math.round((b.t + 0.09) * e.fs); i++) s += e.leads[lead][i]; return s; };
    const drawn = Math.atan2(area('aVF') * 2 / Math.sqrt(3), area('I')) * 180 / Math.PI;
    ok(adiff(drawn, ax) <= 14, 'axis ' + ax + ': drawn QRS area gives ' + drawn.toFixed(0));
  }
  for (const rot of [-40, -20, 20, 40]) {
    const e = G({ heart: { qrs: { axis: 0, rotation: rot } } });
    ok(adiff(e.measurements.qrsAxis, 0) <= 6, 'rotation ' + rot + ' leaves the frontal axis where it was asked (' + e.measurements.qrsAxis + ')');
  }
  // axis deviation alone must not look like ischaemia: T stays upright in I and II
  for (const ax of [-60, -30, 0, 30, 60, 90, 120]) {
    const e = G({ heart: { qrs: { axis: ax } } });
    const b = e.beats.find((x) => x.t > 2 && x.kind === 'conducted');
    const tPeak = (lead) => { let m = 0; for (let i = Math.round((b.t + 0.2) * e.fs); i < Math.round((b.t + 0.38) * e.fs); i++) if (Math.abs(e.leads[lead][i]) > Math.abs(m)) m = e.leads[lead][i]; return m; };
    ok(tPeak('II') > 0.03 && tPeak('I') > -0.02, 'axis ' + ax + ': T wave stays upright in I/II (I ' + tPeak('I').toFixed(2) + ', II ' + tPeak('II').toFixed(2) + ')');
  }
  // normal voltages do not meet LVH criteria; left axis alone does not either
  {
    const sok = (spec) => { const e = G(spec); let s = 0, r = 0; for (let i = 0; i < e.leads.V1.length; i++) { s = Math.min(s, e.leads.V1[i]); r = Math.max(r, e.leads.V5[i], e.leads.V6[i]); } return r - s; };
    ok(sok({}) < 3.5, 'normal heart: Sokolow-Lyon ' + sok({}).toFixed(1) + ' mV < 3.5');
    ok(sok({ heart: { qrs: { axis: -40 } } }) < 3.5, 'left axis deviation alone is not voltage LVH');
    ok(sok({ heart: { hypertrophy: { lvh: 1 } } }) >= 3.5, 'LVH meets Sokolow-Lyon (' + sok({ heart: { hypertrophy: { lvh: 1 } } }).toFixed(1) + ' mV)');
  }

  // rate, PR and QTc come out as requested across the range
  for (const rate of [30, 40, 55, 75, 100, 130, 160, 190]) {
    const m = G({ rhythm: { atrial: { rate, rsa: 0, variability: 0 } } }).measurements;
    ok(Math.abs(m.ventricularRate - rate) <= Math.max(2, 0.04 * rate), 'sinus ' + rate + ': ventricular rate ' + m.ventricularRate);
    ok(Math.abs(m.atrialRate - rate) <= Math.max(2, 0.04 * rate), 'sinus ' + rate + ': atrial rate ' + m.atrialRate);
  }
  for (const qtc of [340, 380, 440, 500, 580]) for (const rate of [50, 75, 110]) {
    const m = G({ heart: { qt: { qtc } }, rhythm: { atrial: { rate, rsa: 0, variability: 0 } } }).measurements;
    ok(Math.abs(m.qtc - qtc) <= 3, 'QTc ' + qtc + ' at ' + rate + '/min: reported ' + m.qtc);
  }
  for (const pr of [120, 200, 280, 360]) ok(G({ rhythm: { av: { pr } } }).measurements.pr === pr, 'PR ' + pr + ' is reported as requested');
  // QT adapts slowly: in AF it does not jump with every R-R interval
  {
    const e = G({ rhythm: { atrial: { mechanism: 'af' } } });
    const q = e.beats.filter((b) => b.t > 1 && b.kind === 'conducted').map((b) => b.qt);
    ok(Math.max(...q) - Math.min(...q) < 60, 'AF: QT varies by ' + Math.round(Math.max(...q) - Math.min(...q)) + ' ms between beats (hysteresis)');
  }

  // rhythms without countable beats or P waves
  ok(M('vf-coarse').ventricularRate === null && M('vf-fine').ventricularRate === null, 'VF: no ventricular rate (not "0 bpm")');
  ok(M('asystole').ventricularRate === 0, 'asystole: ventricular rate 0');
  ok(within(M('v-flutter').ventricularRate, 270, 310) && M('v-flutter').atrialRate === null && M('v-flutter').pAxis === null, 'ventricular flutter: its own rate, no atrial rate or P axis');
  ok(within(G({ rhythm: { atrial: { mechanism: 'flutter', rate: 250 }, av: { block: 'fixed', ratio: 1 } } }).measurements.ventricularRate, 240, 256), 'atrial flutter can conduct 1:1');
  ok(within(G({ rhythm: { atrial: { mechanism: 'flutter', rate: 300 }, av: { block: 'fixed', ratio: 3 } } }).measurements.ventricularRate, 97, 103), 'atrial flutter 3:1 gives 100/min');
  // a slow sinus rate with default escape settings stays sinus; an explicit faster escape takes over
  ok(G({ rhythm: { atrial: { rate: 30 } } }).beats.every((b) => b.kind === 'conducted'), 'sinus 30 with default escapes: every beat is conducted');
  ok(G({ rhythm: { atrial: { rate: 30 }, escape: { junctional: 45 } } }).beats.some((b) => b.kind === 'junctional'), 'explicit junctional escape faster than the sinus rate is honoured');

  // axes are read from the recorded leads: lead reversal and dextrocardia change them
  {
    const n = G({}).measurements, r = G({ leadReversal: 'LA-RA' }).measurements, d = G({ heart: { conditions: { dextrocardia: true } } }).measurements;
    ok(adiff(r.qrsAxis, 180 - n.qrsAxis) <= 3 && adiff(r.pAxis, 180 - n.pAxis) <= 3, 'LA-RA reversal mirrors the reported P and QRS axes');
    ok(d.qrsAxis > 90 && d.pAxis > 90, 'dextrocardia: reported P and QRS axes are rightward');
    const e = G({ heart: { conditions: { dextrocardia: true } } });
    const rOf = (lead) => { let m = 0; for (let i = 0; i < e.leads[lead].length; i++) m = Math.max(m, Math.abs(e.leads[lead][i])); return m; };
    ok(rOf('V6') < 0.6 * rOf('V2') && rOf('V5') < rOf('V3'), 'dextrocardia: voltage falls across the left chest leads');
  }

  // severity scales: out-of-range and boolean inputs are clamped, never amplified
  {
    const pk = (spec) => { const p = peaks(G(spec)); return Math.max(p.limb, p.chest); };
    const base = pk({});
    ok(pk({ heart: { conditions: { lowVoltage: true } } }) < 0.5 * base, 'lowVoltage: true lowers the voltage');
    ok(pk({ heart: { conditions: { lowVoltage: 3 } } }) < 0.5 * base, 'lowVoltage: 3 still lowers the voltage');
    ok(pk({ heart: { conditions: { lowVoltage: 0.5 } } }) < 0.6 * base, 'lowVoltage: 0.5 halves the voltage');
    for (const c of ['hyperkalemia', 'hypokalemia', 'hypercalcemia', 'hypocalcemia', 'hypothermia', 'raisedICP', 'apicalHCM', 'tca', 'pericarditis', 'digoxin', 'earlyRepol', 'diffuseIschemia']) {
      for (const v of [true, 0.5, 1, 2, 4, 10]) {
        let e = null, err = '';
        try { e = G({ heart: { conditions: { [c]: v } } }); } catch (x) { err = x.message; }
        ok(e !== null, c + '=' + v + ' generates' + (err ? ' (' + err + ')' : ''));
        if (e) sound(c + '=' + v, e);
      }
    }
    for (const h of ['lvh', 'rvh']) for (const v of [0.5, 1, 2, 5]) sound(h + ' ' + v, G({ heart: { hypertrophy: { [h]: v } } }));
    for (const amp of [0.3, 1, 2, 4]) sound('amplitude ' + amp, G({ heart: { qrs: { amplitude: amp } } }));
  }

  // an LV infarct does not erase right bundle branch block: V1 keeps its late R'
  for (const territory of ['septal', 'anteroseptal', 'anterior']) for (const stage of ['acute', 'old']) {
    const e = G({ heart: { conduction: { rbbb: true }, infarcts: [{ territory, stage }] } });
    const b = e.beats.find((x) => x.t > 2 && x.kind === 'conducted');
    let late = -9;
    for (let i = Math.round((b.t + 0.075) * e.fs); i < Math.round((b.t + 0.135) * e.fs); i++) late = Math.max(late, e.leads.V1[i]);
    ok(late > 0.25, 'RBBB + ' + stage + ' ' + territory + " MI: V1 keeps a late R' (" + late.toFixed(2) + ' mV)');
  }

  // random combinations (fixed seed, so the run is reproducible)
  {
    let z = 20240607;
    const rnd = () => { z = (z * 1664525 + 1013904223) >>> 0; return z / 4294967296; };
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const maybe = (p, v) => (rnd() < p ? v() : undefined);
    const clean = (o) => { for (const k of Object.keys(o)) { if (o[k] === undefined) delete o[k]; else if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) clean(o[k]); } return o; };
    const territories = ['anterior', 'septal', 'anteroseptal', 'lateral', 'high-lateral', 'inferior', 'posterior', 'right-ventricular'];
    let n = 0, threw = 0, unsound = 0, worst = '';
    for (let k = 0; k < 400; k++) {
      const spec = clean({
        heart: {
          qrs: { axis: Math.round(rnd() * 360 - 180), rotation: maybe(0.4, () => Math.round(rnd() * 80 - 40)), amplitude: maybe(0.4, () => 0.4 + rnd() * 1.8), duration: maybe(0.3, () => Math.round(70 + rnd() * 70)) },
          qt: { qtc: maybe(0.4, () => Math.round(320 + rnd() * 300)) },
          conduction: { rbbb: maybe(0.2, () => true), lbbb: maybe(0.12, () => true), lafb: maybe(0.12, () => true), lpfb: maybe(0.08, () => true), wpw: maybe(0.08, () => true) },
          hypertrophy: { lvh: maybe(0.25, () => rnd() * 2.5), rvh: maybe(0.2, () => rnd() * 2.5) },
          conditions: { [pick(['hyperkalemia', 'hypokalemia', 'hypothermia', 'pericarditis', 'raisedICP', 'apicalHCM', 'lowVoltage', 'dextrocardia', 'tca', 'digoxin'])]: maybe(0.5, () => pick([true, 0.5, 1, 2, 3.5])) },
          infarcts: rnd() < 0.3 ? [{ territory: pick(territories), stage: pick(['hyperacute', 'acute', 'evolving', 'old']), size: maybe(0.5, () => rnd() * 2.5) }] : undefined,
        },
        rhythm: {
          atrial: { mechanism: pick(['sinus', 'sinus', 'sinus', 'af', 'flutter', 'ectopic', 'mat', 'none']), rate: Math.round(28 + rnd() * 250) },
          av: { pr: maybe(0.4, () => Math.round(100 + rnd() * 280)), block: maybe(0.35, () => pick(['first', 'wenckebach', 'mobitz2', 'fixed', 'variable', 'high-grade', 'complete'])), ratio: maybe(0.3, () => 1 + Math.floor(rnd() * 4)) },
          ventricular: maybe(0.15, () => ({ mechanism: pick(['vt', 'polymorphic-vt', 'torsades', 'aivr', 'junctional', 'vf', 'ventricular-flutter', 'asystole']), rate: Math.round(40 + rnd() * 240) })),
          pacing: maybe(0.12, () => ({ mode: pick(['AAI', 'VVI', 'DDD', 'AOO', 'VOO']), rate: Math.round(40 + rnd() * 80) })),
          ectopy: rnd() < 0.2 ? [{ type: pick(['pac', 'pvc', 'pjc']), probability: 0.15 }] : undefined,
        },
        leadReversal: maybe(0.08, () => pick(['LA-RA', 'LA-LL', 'RA-LL'])),
      });
      n++;
      let e;
      try { e = generateECG({ ...spec, noise: false, seed: 1 + k }); } catch (err) { threw++; worst = 'THROW ' + err.message + ' ' + JSON.stringify(spec); continue; }
      const p = peaks(e), m = e.measurements;
      const numbersOk = ['ventricularRate', 'atrialRate', 'pr', 'qrs', 'qt', 'qtc', 'pAxis', 'qrsAxis', 'tAxis'].every((q) => m[q] === null || Number.isFinite(m[q]));
      const ratesOk = (m.ventricularRate === null || (m.ventricularRate >= 0 && m.ventricularRate <= 330)) && (m.qrs === null || (m.qrs >= 60 && m.qrs <= 300)) && (m.qt === null || (m.qt >= 180 && m.qt <= 800));
      let svgOk = true;
      if (k % 20 === 0) { const svg = renderSVG(e); svgOk = svg.startsWith('<svg') && !/NaN|Infinity|undefined/.test(svg); }
      if (p.bad || p.ein > 1e-3 || p.limb > 4.2 || p.chest > 5.6 || !numbersOk || !ratesOk || !svgOk) {
        unsound++;
        worst = 'limb ' + p.limb.toFixed(1) + ' chest ' + p.chest.toFixed(1) + ' ein ' + p.ein.toExponential(1) + ' bad ' + p.bad + ' numbers ' + numbersOk + ' ranges ' + ratesOk + ' svg ' + svgOk + ' ' + JSON.stringify(m) + ' ' + JSON.stringify(spec);
      }
    }
    ok(threw === 0, 'fuzz: none of ' + n + ' random configurations throws' + (threw ? ' — ' + worst : ''));
    ok(unsound === 0, 'fuzz: all ' + n + ' random configurations are finite, obey Einthoven, stay within the voltage ceiling and report sane numbers' + (unsound ? ' — ' + unsound + ' failed, e.g. ' + worst : ''));
  }
}

// ---- 9. Spec validation: nothing is silently ignored or silently replaced by a default -------------
{
  const errOf = (spec) => { try { generateECG({ seed: 1, noise: false, duration: 4, ...spec }); return ''; } catch (e) { return e.message; } };
  const rejects = [
    [{ heart: { infarcts: [{ territory: 'apical', stage: 'acute' }] } }, 'infarct territory'],
    [{ heart: { infarcts: [{ territory: 'inferior', stage: 'fresh' }] } }, 'infarct stage'],
    [{ heart: { infarcts: [{ stage: 'acute' }] } }, 'territory'],
    [{ heart: { conditions: { hyperK: 2 } } }, 'heart.conditions option'],
    [{ heart: { conditions: { hyperkalemia: 'severe' } } }, 'finite number'],
    [{ heart: { conduction: { rbb: true } } }, 'heart.conduction option'],
    [{ heart: { conduction: { wpw: 'left' } } }, 'WPW pathway'],
    [{ heart: { hypertrophy: { lv: 1 } } }, 'heart.hypertrophy option'],
    [{ heart: { qrs: { axes: 30 } } }, 'heart.qrs option'],
    [{ heart: { qrs: { axis: NaN } } }, 'finite number'],
    [{ heart: { qt: { formula: 'bazet' } } }, 'QT formula'],
    [{ rhythm: { atrial: { mechanism: 'sinuss' } } }, 'atrial mechanism'],
    [{ rhythm: { atrial: { rate: 'fast' } } }, 'finite number'],
    [{ rhythm: { atrial: { rate: 0 } } }, 'between'],
    [{ rhythm: { av: { block: 'second' } } }, 'AV block'],
    [{ rhythm: { ventricular: { mechanism: 'tachycardia' } } }, 'ventricular mechanism'],
    [{ rhythm: { ventricular: { mechanism: 'vt', focus: 'LV' } } }, 'ventricular focus'],
    [{ rhythm: { pacing: { mode: 'DDI' } } }, 'pacing mode'],
    [{ rhythm: { ectopy: [{ type: 'ectopic' }] } }, 'ectopy type'],
    [{ rhythm: { ectopy: [{ type: 'PVC', pattern: 'pairs' }] } }, 'ectopy pattern'],
    [{ rhythm: { ectopy: [{ type: 'PVC', focus: 'RV' }] } }, 'ectopic focus'],
    [{ rhythm: { sinus: { rate: 60 } } }, 'rhythm option'],
    [{ leadReversal: 'RA-LA-swap' }, 'lead reversal'],
    [{ hart: {} }, 'spec option'],
    [{ segments: [{ duration: 2, rhythm: { atrial: { mechanism: 'vf' } } }] }, 'atrial mechanism'],
    [{ noise: { hum: 1 } }, 'noise option'],
  ];
  for (const [spec, expect] of rejects) {
    const msg = errOf(spec);
    ok(msg.includes(expect), 'rejects ' + JSON.stringify(spec) + ' with a clear message (' + (msg || 'accepted silently') + ')');
  }
  ok(errOf({ heart: { infarcts: [{ territory: 'apical' }] } }).includes('inferior'), 'the error lists the valid choices');

  // synonyms and British spellings mean the same thing as the canonical name
  const same = (a, b, what) => {
    const x = generateECG({ seed: 3, noise: false, ...a }), y = generateECG({ seed: 3, noise: false, ...b });
    let d = 0;
    for (const l of LEADS) for (let i = 0; i < x.leads[l].length; i += 7) d = Math.max(d, Math.abs(x.leads[l][i] - y.leads[l][i]));
    ok(d < 1e-9, what);
  };
  same({ heart: { conditions: { hyperkalaemia: 2 } } }, { heart: { conditions: { hyperkalemia: 2 } } }, 'hyperkalaemia = hyperkalemia');
  same({ heart: { conditions: { earlyRepolarisation: true } } }, { heart: { conditions: { earlyRepolarization: true } } }, 'earlyRepolarisation = earlyRepolarization');
  same({ rhythm: { atrial: { mechanism: 'AF' } } }, { rhythm: { atrial: { mechanism: 'fibrillation' } } }, 'AF = fibrillation');
  same({ rhythm: { av: { block: 'CHB' } } }, { rhythm: { av: { block: 'complete' } } }, 'CHB = complete');
  same({ rhythm: { av: { block: 'Mobitz 1' } } }, { rhythm: { av: { block: 'wenckebach' } } }, 'Mobitz 1 = wenckebach');
  same({ rhythm: { ventricular: { mechanism: 'TdP' } } }, { rhythm: { ventricular: { mechanism: 'torsades' } } }, 'TdP = torsades');
  same({ rhythm: { ectopy: [{ type: 'pvc', pattern: 'Bigeminy' }] } }, { rhythm: { ectopy: [{ type: 'PVC', pattern: 'bigeminy' }] } }, 'pvc = PVC');
  same({ heart: { infarcts: [{ territory: 'Infero-posterior', stage: 'acute' }] } }, { heart: { infarcts: [{ territory: 'inferoposterior', stage: 'acute' }] } }, 'Infero-posterior = inferoposterior');
  same({ rhythm: { atrial: { mechanism: 'flutter', rate: 250 } } }, { rhythm: { atrial: { mechanism: 'flutter', flutterRate: 250 } } }, 'flutter "rate" means the flutter rate');
  same({ rhythm: { pacing: { mode: 'vvi', rate: 70 } } }, { rhythm: { pacing: { mode: 'VVI', rate: 70 } } }, 'vvi = VVI');
  // an unknown territory used to be drawn as an anterior infarct; make sure distinct territories stay distinct
  {
    const st = (territory, lead) => { const e = generateECG({ seed: 3, noise: false, heart: { infarcts: [{ territory, stage: 'acute' }] } }); const b = e.beats.find((x) => x.t > 2); return e.leads[lead][Math.round((b.t + 0.16) * e.fs)]; };
    ok(st('inferior', 'III') > 0.1 && st('inferior', 'aVL') < -0.03, 'inferior MI: ST up in III, down in aVL');
    ok(st('anterior', 'V3') > 0.15 && st('lateral', 'V6') > 0.08 && st('posterior', 'V2') < -0.05, 'anterior / lateral / posterior MI: ST changes in their own leads');
  }
  // the input spec is not modified by validation
  { const spec = { rhythm: { atrial: { mechanism: 'af' } }, heart: { conditions: { hyperkalaemia: 1 } } }; const before = JSON.stringify(spec); generateECG({ ...spec, seed: 1 }); ok(JSON.stringify(spec) === before, 'validation does not mutate the caller\'s spec'); }
}

// ---- 10. The standalone bundle puts every module in one scope: top-level names must be unique -------
{
  const { readFileSync } = await import('node:fs');
  const build = readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8');
  const files = [...build.split('];')[0].matchAll(/'((?:src|web)\/[\w./-]+\.js)'/g)].map((m) => m[1]);
  const seen = new Map(), dup = [];
  for (const file of files) {
    const code = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    for (const m of code.matchAll(/^(?:export\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      if (seen.has(m[1])) dup.push(m[1] + ' (' + seen.get(m[1]) + ', ' + file + ')'); else seen.set(m[1], file);
    }
  }
  ok(files.includes('src/validation/spec.js') && files.length >= 12, 'bundle lists every module (' + files.length + ')');
  ok(dup.length === 0, 'no top-level name is declared in two bundled modules' + (dup.length ? ': ' + dup.join('; ') : ''));
}

// ---- 11. The printed QRS axis is the axis of the drawn limb leads, for every preset and condition ----
// (ARVC once printed -71 degrees over a tracing with a normal axis, because its T-wave change was counted as QRS.)
{
  const { PRESETS: ALL } = await import('../src/index.js');
  const ad = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const drawnAxis = (e) => {
    const m = e.measurements;
    if (m.qrsAxis == null || !e.leads.aVF || !e.leads.I) return null;
    const kinds = {};
    for (const b of e.beats) kinds[b.kind] = (kinds[b.kind] || 0) + 1;
    const dk = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0][0];
    const bs = e.beats.filter((x) => x.kind === dk && x.t > 1 && x.t < e.duration - 1);
    const b = bs[Math.floor(bs.length / 2)];
    if (!b) return null;
    const n0 = Math.round(b.t * e.fs), n1 = Math.round((b.t + m.qrs / 1000) * e.fs);
    const area = (L) => { const base = e.leads[L][n0 - Math.round(0.012 * e.fs)]; let a = 0; for (let i = n0; i < n1; i++) a += e.leads[L][i] - base; return a; };
    return Math.atan2(area('aVF') * 2 / Math.sqrt(3), area('I')) * 180 / Math.PI;
  };
  const specText = (sp) => JSON.stringify(sp);
  let checked = 0;
  for (const p of ALL) {
    const e = generateECG({ ...p.spec, noise: false, seed: 7 });
    const d = drawnAxis(e);
    if (d == null) continue;
    const txt = specText(p.spec);
    // flutter / fibrillation waves and J-point ST elevation fall inside the QRS window and blur this
    // measurement (not the header), so those tracings get a wider margin
    const wavy = /fibrillation|flutter/.test(txt), acute = /"(acute|hyperacute)"/.test(txt);
    const tol = wavy ? 40 : acute ? 30 : 15;
    checked++;
    ok(ad(d, e.measurements.qrsAxis) <= tol, 'preset ' + p.id + ': printed axis ' + e.measurements.qrsAxis + ' vs drawn ' + d.toFixed(0));
  }
  ok(checked >= 150, 'axis agreement checked on ' + checked + ' presets');
  for (const key of ['alternans', 'apicalHCM', 'arvc', 'brugada', 'bundgaard', 'crochetage', 'deWinter', 'dextroAxis', 'dextrocardia', 'diffuseIschemia', 'digoxin', 'earlyRepolarization', 'epsilon', 'hypercalcemia', 'hyperkalemia', 'hypocalcemia', 'hypokalemia', 'hypothermia', 'hypothyroid', 'leftMain', 'lowVoltage', 'paediatric', 'peS1Q3T3', 'pericarditis', 'raisedICP', 'sodiumChannel', 'tca', 'wellens']) {
    for (const ax of [60, -30, 110]) {
      const e = generateECG({ noise: false, seed: 7, heart: { qrs: { axis: ax }, conditions: { [key]: true } } });
      const d = drawnAxis(e);
      // electrical alternans swings every second beat by about 12 degrees on purpose; the header gives the other beat
      ok(d != null && ad(d, e.measurements.qrsAxis) <= (key === 'alternans' ? 22 : 15), key + ' at axis ' + ax + ': printed ' + e.measurements.qrsAxis + ' vs drawn ' + (d == null ? 'none' : d.toFixed(0)));
    }
  }
  const arvc = generateECG({ noise: false, seed: 7, heart: { conditions: { arvc: true } } }).measurements;
  ok(ad(arvc.qrsAxis, 60) <= 6, 'ARVC keeps the requested QRS axis (' + arvc.qrsAxis + ')');
  ok(arvc.tAxis < 0, 'ARVC T axis reflects the inverted inferior T waves (' + arvc.tAxis + ')');
}

// ---------------------------------------------------------------------------------------------
// 12. Each tracing shows the criteria of its own title (measured on the drawn leads, in mm at 10 mm/mV)
{
  const { PRESETS: PS12 } = await import('../src/presets.js');
  const { describeTracing: dt12 } = await import('../src/measurements/criteria.js');
  const gen12 = (id) => generateECG({ ...PS12.find((p) => p.id === id).spec, noise: false, seed: 7 });
  // per-lead Q, R, S, J-point ST, ST at J+80 ms and T of the median beat of the dominant kind
  const beat12 = (id) => {
    const e = gen12(id), fs = e.fs;
    let bs = e.beats.filter((b) => b.t > 1 && b.t < e.duration - 1.2);
    const kinds = {}; for (const b of bs) kinds[b.kind] = (kinds[b.kind] || 0) + 1;
    const dom = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0][0];
    bs = bs.filter((b) => b.kind === dom);
    const b = bs[Math.floor(bs.length / 2)], i0 = Math.round(b.t * fs), D = Math.round(b.qrsDuration), QT = Math.round(b.qt);
    const out = { e };
    for (const L of Object.keys(e.leads)) {
      const s = e.leads[L], base = s[i0 - 4];
      let R = 0, rI = i0, Q = 0, S = 0, T = 0;
      for (let i = i0; i <= i0 + D; i++) if (s[i] - base > R) { R = s[i] - base; rI = i; }
      for (let i = i0; i <= rI; i++) Q = Math.min(Q, s[i] - base);
      for (let i = rI; i <= i0 + D + 5; i++) S = Math.min(S, s[i] - base);
      if (R < 0.02) { S = Q; Q = 0; }
      for (let i = i0 + D + 80; i <= i0 + QT + 30; i++) if (Math.abs(s[i] - base) > Math.abs(T)) T = s[i] - base;
      out[L] = { Q: Q * 10, R: R * 10, S: S * 10, J: (s[i0 + D] - base) * 10, J80: (s[i0 + D + 80] - base) * 10, T: T * 10, s, i0, base };
    }
    return out;
  };
  const text12 = (id) => describeTracing12(gen12(id));
  const describeTracing12 = (e) => dt12(e).map((s) => s.groups.map((g) => g.items.join(' / ')).join(' | ')).join(' ## ');
  let m;
  m = beat12('stemi-anterior');
  ok(m.V2.J > 3 && m.V3.J > 3 && m.III.J < -0.5 && m.aVF.J < 0, 'anterior STEMI: ST elevation V2-V3 with reciprocal depression in III and aVF');
  m = beat12('stemi-extensive-anterior');
  ok(m.V2.J > 3 && m.V5.J > 1 && m.I.J > 0.5 && m.aVL.J > 0.5 && m.III.J < -1 && m.aVF.J < -0.5, 'extensive anterior STEMI: V1-V6, I, aVL up; III and aVF down');
  m = beat12('stemi-lateral');
  ok(m.I.J > 1 && m.aVL.J > 1 && m.V5.J > 2 && m.V6.J > 2 && m.V5.J > m.V4.J && m.V6.J > m.V4.J && m.V3.J < 1 && m.III.J < -1, 'lateral STEMI: maximal in V5-V6, I, aVL; not in V3-V4');
  m = beat12('stemi-high-lateral');
  ok(m.I.J > 1 && m.aVL.J > 2 && m.V2.J > 0.8 && m.III.J < -2 && Math.max(m.V3.J, m.V4.J, m.V5.J, m.V6.J) < 1.5 && m.aVL.J > m.V5.J, 'high lateral STEMI: I, aVL and V2 up, III down, little in V3-V6');
  m = beat12('nstemi');
  ok(['V3', 'V4', 'V5'].every((L) => m[L].J <= -1.5 && m[L].J80 <= m[L].J + 0.3) && m.V4.T < 1, 'subendocardial ischaemia: at least 1.5 mm horizontal (not upsloping) ST depression in V3-V5');
  m = beat12('left-main');
  ok(m.aVR.J >= 1 && m.aVR.J > m.V1.J + 0.5 && ['I', 'II', 'III', 'aVF', 'V3', 'V4', 'V5', 'V6'].filter((L) => m[L].J <= -1).length >= 6, 'left main pattern: ST depression of 1 mm or more in six leads, aVR up by 1 mm and more than V1');
  m = beat12('aslanger');
  ok(m.III.J >= 1 && m.II.J <= 0.2 && m.aVF.J < 0.5 && m.V1.J > m.V2.J && ['V4', 'V5', 'V6'].every((L) => m[L].J <= -1) && m.V4.T > 0 && m.V5.T > 0, 'Aslanger: ST elevation in III only, V1 > V2, V4-V6 depressed with upright T');
  m = beat12('pe');
  ok(m.I.S <= -2 && m.III.Q <= -1.5 && m.III.T <= -1, 'pulmonary embolism: S in I, Q in III, inverted T in III');
  m = beat12('lv-aneurysm');
  ok(['V1', 'V2', 'V3', 'V4'].every((L) => m[L].J > 0.8 && Math.abs(m[L].T) / (m[L].R - Math.min(m[L].Q, m[L].S)) < 0.33), 'LV aneurysm: persistent ST elevation with T/QRS below 0.36 in V1-V4');
  m = beat12('prwp');
  ok(m.V1.R > 0.3 && m.V2.R > 0.5 && m.V3.R > 1 && m.V3.R <= 3.5 && m.V4.R > m.V3.R, 'poor R-wave progression: small r waves in V1-V3 (not QS), R of V3 about 3 mm or less');
  m = beat12('biventricular-hypertrophy');
  ok(m.e.measurements.qrsAxis > 90 && m.V1.R > -m.V1.S && m.V5.S < -3 && m.V6.S < -2 && m.V2.R - m.V2.S > 50 && -m.V1.S + Math.max(m.V5.R, m.V6.R) >= 35, 'biventricular hypertrophy: right axis, R > S in V1, S waves in V5-V6, V2 above 50 mm, S V1 + R V5/V6 of 35 mm or more');
  m = beat12('bundgaard');
  ok(m.aVR.J >= 1 && Object.keys(m.e.leads).filter((L) => m[L].J <= -1).length >= 7, 'Bundgaard: ST depression of 1 mm in seven leads with aVR up by 1 mm');
  m = beat12('omi');
  ok(['II', 'III', 'aVF'].every((L) => m[L].J < 0.8 && m[L].T > 6) && m.aVL.T < -2, 'OMI without STEMI criteria: inferior J point below 1 mm under bulky T waves, inverted T in aVL');
  m = beat12('avnrt');
  { const s = m.V1.s, i1 = m.V1.i0 + 80; let pk = -9; for (let i = i1; i < i1 + 50; i++) pk = Math.max(pk, s[i] - m.V1.base);
    ok(pk * 10 >= 0.8 && m.II.J <= -1.5, 'AVNRT: pseudo-r′ in V1 and pseudo-S in II at the end of the QRS (' + (pk * 10).toFixed(1) + ' mm)'); }
  { const e = gen12('hyperk-sine'); let mx = 0; for (const L of ['II', 'V2', 'V4']) { const s = e.leads[L]; for (let i = 1000; i < 6000; i++) mx = Math.max(mx, Math.abs(s[i + 1] - s[i]) * 1000 / e.fs); }
    ok(mx < 0.04, 'sine-wave hyperkalaemia: no sharp deflection is left (steepest slope ' + mx.toFixed(3) + ' mV/ms)'); }
  { const e = gen12('r-on-t'); const b = e.beats.filter((x) => x.kind === 'conducted' && x.t > 1); const lo = Math.min(...b.map((x) => x.qt));
    ok(lo > 470 * Math.sqrt(60 / 72) - 10, 'R-on-T: sinus beats keep the QT of the set QTc despite the PVCs (shortest ' + Math.round(lo) + ' ms)'); }
  { const e = gen12('sinus-node-reentry'); const v = e.sim.ventricular.filter((x) => x.t > 4.5 && x.t < 6.2).map((x) => x.t); const gaps = v.slice(1).map((t, i) => t - v[i]);
    ok(Math.max(...gaps) < 0.8 && /re-entrant tachycardia/.test(describeTracing12(e)), 'sinus node re-entry: starts abruptly at the change and is named'); }
  m = beat12('dcm');
  ok(['I', 'II', 'III', 'aVR', 'aVL', 'aVF'].every((L) => m[L].R - Math.min(m[L].Q, m[L].S) <= 8) && -Math.min(m.V1.S, m.V2.S) + Math.max(m.V5.R, m.V6.R) >= 35 && m.V4.R < -m.V4.S, 'dilated cardiomyopathy: limb leads of 8 mm or less, S V1/V2 + R V5/V6 of 35 mm or more, R/S below 1 in V4');
  { const e = gen12('nsvt'); const v = e.sim.ventricular.filter((x) => x.t >= 0 && x.t <= e.duration); const last = v.map((x) => x.kind).lastIndexOf('ventricular');
    ok(last > 0 && v.slice(last + 1).some((x) => x.kind === 'conducted'), 'non-sustained VT: every run is followed by a sinus beat on the strip'); }
  { const e = gen12('paced-vvi'); const v = e.sim.ventricular.filter((x) => x.t >= 0 && x.t <= e.duration); const nat = v.filter((x, i) => i && x.kind === 'conducted').map((x) => x.t - v[v.indexOf(x) - 1].t);
    ok(nat.length >= 3 && v.some((x) => x.kind === 'paced') && Math.min(...nat) < 0.7 && Math.max(...nat) - Math.min(...nat) > 0.08, 'paced VVI in AF: native beats arrive early and irregularly, paced beats fill the gaps'); }
  ok(/Pseudo-infarct/.test(text12('restrictive-cm')) && !/Old .* infarction/.test(text12('restrictive-cm')), 'restrictive cardiomyopathy: pseudo-infarct, not old infarction');
  ok(/Poor R-wave progression/.test(text12('prwp')) && !/pathological Q/.test(text12('prwp')), 'poor R-wave progression is not labelled as Q-wave infarction');
  ok(gen12('sick-sinus').measurements.atrialRate === null && gen12('sick-sinus').measurements.mixedAtrial, 'a strip through different atrial rhythms reports no single atrial rate');
  m = beat12('katz-wachtel');
  ok(Math.max(...['V2', 'V3', 'V4'].map((L) => m[L].R - m[L].S)) > 50 && m.V2.R / -m.V2.S < 2, 'Katz-Wachtel: a biphasic mid-precordial complex above 50 mm');
  m = beat12('lpfb');
  ok(m.e.measurements.qrsAxis > 95 && m.V6.R > -m.V6.S && m.V1.R > 0.5 && m.III.Q < -0.8, 'LPFB: right axis with qR in III, an r in V1 and R > S in V6');
  m = beat12('crochetage');
  { const s = m.II.s; let pk = -9, pi = 0; for (let i = m.II.i0; i < m.II.i0 + 100; i++) if (s[i] > pk) { pk = s[i]; pi = i; }
    let lo = pk, li = pi, re = -9; for (let i = pi - 25; i < pi + 25; i++) { /* notch: a local minimum flanked by two summits */ }
    for (let i = pi + 1; i < pi + 30; i++) if (s[i] < lo) { lo = s[i]; li = i; } else if (s[i] > lo + 0.08) { re = s[i]; break; }
    let lo2 = pk, re2 = -9; for (let i = pi - 1; i > pi - 30; i--) if (s[i] < lo2) lo2 = s[i]; else if (s[i] > lo2 + 0.08) { re2 = s[i]; break; }
    ok(re > -9 || re2 > -9, 'crochetage: a real notch (dip and second summit) near the apex of the R wave in II'); }
  m = beat12('digoxin');
  ok(Math.min(m.II.J80, m.V5.J80, m.V6.J80) <= -1, 'digoxin: sagging ST depression of at least 1 mm');
  m = beat12('v1v2-high');
  ok(m.V2.T < 0 && m.V1.T < 0, 'V1/V2 placed too high: inverted T in V1 and V2');
  m = beat12('hypothyroidism');
  ok(['I', 'II', 'III', 'aVR', 'aVL', 'aVF'].every((L) => m[L].R - Math.min(m[L].Q, m[L].S) < 5), 'hypothyroidism: every limb-lead QRS below 5 mm');
  ok(gen12('vt-fascicular').measurements.qrs <= 140, 'fascicular VT: QRS no wider than 140 ms');
  ok(new Set(gen12('pvc-multifocal').sim.ventricular.filter((v) => v.t >= 0 && v.focus).map((v) => v.focus)).size === 3, 'multifocal PVCs: all three listed foci appear');
  { const e = gen12('sinus-pause'); const P = e.sim.atrial.filter((a) => a.t >= 0 && a.kind === 'sinus').map((a) => a.t); let mx = 0; for (let i = 1; i < P.length; i++) mx = Math.max(mx, P[i] - P[i - 1]);
    ok(Math.abs(mx - 2.2) < 0.15, 'sinus pause: the P-P pause is the 2.2 s the tracing is described with (' + mx.toFixed(2) + ')'); }
  // wording and table values that must agree with the tracing
  ok(/Accelerated junctional rhythm/.test(text12('accel-junctional')) && !/AVRT|tachycardia/.test(text12('accel-junctional')), 'accelerated junctional rhythm is not called a tachycardia or AVRT');
  ok(/Junctional tachycardia/.test(text12('junctional-tachy')) && !/AVRT/.test(text12('junctional-tachy')), 'junctional tachycardia is not called AVRT');
  ok(/broad-complex/.test(text12('svt-aberrancy')), 'SVT with aberrancy is called broad-complex');
  ok(/standstill/.test(text12('p-wave-asystole')), 'P-wave asystole is called ventricular standstill');
  ok(!/Sinus rhythm/.test(text12('paced-aai')) && !/Sinus rhythm/.test(text12('paced-ddd')) && !/Sinus rhythm/.test(text12('hyperk-severe')), 'paced and P-less rhythms are not called sinus rhythm');
  ok(/Sine-wave/.test(text12('hyperk-sine')) && !/Junctional tachycardia/.test(text12('hyperk-sine')), 'sine-wave hyperkalaemia is not called junctional tachycardia');
  for (const id of ['af', 'af-rvr', 'af-coarse', 'af-slow']) { const e = gen12(id); ok(describeTracing12(e).includes('mean about ' + e.measurements.ventricularRate + ' bpm'), id + ': the rate in the text is the rate in the table'); }
  for (const id of ['junctional', 'accel-junctional', 'avrt']) { const mm = gen12(id).measurements; ok(mm.atrialRate === mm.ventricularRate && mm.retrogradeP, id + ': retrograde P waves give an atrial rate'); }
  ok(gen12('hyperk-severe').measurements.atrialRate === null, 'severe hyperkalaemia: no atrial rate without P waves');
  for (const id of ['vt', 'polymorphic-vt', 'hyperk-sine']) ok(gen12(id).measurements.qt === null, id + ': no QT is reported where none can be measured');
}

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

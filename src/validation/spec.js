// Spec validation. A misspelled option must never be silently ignored (or silently replaced by a
// default): for teaching material an ECG that does not show what was asked for is an error. Every
// name in a spec is checked against what the engine actually understands; common synonyms and
// British/American spellings are accepted and normalised; anything else throws a clear message
// listing the valid choices.

import { DEFAULT_HEART, TERRITORIES, FOCI } from '../engine/morphology.js';
import { DEFAULT_RHYTHM } from '../engine/rhythm.js';
import { checkedSettings, physiologyFields } from '../engine/phys-profile.js';
import { validateRecording } from '../engine/phys-recording.js';
import { validateFocus, validateHeartParameters, validateRhythmParameters } from './parameters.js';

const SPEC_CONDITION_KEYS = [
  'alternans', 'apicalHCM', 'arvc', 'brugada', 'bundgaard', 'crochetage', 'deWinter', 'dextroAxis', 'dextrocardia',
  'diffuseIschemia', 'digoxin', 'earlyRepolarization', 'epsilon', 'hypercalcemia', 'hyperkalemia', 'hypocalcemia',
  'hypokalemia', 'hypothermia', 'hypothyroid', 'leftMain', 'lowVoltage', 'paediatric', 'peS1Q3T3', 'pericarditis',
  'raisedICP', 'sodiumChannel', 'tca', 'wellens',
];
const SPEC_CONDITION_ALIASES = {
  hyperkalaemia: 'hyperkalemia', hypokalaemia: 'hypokalemia', hypercalcaemia: 'hypercalcemia', hypocalcaemia: 'hypocalcemia',
  diffuseischaemia: 'diffuseIschemia', earlyrepolarisation: 'earlyRepolarization', earlyrepol: 'earlyRepolarization',
  pediatric: 'paediatric', dewinter: 'deWinter', apicalhcm: 'apicalHCM', raisedicp: 'raisedICP', pes1q3t3: 'peS1Q3T3',
  s1q3t3: 'peS1Q3T3', leftmain: 'leftMain', lowvoltage: 'lowVoltage', sodiumchannel: 'sodiumChannel',
  hypothyroidism: 'hypothyroid', osborn: 'hypothermia',
};
const SPEC_CONDUCTION_KEYS = ['rbbb', 'lbbb', 'lafb', 'lpfb', 'wpw', 'ivcd', 'mbbb'];
const SPEC_HYPERTROPHY_KEYS = ['lvh', 'lvhStrain', 'rvh', 'rvhStrain', 'lae', 'rae', 'septal'];
const SPEC_WPW_PATHWAYS = ['left-lateral', 'posteroseptal', 'right-free-wall', 'anteroseptal'];
const SPEC_STAGES = ['hyperacute', 'acute', 'subacute', 'evolving', 'reperfused', 'old', 'ischemia', 'nstemi', 'aneurysm'];
const SPEC_STAGE_ALIASES = { ischaemia: 'ischemia', chronic: 'old', 'q-wave': 'old', stemi: 'acute', reperfusion: 'reperfused' };
const SPEC_TERRITORY_ALIASES = { rv: 'right-ventricular', 'right-ventricle': 'right-ventricular', 'antero-septal': 'anteroseptal', 'antero-lateral': 'anterolateral', 'infero-lateral': 'inferolateral', 'infero-posterior': 'inferoposterior', 'inferior-posterior': 'inferoposterior', 'extensive': 'extensive-anterior' };
const SPEC_ATRIAL = ['sinus', 'ectopic', 'wandering', 'mat', 'flutter', 'fibrillation', 'none'];
const SPEC_ATRIAL_ALIASES = { af: 'fibrillation', afib: 'fibrillation', 'atrial-fibrillation': 'fibrillation', aflutter: 'flutter', 'atrial-flutter': 'flutter', wap: 'wandering', 'ectopic-atrial': 'ectopic' };
const SPEC_AV_BLOCKS = ['none', 'first', 'wenckebach', 'mobitz2', 'fixed', 'variable', 'high-grade', 'complete'];
const SPEC_AV_ALIASES = { '1st': 'first', 'first-degree': 'first', mobitz1: 'wenckebach', 'mobitz-1': 'wenckebach', 'mobitz-i': 'wenckebach', 'mobitz-2': 'mobitz2', 'mobitz-ii': 'mobitz2', third: 'complete', '3rd': 'complete', 'third-degree': 'complete', chb: 'complete', advanced: 'high-grade', highgrade: 'high-grade' };
const SPEC_VENTRICULAR = ['none', 'vt', 'polymorphic-vt', 'torsades', 'bidirectional', 'aivr', 'junctional', 'vf', 'ventricular-flutter', 'asystole'];
const SPEC_VENT_ALIASES = { vfib: 'vf', 'ventricular-fibrillation': 'vf', tdp: 'torsades', 'torsades-de-pointes': 'torsades', vflutter: 'ventricular-flutter', 'v-flutter': 'ventricular-flutter', polymorphic: 'polymorphic-vt', pmvt: 'polymorphic-vt', 'ventricular-tachycardia': 'vt', 'bidirectional-vt': 'bidirectional', idioventricular: 'aivr' };
const SPEC_PACING = ['none', 'AAI', 'VVI', 'DDD', 'AOO', 'VOO'];
const SPEC_ECTOPY_TYPES = ['PAC', 'PJC', 'PVC'];
const SPEC_ECTOPY_PATTERNS = ['random', 'bigeminy', 'trigeminy', 'quadrigeminy', 'couplet', 'run', 'nsvt'];
const SPEC_ECTOPY_KEYS = ['type', 'pattern', 'probability', 'coupling', 'aberrancy', 'focus', 'focusAxis', 'multifocal', 'interpolated', 'runLength', 'runRate', 'pAxis', 'ensure'];
const SPEC_RETRO_P = ['none', 'before', 'buried', 'after'];
const SPEC_QT_FORMULAS = ['bazett', 'fridericia', 'framingham', 'hodges'];
const SPEC_P_MORPH = ['normal', 'pulmonale', 'mitrale'];
const SPEC_REVERSALS = ['none', 'LA-RA', 'LA-LL', 'RA-LL', 'V1-V2', 'precordial-reversed', 'V1V2-high'];
const SPEC_NOISE_KEYS = ['baseline', 'baselineFreq', 'muscle', 'powerline', 'powerlineFreq', 'motion', 'tremor', 'tremorFreq'];
const SPEC_TOP_KEYS = ['rhythm', 'heart', 'segments', 'noise', 'leadReversal', 'duration', 'seed', 'fs', 'physiology', 'recording'];
const SPEC_SEGMENT_KEYS = ['rhythm', 'heart', 'duration'];
const SPEC_AV_EXTRA_KEYS = ['ashman'];

const specBadName = (what, value, valid) => {
  throw new Error(`Unknown ${what} "${String(value)}" (valid: ${valid.join(', ')})`);
};
const specSlug = (v) => String(v).trim().toLowerCase().replace(/[\s_]+/g, '-');

/** Resolve an enumerated value: exact, then case/spacing-insensitive, then alias; otherwise throw. */
function specPickName(what, value, valid, aliases = {}) {
  if (valid.includes(value)) return value;
  const s = specSlug(value);
  const hit = valid.find((v) => v.toLowerCase() === s);
  if (hit) return hit;
  if (Object.hasOwn(aliases, s)) return aliases[s];
  return specBadName(what, value, valid);
}
function specCheckKeys(what, obj, valid, aliases = {}) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error(`${what} must be an object`);
  const out = {};
  for (const k of Object.keys(obj)) {
    let key = k;
    if (!valid.includes(k)) {
      const low = k.toLowerCase();
      key = valid.find((v) => v.toLowerCase() === low) ?? (Object.hasOwn(aliases, low) ? aliases[low] : undefined);
      if (key === undefined) specBadName(`${what} option`, k, valid);
    }
    if (obj[k] !== undefined) out[key] = obj[k];
  }
  return out;
}
function specNum(what, v, { min = -Infinity, max = Infinity, optional = true } = {}) {
  if (v === undefined || v === null) { if (optional && v === undefined) return; throw new Error(`${what} is required`); }
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what} must be a finite number (got ${JSON.stringify(v)})`);
  if (v < min || v > max) throw new Error(`${what} must be between ${min} and ${max} (got ${v})`);
}
const specFocusName = (what, f) => (typeof f === 'object' ? validateFocus(what,f) : specPickName(what, f, Object.keys(FOCI)));

function specCheckHeart(h, where) {
  if (h === undefined) return h;
  const out = specCheckKeys(`${where}heart`, h, Object.keys(DEFAULT_HEART));
  for (const g of ['p', 'qrs', 't', 'st', 'qt', 'u']) if (out[g] !== undefined) out[g] = specCheckKeys(`${where}heart.${g}`, out[g], Object.keys(DEFAULT_HEART[g]));
  if (out.p) { specNum('heart.p.axis', out.p.axis, { min: -360, max: 360 }); specNum('heart.p.amplitude', out.p.amplitude, { min: 0, max: 5 }); specNum('heart.p.duration', out.p.duration, { min: 40, max: 250 }); if (out.p.morphology !== undefined) out.p.morphology = specPickName('P morphology', out.p.morphology, SPEC_P_MORPH); }
  if (out.qrs) { specNum('heart.qrs.axis', out.qrs.axis, { min: -360, max: 360 }); specNum('heart.qrs.rotation', out.qrs.rotation, { min: -90, max: 90 }); specNum('heart.qrs.amplitude', out.qrs.amplitude, { min: 0.05, max: 5 }); specNum('heart.qrs.duration', out.qrs.duration, { min: 50, max: 220 }); }
  if (out.t) { specNum('heart.t.amplitude', out.t.amplitude, { min: -5, max: 5 }); specNum('heart.t.axisShift', out.t.axisShift, { min: -360, max: 360 }); specNum('heart.t.anteriorShift', out.t.anteriorShift, { min: -180, max: 180 }); specNum('heart.t.width', out.t.width, { min: 0.3, max: 3 }); }
  if (out.qt) { specNum('heart.qt.qtc', out.qt.qtc, { min: 250, max: 750 }); if (out.qt.formula !== undefined) out.qt.formula = specPickName('QT formula', out.qt.formula, SPEC_QT_FORMULAS); }
  if (out.u) specNum('heart.u.amplitude', out.u.amplitude, { min: -10, max: 10 });
  if (out.conduction !== undefined) {
    out.conduction = specCheckKeys(`${where}heart.conduction`, out.conduction, SPEC_CONDUCTION_KEYS);
    const w = out.conduction.wpw;
    if (w !== undefined && w !== null && typeof w !== 'boolean') out.conduction.wpw = specPickName('WPW pathway', w, SPEC_WPW_PATHWAYS);
    const r = out.conduction.rbbb;
    if (r !== undefined && r !== null && typeof r !== 'boolean') out.conduction.rbbb = specPickName('rbbb value', r, ['incomplete', 'complete']) === 'incomplete' ? 'incomplete' : true;
  }
  if (out.hypertrophy !== undefined) out.hypertrophy = specCheckKeys(`${where}heart.hypertrophy`, out.hypertrophy, SPEC_HYPERTROPHY_KEYS);
  if (out.conditions !== undefined) {
    out.conditions = specCheckKeys(`${where}heart.conditions`, out.conditions, SPEC_CONDITION_KEYS, SPEC_CONDITION_ALIASES);
    for (const [k, v] of Object.entries(out.conditions)) {
      if (v === undefined || v === null || typeof v === 'boolean') continue;
      if (k === 'wellens') { if (typeof v === 'string') out.conditions.wellens = specPickName('Wellens type', v.toUpperCase(), ['A', 'B']); else throw new Error('heart.conditions.wellens must be true, \'A\' or \'B\''); continue; }
      if (k === 'brugada' && ![1, 2].includes(v)) throw new Error('heart.conditions.brugada must be true, 1 or 2');
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`heart.conditions.${k} must be true/false or a finite number (got ${JSON.stringify(v)})`);
      specNum(`${where}heart.conditions.${k}`,v,{min:k==='dextroAxis'?-360:0,max:k==='dextroAxis'?360:10});
    }
  }
  if (out.infarcts !== undefined) {
    if (!Array.isArray(out.infarcts)) throw new Error('heart.infarcts must be an array');
    out.infarcts = Array.from(out.infarcts,(mi) => {
      const m = specCheckKeys('infarct', mi, ['territory', 'stage', 'size', 'qWaves', 'pseudo', 'pattern']);
      if (m.territory === undefined) throw new Error(`infarct needs a territory (valid: ${Object.keys(TERRITORIES).join(', ')})`);
      m.territory = specPickName('infarct territory', m.territory, Object.keys(TERRITORIES), SPEC_TERRITORY_ALIASES);
      if (m.stage !== undefined) m.stage = specPickName('infarct stage', m.stage, SPEC_STAGES, SPEC_STAGE_ALIASES);
      specNum('infarct size', m.size, { min: 0, max: 10 });
      if (m.pattern !== undefined) {
        if (m.stage !== 'reperfused') throw new Error('infarct pattern applies only to stage \'reperfused\'');
        m.pattern = specPickName('reperfusion T-wave pattern', m.pattern, ['biphasic', 'inverted']);
      }
      return m;
    });
  }
  validateHeartParameters(out,where+'heart');
  return out;
}

function specCheckRhythm(r, where) {
  if (r === undefined) return r;
  const out = specCheckKeys(`${where}rhythm`, r, Object.keys(DEFAULT_RHYTHM));
  for (const g of ['atrial', 'av', 'escape', 'ventricular', 'pacing']) {
    if (out[g] !== undefined) out[g] = specCheckKeys(`${where}rhythm.${g}`, out[g], [...Object.keys(DEFAULT_RHYTHM[g]), ...(g === 'av' ? SPEC_AV_EXTRA_KEYS : [])]);
  }
  const a = out.atrial;
  if (a) {
    if (a.mechanism !== undefined) a.mechanism = specPickName('atrial mechanism', a.mechanism, SPEC_ATRIAL, SPEC_ATRIAL_ALIASES);
    specNum('rhythm.atrial.rate', a.rate, { min: 10, max: 400 });
    specNum('rhythm.atrial.flutterRate', a.flutterRate, { min: 150, max: 450 });
    // "flutter at 250/min" written with the generic rate field means the flutter rate
    if (a.mechanism === 'flutter' && a.flutterRate === undefined && a.rate >= 180) a.flutterRate = a.rate;
    if (a.flutterType !== undefined) a.flutterType = specPickName('flutter type', a.flutterType, ['typical', 'reverse']);
    if (a.pAxis !== null) specNum('rhythm.atrial.pAxis', a.pAxis, { min: -360, max: 360 });
  }
  const av = out.av;
  if (av) {
    if (av.block !== undefined) av.block = av.block === false ? 'none' : specPickName('AV block', av.block, SPEC_AV_BLOCKS, SPEC_AV_ALIASES);
    specNum('rhythm.av.pr', av.pr, { min: 60, max: 600 });
    specNum('rhythm.av.afRate', av.afRate, { min: 20, max: 300 });
  }
  const e = out.escape;
  if (e) {
    specNum('rhythm.escape.junctional', e.junctional, { min: 0, max: 150 });
    specNum('rhythm.escape.ventricular', e.ventricular, { min: 0, max: 120 });
    if (e.ventricularFocus !== undefined) e.ventricularFocus = specFocusName('ventricular focus', e.ventricularFocus);
  }
  const v = out.ventricular;
  if (v) {
    if (v.mechanism !== undefined) v.mechanism = specPickName('ventricular mechanism', v.mechanism, SPEC_VENTRICULAR, SPEC_VENT_ALIASES);
    specNum('rhythm.ventricular.rate', v.rate, { min: 15, max: 400 });
    if (v.focus !== undefined) v.focus = specFocusName('ventricular focus', v.focus);
    if (v.retrogradeP !== undefined) v.retrogradeP = v.retrogradeP === false ? 'none' : specPickName('retrograde P timing', v.retrogradeP, SPEC_RETRO_P);
  }
  const p = out.pacing;
  if (p) {
    if (p.mode !== undefined) p.mode = p.mode === false ? 'none' : specPickName('pacing mode', p.mode, SPEC_PACING);
    specNum('rhythm.pacing.rate', p.rate, { min: 20, max: 220 });
    specNum('rhythm.pacing.avDelay', p.avDelay, { min: 40, max: 400 });
    for (const key of ['captureFailure', 'senseFailure']) specNum(`rhythm.pacing.${key}`, p[key], { min: 0, max: 1 });
  }
  if (out.ectopy !== undefined) {
    if (!Array.isArray(out.ectopy)) throw new Error('rhythm.ectopy must be an array');
    out.ectopy = Array.from(out.ectopy,(rule) => {
      const x = specCheckKeys('ectopy rule', rule, SPEC_ECTOPY_KEYS);
      if (x.type === undefined) throw new Error(`ectopy rule needs a type (valid: ${SPEC_ECTOPY_TYPES.join(', ')})`);
      x.type = specPickName('ectopy type', x.type, SPEC_ECTOPY_TYPES);
      if (x.pattern !== undefined) x.pattern = specPickName('ectopy pattern', x.pattern, SPEC_ECTOPY_PATTERNS);
      if (x.focus !== undefined) x.focus = Array.isArray(x.focus) ? Array.from(x.focus,(f) => specFocusName('ectopic focus', f)) : specFocusName('ectopic focus', x.focus);
      specNum('ectopy probability', x.probability, { min: 0, max: 1 });
      return x;
    });
  }
  validateRhythmParameters(out,where+'rhythm');
  return out;
}

/**
 * Check a spec and return a normalised copy (aliases resolved). Throws on anything the engine
 * would otherwise ignore or misread.
 */
export function checkSpec(spec = {}) {
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('ECG spec must be an object');
  const out = specCheckKeys('spec', spec, SPEC_TOP_KEYS);
  if (out.physiology !== undefined) out.physiology = checkedSettings('physiology',out.physiology,physiologyFields);
  if (out.physiology?.blockSide && !out.physiology.blockRate) throw new Error('Set physiology.blockRate to enable rate-dependent block');
  specNum('duration', out.duration, { min: 0.5, max: 600 });
  specNum('fs', out.fs, { min: 100, max: 4000 });
  if (out.fs !== undefined && !Number.isInteger(out.fs)) throw Error('fs must be an integer');
  if (out.recording !== undefined) out.recording = validateRecording(out.recording,out.duration ?? 10,out.fs ?? 1000);
  if (out.seed !== undefined && out.seed !== null && (typeof out.seed !== 'number' || !Number.isFinite(out.seed))) throw new Error('seed must be a number');
  out.heart = specCheckHeart(out.heart, '');
  out.rhythm = specCheckRhythm(out.rhythm, '');
  if (out.leadReversal !== undefined && out.leadReversal !== null && out.leadReversal !== false) out.leadReversal = specPickName('lead reversal', out.leadReversal, SPEC_REVERSALS);
  if (out.noise !== undefined && out.noise !== null && out.noise !== false) {
    out.noise = specCheckKeys('noise', out.noise, SPEC_NOISE_KEYS);
    for (const [key, value] of Object.entries(out.noise)) {
      if (value === undefined) continue;
      // Bound artefact amplitudes and event counts before writing Float32 samples
      // or scheduling motion events. A zero frequency used to silently default.
      const freq = key.endsWith('Freq');
      specNum(`noise.${key}`, value, { optional: false, min: 0,
        max: freq ? 4000 : key === 'motion' ? 1000 : 100 });
      if (freq && value === 0) throw new Error(`noise.${key} must be positive`);
    }
  }
  if (out.segments !== undefined && out.segments !== null) {
    if (!Array.isArray(out.segments)) throw new Error('segments must be an array');
    out.segments = Array.from(out.segments,(s, i) => {
      const g = specCheckKeys(`segment ${i + 1}`, s, SPEC_SEGMENT_KEYS);
      specNum(`segment ${i + 1} duration`, g.duration, { min: 0.2, max: 600 });
      g.heart = specCheckHeart(g.heart, `segment ${i + 1} `);
      g.rhythm = specCheckRhythm(g.rhythm, `segment ${i + 1} `);
      return g;
    });
  }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

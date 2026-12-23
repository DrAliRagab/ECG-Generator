import { deepMerge, rotFrontal, rotHorizontal, scale } from './math.js';

// Representative ages and teaching bounds: RCH Melbourne, Basic paediatric
// ECG interpretation (2023), Additional Notes. PR limits use the example rate.
export const ageProfiles = {
  neonatal: { label: 'Neonate (2 weeks)', rate:145, hr:[120,170], axis:110, axes:[30,180], pr:90, maxPR:110, qrs:50, maxQRS:70, p:60, rv:1, shift:-62, breaths:40 },
  infant: { label:'Infant (6 months)', rate:145, hr:[110,170], axis:75, axes:[10,110], pr:110, maxPR:130, qrs:55, maxQRS:75, p:70, rv:0.7, shift:-56, breaths:30 },
  child: { label:'Child (6 years)', rate:100, hr:[75,140], axis:65, axes:[20,120], pr:130, maxPR:160, qrs:60, maxQRS:75, p:80, rv:0, shift:-38, breaths:22 },
  adolescent: { label:'Adolescent (14 years)', rate:85, hr:[60,115], axis:60, axes:[20,120], pr:150, maxPR:170, qrs:70, maxQRS:85, p:90, rv:0, shift:-10, breaths:16 },
};

export const physiologyFields = {
  age: ['Age profile', Object.keys(ageProfiles)],
  habitus: ['Body habitus', ['slender','broad']],
  orientation: ['Frontal rotation (°)', -90,90],
  breathing: ['Respiratory depth (×)', 0,3],
  breaths: ['Breaths/min', 4,80,1],
  qtAdaptation: ['QT adaptation (0–1)',0,1],
  ischaemia: ['Lateral ischaemia',['increasing','resolving']],
  blockRate: ['Bundle block at ≥ bpm',40,240],
  blockSide: ['Rate block side',['RBBB','LBBB']],
  preExciteEvery: ['Accessory pathway every N impulses',2,12,1],
  fusionShare: ['Ventricular share of fusion',0.05,0.95],
  trackingLimit: ['DDD tracking ceiling (bpm)',60,220],
  pacingSite: ['Ventricular pacing site',['RV-apex','RVOT','LV-apex']],
};

export function checkedSettings(group, settings, fields) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error(`${group} must be an object`);
  const result = {};
  for (const [key, value] of Object.entries(settings)) {
    if (!Object.hasOwn(fields,key)) throw new Error(`Unknown ${group} option: ${key}. Choose ${Object.keys(fields).join(', ')}`);
    const [,min,max,step] = fields[key];
    if (Array.isArray(min)) {
      if (!min.includes(value)) throw new Error(`${group}.${key}: choose ${min.join(', ')}`);
    } else if (!Number.isFinite(value) || value < min || value > max || (step === 1 && !Number.isInteger(value))) {
      throw new Error(`${group}.${key}: expected ${step === 1 ? 'an integer' : 'a number'} from ${min} to ${max}`);
    }
    result[key] = value;
  }
  return result;
}

export function profileInput(spec) {
  const settings = spec.physiology;
  if (!settings) return spec;
  const age = ageProfiles[settings.age];
  const atrial = {};
  const defaults = { rhythm: { atrial } };
  if (age) {
    defaults.heart = { p:{ duration:age.p }, qrs:{ axis:age.axis, duration:age.qrs },
      hypertrophy:{ rvh:age.rv }, conditions:{ paediatric:true }, t:{ anteriorShift:age.shift } };
    defaults.rhythm.av = { pr:age.pr };
    atrial.rate = age.rate;
    atrial.respRate = age.breaths;
  }
  if (settings.breaths != null) atrial.respRate = settings.breaths;
  if (settings.breathing != null) atrial.rsa = 0.03 * settings.breathing;
  if (settings.preExciteEvery) {
    defaults.heart = { ...defaults.heart, conduction:{ wpw:true } };
  }
  return deepMerge(defaults,spec);
}

// Resolve beat-specific morphology without changing the segment's base heart.
export function dynamicHeart(heart, beat, settings, duration) {
  let result = heart;
  if (settings.blockRate && beat.kind === 'conducted' && 60 / beat.rr >= settings.blockRate &&
      !heart.conduction.rbbb && !heart.conduction.lbbb) {
    const side = settings.blockSide === 'LBBB' ? 'lbbb' : 'rbbb';
    result = { ...heart, conduction:{ ...heart.conduction, [side]:true } };
  }
  if (settings.ischaemia) {
    const progress = Math.min(1,Math.max(0,beat.t / duration));
    const size = settings.ischaemia === 'increasing' ? progress : 1-progress;
    const infarcts = [...heart.infarcts, { territory:'lateral', stage:'ischemia', size, dynamic:true }];
    result = { ...result, infarcts };
  }
  return result;
}

// Apply an illustrative torso gain and orientation to each placed dipole.
// Preserve lead-local terms; they are already expressed in electrode space.
export function orientComponents(components, settings, phase) {
  const [gain, angle] = settings.habitus === 'slender' ? [1.1,12] : settings.habitus === 'broad' ? [0.8,-12] : [1,0];
  const turn = angle + (settings.orientation ?? 0);
  const tilt = (settings.breathing ?? 0) * 3 * phase;
  if (!turn && !tilt && gain === 1) return;
  for (const c of components) if (c.v) c.v = scale(rotHorizontal(rotFrontal(c.v,turn),tilt),gain);
}

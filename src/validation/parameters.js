import { LEADS } from '../engine/leads.js';

// Bounds here are input and computation limits, not clinical reference ranges.
function bounded(path,value,min,max,integer=false) {
  if (!Number.isFinite(value) || value<min || value>max || (integer && !Number.isInteger(value))) {
    throw Error(`${path}: expected ${integer?'an integer':'a finite number'} between ${min} and ${max}`);
  }
}

function ranges(path,obj,limits) {
  for (const [key,bounds] of Object.entries(limits)) {
    if (obj[key] !== undefined) bounded(`${path}.${key}`,obj[key],...bounds);
  }
}

function flags(path,obj,keys) {
  for (const key of keys) {
    if (obj[key] !== undefined && typeof obj[key] !== 'boolean') throw Error(`${path}.${key} must be boolean`);
  }
}

function fields(path,obj,keys) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error(`${path} must be an object`);
  for (const key of Object.keys(obj)) if (!keys.includes(key)) throw Error(`Unknown ${path} option "${key}"`);
}

function vector(path,v) {
  if (!Array.isArray(v) || v.length!==3) throw Error(`${path} needs three coordinates`);
  for (const x of v) bounded(path,x,-100,100);
}

export function validateFocus(path,focus) {
  fields(path,focus,['axis','anterior','width']);
  bounded(path+'.axis',focus.axis,-360,360);
  bounded(path+'.anterior',focus.anterior,-180,180);
  ranges(path,focus,{width:[40,500]});
  return {...focus};
}

function validateComponent(path,c) {
  const plateau = c?.type === 'p';
  const params = plateau ? ['t0','t1','e0','e1'] : ['t','sl','sr','cusp'];
  fields(path,c,['type','v','leads','tag',...params]);
  if (!plateau && c.type !== 'g') throw Error(`${path}.type must be g or p`);
  if (c.tag !== undefined && typeof c.tag !== 'string') throw Error(`${path}.tag must be text`);
  if (plateau) {
    bounded(path+'.t0',c.t0,-5000,5000);
    bounded(path+'.t1',c.t1,c.t0,5000);
  } else {
    bounded(path+'.t',c.t,-5000,5000);
    ranges(path,c,{cusp:[0,10]});
  }
  for (const key of plateau ? ['e0','e1'] : ['sl','sr']) bounded(`${path}.${key}`,c[key],0.001,1000);
  if (c.leads === undefined) return vector(path+'.v',c.v);
  fields(path+'.leads',c.leads,LEADS);
  if (c.v !== undefined || !Object.keys(c.leads).length) throw Error(`${path}: supply one vector or a nonempty lead map`);
  for (const [key,v] of Object.entries(c.leads)) bounded(`${path}.leads.${key}`,v,-100,100);
}

export function validateHeartParameters(h,path) {
  const v = h.st?.vector;
  // Boolean ST flags in legacy cases have zero displacement.
  if (Array.isArray(v)) vector(path+'.st.vector',v);
  else if (v != null && typeof v !== 'boolean') {
    fields(path+'.st.vector',v,['axis','anterior','mv']);
    ranges(path+'.st.vector',v,{axis:[-360,360],anterior:[-180,180],mv:[-100,100]});
  }
  if (h.t) flags(path+'.t',h.t,['inverted']);
  const c = h.conduction;
  if (c) {
    flags(path+'.conduction',c,['lbbb','ivcd','mbbb']);
    for (const key of ['lafb','lpfb']) {
      if (c[key] !== undefined && typeof c[key] !== 'boolean') bounded(`${path}.conduction.${key}`,c[key],-360,360);
    }
  }
  if (h.hypertrophy) {
    flags(path+'.hypertrophy',h.hypertrophy,['lvhStrain','rvhStrain','lae','rae']);
    ranges(path+'.hypertrophy',h.hypertrophy,{lvh:[0,5],rvh:[0,5],septal:[0,5]});
  }
  for (const mi of h.infarcts ?? []) flags(path+'.infarcts',mi,['qWaves','pseudo']);
  if (h.extraComponents !== undefined) {
    const components = h.extraComponents;
    if (!Array.isArray(components) || components.length>128) throw Error(`${path}.extraComponents must be an array of up to 128 waves`);
    for (const [i,wave] of components.entries()) validateComponent(`${path}.extraComponents[${i}]`,wave);
  }
}

export function validateRhythmParameters(r,path) {
  const a = r.atrial;
  if (a) {
    const p = path+'.atrial';
    flags(p,a,['reentry']);
    ranges(p,a,{variability:[0,1],rsa:[0,1],respRate:[0,120],exitBlock:[0,1000,true],
      flutterAmplitude:[0,10],fibAmplitude:[0,10],fibFrequency:[0.1,100]});
    if (a.foci != null) {
      if (!Array.isArray(a.foci) || !a.foci.length) throw Error(`${p}.foci must be a nonempty array`);
      for (const axis of a.foci) bounded(p+'.foci',axis,-360,360);
    }
    if (a.pause != null) {
      fields(p+'.pause',a.pause,['probability','duration','ensure']);
      ranges(p+'.pause',a.pause,{probability:[0,1],duration:[0.001,600]});
      flags(p+'.pause',a.pause,['ensure']);
    }
  }
  if (r.av) {
    ranges(path+'.av',r.av,{ratio:[1,12,true],cycle:[2,12,true],increment:[0,1000],erp:[0,5000],
      afIrregularity:[0,2],dropProbability:[0,1]});
    flags(path+'.av',r.av,['ashman']);
  }
  if (r.escape) flags(path+'.escape',r.escape,['junctionalEnabled','ventricularEnabled','retrogradeP']);
  if (r.ventricular) ranges(path+'.ventricular',r.ventricular,{vfAmplitude:[0,20]});
  if (r.pacing) {
    ranges(path+'.pacing',r.pacing,{spikeAmplitude:[0,100]});
    flags(path+'.pacing',r.pacing,['bipolar','ensureCaptureFailure']);
  }
  for (const x of r.ectopy ?? []) {
    const p = path+'.ectopy';
    ranges(p,x,{coupling:[0.001,60000],runLength:[1,1000,true],runRate:[1,600],pAxis:[-360,360],focusAxis:[-360,360]});
    flags(p,x,['ensure','multifocal','interpolated']);
    if (x.aberrancy !== 'auto') flags(p,x,['aberrancy']);
    if (Array.isArray(x.focus) && !x.focus.length) throw Error(`${p}.focus must not be empty`);
  }
}

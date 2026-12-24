import { LEADS } from '../engine/leads.js';

const paperDefaults = { layout:'3x4', speed:25, gain:10, rowDuration:10, theme:'red', paperStyle:'light' };
const displayChoices = {
  layout:['3x4','cabrera','6x2','12x1','strip'],
  theme:['red','pink','green','blue','bw','monitor'],
  paperStyle:['light','grey','night'],
  pageTheme:['light','dark'],
  header:[true,false,'compact'],
};
const dimensions = ['speed','gain','rowDuration','duration','stripDuration','rowHeight','lineWidth','margin'];
const switches = ['footer','measurements','trueScale','reviewSheet'];
const labels = ['title','subtitle','info','filterLabel','category','description','presetId','fileBase','reviewReference'];
const displayKeysAllowed = new Set([
  ...Object.keys(displayChoices),...dimensions,...switches,...labels,
  'rhythmLeads','stripLeads','onCell','deflate','generatedAt','pdfBytes','notes',
  // createECG carries its inputs through to the renderer.
  'preset','presetVersion','spec','seed',
]);

function checkNotes(notes) {
  if (notes === false) return;
  if (typeof notes !== 'object' || Array.isArray(notes) ||
      (notes.summary != null && typeof notes.summary !== 'string') ||
      (notes.features != null && (!Array.isArray(notes.features) || notes.features.some(f=>typeof f !== 'string')))) {
    throw Error('Invalid notes');
  }
  const s = notes.source;
  if (s != null && (typeof s.title !== 'string' || typeof s.url !== 'string' || !/^https?:\/\/\S+$/i.test(s.url) ||
      (s.license != null && typeof s.license !== 'string'))) throw Error('Invalid notes.source; use an HTTP(S) link');
}

// Explicit settings win over preset settings. Absence never erases a preset default.
export function resolveDisplay(options = {}, preset = {}) {
  const d = { ...paperDefaults };
  for (const layer of [preset,options]) {
    if (!layer || typeof layer !== 'object' || Array.isArray(layer)) throw Error('Expected display options');
    for (const [k,v] of Object.entries(layer)) {
      if (!displayKeysAllowed.has(k)) throw Error(`Unknown display option "${k}"`);
      if (v != null) d[k] = v;
    }
  }
  for (const [key,choices] of Object.entries(displayChoices)) {
    const v = d[key];
    if (key === 'theme' && typeof v === 'object' && !Array.isArray(v)) {
      for (const [k,color] of Object.entries(v)) {
        if (!['bg','minor','major','trace','text','cal','link'].includes(k) ||
            typeof color !== 'string' || !/^#[\da-f]{3}([\da-f]{3})?$/i.test(color)) throw Error(`Invalid theme.${k} colour`);
      }
    } else if (v != null && !choices.includes(v)) throw Error(`Unknown ${key} "${v}" (valid: ${choices.join(', ')})`);
  }
  for (const key of dimensions) {
    const min = key === 'margin' ? 0 : key === 'rowDuration' ? 0.1 : 0.001;
    const v = d[key];
    if (v != null && (!Number.isFinite(v) || v < min || v > 1000)) {
      throw Error(`${key} must be a finite number between ${min} and 1000`);
    }
  }
  d.rhythmLeads ??= ['II'];
  d.stripLeads ??= d.rhythmLeads;
  for (const key of ['rhythmLeads','stripLeads']) {
    const list = d[key];
    if (!Array.isArray(list) || list.length > 24) throw Error(`${key} must be an array of up to 24 lead names`);
    for (const name of list) {
      if (typeof name !== 'string' || !LEADS.includes(name.replace(/^-/,''))) {
        throw Error(`Unknown lead "${name}" in ${key} (available: ${LEADS.join(', ')}; prefix with "-" to invert)`);
      }
    }
    d[key] = [...list];
  }
  if (d.layout === 'strip' && !d.stripLeads.length) throw Error('A strip requires at least one lead');
  for (const key of switches) {
    if (d[key] != null && typeof d[key] !== 'boolean') throw Error(`${key} must be boolean`);
  }
  for (const key of labels) {
    if (d[key] != null && typeof d[key] !== 'string') throw Error(`${key} must be text`);
  }
  for (const key of ['onCell','deflate']) {
    if (d[key] != null && typeof d[key] !== 'function') throw Error(`${key} must be a function`);
  }
  if (d.generatedAt != null && (!(d.generatedAt instanceof Date) || !Number.isFinite(+d.generatedAt))) throw Error('Invalid generatedAt');
  if (d.pdfBytes != null && !(d.pdfBytes instanceof Uint8Array)) throw Error('Invalid pdfBytes');
  if (d.presetVersion != null && (!Number.isSafeInteger(d.presetVersion) || d.presetVersion<1)) throw Error('Invalid presetVersion');
  if (d.notes != null) checkNotes(d.notes);
  return d;
}

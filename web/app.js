import {
  renderSVG, renderPDF, renderReportHTML, describeTracing, checkSpec, PRESETS, presetCategories, deepMerge, DEFAULT_HEART, DEFAULT_RHYTHM, TERRITORIES, FOCI,
} from '../src/index.js';
import { caseMetadata, savedPreset } from '../src/presets.js';
import { resolveDisplay } from '../src/validation/display.js';
import { recordingCache } from '../src/runtime/recording.js';
import { simulationRunner } from '../src/runtime/simulation.js';
import { measureTool } from './tools.js';
import { quizTool } from './quiz.js';
import { monitorTool } from './monitor.js';
import { timelineTool } from './timeline.js';
import { explainTool } from './explain.js';
import { compareTool } from './compare.js';
import { vectorTool } from './vector.js';
import { physiologyTool, artefactTool } from './physiology.js';
import { profileInput } from '../src/engine/phys-profile.js';
import { setupSettings } from './settings.js';
import { setupLibrary } from './library.js';
import { setupHistory } from './history.js';
import { setupWorkspace } from './workspace.js';
import { settingWarnings } from '../src/validation/consistency.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clone = (x) => JSON.parse(JSON.stringify(x ?? {}));

const state = { spec: { seed: 7, duration: 10 }, timer: null, jsonDirty: false };
const recordings = recordingCache();
// The standalone file runs a classic inline script. Reuse its source for the
// worker so file:// needs neither a server nor a second copy of the engine.
const inlineApp = document.currentScript?.textContent;
function createSimulationWorker() {
  if (!inlineApp) return new Worker(new URL('./worker.js',document.baseURI),{type:'module'});
  const url = URL.createObjectURL(new Blob([inlineApp],{type:'text/javascript'}));
  try { return new Worker(url); }
  finally { URL.revokeObjectURL(url); }
}
const simulation = simulationRunner(createSimulationWorker,ecg=>{
  recordings.store(ecg);
  paintRecording(ecg);
},generationError);

// ------------------------------------------------------------------ helpers
function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setPath(obj, path, val) {
  const ks = path.split('.');
  let o = obj;
  for (let i = 0; i < ks.length - 1; i++) {
    if (typeof o[ks[i]] !== 'object' || o[ks[i]] === null) o[ks[i]] = {};
    o = o[ks[i]];
  }
  if (val === undefined) delete o[ks[ks.length - 1]];
  else o[ks[ks.length - 1]] = val;
}
function effective() {
  const input = profileInput(state.spec);
  return {
    duration: 10,
    leadReversal: 'none',
    ...state.spec,
    rhythm: deepMerge(DEFAULT_RHYTHM, input.rhythm || {}),
    heart: deepMerge(DEFAULT_HEART, input.heart || {}),
  };
}
function parseVal(el) {
  const t = el.dataset.type;
  if (el.type === 'checkbox') return el.checked;
  const v = el.value;
  if (t === 'number') return v === '' ? undefined : Number(v);
  if (t === 'numornull') return v === '' ? null : Number(v);
  if (t === 'json') return JSON.parse(v);
  return v;
}
function writeVal(el, v) {
  if (el.type === 'checkbox') { el.checked = !!v; return; }
  if (el.dataset.type === 'json') {
    const s = JSON.stringify(v === undefined ? false : v);
    const opt = [...el.options].find((o) => o.value === s) || [...el.options].find((o) => o.value === 'true' && v);
    el.value = opt ? opt.value : el.options[0].value;
    return;
  }
  el.value = v === null || v === undefined ? '' : v;
  const out = el.parentElement.querySelector('output');
  if (out) out.textContent = el.value;
}

// ------------------------------------------------------------------ build static UI
function buildPresetSelect() {
  const sel = $('#preset');
  const cats = presetCategories();
  for (const [cat, list] of Object.entries(cats)) {
    const g = document.createElement('optgroup');
    g.label = cat;
    for (const p of list) {
      const o = document.createElement('option');
      o.value = p.id; o.textContent = p.name;
      g.appendChild(o);
    }
    sel.appendChild(g);
  }
  sel.value = 'normal';
}
// ------------------------------------------------------------------ preset search
// Common abbreviations / synonyms so a clinician's shorthand finds the preset.
// Each value lists alternative phrases (separated by "|"); a phrase must appear as a whole.
const PS_ALIASES = {
  af: 'atrial fibrillation', afib: 'atrial fibrillation', aflutter: 'atrial flutter', vt: 'ventricular tachycardia|vt',
  vf: 'ventricular fibrillation', svt: 'svt|supraventricular|avnrt|avrt', mi: 'infarction|stemi', ami: 'infarction|stemi',
  omi: 'occlusion|stemi', nstemi: 'ischaemia|st depression', chb: 'complete heart block', avb: 'av block', pe: 'pulmonary embolism',
  tdp: 'torsades', pvc: 'pvcs|ventricular ectopic|premature ventricular', pac: 'pacs|atrial ectopic|premature atrial',
  wpw: 'wolff-parkinson-white|pre-excitation', hyperk: 'hyperkalaemia', hypok: 'hypokalaemia', hyperkalemia: 'hyperkalaemia',
  hypokalemia: 'hypokalaemia', hypocalcemia: 'hypocalcaemia', hypercalcemia: 'hypercalcaemia', ischemia: 'ischaemia',
  ischemic: 'ischaemia', lqts: 'long qt', bbb: 'bundle branch block', ivcd: 'intraventricular conduction delay',
  tca: 'tricyclic|sodium-channel', paced: 'pacing|pacemaker', pacemaker: 'paced|pacing', hcm: 'hypertrophic cardiomyopathy',
  dcm: 'dilated cardiomyopathy', arvc: 'arrhythmogenic', sss: 'sick sinus', brady: 'bradycardia', tachy: 'tachycardia',
};
const psNorm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2013\u2014]/g, '-');
const reEsc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let searchIndex = null;
function buildSearchIndex() {
  searchIndex = PRESETS.map((p) => ({
    p,
    name: psNorm(p.name),
    id: psNorm(p.id),
    cat: psNorm(p.category || ''),
    body: psNorm([p.summary, p.description, p.source && p.source.title].filter(Boolean).join(' ')),
  }));
}
// score one phrase against one preset (0 = no match); matches start at a word boundary so "af"
// finds "AF" but not "after", while a prefix such as "hyperkal" still works
function phraseScore(e, w) {
  const atWord = new RegExp('(^|[^a-z0-9])' + reEsc(w));
  if (e.id === w) return 120;
  if (atWord.test(e.name)) return e.name.startsWith(w) ? 100 : 80;
  if (atWord.test(e.id)) return 60;
  if (w.length >= 4 && e.name.includes(w)) return 50;
  if (atWord.test(e.cat)) return 35;
  if (atWord.test(e.body)) return 15;
  return 0;
}
function scorePreset(e, terms) {
  let total = 0;
  for (const { word, alts } of terms) {
    // a typed word matches if it, or any whole alias phrase for it, is found; keep the best score
    let best = phraseScore(e, word);
    for (const a of alts) best = Math.max(best, 0.95 * phraseScore(e, a));
    if (!best) return 0; // every typed word must match somewhere
    total += best;
  }
  return total;
}
function searchPresets(q,limit=40) {
  const raw = psNorm(q).trim().split(/\s+/).filter(Boolean);
  if (!raw.length) return [];
  const terms = raw.map((w) => ({ word: w, alts: Object.hasOwn(PS_ALIASES,w) ? PS_ALIASES[w].split('|') : [] }));
  return searchIndex
    .map((e) => ({ p: e.p, s: scorePreset(e, terms) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || a.p.name.localeCompare(b.p.name))
    .slice(0, limit)
    .map((r) => r.p);
}
const psEsc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function psHighlight(text, q) {
  const words = psNorm(q).trim().split(/\s+/).filter((w) => w.length > 1);
  let out = psEsc(text);
  if (!words.length) return out;
  const re = new RegExp('(' + words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
  return out.replace(re, '<mark>$1</mark>');
}
function setupPresetSearch() {
  buildSearchIndex();
  const input = $('#presetSearch'), list = $('#presetResults');
  let results = [], active = -1;
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
  const render = (reset) => {
    const q = input.value;
    results = searchPresets(q);
    if (reset) active = results.length ? 0 : -1;
    if (!q.trim()) { close(); return; }
    list.innerHTML = results.length
      ? results.map((p, i) => `<li role="option" id="ps-${i}" data-id="${p.id}" aria-selected="${i === active}">` +
          `<span class="n">${psHighlight(p.name, q)}</span><span class="c">${psEsc(p.category)}</span>` +
          (p.summary ? `<span class="s">${psEsc(p.summary)}</span>` : '') + '</li>').join('')
      : '<li class="empty">No matching presets</li>';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) input.setAttribute('aria-activedescendant', 'ps-' + active); else input.removeAttribute('aria-activedescendant');
  };
  const choose = (id) => {
    if (!id) return;
    $('#preset').value = id;
    loadPreset(id);
    input.value = '';
    close();
    input.blur();
    if (isPhone()) setPanelCollapsed(true, false);
  };
  const move = (d) => {
    if (!results.length) return;
    active = (active + d + results.length) % results.length;
    render();
    list.querySelector(`#ps-${active}`)?.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('input', () => render(true));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) { render(true); return; } move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(results[Math.max(0, active)]?.id); }
    else if (e.key === 'Escape') { if (!list.hidden) { e.preventDefault(); close(); } else input.value = ''; }
  });
  input.addEventListener('focus', () => { if (input.value.trim()) render(true); });
  // mousedown (not click) so the choice lands before the input's blur closes the list
  list.addEventListener('mousedown', (e) => { const li = e.target.closest('li[data-id]'); if (li) { e.preventDefault(); choose(li.dataset.id); } });
  input.addEventListener('blur', () => setTimeout(close, 120));
}

// ------------------------------------------------------------------ light / dark theme
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const b = $('#btnTheme');
  const dark = theme === 'dark';
  const svgI = (body) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  b.innerHTML = dark
    ? svgI('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>')
    : svgI('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>');
  b.setAttribute('aria-pressed', String(dark));
  b.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
}
function setupThemeToggle() {
  let saved = null;
  try { saved = localStorage.getItem('ecg.theme'); } catch { /* storage unavailable */ }
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  // no saved choice: follow the operating-system setting (and keep following it while it changes)
  applyTheme(saved || (mq && mq.matches ? 'dark' : 'light'));
  mq?.addEventListener?.('change', (e) => {
    let s2 = null; try { s2 = localStorage.getItem('ecg.theme'); } catch { /* ignore */ }
    if (!s2) applyTheme(e.matches ? 'dark' : 'light');
  });
  $('#btnTheme').onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { localStorage.setItem('ecg.theme', next); } catch { /* storage unavailable */ }
  };
}

// ------------------------------------------------------------------ collapsible side panel
function setPanelCollapsed(collapsed, remember = true) {
  const drawer = isPhone() && !collapsed;
  const release = $('.view').inert;
  for (const el of $$('header,.view,#quickBar')) el.inert = drawer;
  $('main').classList.toggle('collapsed', collapsed);
  $('#mobilePanel').setAttribute('aria-expanded',String(drawer));
  if (drawer) $('#editorClose').focus();
  else if (release) $(isPhone()?'#mobilePanel':'#btnPanel').focus({preventScroll:true});
  const b = $('#btnPanel');
  b.setAttribute('aria-expanded', String(!collapsed));
  const label = collapsed ? 'Show settings ( [ )' : 'Hide settings ( [ )';
  b.title = label; b.setAttribute('aria-label', label.replace(/ \(.*$/, ''));
  if (remember && !isPhone()) {
    state.desktopCollapsed = collapsed;
    try { localStorage.setItem('ecg.panelCollapsed', collapsed ? '1' : '0'); } catch { /* storage unavailable */ }
  }
}
// On phones and tablets the controls are a drawer over the ECG: closed at start, and closed again after a preset
// is chosen so the new tracing is in view. The saved open/closed choice is the desktop one only.
const isPhone = () => !!(window.matchMedia && window.matchMedia('(max-width: 900px)').matches);
function setupPanelToggle() {
  state.desktopCollapsed = false;
  try { state.desktopCollapsed = localStorage.getItem('ecg.panelCollapsed') === '1'; } catch { /* storage unavailable */ }
  setPanelCollapsed(isPhone() || state.desktopCollapsed, false);
  $('#scrim').onclick = () => setPanelCollapsed(true, false);
  $('#editorClose').onclick = () => setPanelCollapsed(true,false);
  $('#btnPanel').onclick = () => setPanelCollapsed(!$('main').classList.contains('collapsed'));
  matchMedia('(max-width:900px)').addEventListener('change',()=>{
    if (!$('#paperView').classList.contains('expanded')) setPanelCollapsed(isPhone() || state.desktopCollapsed,false);
  });
}

function buildFoci() {
  for (const sel of $$('select[data-foci]')) {
    for (const k of Object.keys(FOCI)) {
      const o = document.createElement('option'); o.value = k; o.textContent = k; sel.appendChild(o);
    }
    if (sel.hasAttribute('data-multi')) {
      const o = document.createElement('option'); o.value = 'multifocal'; o.textContent = 'multifocal'; sel.appendChild(o);
    }
  }
}

const STAGES = [['hyperacute', 'Hyperacute T'], ['acute', 'Acute (STEMI)'], ['evolving', 'Evolving (Q + T inv.)'], ['reperfused', 'Reperfused (T inv., no Q)'], ['old', 'Old (Q waves)'], ['ischemia', 'Ischaemia (ST ↓)']];
function renderInfarcts() {
  const box = $('#infarcts');
  box.innerHTML = '';
  const list = getPath(state.spec, 'heart.infarcts') || [];
  list.forEach((mi, i) => {
    const row = document.createElement('div');
    row.className = 'triple';
    row.style.margin = '4px 0';
    row.innerHTML = `<select data-k="territory">${Object.keys(TERRITORIES).map((t) => `<option ${t === mi.territory ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <select data-k="stage">${STAGES.map(([v, l]) => `<option value="${v}" ${v === (mi.stage || 'acute') ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div style="display:flex;gap:4px"><input data-k="size" type="number" step="0.1" min="0.2" max="2" value="${mi.size ?? 1}" title="size"><button type="button" data-k="del" title="remove">×</button></div>`;
    for (const field of row.querySelectorAll('[data-k]')) {
      const key = field.dataset.k;
      field.setAttribute('aria-label',key==='del' ? `Remove infarct ${i+1}` : `Infarct ${i+1} ${key}`);
    }
    row.addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (!k || k === 'del') return;
      list[i][k] = k === 'size' ? Number(e.target.value) : e.target.value;
      changed();
    });
    row.querySelector('[data-k=del]').onclick = () => { list.splice(i, 1); renderInfarcts(); changed(); };
    box.appendChild(row);
  });
}

// ------------------------------------------------------------------ spec <-> UI
function specToUi() {
  const eff = effective();
  for (const el of $$('[data-path]')) writeVal(el, getPath(eff, el.dataset.path));
  const r = eff.rhythm, h = eff.heart, c = h.conditions || {};
  $('#rvForceLabel').textContent = c.paediatric ? 'RV force' : 'RVH';
  // escape
  const esc = r.escape;
  let type = 'none', rate = 40;
  if (esc.junctionalEnabled !== false && esc.junctional > 0) { type = 'junctional'; rate = esc.junctional; }
  else if (esc.ventricularEnabled !== false && esc.ventricular > 0) { type = 'ventricular'; rate = esc.ventricular; }
  ui('escapeType').value = type; ui('escapeRate').value = rate;
  ui('pauseProb').value = r.atrial.pause?.probability ?? '';
  ui('pauseDur').value = r.atrial.pause?.duration ?? '';
  // ectopy
  const pvc = r.ectopy.find((e) => e.type === 'PVC');
  ui('pvcPattern').value = pvc?.pattern ?? '';
  ui('pvcFocus').value = pvc ? (Array.isArray(pvc.focus) ? 'multifocal' : pvc.focus || 'RVOT') : 'RVOT';
  ui('pvcProb').value = pvc?.probability ?? '';
  ui('pvcInterp').checked = !!pvc?.interpolated;
  ui('pvcCoupling').value = pvc?.coupling ?? '';
  const pac = r.ectopy.find((e) => e.type === 'PAC' || e.type === 'PJC');
  ui('pacPattern').value = pac?.pattern ?? '';
  ui('pacType').value = pac?.type ?? 'PAC';
  ui('pacProb').value = pac?.probability ?? '';
  ui('pacAberrant').checked = pac?.aberrancy === true;
  ui('pacCoupling').value = pac?.coupling ?? '';
  // conditions
  const k = c.hyperkalemia ? 'hyper' + c.hyperkalemia : c.hypokalemia ? 'hypo' + c.hypokalemia : '';
  ui('potassium').value = k;
  ui('calcium').value = c.hypercalcemia ? 'hyper' : c.hypocalcemia ? 'hypo' : '';
  ui('stGlobal').value = c.leftMain || c.diffuseIschemia ? 'leftMain' : c.pericarditis ? 'pericarditis' : c.wellens === 'A' ? 'wellensA' : c.wellens ? 'wellensB' : c.deWinter ? 'deWinter' : '';
  ui('lowVoltage').checked = !!c.lowVoltage;
  // noise
  const n = state.spec.noise;
  ui('noise').value = n === false ? 'clean' : !n ? 'low' : n.baseline >= 0.25 ? 'heavy' : n.baseline >= 0.1 ? 'moderate' : 'low';
  ui('hum').value = n && n.powerline ? String(n.powerlineFreq || 50) : '0';
  $('#segWarn').style.display = state.spec.segments ? 'block' : 'none';
  renderInfarcts();
  $('#json').value = JSON.stringify(state.spec, null, 2);
  state.refreshSettings();
}

const ui = (name) => $(`[data-ui="${name}"]`);

function uiToSpec(name) {
  const s = state.spec;
  const num = (n) => (ui(n).value === '' ? undefined : Number(ui(n).value));
  if (name === 'escapeType' || name === 'escapeRate') {
    const t = ui('escapeType').value, rate = num('escapeRate') ?? 40;
    if (t === 'junctional') setPath(s, 'rhythm.escape', { ...(getPath(s, 'rhythm.escape') || {}), junctionalEnabled: true, junctional: rate });
    else if (t === 'ventricular') setPath(s, 'rhythm.escape', { ...(getPath(s, 'rhythm.escape') || {}), junctionalEnabled: false, ventricularEnabled: true, ventricular: rate });
    else setPath(s, 'rhythm.escape', { junctionalEnabled: false, ventricularEnabled: false });
  }
  if (name === 'pauseProb' || name === 'pauseDur') {
    const p = num('pauseProb');
    setPath(s, 'rhythm.atrial.pause', p ? { probability: p, duration: num('pauseDur') ?? 2 } : undefined);
  }
  if (name.startsWith('pvc') || name.startsWith('pac')) {
    const rules = [];
    const pp = ui('pvcPattern').value;
    if (pp) {
      const f = ui('pvcFocus').value;
      rules.push({
        type: 'PVC', pattern: pp,
        focus: f === 'multifocal' ? ['RVOT', 'LV-apex', 'LV-lateral'] : f,
        multifocal: f === 'multifocal' || undefined,
        probability: num('pvcProb') ?? (pp === 'run' ? 0.08 : 0.15),
        coupling: num('pvcCoupling'),
        interpolated: ui('pvcInterp').checked || undefined,
      });
    }
    const ap = ui('pacPattern').value;
    if (ap) {
      rules.push({
        type: ui('pacType').value, pattern: ap,
        probability: num('pacProb') ?? 0.15,
        coupling: num('pacCoupling'),
        aberrancy: ui('pacAberrant').checked ? true : 'auto',
      });
    }
    setPath(s, 'rhythm.ectopy', JSON.parse(JSON.stringify(rules)));
  }
  const cond = () => { if (!getPath(s, 'heart.conditions')) setPath(s, 'heart.conditions', {}); return s.heart.conditions; };
  if (name === 'potassium') {
    const c = cond(); delete c.hyperkalemia; delete c.hypokalemia;
    const v = ui('potassium').value;
    if (v.startsWith('hyper')) c.hyperkalemia = Number(v.slice(5));
    if (v.startsWith('hypo')) c.hypokalemia = Number(v.slice(4));
  }
  if (name === 'calcium') {
    const c = cond(); delete c.hypercalcemia; delete c.hypocalcemia;
    const v = ui('calcium').value;
    if (v === 'hyper') c.hypercalcemia = 1;
    if (v === 'hypo') c.hypocalcemia = 1;
  }
  if (name === 'stGlobal') {
    const c = cond();
    for (const k of ['leftMain', 'diffuseIschemia', 'pericarditis', 'wellens', 'deWinter']) delete c[k];
    const v = ui('stGlobal').value;
    if (v === 'leftMain') c.leftMain = 1;
    if (v === 'pericarditis') c.pericarditis = true;
    if (v === 'wellensA') c.wellens = 'A';
    if (v === 'wellensB') c.wellens = 'B';
    if (v === 'deWinter') c.deWinter = true;
  }
  if (name === 'lowVoltage') {
    const c = cond();
    if (ui('lowVoltage').checked) c.lowVoltage = 0.4; else delete c.lowVoltage;
  }
  if (name === 'noise' || name === 'hum') {
    const levels = {
      clean: false,
      low: { baseline: 0.03, muscle: 0.004 },
      moderate: { baseline: 0.12, muscle: 0.014, motion: 1 },
      heavy: { baseline: 0.3, muscle: 0.035, motion: 3 },
    };
    let n = levels[ui('noise').value];
    const hum = Number(ui('hum').value);
    if (hum) n = { ...(n || { baseline: 0, muscle: 0 }), powerline: 0.03, powerlineFreq: hum };
    s.noise = n;
  }
}

// ------------------------------------------------------------------ generate & export
function displayOpts() {
  const leads = ui('leads').value.split(',').map((x) => x.trim()).filter(Boolean);
  return resolveDisplay({
    layout: ui('layout').value,
    rhythmLeads: leads.length ? leads : undefined,
    rowDuration: ui('rowDuration').value === '' ? undefined : Number(ui('rowDuration').value),
    speed: Number(ui('speed').value),
    gain: Number(ui('gain').value),
    theme: ui('theme').value,
    paperStyle: state.paperStyle || 'light',
    title: ui('title').value || state.meta.title,
  });
}

function showAbout(ecg) {
  const el = $('#about');
  const n = state.meta.notes;
  if (!state.meta.presetId) {
    const findings = describeTracing(ecg).map(({ label, groups }) =>
      [label, ...groups.flatMap((g) => g.items)].filter(Boolean).join(' · '));
    el.textContent = 'In this tracing: ' + findings.join(' | ');
    el.hidden = false;
    return;
  }
  if (!n) { el.hidden = true; el.innerHTML = ''; return; }
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  el.hidden = false;
  const kf = n.features && n.features.length
    ? `<div class="kf"><b>Key ECG features:</b><ul>${n.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>` : '<br>';
  const src = n.source
    ? `<span class="src">Source &amp; further reading (real ECG examples): <a href="${esc(n.source.url)}" target="_blank" rel="noopener">${esc(n.source.title)}</a> (external page, ${esc(n.source.license)}). Summary written for this project; the tracing above is synthetic.</span>` : '';
  el.innerHTML = `<b>About this diagnosis.</b> ${n.summary ? esc(n.summary) : ''}${kf}${src}`;
}

function setExports(enabled) {
  for (const button of $$('[data-tool],#mobileExport')) button.disabled = !enabled;
  for (const id of ['btnSvg', 'btnPng', 'btnPdf']) $('#' + id).disabled = !enabled;
  const link = $('#btnOpen');
  link.setAttribute('aria-disabled', String(!enabled));
  if (enabled) link.href = '#';
  else link.removeAttribute('href');
}

function showWarnings(messages) {
  for (const box of $$('.settingWarnings')) {
    box.hidden = !messages.length;
    box.replaceChildren(...messages.map(text=>{
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
  }
}

function invalidate(message) {
  simulation.invalidate();
  showWarnings([]);
  state.history.pending();
  clearTimeout(state.timer);
  state.lastEcg = null;
  state.lastSvg = '';
  setExports(false);
  $('#about').hidden = true;
  $('#inspector').hidden = true;
  $('#meta').textContent = message;
  $('#editorError').textContent = message.startsWith('Error:') ? message : '';
}

function generationError(err) {
  invalidate('Error: ' + err.message);
  $('#ecg').replaceChildren();
}

function paintRecording(ecg) {
  try {
    state.meta = caseMetadata(state.presetRef, state.spec);
    const display = displayOpts();
    const svg = renderSVG(ecg, display);
    state.lastSvg = svg;
    state.lastEcg = ecg;
    state.history.commit();
    $('#ecg').innerHTML = svg;
    showAbout(ecg);
    setExports(true);
    $('#meta').textContent = '';
    $('#editorError').textContent = '';
    showWarnings(settingWarnings(ecg));
    state.updateWorkspace(ecg,display);
  } catch (err) { generationError(err); }
}

function generate() {
  if (state.jsonDirty) return;
  clearTimeout(state.timer);
  try {
    const { spec, cached } = recordings.prepare(state.spec);
    state.spec.seed = spec.seed;
    if (cached) {
      simulation.invalidate();
      paintRecording(cached);
    }
    else {
      invalidate('Updating ECG.');
      simulation.run(clone(spec));
    }
  } catch (err) { generationError(err); }
  $('#json').value = JSON.stringify(state.spec, null, 2);
}

function changed() {
  if (state.jsonDirty) return;
  invalidate('Updating ECG…');
  state.timer = setTimeout(generate, 120);
}

function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const fileBase = () => (ui('title').value || state.meta.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ecg';

// Context for the PDF and the new-tab report: display options plus what we know about the preset.
// The preset id is only named as "the way to reproduce this" while the spec still equals the preset.
function reportCtx() {
  return {
    ...state.meta,
    ...displayOpts(),
    spec: state.lastEcg.spec,
    generatedAt: new Date(),
    pageTheme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    fileBase: fileBase(),
    reviewSheet: $('#reviewSheet').checked, // a fillable clinical review sheet after the ECG
    trueScale: $('#pdfScale').value === 'actual',
  };
}

function pdfBlob(ctx) {
  return new Blob([renderPDF(state.lastEcg, ctx)], { type: 'application/pdf' });
}

function exportPdf() {
  if (!state.lastEcg) return;
  try { download(fileBase() + '.pdf', pdfBlob(reportCtx())); }
  catch (err) { console.error(err); alert('Could not create the PDF: ' + err.message); }
}

// Open the current ECG with all its data in a new tab (a stand-alone page; it can also print / save as PDF).
// The button is a real <a target="_blank">: its address is filled in during the click, so the browser
// treats it as a link the user followed and never blocks it as a pop-up.
function prepareReportLink(e) {
  const a = e.currentTarget;
  if (!state.lastEcg) { e.preventDefault(); return; }
  try {
    const ctx = reportCtx();
    // the PDF goes inside the report page, so its Download PDF button does not depend on this tab
    const html = renderReportHTML(state.lastEcg, { ...ctx, pdfBytes: renderPDF(state.lastEcg, ctx) });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    // (not revoked: an open report tab keeps using it when refreshed)
    a.href = url;
  } catch (err) { e.preventDefault(); console.error(err); alert('Could not open the report: ' + err.message); }
}

function exportPng() {
  const svg = state.lastSvg;
  if (!svg) return;
  const name = fileBase() + '.png';
  const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const pxPerMm = 8; // ~200 dpi
  const w = Math.round(Number(vb[1]) * pxPerMm), h = Math.round(Number(vb[2]) * pxPerMm);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, `width="${w}" height="${h}"`)], { type: 'image/svg+xml' }));
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(url);
    c.toBlob((b) => { if (b && state.lastSvg === svg) download(name, b); }, 'image/png');
  };
  img.src = url;
}

// ------------------------------------------------------------------ random ECG
function surprise() {
  const r = Math.random;
  const pick = (a) => a[Math.floor(r() * a.length)];
  const base = pick(PRESETS);
  const spec = clone(base.spec);
  spec.seed = Math.floor(r() * 1e6);
  // layer one or two extra findings on top of a random preset (only where it stays plausible)
  const extras = [
    (s) => setPath(s, 'rhythm.av.pr', 220 + Math.round(r() * 80)),
    (s) => setPath(s, 'heart.conduction.rbbb', true),
    (s) => setPath(s, 'heart.conduction.lafb', true),
    (s) => setPath(s, 'heart.hypertrophy.lvh', 1),
    (s) => setPath(s, 'rhythm.ectopy', [{ type: 'PVC', pattern: pick(['random', 'trigeminy']), probability: 0.15, focus: pick(Object.keys(FOCI)) }]),
    (s) => setPath(s, 'heart.qrs.axis', Math.round(-40 + r() * 160)),
    (s) => setPath(s, 'heart.infarcts', [{ territory: pick(Object.keys(TERRITORIES)), stage: pick(['acute', 'old', 'evolving']) }]),
  ];
  if (!spec.segments && r() < 0.7) pick(extras)(spec);
  $('#preset').value = base.id;
  applyPreset(base, spec);
}

// ------------------------------------------------------------------ wire up
function loadPreset(id) {
  const p = PRESETS.find((x) => x.id === id);
  $('#preset').value = id;
  applyPreset(p, { ...clone(p.spec), seed: state.spec.seed ?? 7 });
}

function applyPreset(p, spec) {
  state.newBase = true;
  state.rememberPreset(p.id);
  state.spec = spec;
  state.jsonDirty = false;
  state.presetRef = p;
  const { layout, gain, speed, rowDuration, rhythmLeads, stripLeads } = resolveDisplay(p.display);
  ui('layout').value = layout;
  ui('gain').value = gain;
  ui('speed').value = speed;
  ui('rowDuration').value = rowDuration;
  ui('leads').value = (layout === 'strip' ? stripLeads : rhythmLeads).join(',');
  $('#presetNote').textContent = '';
  ui('title').value = '';
  specToUi();
  generate();
}

function setupTraining() {
  const dialog = $('#training'), root = $('#toolBody');
  let cleanup, timelineDraft;
  function close() {
    cleanup?.();
    cleanup = null;
    root.replaceChildren();
    dialog.close();
  }
  function open(name, data) {
    cleanup?.();
    root.replaceChildren();
    $('#toolTitle').textContent = name;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    cleanup = tools[name]({ root, ecg: state.lastEcg, display: displayOpts(), download, open, close, data,
      applyScenario, applySpec, timelineDraft, saveDraft: rows => { timelineDraft = rows; } });
  }
  function applySpec(spec) {
    close();
    const selector = $('#preset');
    let custom = selector.querySelector('option[value=""]');
    if (!custom) {
      custom = new Option('Custom ECG', '');
      custom.disabled = true;
      selector.prepend(custom);
    }
    custom.textContent = spec.segments ? 'Custom timeline' : 'Custom ECG';
    selector.value = '';
    state.presetRef = null;
    state.spec = clone(spec);
    ui('title').value = 'Custom ECG';
    specToUi();
    generate();
  }
  function applyScenario(spec) {
    state.newBase = true;
    ui('layout').value = 'strip';
    ui('leads').value = 'II,V3';
    ui('rowDuration').value = '10';
    applySpec(spec);
  }
  const tools = { Measure: measureTool, Quiz: quizTool, Monitor: monitorTool, Timeline: timelineTool, 'Show me why': explainTool, Compare: compareTool,
    Vectorcardiography: vectorTool, Physiology: physiologyTool, Artefacts: artefactTool };
  for (const name of Object.keys(tools)) {
    const button = document.createElement('button');
    button.dataset.tool = name;
    button.textContent = name;
    button.onclick = () => { $('#toolsMenu').close(); open(name); };
    $('#toolButtons').append(button);
  }
  $('#closeTool').onclick = close;
  dialog.oncancel = e => { e.preventDefault(); close(); };
  dialog.onkeydown = e => e.stopPropagation();
}

function init() {
  setupTraining();
  buildPresetSelect();
  setupPresetSearch();
  state.rememberPreset = setupLibrary(searchPresets, id=>{
    loadPreset(id);
    if (isPhone()) setPanelCollapsed(true,false);
  });
  setupPanelToggle();
  setupThemeToggle();
  buildFoci();
  state.refreshSettings = setupSettings($('#panel'));
  state.updateWorkspace = setupWorkspace(state,setPanelCollapsed,isPhone);
  $('#panel').addEventListener('input', (event) => {
    if (!state.jsonDirty && event.target.matches('input[data-path], input[data-ui], input[data-k]')) {
      invalidate('Updating ECG…');
    }
  }, true);
  $('#preset').addEventListener('change', (e) => { loadPreset(e.target.value); if (isPhone()) setPanelCollapsed(true, false); });
  for (const el of $$('[data-path]')) {
    el.addEventListener(el.type === 'range' ? 'input' : 'change', () => {
      const out = el.parentElement.querySelector('output');
      if (out) out.textContent = el.value;
      setPath(state.spec, el.dataset.path, parseVal(el));
      changed();
    });
  }
  for (const el of $$('[data-ui]')) {
    el.addEventListener('change', () => {
      uiToSpec(el.dataset.ui);
      changed();
    });
  }
  $('#btnGen').onclick = () => state.jsonDirty ? $('#btnApplyJson').click() : generate();
  $('#btnSeed').onclick = () => {
    if (state.jsonDirty) return;
    state.spec.seed = Math.floor(Math.random() * 1e6); specToUi(); generate();
  };
  $('#btnAddMI').onclick = () => {
    const list = getPath(state.spec, 'heart.infarcts') || [];
    list.push({ territory: 'inferior', stage: 'acute', size: 1 });
    setPath(state.spec, 'heart.infarcts', list);
    renderInfarcts(); changed();
  };
  $('#btnSvg').onclick = () => { if (state.lastSvg) download(fileBase() + '.svg', new Blob([state.lastSvg], { type: 'image/svg+xml' })); };
  $('#btnPng').onclick = exportPng;
  $('#btnPdf').onclick = exportPdf;
  // review-sheet choice for the PDF download, remembered between visits
  try { $('#reviewSheet').checked = localStorage.getItem('ecg.reviewSheet') === '1'; } catch { /* storage unavailable */ }
  $('#reviewSheet').onchange = (e) => { try { localStorage.setItem('ecg.reviewSheet', e.target.checked ? '1' : '0'); } catch { /* storage unavailable */ } };
  $('#btnOpen').addEventListener('click', prepareReportLink);
  $('#btnRandom').onclick = surprise;
  // paper style (Light / Grey / Night): independent of the page theme; remembered between visits
  const segBtns = [...document.querySelectorAll('.seg button[data-style]')];
  const setPaperStyle = (style, regen = true) => {
    if (!['light', 'grey', 'night'].includes(style)) style = 'light';
    state.paperStyle = style;
    segBtns.forEach((b) => { const on = b.dataset.style === style; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    try { localStorage.setItem('ecg.paperStyle', style); } catch { /* storage unavailable */ }
    if (regen) generate();
  };
  let savedStyle = 'light';
  try { savedStyle = localStorage.getItem('ecg.paperStyle') || 'light'; } catch { /* storage unavailable */ }
  setPaperStyle(savedStyle, false);
  state.history = setupHistory(state,({spec,display,preset,presetVersion})=>{
    clearTimeout(state.timer);
    state.jsonDirty = state.newBase = false;
    state.presetRef = savedPreset(preset,presetVersion);
    state.spec = clone(spec);
    const selector = $('#preset');
    if (!state.presetRef?.spec) {
      let custom = selector.querySelector('option[value=""]');
      if (!custom) { custom = new Option('Custom ECG',''); custom.disabled=true; selector.prepend(custom); }
      custom.textContent = spec.segments ? 'Custom timeline' : 'Custom ECG';
    }
    selector.value = state.presetRef?.spec ? preset : '';
    for (const key of ['layout','leads','rowDuration','speed','gain','theme','title']) ui(key).value = display[key];
    setPaperStyle(display.paperStyle,false);
    specToUi();
    generate();
  });
  segBtns.forEach((b, i) => {
    b.onclick = () => setPaperStyle(b.dataset.style);
    b.onkeydown = (e) => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const n = segBtns[(i + d + segBtns.length) % segBtns.length];
      setPaperStyle(n.dataset.style); n.focus();
    };
  });
  $('#json').oninput = () => {
    state.jsonDirty = true;
    invalidate('Apply JSON to update the ECG.');
  };
  $('#btnApplyJson').onclick = () => {
    try {
      state.spec = checkSpec(JSON.parse($('#json').value));
      state.jsonDirty = false;
      specToUi();
      generate();
    } catch (err) {
      state.jsonDirty = true;
      invalidate('Error: ' + err.message);
      $('#ecg').replaceChildren();
    }
  };
  $('#btnCopyJson').onclick = () => navigator.clipboard.writeText($('#json').value);
  loadPreset('normal');
}

init();

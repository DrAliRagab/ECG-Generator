import { generateECG, buildReport, LEADS } from '../src/index.js';
import { recordingFields } from '../src/engine/phys-recording.js';
import { physiologyFields, ageProfiles } from '../src/engine/phys-profile.js';
import { toolPaper, toolText } from './tools.js';
import { settingWarnings } from '../src/validation/consistency.js';

// Shared preview workflow: never replace the main tracing before explicit Apply.
export function settingsTool({root,ecg,applySpec}, group, fields, help) {
  const get = id => root.querySelector('#' + id);
  const parameters = ecg.spec[group] || {};
  root.innerHTML = `<p>${help}</p><div class="parameterGrid">${Object.entries(fields).map(([key,[label,min,max,step]]) =>
    `<label>${label}${Array.isArray(min) ? `<select id="param-${key}"><option value="">Default</option>${min.map(s =>
      `<option value="${s}">${ageProfiles[s]?.label || s}</option>`).join('')}</select>` :
    `<input id="param-${key}" type="number" min="${min}" max="${max}" step="${step || 'any'}" placeholder="${min} to ${max}">`}</label>`).join('')}</div>
    <div class="toolrow"><label ${group === 'recording' ? 'hidden' : ''}><input id="freshCase" type="checkbox"> Start from profile defaults (replace current case)</label>
    <button id="previewSettings">Preview</button><button id="applySettings" class="primary">Apply to generator</button>
    <button id="resetSettings">Clear settings</button></div>
    <output id="settingsStatus" role="status"></output><div id="previewControls" class="toolrow"></div>
    <div class="sheet" id="settingsPaper"></div><div id="settingsInfo"></div>`;
  let result;
  function invalidate() {
    result = null; get('applySettings').disabled = true;
    get('previewControls').replaceChildren();
    get('settingsPaper').replaceChildren(); get('settingsInfo').replaceChildren();
    get('settingsStatus').textContent = 'Preview to check the updated settings.';
  }
  for (const key in fields) {
    const input = get('param-' + key);
    input.value = parameters[key] ?? '';
    input.oninput = input.onchange = invalidate;
  }
  get('freshCase').onchange = invalidate;
  function preview() {
    invalidate();
    const settings = {};
    for (const key in fields) {
      const el = get('param-' + key);
      if (!el.reportValidity()) return;
      if (el.value !== '') settings[key] = el.type === 'number' ? +el.value : el.value;
    }
    const spec = get('freshCase').checked ? {} : { ...ecg.spec };
    if (Object.keys(settings).length) spec[group] = settings;
    else delete spec[group];
    try {
      result = generateECG({ ...spec, seed:ecg.seed });
      const m = result.measurements;
      get('settingsStatus').textContent = `Model: ${m.ventricularRate ?? '—'} bpm · PR ${m.pr ?? '—'} ms · QRS ${m.qrs ?? '—'} ms · QTc ${m.qtc ?? '—'} ms · QRS axis ${m.qrsAxis ?? '—'}°`;
      if (group === 'recording') {
        const start = Math.max(0,Math.min(result.duration-10,(settings.start || 0)-1));
        const offset = Math.floor(start*result.fs);
        const clean = generateECG({...result.spec,recording:undefined,noise:false});
        const duration = Math.min(10,result.duration);
        get('settingsStatus').textContent += ` · ${start.toFixed(2)}–${(start+duration).toFixed(2)} s`;
        get('previewControls').innerHTML = `<label>Compare <select id="recordingView"><option>Recorded</option><option>Clean reference</option></select></label>
          <label>Lead <select id="recordingLead"><option>All</option>${LEADS.map(l=>`<option>${l}</option>`).join('')}</select></label>
          <span id="signalChange"></span>`;
        const redraw = () => {
          const source = get('recordingView').selectedIndex ? clean : result;
          const selected = get('recordingLead').value, stripLeads = selected === 'All' ? LEADS : [selected];
          const leads = {};
          let maxDiff = 0;
          for (const l of stripLeads) {
            leads[l] = source.leads[l].subarray(offset);
            for (let i=offset;i<Math.min(result.leads[l].length,offset+duration*result.fs);i++) {
              maxDiff = Math.max(maxDiff,Math.abs(result.leads[l][i]-clean.leads[l][i]));
            }
          }
          get('signalChange').textContent = `Peak difference ${maxDiff.toFixed(3)} mV · 25 mm/s · 10 mm/mV`;
          toolPaper(get('settingsPaper'),{...source,leads},{layout:'strip',stripLeads,duration,footer:false});
        };
        get('recordingView').onchange = get('recordingLead').onchange = redraw;
        redraw();
      } else {
        toolPaper(get('settingsPaper'),result,{layout:'strip',stripLeads:['II','V1','V5'],duration:Math.min(10,result.duration)});
      }
      if (settings.age) {
        const [table,note] = buildReport(result).sections.find(s => s.heading === 'Measurements').blocks;
        get('settingsInfo').innerHTML = `<p>${toolText(note.text)}</p><table>${[table.head,...table.rows].map(row =>
          `<tr>${row.map(v=>`<td>${toolText(v)}</td>`).join('')}</tr>`).join('')}</table>`;
      }
      if (group === 'physiology') {
        const beats = result.beats.filter(b => b.t >= 0 && b.t < result.duration).slice(0,30);
        get('settingsInfo').insertAdjacentHTML('beforeend', `<h3>First ${beats.length} ventricular events · model timing</h3>
          <table><tr><th>Time (s)</th><th>Activation</th><th>RR (ms)</th><th>PR (ms)</th><th>QRS (ms)</th><th>QT (ms)</th></tr>
          ${beats.map(b => {
            const flags = [b.kind, b.preexcitation > 0 && 'delta', b.heart.conduction.rbbb && 'RBBB', b.heart.conduction.lbbb && 'LBBB',
              b.fusion && `${Math.round(b.fusion*100)}% ventricular`, b.kind==='paced' && b.focus].filter(Boolean);
            const merged = b.fast || b.torsadesPhase != null || b.heart.conditions.hyperkalemia >= 4;
            return `<tr><td>${b.t.toFixed(3)}</td><td>${toolText(flags.join(' · '))}</td><td>${Math.round(1000*b.rr)}</td><td>${b.pr ? Math.round(b.pr) : '—'}</td><td>${Math.round(b.qrsDuration)}</td><td>${merged ? '—' : Math.round(b.qt)}</td></tr>`;
          }).join('')}</table>`);
      }
      for (const warning of settingWarnings(result)) get('settingsStatus').textContent += ` · ${warning}`;
      get('applySettings').disabled = false;
    } catch (error) { get('settingsStatus').textContent = error.message; }
  }
  get('previewSettings').onclick = preview;
  get('applySettings').onclick = () => applySpec(result.spec);
  get('resetSettings').onclick = () => {
    for (const key in fields) get('param-' + key).value = '';
    get('freshCase').checked = false;
    preview();
  };
  preview();
}

export function physiologyTool(ctx) {
  settingsTool(ctx,'physiology',physiologyFields,
    'Explicit case settings take precedence over age defaults. For a typical age example select “Start from profile defaults”. Try rate block with sinus arrhythmia, fusion share with Fusion beats, or tracking limits with DDD pacing. Pacing and fusion controls require matching events. Ischaemia changes over the full recording. Preview shows up to 10 seconds.');
}

export function artefactTool(ctx) {
  settingsTool(ctx,'recording',recordingFields,
    'Choose a fault and its electrode together. Times apply to contact and movement only. Gain and baseline changes precede clipping and filtering. Try high-pass 2 Hz to see ST distortion. Compare up to 10 seconds with the same rhythm without noise or recording effects. Apply always uses the recorded signal.');
}

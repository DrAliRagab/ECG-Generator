import { editorModes, editorLevel, editorHelp, matchesSetting } from '../src/ui/settings.js';

const fieldNames = {
  speed:'Paper speed (mm/s)', gain:'Gain (mm/mV)', leads:'Rhythm leads', pauseProb:'Pause probability',
  pauseDur:'Pause duration (seconds)', escapeType:'Escape mechanism', escapeRate:'Escape rate (bpm)',
  pvcPattern:'PVC pattern', pvcFocus:'PVC focus', pvcProb:'PVC probability', pvcInterp:'Interpolated PVCs',
  pvcCoupling:'PVC coupling', pacPattern:'PAC or PJC pattern', pacType:'Premature beat type',
  pacProb:'PAC or PJC probability', pacAberrant:'PAC aberrant conduction', pacCoupling:'PAC or PJC coupling',
  'rhythm.atrial.mechanism':'Atrial mechanism', 'rhythm.atrial.rate':'Atrial rate (bpm)',
  'rhythm.ventricular.rate':'Ventricular rate (bpm)', 'rhythm.ventricular.mechanism':'Ventricular rhythm override',
  'rhythm.pacing.mode':'Pacing mode', 'rhythm.pacing.rate':'Pacing rate (bpm)', 'rhythm.pacing.avDelay':'Pacing AV delay (ms)',
  'rhythm.av.afRate':'AF ventricular rate (bpm)', json:'ECG specification (JSON)',
};

export function setupSettings(panel) {
  const mode = panel.querySelector('#editorMode'), search = panel.querySelector('#settingSearch');
  const status = panel.querySelector('#settingStatus');
  const groups = [...panel.querySelectorAll(':scope > details:not(#changes)')].map((section,index) => {
    const summary = section.querySelector('summary'), name = summary.textContent;
    const help = document.createElement('p');
    help.className = 'settingHelp';
    help.id = 'hint-'+index;
    help.textContent = editorHelp[name];
    summary.after(help);
    const rows = [...section.children].filter(row=>row!==summary && row!==help).map((row,i) => {
      const fields = row.matches('textarea') ? [row] : [...row.querySelectorAll('input,select')];
      const terms = [name,row.querySelector('label')?.textContent || '',row.id];
      let key = row.id;
      fields.forEach((el,j) => {
        const id = el.dataset.path || el.dataset.ui || el.id;
        el.id ||= `field-${index}-${i}-${j}`;
        if (j===0) key = id;
        const label = el.closest('label') || row.querySelector('label');
        if (label && !el.closest('label') && !j) label.htmlFor = el.id;
        const title = fieldNames[id] || el.title || label.textContent.trim();
        if (fieldNames[id] || !el.labels.length) el.setAttribute('aria-label',title);
        el.setAttribute('aria-describedby',help.id);
        terms.push(id,title,el.title,el.tagName==='SELECT' ? [...el.options].map(o=>o.text).join(' ') : '');
      });
      if (row.id==='infarcts' || row.id==='btnAddMI') terms.push('territory size stage STEMI infarct');
      if (row.classList.contains('note')) terms.push(row.textContent);
      return {row,key,level:editorLevel(name,key),text:terms.join(' ')};
    });
    return { section, rows, help, open:section.open };
  });
  try { mode.value = localStorage.getItem('ecg.editorMode') || 'Basic'; } catch {}
  if (!editorModes.includes(mode.value)) mode.value='Basic';
  let searching = false;
  const mechanism = panel.querySelector('[data-path="rhythm.atrial.mechanism"]');
  const ventricular = panel.querySelector('[data-path="rhythm.ventricular.mechanism"]');
  function inactive(key) {
    if (key==='rhythm.atrial.flutterRate') return mechanism.value!=='flutter';
    if (key==='rhythm.av.afRate') return mechanism.value!=='fibrillation';
    if (key==='rhythm.atrial.rate') return ['none','flutter','fibrillation'].includes(mechanism.value);
    if (key==='rhythm.ventricular.rate') return ['none','asystole','vf'].includes(ventricular.value);
    return false;
  }
  function filter() {
    const q = search.value.trim();
    let count = 0;
    for (const group of groups) {
      const {section,rows} = group;
      if (!searching) group.open = section.open;
      let found = false;
      for (const {row,key,text,level} of rows) {
        row.hidden = q ? !matchesSetting(text,q) : level > mode.selectedIndex || (mode.value==='Basic' && inactive(key));
        if (!row.hidden) found = true;
      }
      section.hidden = !found;
      if (found) count++;
      section.open = q ? found : group.open;
    }
    status.textContent = q ? (count ? `${count} matching section${count===1?'':'s'} · all levels` : 'No settings found. Try “rate” or “QT”.') : '';
    searching = !!q;
  }
  mode.onchange = () => {
    search.value = ''; filter();
    try { localStorage.setItem('ecg.editorMode',mode.value); } catch {}
  };
  search.oninput = filter;
  search.onkeydown = e => {
    if (e.key === 'Escape' && search.value) {
      e.preventDefault(); e.stopPropagation(); search.value = ''; filter();
    }
    if (e.key==='Enter') {
      e.preventDefault();
      panel.querySelector('details[open]:not(#changes,[hidden]) > :not([hidden]):is(textarea,button), details[open]:not(#changes,[hidden]) > :not([hidden]) :is(select,input,button)')?.focus();
    }
  };
  mechanism.addEventListener('change',filter);
  ventricular.addEventListener('change',filter);
  filter();
  return filter;
}

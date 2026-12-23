import { checkSpec } from '../src/index.js';
import { editorHistory, editedKeys, resetKey, saveCase } from '../src/ui/history.js';
import { localList } from '../src/ui/library.js';

const displayKeys = ['layout','leads','rowDuration','speed','gain','theme','title'];
const relatedControls = {
  'rhythm.atrial.pause':['pauseProb','pauseDur'], 'rhythm.escape':['escapeType','escapeRate'],
  'rhythm.ectopy':['pvcPattern','pacPattern'], noise:['noise','hum'],
  'heart.conditions.hyperkalemia':['potassium'], 'heart.conditions.hypokalemia':['potassium'],
  'heart.conditions.hypercalcemia':['calcium'], 'heart.conditions.hypocalcemia':['calcium'],
  'heart.conditions.lowVoltage':['lowVoltage'],
};

export function setupHistory(state,restore) {
  const get = id=>document.getElementById(id);
  const field = key=>document.querySelector(`[data-ui="${key}"]`);
  const history = editorHistory();
  let base, current;
  function validCase(item) {
    try {
      if (!item.name?.trim() || item.name.length>64) return false;
      for (const c of [item.caseData.base,item.caseData.current]) {
        checkSpec(c.spec);
        if (!Number.isFinite(c.spec.seed) || !displayKeys.every(k=>typeof c.display[k]==='string')) return false;
        if (c.preset != null && (typeof c.preset!=='string' || !c.preset)) return false;
        if (c.presetVersion !== undefined && (!Number.isSafeInteger(c.presetVersion) || c.presetVersion<1)) return false;
      }
      return true;
    } catch { return false; }
  }
  const saved = localList('ecg.cases.v1',validCase,()=>localStorage);
  const selection = get('caseList'), message = get('saveStatus');
  function updateSaved() {
    selection.replaceChildren(...saved.items.map(({name},i)=>new Option(name,String(i))));
    if (!saved.items.length) selection.add(new Option('No saved configurations',''));
    get('restoreCase').disabled = get('deleteCase').disabled = !saved.items.length;
    get('sessionOnly').hidden = saved.persistent;
    get('confirmDelete').hidden = true;
  }
  get('openCases').onclick = () => {
    updateSaved();
    message.textContent = '';
    get('caseName').value = '';
    get('cases').showModal();
  };
  get('closeCases').onclick = () => get('cases').close();
  get('saveForm').onsubmit = e=>{
    e.preventDefault();
    if (get('saveCase').disabled) return;
    try {
      saved.replace(saveCase(saved.items,get('caseName').value,{base,current}));
      updateSaved();
      message.textContent = `Saved “${saved.items[0].name}”.`;
      get('caseName').value = '';
    } catch (err) { message.textContent = err.message; }
  };
  selection.onchange = () => { get('confirmDelete').hidden=true; };
  get('deleteCase').onclick = () => { get('confirmDelete').hidden=false; get('cancelDelete').focus(); };
  get('cancelDelete').onclick = () => { selection.onchange(); get('deleteCase').focus(); };
  get('removeCase').onclick = () => {
    saved.replace(saved.items.filter((_,i)=>i!==selection.selectedIndex));
    updateSaved();
    message.textContent = 'Configuration deleted.';
    selection.focus();
  };
  function load(snapshot) {
    if (!snapshot) return;
    base = snapshot.base;
    restore(snapshot.current);
  }
  get('restoreCase').onclick = () => {
    get('cases').close();
    load(saved.items[selection.selectedIndex].caseData);
  };
  get('undo').onclick = () => load(history.move(state.lastEcg ? -1 : 0));
  get('redo').onclick = () => load(history.move(1));

  function showChanges() {
    const list = get('changedFields');
    list.replaceChildren();
    document.querySelectorAll('.modified').forEach(el=>el.classList.remove('modified'));
    const changes = editedKeys({spec:base.spec,display:base.display},{spec:current.spec,display:current.display});
    get('changes').hidden = !changes.length;
    get('changeCount').textContent = `${changes.length} modified setting${changes.length===1?'':'s'}`;
    for (const path of changes) {
      const key = path.slice(path.indexOf('.')+1);
      const direct = [...document.querySelectorAll('[data-path]')].find(el=>el.dataset.path===key);
      const linked = Object.keys(relatedControls).find(k=>key===k || key.startsWith(k+'.'));
      const controls = linked ? relatedControls[linked].map(field) : [direct || (displayKeys.includes(key) && field(key))];
      if (/^heart\.conditions\.(leftMain|diffuseIschemia|pericarditis|wellens|deWinter)$/.test(key)) controls.push(field('stGlobal'));
      if (key==='heart.infarcts') controls.push(get('btnAddMI'));
      if (key==='paperStyle') controls.push(document.querySelector('.seg'));
      for (const el of controls) if (el) {
        el.classList.add('modified');
        el.closest('details')?.querySelector('summary').classList.add('modified');
      }
      const label = document.createElement('span');
      label.textContent = direct?.getAttribute('aria-label') || direct?.labels[0]?.textContent.trim() || key;
      const button = document.createElement('button');
      button.textContent = 'Reset';
      button.setAttribute('aria-label','Reset '+label.textContent);
      button.dataset.reset = path;
      button.onclick = () => {
        let next = resetKey(base,current,path);
        // Contact needs an electrode, timing needs a fault, and some filter
        // cutoffs depend on the sample rate. Reset dependent options together
        // only if restoring one field would produce an invalid specification.
        try { checkSpec(next.spec); } catch {
          const group = key.startsWith('physiology.') ? 'physiology' : 'recording';
          next = resetKey(base,next,`spec.${group}`);
        }
        if (!editedKeys(base.spec,next.spec).length) {
          next.preset = base.preset;
          next.presetVersion = base.presetVersion;
        }
        restore(next);
        get('changes').querySelector('summary').focus();
      };
      list.append(label,button);
    }
  }
  get('resetAll').onclick = () => restore(base);
  return {
    pending() {
      get('undo').disabled = !current;
      get('redo').disabled = get('saveCase').disabled = true;
      get('changes').hidden = true;
    },
    commit() {
      const display = Object.fromEntries(displayKeys.map(key=>[key,field(key).value]));
      display.paperStyle = state.paperStyle;
      current = {spec:JSON.parse(JSON.stringify({...state.spec,seed:state.lastEcg.seed})),display,
        preset:state.presetRef?.id || null,presetVersion:state.presetRef?.version};
      if (state.newBase) { base=current; state.newBase=false; }
      history.record({base,current});
      get('undo').disabled = !history.canUndo;
      get('redo').disabled = !history.canRedo;
      get('saveCase').disabled = false;
      showChanges();
    },
  };
}

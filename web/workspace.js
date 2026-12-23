import { describeTracing } from '../src/index.js';
import { toolText } from './tools.js';

export function setupWorkspace(state, setPanel, phone) {
  const get = id=>document.getElementById(id);
  const paper = get('paperView'), ecg = get('ecg'), full = get('fullScreen');
  const learn = get('learnTools'), toggle = get('learnToggle');
  const tools = [...document.querySelectorAll('#toolButtons button[data-tool]')];
  function menu(open) {
    toggle.setAttribute('aria-expanded',String(open));
    learn.hidden = !open;
  }
  toggle.onclick = ()=>menu(learn.hidden);
  document.addEventListener('click',e=>{ if (!get('learnMenu').contains(e.target) || e.target.dataset.tool) menu(false); });
  get('learnMenu').onfocusout = e=>{ if (e.relatedTarget && !get('learnMenu').contains(e.relatedTarget)) menu(false); };
  get('toolButtons').append(get('openLibrary'));
  get('homeView').onclick = ()=>{ document.querySelector('.view').scrollTop=0; get('preset').focus(); };
  get('mobilePanel').onclick = ()=>setPanel(false,false);
  get('mobileLibrary').onclick = ()=>get('openLibrary').click();
  get('mobileTools').onclick = ()=>get('toolsMenu').showModal();
  get('closeMenu').onclick = ()=>get('toolsMenu').close();
  for (const tool of [...tools,get('btnGen')]) {
    const b = document.createElement('button');
    b.textContent = tool.dataset.tool || 'Generate';
    if (tool.dataset.tool) b.dataset.launch = tool.dataset.tool;
    else b.onclick = ()=>{ get('toolsMenu').close(); tool.click(); };
    get('toolsGrid').append(b);
  }
  for (const button of document.querySelectorAll('[data-launch]')) button.onclick = ()=>{
    get('toolsMenu').close();
    tools.find(t=>t.dataset.tool===button.dataset.launch).click();
  };
  const styleGroup = get('actual').parentElement;
  const compact = matchMedia('(max-width:540px)');
  function placeStyle() {
    (compact.matches ? get('mobilePaper') : get('mainBar')).append(styleGroup);
  }
  placeStyle();
  compact.addEventListener('change',placeStyle);
  get('openHelp').onclick = ()=>get('shortcuts').showModal();
  get('closeHelp').onclick = ()=>get('shortcuts').close();
  try { get('disableKeys').checked = localStorage.getItem('ecg.disableKeys')==='1'; } catch {}
  get('disableKeys').onchange = ()=>{
    try { localStorage.setItem('ecg.disableKeys',get('disableKeys').checked?'1':'0'); } catch {}
  };

  // Keep the same part of the tracing under the midpoint of a pinch.
  const zoom = ()=>ecg.firstElementChild?.getBoundingClientRect().width / ecg.clientWidth || 1;
  function refreshZoom() {
    const value = zoom();
    get('zoomValue').textContent = `${Math.round(value*100)}%`;
    get('panHint').hidden = value<=1.001;
    get('zoomOut').disabled = value<=1.001;
    get('zoomIn').disabled = value>=5.999;
  }
  function scaleTo(value,x=ecg.clientWidth/2,y=ecg.clientHeight/2) {
    const level = Math.max(1,Math.min(6,value));
    const ratio = level/zoom(), left = ecg.scrollLeft+x, top = ecg.scrollTop+y;
    ecg.classList.remove('actual');
    get('actual').setAttribute('aria-pressed','false');
    ecg.style.setProperty('--paperWidth',level*100+'%');
    ecg.scrollLeft = left*ratio-x;
    ecg.scrollTop = top*ratio-y;
    refreshZoom();
  }
  get('zoomIn').onclick = ()=>scaleTo(zoom()*1.25);
  get('zoomOut').onclick = ()=>scaleTo(zoom()/1.25);
  get('fitPaper').onclick = ()=>scaleTo(1);
  get('actual').onclick = ()=>{
    const on = ecg.classList.toggle('actual');
    get('actual').setAttribute('aria-pressed',String(on));
    get('toolsMenu').close();
    refreshZoom();
  };
  new ResizeObserver(refreshZoom).observe(ecg);
  const distance = ([a,b])=>Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY);
  let pinch;
  ecg.addEventListener('touchstart',e=>{
    if (e.touches.length!==2) return;
    const rect = ecg.getBoundingClientRect(), [a,b] = e.touches;
    pinch = { unit:zoom()/Math.max(1,distance(e.touches)),x:(a.clientX+b.clientX)/2-rect.left,y:(a.clientY+b.clientY)/2-rect.top };
  });
  ecg.addEventListener('touchmove',e=>{
    if (!pinch || e.touches.length!==2) return;
    if (e.cancelable) e.preventDefault();
    scaleTo(pinch.unit*distance(e.touches),pinch.x,pinch.y);
  },{passive:false});
  function expanded(on) {
    paper.classList.toggle('expanded',on);
    for (const el of document.querySelectorAll('header,aside,#quickBar,.view > :not(#paperView)')) el.inert=on;
    full.setAttribute('aria-pressed',String(on));
    full.textContent = on ? 'Exit full screen' : 'Full screen';
    if (!on) setPanel(phone() || state.desktopCollapsed,false);
    full.focus({preventScroll:true});
  }
  full.onclick = ()=>{
    if (paper.classList.contains('expanded')) {
      if (document.fullscreenElement===paper) document.exitFullscreen().catch(()=>{});
      expanded(false);
    } else {
      expanded(true);
      // The fixed, viewport-filling layout also works in iOS and embedded views.
      paper.requestFullscreen?.().catch(()=>{});
    }
  };
  document.addEventListener('fullscreenchange',()=>{
    if (!document.fullscreenElement && paper.classList.contains('expanded')) expanded(false);
  });
  document.addEventListener('keydown',e=>{
    if (e.defaultPrevented || document.querySelector('dialog[open]') || e.isComposing) return;
    const key = e.key.toLowerCase(), focused = paper.classList.contains('expanded');
    const drawer = phone() && !document.querySelector('main').classList.contains('collapsed');
    if (key==='escape') {
      if (focused) full.click();
      else if (!learn.hidden) { menu(false); toggle.focus(); }
      else if (drawer) setPanel(true,false);
      return;
    }
    if (e.altKey || e.target.closest?.('input,textarea,select,[contenteditable]')) return;
    if (e.ctrlKey || e.metaKey) {
      if (!focused && (key==='z'||key==='y')) {
        e.preventDefault(); get(key==='y'||e.shiftKey?'redo':'undo').click();
      }
      return;
    }
    if (get('disableKeys').checked) return;
    if (!focused && (key==='/' || key==='[')) {
      e.preventDefault();
      setPanel(key==='[' && !document.querySelector('main').classList.contains('collapsed'));
      if (key==='/') { get('presetSearch').focus(); get('presetSearch').select(); }
      return;
    }
    if (drawer) return;
    const action = {f:full,'+':get('zoomIn'),'=':get('zoomIn'),'-':get('zoomOut'),'0':get('fitPaper'),
      ...(!focused && {m:tools.find(t=>t.dataset.tool==='Measure'),l:get('openLibrary'),'?':get('openHelp')})}[key];
    if (action) { e.preventDefault(); action.click(); }
  });

  const tabs = [...get('readoutTabs').children];
  for (const tab of tabs) tab.onclick = ()=>{
    for (const b of tabs) {
      b.setAttribute('aria-pressed',String(b===tab));
      get(b.getAttribute('aria-controls')).hidden = b!==tab;
    }
    if (state.lastEcg) readout(state.lastEcg);
  };
  function readout(recording) {
    const m = recording.measurements;
    get('inspector').hidden = false;
    get('shortRate').textContent = `${m.ventricularRate ?? '—'} bpm`;
    const items = [['Ventricular',m.ventricularRate,'bpm'],['PR',m.pr,'ms'],['QRS',m.qrs,'ms'],
      ['QT',m.qt,'ms'],['QTc',m.qtc,'ms'],['QRS axis',m.qrsAxis,'°']];
    get('metrics').innerHTML = items.map(([name,value,unit])=>
      `<div><dt>${name}</dt><dd>${value??'—'} <small>${unit}</small></dd></div>`).join('');
    if (!get('findingsView').hidden) {
      get('modelFindings').textContent = state.meta.presetId ? describeTracing(recording)
        .map(s=>[s.label,...s.groups.flatMap(g=>g.items)].filter(Boolean).join(' · ')).join(' | ') : '';
    }
    if (!get('eventLog').hidden) {
      const {atrial,ventricular,spikes} = recording.sim;
      const events = [['Atrial',atrial],['Ventricular',ventricular],['Pacing',spikes]]
        .flatMap(([type,list])=>list.filter(v=>v.t>=0 && v.t<recording.duration).map(v=>[v.t,type,v.kind || `${v.chamber} spike`]))
        .sort((a,b)=>a[0]-b[0]);
      get('eventLog').innerHTML = `<p>${events.length} simulated events${events.length>200?' · first 200 shown':''}</p>
        <table><thead><tr><th>Time (s)</th><th>Source</th><th>Event</th></tr></thead><tbody>${events.slice(0,200)
          .map(([t,source,name])=>`<tr><td>${t.toFixed(3)}</td><td>${source}</td><td>${toolText(name)}</td></tr>`).join('')}</tbody></table>`;
    }
  }
  return (recording,display)=>{
    get('paperScale').textContent = `${display.speed} mm/s · ${display.gain} mm/mV · ${recording.duration} s`;
    readout(recording);
    refreshZoom();
  };
}

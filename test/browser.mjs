// Exercise the actual offline build in an isolated Chrome profile. Run after npm run build.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { PRESETS } from '../src/index.js';

function checkApp(presets) {
  const el = (s) => document.querySelector(s);
  const check = (value, message) => { if (!value) throw new Error(message); };
  const exportsEnabled = (enabled) => {
    for (const id of ['#btnSvg', '#btnPng', '#btnPdf']) check(el(id).disabled !== enabled, id);
    check(el('#btnOpen').hasAttribute('href') === enabled, 'report link');
  };
  const apply = (text) => {
    el('#json').value = text;
    el('#json').dispatchEvent(new Event('input'));
    exportsEnabled(false);
    el('#btnApplyJson').click();
  };
  const title = () => el('#ecg title')?.textContent;
  const checkPaper = (svg,where) => {
    check(svg?.querySelector('rect')?.getAttribute('fill')==='#ffffff' &&
      svg.querySelector('pattern path[stroke="#e88a8a"]') && svg.querySelector('pattern path[stroke="#f7c9c9"]') &&
      svg.querySelector('text[fill="#5a1d1d"]'),where+' white paper with original red grid and labels');
  };
  checkPaper(el('#ecg svg'),'default');
  exportsEnabled(true);
  el('#btnSeed').click();
  check(title() === 'Normal sinus rhythm', 'seed preserves title');
  const af = JSON.stringify({ seed: 7, rhythm: { atrial: { mechanism: 'fibrillation' } } });
  apply(af);
  check(title() === 'Custom ECG' && el('#about').textContent.includes('Atrial fibrillation'), 'custom findings');
  for (const invalid of ['{', '{"duration":0.1}', '{"noise":{"baseline":"oops"}}']) {
    apply(invalid);
    exportsEnabled(false);
    check(!title() && el('#meta').textContent.startsWith('Error:'), 'clear failed generation');
    apply(af);
    exportsEnabled(true);
  }
  const leads = el('[data-ui=leads]');
  leads.value = 'wrong';
  leads.dispatchEvent(new Event('change'));
  exportsEnabled(false);
  el('#btnGen').click();
  exportsEnabled(false);
  check(!title(), 'no stale export after render error');
  leads.value = 'II';
  el('#btnGen').click();
  exportsEnabled(true);
  const select = (id) => {
    el('#preset').value = id;
    el('#preset').dispatchEvent(new Event('change'));
    exportsEnabled(true);
  };
  for (const { id, name, display } of presets) {
    select(id);
    check(title() === name, id + ' title');
    check(el('.view .settingWarnings').hidden,id+' unexpected warning');
    const expected = { speed: 25, gain: 10, layout: '3x4', rowDuration: 10, ...display };
    for (const field of ['speed', 'gain', 'layout', 'rowDuration']) {
      check(el(`[data-ui=${field}]`).value === String(expected[field]), id + ' ' + field);
    }
    check(leads.value === (display.stripLeads || display.rhythmLeads || ['II']).join(','), id + ' leads');
  }
  select('epsilon-wave');
  const paper = el('#ecg').textContent;
  check(['V1', 'V2', 'V3', '50 mm/s'].every((s) => paper.includes(s)), 'epsilon wave paper');
  select('normal');
  check(leads.value === 'II' && el('#ecg').textContent.includes('25 mm/s'), 'reset after epsilon wave');
  // Read the actual report Blob without opening another window or saving a download.
  const link = el('#btnOpen');
  link.addEventListener('click', (e) => e.preventDefault());
  for (const scale of ['actual', 'fit']) {
    el('#pdfScale').value = scale;
    link.click();
    const req = new XMLHttpRequest();
    req.open('GET', link.href, false);
    req.send();
    const report = new DOMParser().parseFromString(req.responseText, 'text/html');
    const pdf = atob(report.querySelector('#rhPdfData').content.textContent);
    checkPaper(report.querySelector('svg'),'report');
    check(pdf.includes('0.91 0.541 0.541 RG'),'red PDF grid');
    check(pdf.includes('/Tracing Do') === (scale === 'actual'), 'PDF scale ' + scale);
    const tracing = el('#ecg svg').innerHTML;
    apply(report.querySelector('pre').textContent);
    check(el('#ecg svg').innerHTML === tracing && title() === 'Normal sinus rhythm', 'replay HTML JSON');
  }
  const tool = name => [...document.querySelectorAll('#toolButtons button')].find(b => b.textContent === name).click();
  const change = (selector, value, event = 'change') => {
    el(selector).value = value;
    el(selector).dispatchEvent(new Event(event, { bubbles: true }));
  };
  const press = (target,key,opts={}) => target.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...opts}));
  const named = field => field.getAttribute('aria-label') || [...field.labels].some(l=>l.textContent.trim());
  check(el('#editorMode').value==='Basic' && el('#json').closest('details').hidden,'basic mode');
  const hiddenRate = path=>el(`[data-path="rhythm.${path}"]`).closest('.row').hidden;
  check(hiddenRate('atrial.flutterRate') && hiddenRate('av.afRate') && hiddenRate('ventricular.rate'),'hide inactive basic rates');
  select('af');
  check(hiddenRate('atrial.rate') && !hiddenRate('av.afRate'),'show AF rate');
  select('flutter-2to1');
  check(!hiddenRate('atrial.flutterRate') && hiddenRate('atrial.rate'),'show flutter rate');
  select('normal');
  const beforeSettings = el('#json').value;
  change('#editorMode','Intermediate');
  check(!el('#btnAddMI').closest('details').hidden && el('#json').closest('details').hidden,'intermediate');
  if (el('main').classList.contains('collapsed')) el('#btnPanel').click();
  change('#settingSearch','QT formula','input');
  press(el('#settingSearch'),'Enter');
  check(document.activeElement.dataset.path==='heart.qt.formula','keyboard setting lookup');
  change('#settingSearch','json','input');
  check(el('#json').closest('details').open && !el('#json').hidden,'cross-mode search');
  press(el('#settingSearch'),'Escape');
  check(el('#json').closest('details').hidden && el('#json').value===beforeSettings,'clear search restores mode');
  change('#editorMode','Advanced');
  check(localStorage.getItem('ecg.editorMode')==='Advanced','mode saved');
  select('stemi-inferior');
  const fields = [...document.querySelectorAll('#panel :is(input,select,textarea)')];
  check(fields.length>=80 && fields.every(named) && el('#infarcts select'),'all settings named');
  check([...document.querySelectorAll('.settingHelp')].every(h=>h.textContent.length>30),'section guidance');
  el('#openLibrary').click();
  check(document.querySelectorAll('#libraryGrid path').length===12,'library previews');
  el('#libraryNext').click();
  check(el('#libraryStatus').textContent.includes('2 /'),'library paging');
  change('#librarySearch','LBBB','input');
  const favId = el('.caseChoice').dataset.id;
  el('.star').click();
  check(el('#library').open && el('.star').getAttribute('aria-pressed')==='true','favourite without loading');
  change('#librarySearch','','input');
  change('#libraryScope','Favourites');
  el('.caseChoice').click();
  check(el('#preset').value===favId && !el('#library').open,'load favourite');
  el('#openLibrary').click();
  change('#libraryScope','Recent');
  check(el('.caseChoice').dataset.id===favId && JSON.parse(localStorage.getItem('ecg.favourites'))[0]===favId,'recent order and storage');
  el('#closeLibrary').click();
  select('normal');
  const originalPaper = el('#ecg').innerHTML;
  change('[data-ui=theme]','bw');
  el('#btnGen').click();
  check(el('#ecg svg pattern path[stroke="#a8a8a8"]'),'monochrome remains opt-in');
  el('#undo').click();
  check(el('#ecg').innerHTML===originalPaper,'restore red grid');
  const atrialRate = '[data-path="rhythm.atrial.rate"]';
  change(atrialRate,93,'input');
  el('#btnGen').click();
  check(el(atrialRate).classList.contains('modified') && !el('#changes').hidden,'modified field');
  change('[data-ui=gain]',5);
  el('#btnGen').click();
  const editedPaper = el('#ecg').innerHTML;
  el('#openCases').click();
  change('#caseName','Test <b>case</b>');
  el('#saveCase').click();
  check(!el('#cases b') && el('#caseList').options.length===1,'safe saved title');
  el('#closeCases').click();
  el('[data-reset="spec.rhythm.atrial.rate"]').click();
  check(el(atrialRate).value==='72' && el('[data-ui=gain]').value==='5','individual reset');
  el('#undo').click();
  check(el('#ecg').innerHTML===editedPaper,'undo restores exact tracing');
  el('#redo').click();
  el('#resetAll').click();
  check(el('#ecg').innerHTML===originalPaper,'reset preset baseline');
  select('af');
  el('#openCases').click();
  el('#restoreCase').click();
  check(el('#ecg').innerHTML===editedPaper && el('#preset').value==='normal','saved case replay');
  apply('{');
  check(el('#saveCase').disabled,'cannot save invalid draft');
  el('#undo').click();
  check(el('#ecg').innerHTML===editedPaper,'undo discards invalid draft');
  el('#openCases').click();
  el('#deleteCase').click();
  el('#removeCase').click();
  check(el('#restoreCase').disabled,'delete saved case');
  el('#closeCases').click();
  select('normal');
  const warningBox = el('.view .settingWarnings');
  change('[data-path="rhythm.av.block"]','first');
  el('#btnGen').click();
  check(!warningBox.hidden && warningBox.textContent.includes('200 ms'),'first-degree PR guidance');
  exportsEnabled(true);
  el('#undo').click();
  check(warningBox.hidden,'undo clears warnings');
  apply(JSON.stringify({seed:7,duration:5,segments:[{duration:2},{duration:3,heart:{conduction:{lbbb:true,rbbb:true}}}]}));
  check(warningBox.textContent.includes('Segment 2: RBBB'),'segment guidance');
  el('#openCases').click();
  change('#caseName','Both blocks');
  el('#saveCase').click();
  el('#closeCases').click();
  select('normal');
  el('#openCases').click();
  el('#restoreCase').click();
  check(!warningBox.hidden && warningBox.textContent.includes('RBBB'),'restore guidance');
  apply('{');
  check(warningBox.hidden && el('#editorError').textContent.startsWith('Error:'),'validation supersedes guidance');
  exportsEnabled(false);
  select('normal');
  const point = (svg, type, x, y) => {
    const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
    svg.dispatchEvent(new PointerEvent(type, { clientX: p.x, clientY: p.y }));
  };
  // Capture Blob downloads in this temporary profile without touching the user's downloads directory.
  const saved = {};
  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download) return originalClick.call(this);
    const req = new XMLHttpRequest();
    req.open('GET', this.href, false);
    req.send();
    saved[this.download] = req.responseText;
  };
  el('#btnSvg').click();
  checkPaper(new DOMParser().parseFromString(saved['normal-sinus-rhythm.svg'],'image/svg+xml').documentElement,'SVG download');
  tool('Measure');
  change('#zoom', 200, 'input');
  const drag = () => {
    point(el('#measureSheet svg'), 'pointerdown', 25, 20);
    point(el('#measureSheet svg'), 'pointerup', 50, 30);
  };
  drag();
  el('#march').click();
  el('#model').click();
  check(/1000 ms.*1.00 mV.*60 bpm.*Model/.test(el('#reading').textContent), 'zoomed calipers: ' + el('#reading').textContent);
  el('#panPaper').click();
  drag();
  check(el('#reading').textContent.includes('1000 ms'), 'pan preserves calipers');
  change('#interval','QT');
  drag();
  check(el('#reading').textContent.includes('QTc 1000 ms'), 'measured RR transferred');
  change('#rrInput',500,'input');
  change('#correctionMethod','Hodges');
  check(el('#reading').textContent.includes('QTc 1105 ms'), 'manual RR correction');
  point(el('#measureSheet svg'), 'pointerdown', 25, 20);
  point(el('#measureSheet svg'), 'pointerup', 25, 60);
  check(el('#reading').textContent.includes('same lead'), 'cross-row rejection');
  change('#interval', 'Arrow');
  drag();
  change('#annotations input', '<unsafe>', 'input');
  check(!el('#measureSheet unsafe') && el('#measureSheet').textContent.includes('<unsafe>'), 'safe annotations');
  el('#saveMarks').click();
  const annotated = new DOMParser().parseFromString(saved['annotated.svg'], 'image/svg+xml');
  check(!annotated.querySelector('parsererror,unsafe') && annotated.documentElement.textContent.includes('<unsafe>'), 'annotated SVG download');
  el('#annotations button').click();
  drag();
  check(el('#annotations input').value === '<unsafe>', 'arrow redraw retains label');
  el('#annotations button:last-child').click();
  check(!el('#annotations input'), 'remove arrow');
  el('#closeTool').click();
  tool('Measure');
  check(!el('#annotations input') && !el('#reading').textContent, 'clean tool state');
  el('#closeTool').click();
  tool('Quiz');
  change('#topic', 'Full interpretation');
  change('#questionCount', 1);
  change('#format', 'Free text');
  change('#feedback', 'End of exam');
  el('#startQuiz').click();
  checkPaper(el('#toolBody .sheet svg'),'quiz');
  check(el('#toolBody title').textContent === 'Practice ECG' && !el('#printKey') && !el('#toolBody').textContent.includes('Vent. rate'), 'blind quiz');
  const quizTrace = el('#toolBody svg').innerHTML;
  el('#printQuestions').click();
  const exam = saved['exam.html'];
  check(exam.includes('Practice ECG') && !/Answer key|Vent\. rate|Sinus rhythm|<script/i.test(exam), 'printable exam is blind');
  change('#responses input', '<bad>');
  el('#submitQuiz').click();
  check(el('#printKey') && !el('#toolBody bad') && el('#toolBody h3').textContent.includes('0/1'), 'exam grading');
  el('#printKey').click();
  check(saved['answer-key.html'].includes('Sinus rhythm') && !saved['answer-key.html'].includes('<bad>'), 'separate key');
  el('#printQuestions').click();
  check(saved['exam.html']===exam,'grading leaked feedback into the printable questions');
  const blind=new DOMParser().parseFromString(exam,'text/html');
  check(blind.querySelector('article svg').innerHTML===quizTrace &&
    !blind.querySelector('script,template,[hidden],svg desc,svg metadata,[data-answer],a[href]') &&
    !/seed |presetId|answer-key|LITFL|QTc \d+|[0-9]+ bpm/i.test(exam),'hidden quiz metadata or tracing mismatch');
  el('#retryQuiz').click();
  check(el('#toolBody svg').innerHTML === quizTrace, 'retry exact case');
  el('#closeTool').click();
  tool('Quiz');
  change('#minutes', 1);
  el('#startQuiz').click();
  const now = Date.now;
  Date.now = () => now() + 61000;
  el('#submitQuiz').click();
  Date.now = now;
  check(el('#toolBody h3').textContent.includes('Time expired'), 'timeout');
  el('#newQuiz').click();
  el('#resetReview').click();
  check(!localStorage.getItem('ecg.review.v1'), 'reset local review history');
  change('#questionCount',1);
  el('#startQuiz').click();
  el('#submitQuiz').click();
  check(el('#nextQuiz') && el('#submitQuiz').disabled, 'immediate feedback once');
  el('#nextQuiz').click();
  check(el('#retryQuiz') && localStorage.getItem('ecg.review.v1'), 'store due dates');
  el('#newQuiz').click();
  change('#topic','Artefacts');
  change('#format','Free text');
  change('#questionCount',1);
  el('#startQuiz').click();
  check(document.querySelectorAll('#toolBody svg').length===2 && !el('#toolBody').textContent.includes('Hz'),'blind artefact pair');
  el('#printQuestions').click();
  check(saved['exam.html'].includes('Clean reference') && !/tremor|CPR|intermittent|electrode pop|Hz/i.test(saved['exam.html']),'blind artefact download');
  el('#submitQuiz').click();
  check(el('#outcome').textContent.includes('Identify: Artefacts'),'artefact feedback');
  el('#closeTool').click();
  // Run a few monitor frames at exact clock times, including pause and teardown.
  const raf = window.requestAnimationFrame, cancel = window.cancelAnimationFrame;
  const realAudio = window.AudioContext;
  let tones = 0, audioClosed = false;
  window.AudioContext = class {
    currentTime = 0;
    createOscillator() {
      return { frequency: {}, connect: gain => gain, start: () => { tones++; }, stop() {} };
    }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    resume() {}
    close() { audioClosed = true; }
  };
  let clock = 0, frame;
  performance.now = () => clock;
  window.requestAnimationFrame = cb => { frame = cb; return 1; };
  window.cancelAnimationFrame = () => { frame = null; };
  tool('Monitor');
  el('#qrsSound').click();
  for (clock = 100; clock <= 1100; clock += 100) frame();
  check(tones === 1, 'one QRS sound in first 1.1 s');
  clock = 5000;
  frame();
  check(el('#monitorRate').textContent.match(/7\d bpm/) && el('#monitorTime').textContent.includes('5.0 /'), 'live playback clock');
  el('#pauseMonitor').click();
  clock += 1000;
  frame();
  check(el('#monitorTime').textContent.includes('5.0 /'), 'paused clock');
  el('#freezeMonitor').click();
  check(!el('#reviewBar').hidden && el('#monitorTime').textContent.includes('Paused'), 'freeze and review');
  change('#reviewTime',2,'input');
  check(el('#monitorTime').textContent.includes('2.0 /'), 'review earlier frame');
  change('#rhythmChoice','vt');
  el('#switchRhythm').click();
  check(el('#monitorName').textContent.includes('tachycardia') && el('#reviewBar').hidden, 'live change');
  el('#defib').click();
  check(el('#monitorAlarm').textContent.includes('Disorganised'), 'VF alarm');
  el('#cardiovert').click();
  check(el('#monitorName').textContent.includes('AF') && !el('#monitorAlarm').textContent, 'cardioversion');
  el('#recordMonitor').click();
  check(el('#defib').disabled, 'record locks sources');
  clock += 1000;
  frame();
  el('#recordMonitor').click();
  check(saved['monitor.csv'].startsWith('elapsed_s,II,V1\n') && saved['monitor.csv'].split('\n').length === 1001, 'one second of monitor samples');
  change('#playSpeed',2);
  clock += 3000;
  frame();
  check(el('#monitorName').textContent.includes('Segment 2'), 'scripted conversion at twice normal speed');
  el('#closeTool').click();
  check(!frame && audioClosed && !el('#traces') && title() === 'Normal sinus rhythm', 'monitor teardown');
  tool('Vectorcardiography');
  change('#vectorTime',0,'input');
  change('#vectorLead','V2');
  change('#yaw',90,'input');
  check(el('#vectorReadout').textContent.includes('0.000 s · V2') && el('#vectorLead').options.length === 12, 'vector scrub and standard lead projection');
  const radius = () => Number(el('#vectorReadout').textContent.match(/loop radius ([\d.]+)/)[1]);
  const allLoops = radius();
  for (const layer of document.querySelectorAll('.vectorBoard input')) if (layer.value !== '1') layer.click();
  check(radius() < allLoops && radius() > .01, 'isolated P loop magnified');
  el('#vectorPlay').click();
  clock += 400;
  frame(clock);
  check(el('#vectorReadout').textContent.includes('0.100 s'), 'synchronised vector playback');
  el('#closeTool').click();
  check(!frame, 'stop vector clock');
  window.AudioContext = realAudio;
  delete performance.now;
  window.requestAnimationFrame = raf; window.cancelAnimationFrame = cancel;
  HTMLAnchorElement.prototype.click = originalClick;
  tool('Timeline');
  check(el('#segmentTable tbody').rows.length === 4, 'default scenario');
  change('#segments input', 0, 'input');
  check(el('#playTimeline').disabled && el('#previewTimeline').disabled, 'invalid timeline');
  change('#segments input', 4, 'input');
  el('#segments button:nth-of-type(3)').click();
  check(el('#totalTime').textContent.includes('38 s'), 'duplicate segment');
  el('#previewTimeline').click();
  el('#playTimeline').click();
  check(el('#monitorTime').textContent.includes('/ 38 s'), 'composite playback');
  el('#backTimeline').click();
  el('#applyTimeline').click();
  check(JSON.parse(el('#json').value).duration === 38 && title() === 'Custom ECG', 'apply timeline');
  tool('Timeline');
  check(el('#totalTime').textContent.includes('38 s'), 'reopen edited draft');
  el('#closeTool').click();
  select('wenckebach');
  tool('Show me why');
  check(el('#explainSheet').textContent.includes('P×') && el('#mechanism').textContent.includes('progressively'), 'grouped beating');
  el('#nextMark').click();
  check(el('#markText').textContent.includes('PR:'), 'guided PR');
  change('#explainLead','-aVR');
  el('#layers input').click();
  check(!el('#explainSheet').textContent.includes('P×'), 'toggle overlays');
  el('#closeTool').click();
  select('normal');
  tool('Compare');
  change('#pair',0);
  check(el('#differences').textContent.includes('290') && el('#seedB').disabled,'compare first-degree block');
  check(el('#seedA').value === el('#seedB').value, 'locked seeds displayed');
  el('#sameSeed').click();
  check(el('#seedA').value !== el('#seedB').value, 'independent seed restored');
  el('#sameSeed').click();
  el('#highlight').click();
  check(el('#stripB svg g rect'), 'changed regions');
  checkPaper(el('#stripA svg'),'comparison');
  point(el('#stripA svg'),'pointerdown',25,20);
  point(el('#stripA svg'),'pointerup',50,20);
  check(el('#compareReading').textContent.includes('1000 ms') && el('#stripB svg g path'), 'linked calipers');
  change('#compareZoom',2.5);
  change('#compareStart',2,'input');
  el('#overlay').click();
  check(el('#stripB').hidden && el('#stripA svg').querySelectorAll('polyline').length === 3, 'overlay');
  change('#caseB','normal');
  check(!el('#stripA svg g rect') && el('#compareReading').textContent.includes('0 changed'), 'identical traces');
  el('#closeTool').click();
  check(title() === 'Normal sinus rhythm', 'comparison keeps original ECG');
  tool('Physiology');
  change('#param-preExciteEvery',2);
  el('#previewSettings').click();
  check(el('#settingsInfo').textContent.includes('delta') && el('#settingsInfo').textContent.includes('135'), 'intermittent pre-excitation table');
  el('#resetSettings').click();
  change('#param-age','neonatal');
  check(el('#applySettings').disabled,'stale physiology preview blocked');
  el('#freshCase').click();
  el('#previewSettings').click();
  check(el('#settingsInfo').textContent.includes('Neonate') && el('#settingsStatus').textContent.includes('PR 90'), 'age preview');
  el('#applySettings').click();
  check(JSON.parse(el('#json').value).physiology.age === 'neonatal' && title() === 'Custom ECG','applied age');
  check(el('[data-path="heart.qrs.duration"]').value === '50' && el('#rvForceLabel').textContent==='RV force' &&
    el('#preset').value === '', 'neonatal sidebar matches profile');
  tool('Artefacts');
  change('#param-contact','intermittent');
  el('#previewSettings').click();
  check(el('#applySettings').disabled && el('#settingsStatus').textContent.includes('electrode'),'contact requires electrode');
  change('#param-electrode','V4');
  change('#param-start',1);
  el('#previewSettings').click();
  check(el('#settingsPaper svg') && !el('#applySettings').disabled,'electrode fault preview');
  checkPaper(el('#settingsPaper svg'),'artefacts');
  change('#param-highPass',2);
  change('#param-lowPass',1);
  el('#previewSettings').click();
  check(el('#applySettings').disabled && el('#settingsStatus').textContent.includes('cutoff'),'invalid filter band');
  change('#param-lowPass',35);
  el('#previewSettings').click();
  change('#recordingLead','V4');
  const noisyTrace = el('#settingsPaper svg').innerHTML;
  change('#recordingView','Clean reference');
  check(el('#settingsPaper svg').innerHTML!==noisyTrace && el('#signalChange').textContent.includes('Peak difference'),'clean comparison');
  el('#applySettings').click();
  const applied = JSON.parse(el('#json').value);
  check(applied.recording.electrode === 'V4' && applied.physiology.age === 'neonatal' && applied.recording.highPass===2,'combined settings');
  select('normal');
}

// Each same-origin frame renders the standalone HTML at an exact CSS viewport,
// even on headless platforms that impose a minimum top-level window size.
function checkLayout() {
  const el = selector=>document.querySelector(selector);
  const check = (pass,msg)=>{ if (!pass) throw Error(`${innerWidth}×${innerHeight}: ${msg}`); };
  const press = (key,target=document.body,opts={})=>target.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...opts}));
  const fits = selector=>{
    const node = el(selector);
    check(node.scrollWidth<=node.clientWidth+1,`${selector} overflows: ${node.scrollWidth} > ${node.clientWidth}`);
  };
  const touch = selector=>{
    for (const b of document.querySelectorAll(selector)) {
      const {width,height} = b.getBoundingClientRect();
      check(width>=44 && height>=44,`${b.id || b.textContent} target ${width}×${height}`);
    }
  };
  const small = innerWidth<=900;
  check(!el('header h1 svg,header img,header nav'),'text-only header');
  check(!/shadow|gradient\(/i.test(el('style').textContent),'flat interface');
  check(getComputedStyle(el('header')).backgroundColor==='rgb(29, 29, 31)','charcoal header');
  for (const theme of ['light','dark']) {
    if (document.documentElement.dataset.theme!==theme) el('#btnTheme').click();
    check(getComputedStyle(document.body).backgroundColor===(theme==='light'?'rgb(243, 241, 238)':'rgb(20, 20, 22)'),'neutral '+theme);
  }
  fits('html'); fits('header'); fits('.view'); fits('#paperView');
  const paper = el('#ecg'), svg = paper.innerHTML;
  check(el('#metrics dd')?.textContent.includes('72'),'initial rate');
  el('#inspector summary').click();
  check(!el('#inspector').open,'collapse details');
  el('#inspector summary').click();
  el('[aria-controls=eventLog]').click();
  check(el('#eventLog tbody tr') && el('#metrics').hidden,'event list');
  el('[aria-controls=findingsView]').click();
  check(el('#modelFindings').textContent.length>0,'findings');
  if (small) {
    touch('#quickBar button,#paperControls button,#preset,#undo,#redo,#openCases');
    check(el('#mainBar').clientHeight===44,'single toolbar row');
    fits('#mainBar');
    el('#mobileExport').click();
    fits('#exportMenu'); touch('#exportMenu .ibtn');
    check(el('#exportMenu #btnOpen').hasAttribute('href'),'mobile report');
    el('#closeExport').click();
    check(paper.scrollWidth>=719,'readable tracing width');
    el('#mobilePanel').click();
    check(el('.view').inert && document.activeElement===el('#editorClose'),'drawer focus');
    el('#editorMode').value='Advanced';
    el('#editorMode').dispatchEvent(new Event('change'));
    for (const d of document.querySelectorAll('#panel details')) d.open=true;
    fits('#panel');
    touch('#editorClose,#editorMode,#presetSearch,#settingSearch');
    press('Escape',el('#editorClose'));
    check(!el('.view').inert && document.activeElement===el('#mobilePanel'),'return drawer focus');
    el('#mobileLibrary').click();
    fits('#library'); touch('.star,.caseChoice');
    el('#closeLibrary').click();
    check(document.querySelectorAll('#toolButtons [data-tool]').length===9,'all tools available');
    for (const b of document.querySelectorAll('#toolButtons [data-tool]')) {
      el('#mobileTools').click();
      fits('#toolsMenu'); touch('#toolButtons button');
      b.click();
      check(el('#training').open && !el('#toolsMenu').open && el('#toolTitle').textContent===b.dataset.tool,b.dataset.tool);
      fits('#training');
      el('#closeTool').click();
      check(!el('#toolBody').childElementCount,'cleanup '+b.dataset.tool);
    }
  } else {
    el('#openTools').click();
    check(el('#toolsMenu').open && el('#mainBar #btnSvg'),'desktop tools and exports');
    el('#closeMenu').click();
    check(!el('#toolsMenu').open,'Tools closes');
  }
  press('0');
  check(paper.scrollWidth<=paper.clientWidth+1,'fit');
  const gesture = (type,x)=>{
    const e = new Event(type,{cancelable:true});
    Object.defineProperty(e,'touches',{value:[{clientX:30,clientY:260},{clientX:x,clientY:260}]});
    return paper.dispatchEvent(e);
  };
  gesture('touchstart',90);
  check(!gesture('touchmove',150) && el('#zoomValue').textContent==='200%','two-finger zoom');
  el('#paperView').requestFullscreen=undefined;
  press('f');
  check(el('#paperView').classList.contains('expanded') && el('header').inert,'viewport fallback');
  fits('#paperControls');
  press('Escape');
  check(!el('header').inert && paper.innerHTML===svg,'exit without modifying export');
  press('/');
  check(document.activeElement===el('#presetSearch'),'preset shortcut');
  press('f',el('#presetSearch'));
  check(!el('#paperView').classList.contains('expanded'),'typing guard');
  press('[');
  press('?');
  check(el('#shortcuts').open,'shortcut help');
  el('#disableKeys').checked=true;
  el('#closeHelp').click();
  press('l');
  check(!el('#library').open,'single key opt out');
  el('#disableKeys').checked=false;
  const rate = el('[data-path="rhythm.atrial.rate"]');
  rate.value='88';
  rate.dispatchEvent(new Event('input'));
  el('#btnGen').click();
  press('z',document.body,{ctrlKey:true});
  check(paper.innerHTML===svg,'keyboard undo');
  press('z',document.body,{metaKey:true,shiftKey:true});
  check(paper.innerHTML!==svg,'keyboard redo');
}

function checkStorage(blocked) {
  const el = selector=>document.querySelector(selector);
  const check = (pass,message)=>{ if (!pass) throw Error(message); };
  el('#openCases').click();
  if (blocked) {
    check(!el('#sessionOnly').hidden,'blocked storage notice');
    el('#caseName').value='Offline';
    el('#saveCase').click();
    check(el('#caseList').selectedOptions[0].textContent==='Offline','session save');
    el('#closeCases').click();
    el('#openCases').click();
    el('#restoreCase').click();
    check(el('#ecg svg') && !el('#btnPdf').disabled,'session restore');
  } else {
    check(el('#editorMode').value==='Advanced','settings level after restart');
    check(el('#caseList').length===4 && el('#caseList').selectedOptions[0].textContent==='Both blocks','ignore damaged cases');
    el('#restoreCase').click();
    check(el('.view .settingWarnings').textContent.includes('Segment 2: RBBB'),'saved recording after restart');
    for (const [index,title] of [[1,'Normal sinus rhythm'],[2,'Custom ECG'],[3,'Custom ECG']]) {
      el('#openCases').click();
      el('#caseList').selectedIndex=index;
      el('#restoreCase').click();
      check(el('#ecg title').textContent===title && !el('#btnPdf').disabled,'preset version restore '+index);
    }
  }
  el('#openLibrary').click();
  if (blocked) {
    el('.star').click();
    check(!el('#libraryStorage').hidden,'favourites storage notice');
  }
  el('#libraryScope').value='Favourites';
  el('#libraryScope').dispatchEvent(new Event('change'));
  check(document.querySelectorAll('.caseChoice').length===1,'favourites after reopen');
  el('.caseChoice').click();
  check(el('#ecg svg') && !el('#btnPdf').disabled,'library still works');
}

const tmp = mkdtempSync(join(tmpdir(), 'ecg-ui-'));
try {
  // Exercise all synchronous interactions under a restrictive worker policy.
  // test/worker.mjs covers actual asynchronous workers in both builds.
  const html = readFileSync(new URL('../dist/ecg-generator.html', import.meta.url), 'utf8')
    .replace('<head>','<head><script>window.Worker=undefined</script>');
  const file = join(tmp, 'check.html');
  writeFileSync(file, html.replace(/<\/body>(?=\s*<\/html>\s*$)/, () => `<script>
    try { (${checkApp})(${JSON.stringify(PRESETS.map(({ id, name, display }) => ({ id, name, display })))}); document.body.textContent = 'ECG_BROWSER_PASS'; }
    catch (e) { document.body.textContent = e.stack; }
  </script></body>`));
  const chrome = process.env.CHROME_BIN || (process.platform === 'win32' ? 'chrome.exe' : 'google-chrome');
  function checkPage(profile,marker) {
    const run = spawnSync(chrome,['--headless','--disable-gpu','--no-first-run','--hide-scrollbars',
      `--user-data-dir=${join(tmp,profile)}`,'--dump-dom',pathToFileURL(file).href],
    {encoding:'utf8',timeout:90000,maxBuffer:12e6});
    if (run.error) throw run.error;
    assert.equal(run.status,0,run.stderr);
    assert.ok(new RegExp(`<body[^>]*>${marker}\\s*</body>`).test(run.stdout),run.stdout.slice(-1400));
  }
  checkPage('profile','ECG_BROWSER_PASS');
  console.log('Offline browser checks passed');
  // Reopen the same file and profile. Mix corrupt entries with the case saved
  // by checkApp, then exercise the fallback when storage itself is unavailable.
  for (const blocked of [false,true]) {
    const before = blocked
      ? `Object.defineProperty(window,'localStorage',{get(){throw new Error('Storage denied');}})`
      : `const key='ecg.cases.v1', savedCases=JSON.parse(localStorage.getItem(key));
         const original = savedCases[0].caseData.base;
         if (original.presetVersion!==1) throw Error('version missing');
         function fixture(name,preset,presetVersion) {
           const snapshot={...original,preset,presetVersion};
           return {name,caseData:{base:snapshot,current:snapshot}};
         }
         localStorage.setItem(key,JSON.stringify([null,{name:'incomplete'},...savedCases,
           fixture('Legacy','normal'),fixture('Outdated','normal',2),fixture('Retired','gone',1),fixture('Invalid','normal',-1)]))`;
    writeFileSync(file,html.replace('<head>',()=>`<head><script>${before}</script>`).replace(/<\/body>(?=\s*<\/html>\s*$)/,()=>`<script>
      try { (${checkStorage})(${blocked}); document.body.textContent='STORAGE_PASS'; }
      catch (e) { document.body.textContent=e.stack; }
    </script></body>`));
    checkPage('profile','STORAGE_PASS');
  }
  console.log('Reload, damaged storage and session-only checks passed');
  const sizes = [[320,568],[390,844],[844,390],[901,680],[1440,900]];
  const frame = html.replace(/<\/body>(?=\s*<\/html>\s*$)/,()=>`<script>
    try { (${checkLayout})(); parent.done('pass'); }
    catch (e) { parent.done(e.stack); }
  </script></body>`);
  writeFileSync(file,`<!doctype html><body><script>
    const sizes=${JSON.stringify(sizes)}, results=[];
    function done(text) {
      results.push(text);
      if (results.length===sizes.length) document.body.textContent=results.every(r=>r==='pass')?'LAYOUT_PASS':results.join('\\n');
    }
    for (const [width,height] of sizes) {
      const pane=document.createElement('iframe');
      pane.width=width; pane.height=height;
      pane.srcdoc=${JSON.stringify(frame).replaceAll('<','\\u003c')};
      document.body.append(pane);
    }
  </script></body>`);
  checkPage('layout','LAYOUT_PASS');
  console.log('Workspace and touch checks passed:',sizes.map(s=>s.join('×')).join(', '));
} finally {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}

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
  const beforeSettings = el('#json').value;
  check(el('#editorMode').value==='Basic' && el('#json').closest('details').hidden,'basic mode');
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

const tmp = mkdtempSync(join(tmpdir(), 'ecg-ui-'));
try {
  const html = readFileSync(new URL('../dist/ecg-generator.html', import.meta.url), 'utf8');
  const file = join(tmp, 'check.html');
  writeFileSync(file, html.replace(/<\/body>(?=\s*<\/html>\s*$)/, () => `<script>
    try { (${checkApp})(${JSON.stringify(PRESETS.map(({ id, name, display }) => ({ id, name, display })))}); document.body.textContent = 'ECG_BROWSER_PASS'; }
    catch (e) { document.body.textContent = e.stack; }
  </script></body>`));
  const chrome = process.env.CHROME_BIN || (process.platform === 'win32' ? 'chrome.exe' : 'google-chrome');
  const run = spawnSync(chrome, ['--headless', '--disable-gpu', '--no-first-run',
    `--user-data-dir=${join(tmp, 'profile')}`, '--dump-dom', pathToFileURL(file).href],
  { encoding: 'utf8', timeout: 60000, maxBuffer: 5e6 });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stderr);
  assert.ok(/<body[^>]*>ECG_BROWSER_PASS\s*<\/body>/.test(run.stdout), run.stdout.slice(-900));
  console.log('Offline browser checks passed');
} finally {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}

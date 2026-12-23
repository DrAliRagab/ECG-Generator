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
  const point = (svg, type, x, y) => {
    const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
    svg.dispatchEvent(new PointerEvent(type, { clientX: p.x, clientY: p.y }));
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
  change('#interval', 'Arrow');
  drag();
  change('#annotations input', '<unsafe>', 'input');
  check(!el('#measureSheet unsafe') && el('#measureSheet').textContent.includes('<unsafe>'), 'safe annotations');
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
  change('#responses input', '<bad>');
  el('#submitQuiz').click();
  check(el('#printKey') && !el('#toolBody bad') && el('#toolBody h3').textContent.includes('0/1'), 'exam grading');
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
  el('#closeTool').click();
  tool('Monitor');
  el('#pauseMonitor').click();
  el('#freezeMonitor').click();
  check(!el('#reviewBar').hidden && el('#monitorTime').textContent.includes('Paused'), 'freeze and review');
  change('#rhythmChoice','vt');
  el('#switchRhythm').click();
  check(el('#monitorName').textContent.includes('tachycardia') && el('#reviewBar').hidden, 'live change');
  el('#defib').click();
  check(el('#monitorAlarm').textContent.includes('Disorganised'), 'VF alarm');
  el('#cardiovert').click();
  check(el('#monitorName').textContent.includes('AF') && !el('#monitorAlarm').textContent, 'cardioversion');
  el('#recordMonitor').click();
  check(el('#defib').disabled, 'record locks sources');
  el('#closeTool').click();
  check(!el('#traces') && title() === 'Normal sinus rhythm', 'monitor teardown');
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

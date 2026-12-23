// Exercise the actual offline build in an isolated Chrome profile. Run after npm run build.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

function checkApp() {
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
  for (const invalid of ['{', '{"duration":0.1}']) {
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
}

const tmp = mkdtempSync(join(tmpdir(), 'ecg-ui-'));
try {
  const html = readFileSync(new URL('../dist/ecg-generator.html', import.meta.url), 'utf8');
  const file = join(tmp, 'check.html');
  writeFileSync(file, html.replace(/<\/body>(?=\s*<\/html>\s*$)/, () => `<script>
    try { (${checkApp})(); document.body.textContent = 'ECG_BROWSER_PASS'; }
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

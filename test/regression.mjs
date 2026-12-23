import test from 'node:test';
import assert from 'node:assert/strict';
import { createECG, renderReportHTML } from '../src/index.js';
import { caseMetadata } from '../src/presets.js';

test('case identity follows the edited spec across SVG and report exports', () => {
  const original = createECG({ preset: 'normal', seed: 17 });
  assert.match(original.svg, /Normal sinus rhythm/);
  assert.match(original.svg, /litfl.com/);
  const { preset, spec, ecg, svg } = createECG({
    preset: 'normal', seed: 17, spec: { rhythm: { atrial: { mechanism: 'fibrillation' } } },
  });
  const meta = caseMetadata(preset, spec);
  assert.deepEqual(meta, { title: 'Custom ECG' });
  const html = renderReportHTML(ecg, meta);
  for (const text of [svg, html]) {
    assert.match(text, /Custom ECG/);
    assert.doesNotMatch(text, /Normal sinus rhythm|litfl.com/);
  }
  assert.match(html, /Atrial fibrillation/);
  assert.match(createECG({ preset: 'normal', spec, title: 'Case 4' }).svg, /<title>Case 4<\/title>/);
});

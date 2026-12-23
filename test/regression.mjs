import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createECG, renderReportHTML, generateECG, getPreset, describeTracing } from '../src/index.js';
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

const visiblePVCs = (ecg) => ecg.sim.ventricular.filter((v) =>
  v.kind === 'ventricular' && v.ectopic && v.t >= 0 && v.t < ecg.duration);
const findings = (ecg) => describeTracing(ecg).flatMap((s) => s.groups.flatMap((g) => g.items)).join(' ');

test('the documented quiz produces ten blind SVG questions and separate keys', async () => {
  const docs = readFileSync(new URL('../docs/CLINICAL-EXAMPLES.md', import.meta.url), 'utf8');
  const example = docs.split('## Building a quiz with answer keys')[1].split('```js')[1].split('```')[0];
  const source = example.replace("'ecg-generator'", JSON.stringify(new URL('../src/index.js', import.meta.url).href));
  const { quiz } = await import('data:text/javascript,' + encodeURIComponent(source + '\nexport { quiz };'));
  assert.equal(quiz.length, 10);
  for (const [i, { svg, answer }] of quiz.entries()) {
    assert.ok(svg.includes(`<title>ECG ${i + 1}</title>`));
    assert.ok(svg.includes('<polyline') && svg.includes('mm/s') && svg.includes('not patient data'));
    assert.ok(answer.diagnosis && answer.rate > 0 && answer.qrs > 0);
    assert.ok(!svg.includes(answer.diagnosis));
    assert.doesNotMatch(svg, /About:|litfl\.com|further reading|Vent\. rate|Atrial rate|PR interval|QRS duration|QT \/ QTc|P-R-T axes/i);
  }
  const normal = createECG({ preset: 'af', seed: 1000 }).svg;
  assert.match(normal, /litfl\.com/);
  assert.match(normal, /Vent\. rate/);
});

test('multifocal PVCs: visible distinct foci for seeds 1–100, including 18, 21, 29', () => {
  const spec = getPreset('pvc-multifocal').spec;
  for (let seed = 1; seed <= 100; seed++) {
    const ecg = generateECG({ ...spec, seed });
    const origins = new Set(visiblePVCs(ecg).map((v) => v.focus));
    assert.ok(origins.size >= 2, `seed ${seed} only showed ${[...origins]}`);
    assert.match(findings(ecg), /Multifocal premature ventricular/);
    assert.equal(findings(ecg).includes('lateral'), origins.has('LV-lateral'));
    if ([18, 21, 29].includes(seed)) {
      assert.deepEqual(generateECG({ ...spec, seed }).leads, ecg.leads);
    }
  }
});

test('PVC descriptions use observed beats, including short, disabled and segmented cases', () => {
  const rule = getPreset('pvc-multifocal').spec.rhythm.ectopy[0];
  const make = (changes, spec = {}) => generateECG({ seed: 18, ...spec, rhythm: { ectopy: [{ ...rule, ...changes }] } });
  for (const e of [make({ probability: 0 }), make({ probability: 1e-10, ensure: false }), make({}, { duration: 0.5 })]) {
    assert.ok(visiblePVCs(e).length < 2);
    assert.doesNotMatch(findings(e), /Multifocal|left ventricle/i);
    assert.match(findings(e), /only one|no PVC/i);
  }
  const single = make({ focus: 'RVOT', multifocal: false });
  assert.doesNotMatch(findings(single), /Multifocal/);
  const seg = make({ probability: 1e-10 }, { duration: 20, segments: [{ duration: 10 }, { duration: 10 }] });
  for (const i of [0, 1]) assert.ok(new Set(visiblePVCs(seg).filter((v) => v.seg === i).map((v) => v.focus)).size >= 2);
});

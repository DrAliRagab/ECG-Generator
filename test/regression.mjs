import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createECG, renderReportHTML, generateECG, getPreset, describeTracing } from '../src/index.js';
import { caseMetadata } from '../src/presets.js';
import { renderSVG, renderPDF, renderPDFCollection, PRESETS } from '../src/index.js';
import { deflateSync, inflateSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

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

test('SVG calibration is 200 ms by 1 mV and ends before the first sample', () => {
  const ecg = generateECG({ seed: 7 });
  for (const speed of [12.5, 25, 50]) for (const gain of [5, 10, 20]) {
    const svg = renderSVG(ecg, { layout: 'strip', speed, gain });
    const [cal, trace] = [...svg.matchAll(/<polyline points="([^"]+)"/g)].map((m) =>
      m[1].split(' ', 6).map((pair) => pair.split(',').map(Number)));
    assert.equal(cal[3][0] - cal[2][0], speed * 0.2);
    assert.equal(cal[1][1] - cal[2][1], gain);
    assert.ok(cal[4][0] < cal[5][0] && cal[5][0] <= trace[0][0]);
  }
});

const asPdf = (bytes) => Buffer.from(bytes).toString('latin1');
const pageCount = (pdf) => [...pdf.matchAll(/\/Type \/Page\b/g)].length;
test('true-scale PDF tiles cover the full drawing at 72/25.4 points per mm, plus a report', () => {
  const ecg = generateECG({ seed: 7 });
  const mm = 72 / 25.4;
  for (const [layout, speed, gain] of [
    ['strip', 12.5, 5], ['3x4', 25, 10], ['cabrera', 50, 10], ['6x2', 25, 20], ['12x1', 50, 10],
  ]) {
    const pdf = asPdf(renderPDF(ecg, { layout, speed, gain, trueScale: true }));
    const [, w, h] = pdf.match(/\/BBox \[0 0 ([\d.]+) ([\d.]+)\]/).map(Number);
    const tiles = [...pdf.matchAll(/q ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re W n\s+([\d.]+) 0 0 -([\d.]+) ([-\d.]+) ([\d.]+) cm \/Tracing Do Q/g)];
    assert.ok(tiles.length > 0);
    assert.equal(pageCount(pdf), tiles.length + 1);
    assert.equal(pdf.match(/\/Subtype \/Form/g).length, 1);
    const rows = new Map();
    for (const tile of tiles) {
      const [, l, b, width, height, sx, sy, tx, ty] = tile.map(Number);
      assert.ok(Math.abs(sx - mm) < 1e-7 && sx === sy);
      const x = Math.round((l - tx) / mm), y = Math.round((ty - b - height) / mm);
      const row = rows.get(y) || { end: 0, height: height / mm };
      assert.equal(x, row.end ? Math.round(row.end - 10) : 0);
      row.end = x + width / mm;
      rows.set(y, row);
    }
    let end = 0;
    for (const [y, row] of rows) {
      assert.ok(Math.abs(y - (end ? end - 10 : 0)) < 0.01);
      assert.ok(row.end >= w - 0.01);
      end = y + row.height;
    }
    assert.ok(end >= h - 0.01);
    assert.ok(pdf.includes('MEASUREMENTS') && pdf.includes('Actual size'));
  }
  const compact = asPdf(renderPDF(ecg));
  assert.equal(pageCount(compact), 1);
  assert.ok(compact.includes('Fit to page: 93.9%'));
  const forms = asPdf(renderPDF(ecg, { trueScale: true, reviewSheet: true }));
  assert.equal(pageCount(forms), 3);
  assert.ok(forms.includes('/AcroForm'));
});

test('PDF collection preserves compressed vector drawings, bookmarks and review sheets', () => {
  const items = ['normal', 'af'].map((preset) => ({ ecg: createECG({ preset, seed: 7 }).ecg, opts: { title: preset } }));
  const pdf = asPdf(renderPDFCollection(items, { trueScale: true, reviewSheet: true, deflate: deflateSync }));
  assert.equal(pageCount(pdf), 6);
  const pages = [...pdf.matchAll(/(\d+) 0 obj\n<< \/Type \/Page /g)].map((m) => m[1]);
  assert.deepEqual([...pdf.matchAll(/\/Dest \[(\d+) 0 R/g)].map((m) => m[1]), [pages[0], pages[3]]);
  const streams = [...pdf.matchAll(/\/Filter \/FlateDecode >>\nstream\n([\s\S]*?)\nendstream/g)];
  assert.equal(streams.length, 8);
  for (const [, s] of streams) assert.ok(inflateSync(Buffer.from(s, 'latin1')).length > 0);
});

test('CLI true-scale export honours strip presets without mislabelling default duration', () => {
  const pdf = asPdf(execFileSync(process.execPath, ['cli.mjs', '--preset', 'epsilon-wave', '--seed', '7', '--true-scale']));
  assert.ok(pdf.startsWith('%PDF') && pdf.includes('Epsilon wave') && pdf.includes('50 mm/s'));
  assert.ok(pdf.includes('/Tracing Do') && !pdf.includes('Custom ECG'));
});

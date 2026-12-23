import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createECG, renderReportHTML, generateECG, getPreset, describeTracing, buildReport, checkSpec,
  renderSVG, renderPDF, renderPDFCollection, PRESETS, presetCategories, deepMerge,
} from '../src/index.js';
import { caseMetadata } from '../src/presets.js';
import { teachingMarks } from '../src/education/explanations.js';
import { makeRng, hashString, lerpV } from '../src/engine/math.js';
import { rhBlock } from '../src/export/html.js';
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

test('preserve v1.1.0 timing for junctional beats and already multifocal recordings', () => {
  for (const [preset, seed, expected] of [
    ['pjcs', 18, [3114]],
    ['hypomagnesaemia', 7, [3764, 7114]],
    ['pvc-multifocal', 7, [2866, 4512, 7028]],
  ]) {
    const { ecg } = createECG({ preset, seed });
    const events = ecg.sim.ventricular.filter((v) => v.t >= 0 && v.t < ecg.duration && v.ectopic);
    assert.deepEqual(events.map((v) => Math.round(v.t * 1000)), expected, preset);
  }
});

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

test('reject invalid artefact values before synthesis; preserve clean and valid noisy recordings', () => {
  for (const key of ['baseline', 'muscle', 'powerline', 'motion', 'tremor', 'baselineFreq', 'powerlineFreq', 'tremorFreq']) {
    for (const value of [null, false, 'oops', NaN, Infinity, -1, 1e100, ...(key.endsWith('Freq') ? [0] : [])]) {
      assert.throws(() => checkSpec({ noise: { [key]: value } }), new RegExp(`noise\\.${key}`));
    }
  }
  assert.throws(() => generateECG({ noise: { baseline: 'oops' } }), /noise\.baseline/);
  for (const key of ['captureFailure', 'senseFailure']) {
    assert.throws(() => checkSpec({ rhythm: { pacing: { [key]: 1.5 } } }), new RegExp(key));
  }
  const noise = { baseline: 0, muscle: 0, powerline: 0, motion: 0, tremor: 0 };
  assert.deepEqual(generateECG({ seed: 7, noise }).leads, generateECG({ seed: 7, noise: false }).leads);
  const noisy = generateECG({ seed: 7, noise: { baselineFreq: 0.3, powerline: 0.02, powerlineFreq: 60, tremor: 0.1, tremorFreq: 4, motion: 1 } });
  for (const samples of Object.values(noisy.leads)) assert.ok(samples.every(Number.isFinite));
});

test('invalid layouts and unsafe geometry fail consistently across renderers and CLI', () => {
  const ecg = generateECG({ seed: 7 });
  for (const layout of ['3x5', 'STRIP', '', 'constructor']) {
    for (const render of [renderSVG, renderPDF, renderReportHTML]) {
      assert.throws(() => render(ecg, { layout }), /Unknown layout.*3x4.*strip/);
    }
    assert.throws(() => createECG({ layout }), /Unknown layout/);
  }
  for (const [key, value] of [
    ['speed', 0], ['speed', Infinity], ['gain', NaN], ['gain', 'foo'], ['rowDuration', 0],
    ['rowDuration', -1], ['rowDuration', 1e-11], ['rowHeight', -1], ['duration', 0],
    ['lineWidth', -1], ['margin', -2], ['theme', 'purple'], ['paperStyle', 'invalid'],
    ['stripLeads', 'II'], ['rhythmLeads', [1]],
  ]) assert.throws(() => renderSVG(ecg, { layout: 'strip', [key]: value }), new RegExp(key));
  assert.throws(() => renderSVG(ecg, { layout: 'strip', stripLeads: [] }), /at least one lead/);
  assert.throws(() => renderSVG(ecg, { layout: 'strip', stripLeads: ['constructor'] }), /Unknown lead/);
  assert.ok(renderSVG(ecg, { margin: 0, rhythmLeads: [], theme: { trace: '#345678' } }).includes('#345678'));
  assert.ok(renderSVG(ecg, { layout: 'strip', stripLeads: ['-aVR'] }).includes('-aVR'));
  for (const [key, value] of [['layout', '3x5'], ['noise', 'typo']]) {
    assert.throws(() => execFileSync(process.execPath, ['cli.mjs', '--' + key, value], { stdio: 'pipe' }), new RegExp(key));
  }
});

test('reports distinguish no reversal from an actual electrode swap', () => {
  for (const leadReversal of [undefined, false, 'none', 'NONE']) {
    const ecg = generateECG({ seed: 7, leadReversal });
    assert.doesNotMatch(findings(ecg), /misplacement|reversal/i);
    assert.ok(!renderReportHTML(ecg).includes('Lead misplacement'));
  }
  assert.match(findings(generateECG({ seed: 7, leadReversal: 'LA-RA' })), /Limb lead reversal/);
  const normal = generateECG({ seed: 7 });
  for (const leadReversal of ['V1-V2', 'precordial-reversed']) {
    const swapped = generateECG({ seed: 7, leadReversal });
    assert.deepEqual(swapped.leads.V1, normal.leads[leadReversal === 'V1-V2' ? 'V2' : 'V6']);
    assert.match(findings(swapped), /Lead misplacement/);
  }
});

test('standalone reports name the measured beat’s QTc formula, even with aliases and segments', () => {
  for (const formula of ['Bazett', 'Fridericia', 'Framingham', 'Hodges']) {
    const ecg = generateECG({ seed: 7, heart: { qt: { formula } } });
    const row = buildReport(ecg).sections.find((s) => s.heading === 'Measurements').blocks[0].rows[5];
    assert.equal(row[0], `QTc (${formula})`);
    assert.ok(renderReportHTML(ecg).includes(row[0]));
  }
  const mixed = generateECG({ seed: 7, segments: [{ duration: 1 }, { duration: 9, heart: { qt: { formula: 'Hodges' } } }] });
  assert.equal(mixed.measurements.qtcFormula, 'hodges');
  assert.ok(renderReportHTML(mixed).includes('QTc (Hodges)'));
  const paediatric = generateECG({ seed: 7, heart: { conditions: { pediatric: true } } });
  assert.ok(JSON.stringify(buildReport(paediatric)).includes('Adult range does not apply'));
});

test('HTML report includes a safely escaped replayable spec with the actual random seed', () => {
  const ecg = generateECG({
    duration: 6, fs: 500, rhythm: { atrial: { mechanism: 'af' } }, noise: false,
    heart: { extraComponents: [{ type: 'g', t: 120, sl: 10, sr: 20, cusp: 0.2, v: [0, 0.1, 0], tag: '<test> & "case"' }] },
  });
  const html = renderReportHTML(ecg);
  assert.ok(html.includes('Reproduce this ECG') && html.includes('class="copy"') && !html.includes('<test>'));
  const raw = html.match(/<pre>([\s\S]*?)<\/pre>/)[1];
  const spec = JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&'));
  assert.deepEqual(spec, { ...ecg.spec, seed: ecg.seed });
  const replay = generateECG(spec);
  assert.deepEqual(replay.leads, ecg.leads);
  assert.deepEqual(replay.measurements, ecg.measurements);
});

test('a standalone HTML report retains the chosen PDF and its review sheet exactly', () => {
  const ecg = generateECG({ seed: 7 });
  const opts = { trueScale: true, reviewSheet: true, notes: { features: ['Feature A', 'Feature B'] } };
  const pdfBytes = renderPDF(ecg, opts);
  const html = renderReportHTML(ecg, { ...opts, pdfBytes });
  assert.ok(html.includes('id="rhPdf"') && html.includes('<li>Feature A</li>'));
  const encoded = html.match(/<template id="rhPdfData">([^<]+)<\/template>/)[1];
  assert.deepEqual(Buffer.from(encoded, 'base64'), Buffer.from(pdfBytes));
});

test('preset grouping, seeded sampling and deep copies keep teaching cases reproducible', () => {
  const groups = presetCategories();
  assert.deepEqual(Object.values(groups).flat().map(p => p.id).sort(), PRESETS.map(p => p.id).sort());
  for (const [name, group] of Object.entries(groups)) assert.ok(group.every(p => p.category === name));
  const a = makeRng('ECG'), b = makeRng(hashString('ECG'));
  assert.equal(a.pick(PRESETS), b.pick(PRESETS));
  assert.equal(a.range(0, 10), b.range(0, 10));
  const spec = getPreset('normal').spec;
  const copy = deepMerge(spec, undefined);
  copy.rhythm.atrial.rate = 80;
  assert.notEqual(copy.rhythm.atrial.rate, spec.rhythm.atrial.rate);
  assert.equal(deepMerge(undefined,undefined), undefined);
  assert.deepEqual(lerpV([0,4,-2],[4,0,2],0.25), [1,3,-1]);
});

test('custom teaching descriptions use the simulated infarct stage, including the implicit acute stage', () => {
  const recording = stage => generateECG({ seed: 7, heart: { infarcts: [{ territory: 'anterior', stage }] } });
  const implicit = recording(undefined), acute = recording('acute');
  assert.deepEqual(implicit.leads, acute.leads);
  assert.equal(findings(implicit), findings(acute));
  assert.match(findings(implicit), /Acute anterior STEMI/);
  assert.match(findings(recording('subacute')), /anterior infarction \(subacute\)/);
  assert.match(findings(recording('reperfused')), /Reperfusion T waves/);
  const other = generateECG({ seed: 7, heart: { conditions: { dextroAxis: true, diffuseIschemia: 2 } } });
  assert.match(findings(other), /Diffuse subendocardial ischaemia \(marked\)/);
  assert.match(findings(other), /Rightward axis shift/);
});

test('mixed scenarios without QRS complexes use the longest visible rhythm for the reported rate', () => {
  for (const [first,second,expected] of [[2,6,null],[6,2,0]]) {
    const segments = [{ duration:first, rhythm:getPreset('asystole').spec.rhythm },
      { duration:second, rhythm:getPreset('vf-coarse').spec.rhythm }];
    const ecg = generateECG({ seed:7, duration:8, segments });
    assert.equal(ecg.measurements.ventricularRate,expected);
    assert.equal(ecg.measurements.qt,null);
  }
});

test('HTML fragments escape supplied text and ignore unknown blocks, PDF preserves short colours', () => {
  const text = '<img src="x"> & <b>';
  assert.equal(rhBlock({ kind:'text',text }), '<p>&lt;img src=&quot;x&quot;&gt; &amp; &lt;b&gt;</p>');
  assert.equal(rhBlock({ kind:'raw',text }), '');
  assert.match(asPdf(renderPDF(generateECG({ seed:7 }), { theme:{ trace:'#f0a' } })), /1 0 0\.667 RG/);
});

test('custom scenarios scale local fusion components and validate reperfusion patterns', () => {
  const ecg = generateECG({ ...getPreset('fusion-beats').spec, seed: 7, heart: { conditions: { brugada: 1 } } });
  const beat = ecg.beats.find(b => b.kind === 'fusion' && b.t >= 0);
  const local = beat.components.find(c => c.tag === 'brugada');
  assert.equal(local.leads.V1, 0.38 * (1 - beat.fusion));
  assert.equal(local.leads.V2, 0.48 * (1 - beat.fusion));
  const infarct = (stage, pattern) => ({ heart: { infarcts: [{ territory: 'inferior', stage, pattern }] } });
  assert.throws(() => checkSpec(infarct('acute','biphasic')), /only to stage/);
  assert.throws(() => checkSpec(infarct('reperfused','invalid')), /biphasic/);
  assert.equal(checkSpec(infarct('reperfused','BIPHASIC')).heart.infarcts[0].pattern, 'biphasic');
  const a = generateECG({ seed: 7, heart: { st: { vector: [0,0,0] } } });
  const b = generateECG({ seed: 7, heart: { st: { vector: true } } });
  assert.deepEqual(a.leads, b.leads);
});

test('long unbroken teaching text wraps without losing characters in the PDF', () => {
  const word = 'W'.repeat(90) + 'End';
  const pdf = asPdf(renderPDF(generateECG({ seed: 7 }), { description: 'Read ' + word }));
  const pieces = [...pdf.matchAll(/\((W{2,}(?:End)?)\) Tj/g)].map(m => m[1]);
  assert.ok(pieces.length > 1);
  assert.equal(pieces.join(''),word);
});

test('all presets: render every layout, both reports and replay JSON without losing measurements', () => {
  const nulls = { qrs: 0, qt: 0, qtc: 0 };
  for (const p of PRESETS) {
    const { ecg, svg } = createECG({ preset: p.id, seed: 7 });
    assert.ok(!svg.includes('<title>Custom ECG</title>'), p.id);
    for (const lead of ['II','V1','-aVR']) {
      const marks = teachingMarks(ecg, lead);
      assert.ok(marks.every(m => Number.isFinite(m.mv) && m.t >= 0 && m.t < ecg.duration), `${p.id}: ${lead} overlays`);
    }
    for (const key in nulls) {
      const value = ecg.measurements[key];
      if (value === null) nulls[key]++;
      else assert.ok(Number.isFinite(value), `${p.id}: ${key}`);
    }
    for (const layout of ['3x4', '6x2', '12x1', 'strip', 'cabrera']) {
      const paper = renderSVG(ecg, { ...p.display, layout });
      assert.ok(paper.includes('<polyline') && !/NaN|Infinity|undefined/.test(paper), `${p.id}: ${layout}`);
    }
    const opts = { ...p.display, ...caseMetadata(p, ecg.spec) };
    const html = renderReportHTML(ecg, opts);
    const pdf = asPdf(renderPDF(ecg, opts));
    assert.ok(html.includes('<pre>') && html.includes('Reproduce this ECG'), p.id);
    assert.ok(pdf.startsWith('%PDF-') && pdf.endsWith('%%EOF\n') && pageCount(pdf) === 1, p.id);
    const spec = JSON.parse(buildReport(ecg).sections.at(-1).blocks.at(-1).text);
    assert.deepEqual(generateECG(spec).measurements, ecg.measurements, p.id);
  }
  for (const key in nulls) assert.ok(nulls[key] > 0, `${key} nullable cases`);
});

#!/usr/bin/env node
// ECG Generator CLI
//   node cli.mjs --list
//   node cli.mjs --preset stemi-inferior --out inferior.svg
//   node cli.mjs --preset af --layout strip --duration 30 --row 10 --leads II,V1 --out af.svg
//   node cli.mjs --spec my-ecg.json --layout 6x2 --theme green --out custom.svg
//   node cli.mjs --all --outdir gallery        (every preset + an index.html gallery)

import fs from 'node:fs';
import path from 'node:path';
import { renderPDF, renderReportHTML, createECG, PRESETS } from './src/index.js';
import { caseMetadata } from './src/presets.js';

const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (!a.startsWith('--')) continue;
  const k = a.slice(2);
  const v = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
  opt[k] = v;
}

if (opt.help || Object.keys(opt).length === 0) {
  console.log(`ECG Generator — synthetic ECGs in SVG (education only)

  --list                     list presets
  --preset <id>              start from a preset
  --spec <file.json>         JSON spec (merged over the preset)
  --layout <3x4|cabrera|6x2|12x1|strip>
  --duration <s>             seconds of signal (default 10)
  --row <s>                  seconds per row for strips (default 10)
  --leads <II,V1>            strip leads / rhythm leads under the 12-lead
  --speed <12.5|25|50>       mm/s       --gain <5|10|20>  mm/mV
  --theme <red|pink|green|blue|bw|monitor>
  --style <light|grey|night> paper style (default light)
  --seed <n>                 reproducible output
  --noise <none|default>
  --title "<text>"
  --out <file.svg>           (default: stdout)
  --pdf                      write a PDF: ECG with measurements, summary and sources
  --true-scale               PDF at 100% scale on overlapping A4 sheets, then the report
  --html                     write a stand-alone HTML report page (ECG + its data)
                             (also chosen by an --out name ending in .pdf or .html)
  --no-notes                 omit the diagnosis summary / source link block
  --all --outdir <dir>       render every preset + index.html
`);
  process.exit(0);
}

if (opt.list) {
  let cat = '';
  const cats = [...new Set(PRESETS.map((p) => p.category))];
  const ordered = [...PRESETS].sort((a, b) => cats.indexOf(a.category) - cats.indexOf(b.category));
  for (const p of ordered) {
    if (p.category !== cat) { cat = p.category; console.log(`\n${cat}`); }
    console.log(`  ${p.id.padEnd(26)} ${p.name}`);
  }
  process.exit(0);
}

function display() {
  const d = {};
  if (opt.layout) d.layout = opt.layout;
  if (opt.speed) d.speed = Number(opt.speed);
  if (opt.gain) d.gain = Number(opt.gain);
  if (opt.theme) d.theme = opt.theme;
  if (opt.style) d.paperStyle = opt.style;
  if (opt.row) d.rowDuration = Number(opt.row);
  if (opt.leads) {
    const l = String(opt.leads).split(',');
    d.stripLeads = l;
    d.rhythmLeads = l;
  }
  if (opt.title) d.title = opt.title;
  if (opt['no-notes']) d.notes = false;
  return d;
}

function specFromArgs() {
  let spec = {};
  if (opt.spec) spec = JSON.parse(fs.readFileSync(opt.spec, 'utf8'));
  if (opt.noise === 'none') spec.noise = false;
  else if (opt.noise !== undefined && opt.noise !== 'default') throw new Error('Unknown noise setting (valid: none, default)');
  return spec;
}

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');

if (opt.all) {
  const dir = opt.outdir || 'gallery';
  fs.mkdirSync(dir, { recursive: true });
  const items = [];
  for (const p of PRESETS) {
    // the summary and source are in the page caption, so the tracing itself carries no notes block
    const { svg, ecg } = createECG({ preset: p.id, seed: Number(opt.seed ?? 7), ...display(), notes: false });
    const file = `${p.id}.svg`;
    fs.writeFileSync(path.join(dir, file), svg);
    items.push({ p, file, m: ecg.measurements });
    process.stdout.write('.');
  }
  const catId = (c) => 'cat-' + c.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const cats = [...new Set(items.map(({ p }) => p.category))];
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ECG gallery: ${items.length} synthetic ECGs</title>
<style>
  *{box-sizing:border-box} body{margin:0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f3f1ee;color:#1d1d1f}
  header{position:sticky;top:0;z-index:5;background:#1d1d1f;color:#fff;padding:10px 16px}
  header h1{font-size:16px;margin:0 0 6px}
  nav{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding-bottom:2px}
  nav a{flex:none;color:#fff;text-decoration:none;font-size:12.5px;border:1px solid #fff3;border-radius:14px;padding:3px 10px}
  main{max-width:1180px;margin:0 auto;padding:12px 16px 40px}
  h2{margin:26px 0 8px;font-size:18px;scroll-margin-top:90px}
  figure{background:#fff;margin:12px 0;padding:10px;border-radius:6px;box-shadow:0 1px 3px #0002;scroll-margin-top:90px}
  figcaption{font-size:13px;color:#444;margin-bottom:6px}
  figcaption b{color:#1d1d1f;font-size:14px} code{font-size:12px;color:#666}
  .ecg{overflow-x:auto} .ecg img{display:block;width:100%}
  a{color:#1a4fa0} footer{font-size:12px;color:#555;margin-top:24px}
  @media (max-width:640px){ main{padding:10px 10px 30px} figure{padding:8px} .ecg img{min-width:720px} }
</style></head><body>
<header><h1>Synthetic ECG gallery (${items.length} presets)</h1>
<nav>${cats.map((c) => `<a href="#${catId(c)}">${esc(c)}</a>`).join('')}</nav></header>
<main>
${items.map(({ p, file }, i) => `${i === 0 || items[i - 1].p.category !== p.category ? `<h2 id="${catId(p.category)}">${esc(p.category)}</h2>` : ''}<figure id="${p.id}"><figcaption><b>${esc(p.name)}</b> <code>${p.id}</code>${p.summary || p.description ? `<br>${esc(p.summary || p.description)}` : ''}${p.source ? `<br>Further reading: <a href="${p.source.url}" target="_blank" rel="noopener">${esc(p.source.title)}</a>` : ''}</figcaption><div class="ecg"><img loading="lazy" src="${file}" alt="${esc(p.name)}"></div></figure>`).join('\n')}
<footer>All tracings are synthetic, generated for education and illustration; not patient data. Summaries are written for this project. Further-reading links go to the <a href="https://litfl.com/ecg-library/diagnosis/">LITFL ECG Library</a> (an external site under its own licence, CC BY-NC-SA 4.0) for real ECG examples. <a href="https://github.com/DrAliRagab/ECG-Generator">github.com/DrAliRagab/ECG-Generator</a></footer>
</main></body></html>`;
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  console.log(`\nWrote ${items.length} SVGs + index.html to ${dir}/`);
  process.exit(0);
}

const { svg, ecg, spec: fullSpec, preset } = createECG({
  preset: opt.preset,
  spec: specFromArgs(),
  seed: opt.seed !== undefined ? Number(opt.seed) : undefined,
  duration: opt.duration ? Number(opt.duration) : undefined,
  ...display(),
});
const kind = opt.pdf || opt['true-scale'] || /\.pdf$/i.test(opt.out || '') ? 'pdf' : opt.html || /\.html?$/i.test(opt.out || '') ? 'html' : 'svg';
let output = svg;
if (kind !== 'svg') {
  const d = { ...(preset?.display || {}), ...display() };
  const ctx = {
    ...caseMetadata(preset, fullSpec),
    trueScale: !!opt['true-scale'],
    ...d,
    layout: d.layout || '3x4',
    spec: fullSpec,
  };
  output = kind === 'pdf' ? renderPDF(ecg, ctx) : renderReportHTML(ecg, ctx);
}
if (opt.out) {
  fs.writeFileSync(opt.out, output);
  const m = ecg.measurements;
  console.error(`Wrote ${opt.out}  (rate ${m.ventricularRate ?? '—'} bpm, PR ${m.pr ?? '—'}, QRS ${m.qrs}, QT/QTc ${m.qt}/${m.qtc}, axis ${m.qrsAxis}°, seed ${ecg.seed})`);
} else {
  process.stdout.write(output);
}

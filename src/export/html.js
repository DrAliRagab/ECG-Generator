// Stand-alone HTML report page: the ECG plus everything in report.js. The web app opens it in a new tab
// ("Open in new tab"); the CLI writes it with --html. It has no outside dependencies, works offline,
// and prints the ECG on a landscape page and report on portrait pages.

import { renderSVG } from '../render/svg.js';
import { buildReport, reportHeadline } from './report.js';

const rhEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const RH_FLAG_BAD = /high|low|prolong|borderline|short|deviation|extreme|wide|no p/i;

// Internal report fragment renderer. Unknown block types must never emit raw content.
export function rhBlock(b) {
  if (b.kind === 'text') return b.bold ? `<h3>${rhEsc(b.text)}</h3>` : `<p>${rhEsc(b.text)}</p>`;
  if (b.kind === 'link') {
    return `<p class="ln"><a href="${rhEsc(b.url)}" target="_blank" rel="noopener">${rhEsc(b.label)}</a><br><span class="url">${rhEsc(b.url)}</span>${b.note ? ` · <span class="url">${rhEsc(b.note)}</span>` : ''}</p>`;
  }
  if (b.kind === 'list') return `<div class="keyfeat"><h3>${rhEsc(b.title)}</h3><ul>${b.items.map((i) => `<li>${rhEsc(i)}</li>`).join('')}</ul></div>`;
  if (b.kind === 'findings') {
    return `<div class="findings"><h3>${rhEsc(b.title)}</h3>${b.segments.map((sg) => `${sg.label ? `<div class="seglabel">${rhEsc(sg.label)}</div>` : ''}<dl>${sg.groups.map((g) => `<dt>${rhEsc(g.name)}</dt><dd>${g.items.length > 1 ? `<ul>${g.items.map((i) => `<li>${rhEsc(i)}</li>`).join('')}</ul>` : rhEsc(g.items[0])}</dd>`).join('')}</dl>`).join('')}</div>`;
  }
  if (b.kind === 'code') return `<div class="code"><button type="button" class="copy" title="Copy">Copy</button><pre>${rhEsc(b.text)}</pre></div>`;
  if (b.kind === 'table') {
    const flagCol = b.head[b.head.length - 1] === 'Flag' ? b.head.length - 1 : -1;
    const rows = b.rows.map((r) => `<tr>${r.map((c, i) => `<td${i === flagCol && RH_FLAG_BAD.test(c) ? ' class="bad"' : i === flagCol && c ? ' class="ok"' : ''}>${rhEsc(c)}</td>`).join('')}</tr>`).join('');
    return `<table><thead><tr>${b.head.map((h) => `<th>${rhEsc(h)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
  }
  return '';
}

/**
 * opts: renderSVG display options + { notes, category, description, presetId, spec, generatedAt,
 *        pageTheme: 'light'|'dark', pdfBytes?: Uint8Array (adds a "Download PDF" button; the PDF is embedded in the page, so the button keeps working after the app tab reloads or closes), fileBase?: string }
 */
function rhBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'latin1').toString('base64');
}

export function renderReportHTML(ecg, opts = {}) {
  const generatedAt = opts.generatedAt || new Date();
  const title = opts.title || 'Synthetic ECG';
  const report = buildReport(ecg, {
    title, category: opts.category, description: opts.description, notes: opts.notes, presetId: opts.presetId,
    display: opts, spec: opts.spec || ecg.spec, generatedAt, presetVersion:opts.presetVersion,
  });
  // On the page the ECG has no header of its own: the title and measurements are right above it.
  // The downloaded SVG is the complete one, so it still names the diagnosis when saved on its own.
  const svg = renderSVG(ecg, { ...opts, notes: false, header: false });
  const svgFull = renderSVG(ecg, { ...opts, notes: false });
  const m = ecg.measurements || {};
  const chip = (label, v) => `<span class="chip"><b>${rhEsc(v ?? '—')}</b> ${rhEsc(label)}</span>`;
  const fileBase = opts.fileBase || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ecg';
  const toc = report.sections.map((s, i) => `<a href="#s${i}">${rhEsc(s.heading)}</a>`).join('');
  const sections = report.sections.map((s, i) => `<section id="s${i}"><h2>${rhEsc(s.heading)}</h2>${s.blocks.map(rhBlock).join('\n')}</section>`).join('\n');
  const when = generatedAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

  return `<!DOCTYPE html>
<html lang="en" data-theme="${opts.pageTheme === 'dark' ? 'dark' : 'light'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${rhEsc(title)} · Synthetic ECG</title>
<meta name="description" content="${rhEsc(reportHeadline(ecg))}">
<style>
  :root { --bg:#f3f1ee; --card:#fff; --ink:#1d1d1f; --muted:#6b6b70; --line:#e3e0db; --accent:#b3261e; --head:#f6f3f0; --code:#f5f5f3; --bad:#a8291a; --ok:#2f6b34; --link:#1a4fa0; color-scheme:light; }
  html[data-theme=dark] { --bg:#141416; --card:#1c1c1f; --ink:#e8e6e3; --muted:#9a9aa2; --line:#2e2e33; --accent:#e0574d; --head:#24242a; --code:#232327; --bad:#ff8a7a; --ok:#8fd19a; --link:#8fb4ff; color-scheme:dark; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  .bar { position:sticky; top:0; z-index:5; display:flex; flex-wrap:wrap; gap:8px; align-items:center; padding:9px 20px; background:#1d1d1f; color:#fff; }
  .bar .t { font-weight:650; margin-right:auto; }
  .bar button, .bar a.btn { font:inherit; font-size:13px; padding:5px 11px; border-radius:7px; border:1px solid #fff3; background:#fff1; color:#fff; cursor:pointer; text-decoration:none; }
  .bar .primary { background:var(--accent); border-color:var(--accent); font-weight:600; }
  main { max-width:1180px; margin:0 auto; padding:22px 20px 60px; }
  h1 { font-size:26px; margin:0 0 2px; letter-spacing:-.2px; }
  .sub { color:var(--muted); margin:0 0 12px; }
  .chips { display:flex; flex-wrap:wrap; gap:6px; margin:0 0 16px; }
  .chip { background:var(--card); border:1px solid var(--line); border-radius:20px; padding:3px 10px; font-size:13px; color:var(--muted); }
  .chip b { color:var(--ink); }
  .ecg { background:var(--card); border:1px solid var(--line); border-radius:6px; padding:8px; overflow:auto; }
  .ecg svg { display:block; width:100%; height:auto; }
  .ecg.actual svg { width:auto; }
  .ecgnote { color:var(--muted); font-size:12px; margin:6px 2px 0; display:flex; gap:14px; flex-wrap:wrap; align-items:center; }
  .layout { display:grid; grid-template-columns: 210px 1fr; gap:26px; margin-top:24px; }
  nav.toc { position:sticky; top:62px; align-self:start; display:flex; flex-direction:column; gap:2px; font-size:13px; }
  nav.toc b { font-size:11px; text-transform:uppercase; letter-spacing:.6px; color:var(--muted); margin-bottom:4px; }
  nav.toc a { color:var(--ink); text-decoration:none; padding:3px 8px; border-radius:6px; }
  nav.toc a:hover { background:var(--head); }
  section { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:14px 18px 8px; margin-bottom:16px; }
  h2 { font-size:15px; margin:0 0 10px; color:var(--accent); text-transform:uppercase; letter-spacing:.5px; }
  h3 { font-size:14px; margin:12px 0 4px; }
  p { margin:0 0 10px; }
  table { border-collapse:collapse; width:100%; margin:0 0 12px; font-size:13.5px; }
  th, td { text-align:left; padding:6px 9px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { background:var(--head); font-weight:650; }
  td.bad { color:var(--bad); font-weight:650; }
  td.ok { color:var(--ok); }
  a { color:var(--link); }
  .ln { margin-bottom:10px; }
  .url { color:var(--muted); font-size:12px; word-break:break-all; }
  .keyfeat ul { margin:4px 0 12px; padding-left:20px; font-size:14px; }
  .keyfeat li { margin:2px 0; }
  .findings { border-top:1px solid var(--line); margin-top:4px; padding-top:2px; }
  .findings dl { display:grid; grid-template-columns: 170px 1fr; gap:4px 14px; margin:4px 0 12px; font-size:14px; }
  .findings dt { font-weight:650; color:var(--muted); }
  .findings dd { margin:0; }
  .findings ul { margin:0; padding-left:18px; }
  .findings .seglabel { font-weight:650; color:var(--accent); font-size:13px; margin-top:8px; }
  @media (max-width: 620px) { .findings dl { grid-template-columns:1fr; } }
  .code { position:relative; }
  pre { background:var(--code); border:1px solid var(--line); border-radius:6px; padding:10px 12px; overflow:auto; font:12px/1.45 ui-monospace,Consolas,monospace; margin:0 0 12px; max-height:420px; }
  .copy { position:absolute; right:8px; top:6px; font:inherit; font-size:11.5px; padding:2px 8px; border-radius:5px; border:1px solid var(--line); background:var(--card); color:var(--ink); cursor:pointer; }
  .disc { border-left:3px solid var(--accent); background:var(--card); padding:10px 14px; border-radius:0 6px 6px 0; font-size:13px; color:var(--muted); font-style:italic; }
  @media (max-width: 820px) { .layout { grid-template-columns:1fr; } nav.toc { position:static; flex-direction:row; flex-wrap:wrap; } }
  section { scroll-margin-top:60px; }
  /* Phones: compact bar, readable ECG that scrolls sideways, contents as one scrolling row of chips */
  @media (max-width: 640px) {
    body { font-size:14px; }
    .bar { padding:8px 12px; gap:6px; flex-wrap:nowrap; }
    .bar .t { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:13px; }
    .bar button, .bar a.btn { padding:6px 9px; white-space:nowrap; }
    main { padding:14px 12px 40px; }
    h1 { font-size:22px; }
    .ecg { padding:4px; }
    .ecg svg { min-width:720px; }
    .layout { gap:12px; margin-top:16px; }
    nav.toc { flex-wrap:nowrap; overflow-x:auto; gap:6px; padding-bottom:4px; scrollbar-width:none; }
    nav.toc b, .bar .lg { display:none; }
    nav.toc a { flex:none; border:1px solid var(--line); border-radius:16px; padding:4px 10px; background:var(--card); }
    section { padding:12px 12px 6px; }
    th, td { padding:5px 6px; }
    table { font-size:13px; }
  }
  @page { size: A4 portrait; margin: 14mm; }
  @page ecgpage { size: A4 landscape; margin: 6mm; }
  @media print {
    html, html[data-theme=dark] { --bg:#fff; --card:#fff; --ink:#111; --muted:#555; --line:#ddd; --head:#f2f2f2; --code:#f6f6f6; --accent:#b3261e; --link:#1a4fa0; --bad:#a8291a; --ok:#2f6b34; color-scheme:light; }
    .bar, nav.toc, .copy, .noprint { display:none !important; }
    main { padding:0; max-width:none; }
    .ecgblock { page: ecgpage; break-after: page; }
    .ecg { border:0; padding:0; overflow:visible; }
    .ecg svg { width:auto; max-width:100%; }
    .layout { display:block; margin:0; }
    section { break-inside: avoid-page; border:0; padding:0; margin:0 0 14px; }
    pre { max-height:none; white-space:pre-wrap; }
    a { text-decoration:none; }
  }
</style>
</head>
<body>
<div class="bar">
  <span class="t">ECG report · ${rhEsc(title)}</span>
  <button type="button" id="rhPrint" class="${opts.pdfBytes ? '' : 'primary'}" title="Print, or choose Save as PDF">Print</button>
  ${opts.pdfBytes ? '<button type="button" id="rhPdf" class="primary"><span class="lg">Download </span>PDF</button>' : ''}
  <button type="button" id="rhSvg"><span class="lg">Download </span>SVG</button>
  <button type="button" id="rhTheme" title="Light / dark page">${opts.pageTheme === 'dark' ? '☀️' : '🌙'}</button>
</div>
<main>
  <div class="ecgblock">
    <h1>${rhEsc(title)}</h1>
    <p class="sub">${rhEsc([report.category, 'Synthetic ECG for education and illustration'].filter(Boolean).join(' · '))} · generated ${rhEsc(when)} · seed ${rhEsc(ecg.seed)}</p>
    <div class="chips noprint">
      ${chip('bpm', m.ventricularRate)}${chip('ms PR', m.pr)}${chip('ms QRS', m.qrs)}${chip('ms QT', m.qt)}${chip('ms QTc', m.qtc)}${chip('° axis', m.qrsAxis)}
    </div>
    <div class="ecg" id="rhEcg">${svg}</div>
    <template id="rhSvgFull">${svgFull}</template>
    ${opts.pdfBytes ? `<template id="rhPdfData">${rhBase64(opts.pdfBytes)}</template>` : ''}
    <div class="ecgnote noprint"><label><input type="checkbox" id="rhActual"> Actual size (mm)</label><span>Browser printing can shrink the ECG. For measurements, export a true-scale PDF and print at 100%.</span></div>
  </div>
  <div class="layout">
    <nav class="toc"><b>Contents</b>${toc}</nav>
    <div>
      ${sections}
      <p class="disc">${rhEsc(report.disclaimer)}</p>
    </div>
  </div>
</main>
<script>
(() => {
  const $ = (s) => document.querySelector(s);
  $('#rhPrint').onclick = () => window.print();
  $('#rhActual').onchange = (e) => $('#rhEcg').classList.toggle('actual', e.target.checked);
  $('#rhTheme').onclick = (e) => {
    const r = document.documentElement, dark = r.dataset.theme !== 'dark';
    r.dataset.theme = dark ? 'dark' : 'light';
    e.target.textContent = dark ? '☀️' : '🌙';
  };
  const save = (name, blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('#rhSvg').onclick = () => save(${JSON.stringify(fileBase + '.svg')}, new Blob([$('#rhSvgFull').innerHTML], { type: 'image/svg+xml' }));
  if ($('#rhPdf')) $('#rhPdf').onclick = () => {
    const bin = atob($('#rhPdfData').innerHTML.trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    save(${JSON.stringify(fileBase + '.pdf')}, new Blob([bytes], { type: 'application/pdf' }));
  };
  document.querySelectorAll('.copy').forEach((b) => b.onclick = async () => {
    const t = b.nextElementSibling.textContent;
    try { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; }
    catch { const r = document.createRange(); r.selectNodeContents(b.nextElementSibling); const s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = 'Selected'; }
    setTimeout(() => (b.textContent = 'Copy'), 1500);
  });
})();
<\/script>
</body>
</html>`;
}

import { LEADS, PRESETS, getPreset } from '../src/index.js';
import { comparisonCases, comparisonRows, comparisonWindow, teachingPairs } from '../src/education/compare.js';
import { toolPaper, paperPoint, toolText } from './tools.js';

export function compareTool({ root, ecg }) {
  const get = id => root.querySelector('#' + id);
  const picker = `<option value="">Current recording</option>${PRESETS.map(p => `<option value="${p.id}">${toolText(p.name)}</option>`).join('')}`;
  root.innerHTML = `<div class="toolrow">
    <label>Teaching pair <select id="pair"><option value="">Custom</option>${teachingPairs.map((ids,i) =>
      `<option value="${i}">${ids.map(id => toolText(getPreset(id).name)).join(' ↔ ')}</option>`).join('')}</select></label>
    <label><input type="checkbox" checked id="sameSeed"> Lock seed</label>
    <label><input type="checkbox" checked id="samePatient"> Share patient background</label></div>
    <div class="toolrow">${['A','B'].map((letter,i) => `<label>${letter} <select id="case${letter}">${picker}</select></label>
      <label>Seed ${letter} <input type="number" step="any" required id="seed${letter}" value="${ecg.seed + i}"></label>`).join('')}</div>
    <p>Shared background uses the current case’s initial P and QRS axes, QRS amplitude and rotation, noise and sampling rate. Explicit case settings take priority.</p>
    <div class="toolrow"><label>Lead <select id="compareLead">${LEADS.map(l => `<option>${l}</option>`).join('')}</select></label>
      <label>Zoom <select id="compareZoom"><option value="10">1×</option><option value="5" selected>2×</option><option value="2.5">4×</option><option value="1.25">8×</option></select></label>
      <label>Start <input type="range" id="compareStart" value="0" min="0" step=".01"></label>
      <label><input type="checkbox" id="overlay"> Overlay</label><label><input type="checkbox" id="highlight"> Highlight |B − A| ≥ 0.10 mV</label></div>
    <p><b>A · blue</b> &nbsp; <b>B · orange</b> · 25 mm/s, 10 mm/mV. Drag across either strip for linked calipers. Differences include beat timing and noise.</p>
    <output id="compareReading"></output><div id="compareSheets"><div class="sheet" id="stripA"></div><div class="sheet" id="stripB"></div></div>
    <div id="differences"></div>`;
  const start = get('compareStart'), lead = get('compareLead'), overlay = get('overlay');
  lead.value = 'II';
  get('caseB').value = 'avb1';
  let cases, independentSeed = get('seedB').value;
  function paint() {
    if (!cases) return;
    const [a,b] = cases;
    const seconds = +get('compareZoom').value;
    start.max = Math.max(0, Math.min(a.duration,b.duration) - seconds);
    const w = comparisonWindow(a, b, lead.value, +start.value, seconds, 0.1);
    const output = get('compareReading');
    output.textContent = `${w.start.toFixed(2)}–${(w.start + w.duration).toFixed(2)} s · ${w.changed.length} changed regions`;
    const papers = w.traces.map((samples,i) => {
      const paper = toolPaper(get(i ? 'stripB' : 'stripA'), { leads: { [lead.value]: samples }, fs: w.fs, duration: w.duration },
        { layout: 'strip', stripLeads: [lead.value], rowHeight: Math.min(1000, Math.max(42, Math.ceil(w.peak * 25 + 6))),
          theme: { trace: i ? '#bd4600' : '#164baf' }, footer: false, title: i ? 'B' : 'A' });
      const cell = paper.cells[0];
      paper.svg.querySelector('text[text-anchor=end]').textContent = `${w.start.toFixed(2)}–${(w.start + w.duration).toFixed(2)} s`;
      if (get('highlight').checked) {
        paper.layer.innerHTML = w.changed.map(r => `<rect fill="#e6a400" opacity=".23" x="${cell.x + r.start * 25}" y="${cell.top}" width="${(r.end - r.start) * 25}" height="${cell.bottom - cell.top}"/>`).join('');
      }
      return paper;
    });
    get('stripB').hidden = overlay.checked;
    if (overlay.checked) {
      const line = papers[1].svg.querySelectorAll('polyline')[1].cloneNode(true);
      line.setAttribute('opacity','.75');
      papers[0].svg.append(line);
    }
    let anchor;
    for (const { svg, cells: [cell] } of papers) {
      svg.style.touchAction = 'none';
      svg.style.cursor = 'crosshair';
      const position = e => Math.max(0,Math.min(w.duration,(paperPoint(svg,e).x - cell.x) / cell.speed));
      svg.onpointerdown = e => {
        if (e.isTrusted) svg.setPointerCapture(e.pointerId);
        anchor = position(e);
      };
      svg.onpointermove = svg.onpointerup = e => {
        if (anchor == null) return;
        const end = position(e);
        const at = (trace,t) => trace[Math.min(trace.length - 1, Math.round(t * w.fs))];
        const values = w.traces.map((trace,i) => `${i ? 'B' : 'A'} Δ ${(at(trace,end) - at(trace,anchor)).toFixed(2)} mV`);
        output.textContent = `${Math.round(Math.abs(end - anchor) * 1000)} ms · ${values.join(' · ')}`;
        for (const paper of papers) {
          paper.layer.querySelector('path')?.remove();
          const path = document.createElementNS(svg.namespaceURI,'path');
          path.setAttribute('stroke','#511c73');
          path.setAttribute('stroke-width','.4');
          path.setAttribute('d',[anchor,end].map(t => `M${cell.x + t * 25} ${cell.top}V${cell.bottom}`).join(''));
          paper.layer.append(path);
        }
        if (e.type === 'pointerup') anchor = null;
      };
      svg.onpointercancel = () => { anchor = null; };
    }
  }
  function refresh() {
    const lock = get('sameSeed').checked;
    if (!get('seedB').disabled) independentSeed = get('seedB').value;
    get('seedB').value = lock ? get('seedA').value : independentSeed;
    get('seedB').disabled = lock;
    const seeds = [get('seedA'),get('seedB')];
    if (!seeds.every(input => input.reportValidity())) {
      cases = null;
      for (const id of ['stripA','stripB','differences']) get(id).replaceChildren();
      get('compareReading').textContent = 'Enter numeric seeds.';
      return;
    }
    cases = comparisonCases(ecg, [get('caseA').value,get('caseB').value], seeds.map(input => +input.value), lock, get('samePatient').checked);
    const [a,b] = cases.map(e => e.measurements);
    const labels = { ventricularRate:'Ventricular rate (bpm)', atrialRate:'Atrial rate (bpm)', pr:'PR (ms)', qrs:'QRS (ms)',
      qt:'QT (ms)', qtc:`QTc (ms) · ${a.qtcFormula} / ${b.qtcFormula}`, pAxis:'P axis (°)', qrsAxis:'QRS axis (°)', tAxis:'T axis (°)' };
    get('differences').innerHTML = `<table><thead><tr><th>Whole recording</th><th>A · seed ${cases[0].seed}</th><th>B · seed ${cases[1].seed}</th><th>B − A</th></tr></thead><tbody>` +
      comparisonRows(a,b).map(({key,left,right,delta}) => `<tr><td>${labels[key]}</td><td>${left ?? '—'}</td><td>${right ?? '—'}</td><td>${delta ?? '—'}</td></tr>`).join('') + '</tbody></table>';
    paint();
  }
  get('pair').onchange = e => {
    if (e.target.value === '') return;
    [get('caseA').value,get('caseB').value] = teachingPairs[+e.target.value];
    start.value = 0; refresh();
  };
  for (const id of ['caseA','caseB']) get(id).onchange = () => { get('pair').value = ''; refresh(); };
  for (const id of ['sameSeed','samePatient','seedA','seedB']) get(id).onchange = refresh;
  lead.onchange = get('compareZoom').onchange = start.oninput = get('highlight').onchange = overlay.onchange = paint;
  refresh();
}

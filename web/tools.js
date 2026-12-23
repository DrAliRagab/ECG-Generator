import { renderSVG } from '../src/render/svg.js';
import { calipers, marchingTicks, paperCell } from '../src/render/annotations.js';

export function toolPaper(container, ecg, opts) {
  const cells = [];
  container.innerHTML = renderSVG(ecg, { ...opts, header: false, notes: false, onCell: c => cells.push(c) });
  const svg = container.firstElementChild;
  const layer = document.createElementNS(svg.namespaceURI, 'g');
  svg.append(layer);
  return { svg, cells, layer };
}

export function paperPoint(svg, e) {
  return new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
}

export function toolText(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function measureTool({ root, ecg, display, download }) {
  root.innerHTML = `<div class="toolrow">
    <label>Tool <select id="interval"><option>RR</option><option>PR</option><option>QRS</option><option>QT</option><option>Voltage</option><option>Arrow</option></select></label>
    <label><input type="checkbox" id="panPaper"> Pan</label>
    <label><input type="checkbox" id="march"> March</label>
    <label><input type="checkbox" id="model"> Compare with model</label>
    <label>Zoom <input id="zoom" type="range" min="100" max="600" step="25" value="100"></label>
    <button id="clearMarks">Clear</button><button id="saveMarks">Annotated SVG</button></div>
    <div class="toolrow" id="correction" hidden>
    <label>RR (ms) <input type="number" min="250" max="2500" id="rrInput" placeholder="250–2500"></label>
    <select aria-label="QT correction" id="correctionMethod"><option>Bazett</option><option>Fridericia</option><option>Hodges</option><option>Framingham</option></select></div>
    <p>Drag or tap twice within one lead. Measure RR first for QT correction, or enter RR manually. Use Pan when magnified.</p>
    <output id="reading" aria-live="polite"></output>
    <div class="sheet" id="measureSheet"></div><div id="annotations"></div>`;
  const get = id => root.querySelector('#' + id);
  const sheet = get('measureSheet');
  const { cells, svg, layer } = toolPaper(sheet, ecg, display);
  const mode = get('interval'), rr = get('rrInput'), reading = get('reading');
  const arrows = [];
  let a, b, cell, drag, pan, editing;
  const color = display.paperStyle === 'night' || display.theme === 'monitor' ? '#4de0ff' : '#134dba';
  function draw() {
    const lines = [];
    for (const mark of arrows) {
      const { start, end, label } = mark;
      const angle = Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI;
      lines.push(`<path d="M${start.x} ${start.y}L${end.x} ${end.y}"/><path transform="translate(${end.x} ${end.y}) rotate(${angle})" d="M-3 -1.4L0 0L-3 1.4"/>
        <text x="${start.x}" y="${start.y - 1}" text-anchor="${start.x > svg.viewBox.baseVal.width / 2 ? 'end' : 'start'}" font-size="3.5" fill="${color}" stroke="white" stroke-width=".8" paint-order="stroke">${toolText(label)}</text>`);
    }
    reading.textContent = editing ? 'Draw the replacement arrow.' : '';
    if (a) {
      const tick = x => `M${x} ${cell.top}V${cell.bottom}`;
      lines.push(`<path d="${tick(a.x)}"/>`);
      reading.textContent = `${cell.lead} · Select the second point`;
      if (b) {
        const m = calipers(cell, a, b, +rr.value, get('correctionMethod').value.toLowerCase());
        const kind = mode.value;
        if (kind === 'RR' && m.ms) rr.value = Math.round(m.ms);
        let result = `${cell.lead} · ${kind} · ${Math.round(m.ms)} ms (${m.width.toFixed(2)} small squares) · ${m.mv.toFixed(2)} mV (${m.height.toFixed(2)} mm)`;
        if (kind === 'RR' && m.bpm) result += ` · ${Math.round(m.bpm)} bpm`;
        if (kind === 'QT') result += m.qtc == null ? ' · QTc needs a nonzero QT and RR 250–2500 ms' : ` · QTc ${Math.round(m.qtc)} ms`;
        if (get('model').checked) {
          const ref = ecg.measurements, v = kind === 'RR' ? ref.ventricularRate : ref[kind.toLowerCase()];
          result += ` · Model reference: ${v == null ? 'unavailable' : v + (kind === 'RR' ? ' bpm' : ' ms')}`;
        }
        reading.textContent = result;
        lines.push(`<path d="${tick(b.x)}M${a.x} ${a.y}H${b.x}V${b.y}H${a.x}" />`);
        if (get('march').checked) lines.push(`<path stroke-dasharray="1 1" d="${marchingTicks(cell, a.x, b.x).map(tick).join('')}"/>`);
      }
    }
    layer.innerHTML = `<g fill="none" stroke="${color}" stroke-width=".45">${lines.join('')}</g>`;
  }
  function list() {
    get('annotations').replaceChildren();
    for (const mark of arrows) {
      const row = document.createElement('div');
      row.className = 'toolrow';
      row.innerHTML = '<label>Label <input type="text" maxlength="48"></label><button>Redraw</button><button>Remove</button>';
      const input = row.querySelector('input');
      input.value = mark.label;
      input.oninput = () => { mark.label = input.value; draw(); };
      row.querySelector('button').onclick = () => { mode.value = 'Arrow'; mode.onchange(); editing = mark; draw(); };
      row.lastChild.onclick = () => { arrows.splice(arrows.indexOf(mark), 1); editing = null; list(); draw(); };
      get('annotations').append(row);
    }
  }
  function endpoint(e) {
    const p = paperPoint(svg, e);
    if (paperCell(cells, p) !== cell) {
      b = null; draw(); reading.textContent = 'Choose both points in the same lead and row.'; return;
    }
    b = p;
    if (mode.value === 'Arrow' && e.type === 'pointerup') {
      if (editing) Object.assign(editing, { start: a, end: b });
      else arrows.push({ start: a, end: b, label: `Note ${arrows.length + 1}` });
      editing = a = b = null; list();
    }
    draw();
  }
  svg.style.touchAction = 'none';
  svg.onpointerdown = e => {
    if (e.button !== 0) return;
    if (e.isTrusted) svg.setPointerCapture(e.pointerId);
    if (get('panPaper').checked) {
      pan = [e.clientX + sheet.scrollLeft, e.clientY + sheet.scrollTop]; return;
    }
    const p = paperPoint(svg, e);
    const hit = paperCell(cells, p);
    if (!hit) return;
    drag = { x: e.clientX, y: e.clientY, second: a && !b && hit === cell };
    if (!drag.second) { a = p; b = null; cell = hit; draw(); }
  };
  svg.onpointermove = svg.onpointerup = e => {
    if (pan) sheet.scrollTo(pan[0] - e.clientX, pan[1] - e.clientY);
    else if (drag && (drag.second || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 2)) endpoint(e);
    if (e.type === 'pointerup') pan = drag = null;
  };
  svg.onpointercancel = () => { pan = drag = null; };
  get('panPaper').onchange = () => { svg.style.cursor = get('panPaper').checked ? 'grab' : 'crosshair'; };
  mode.onchange = () => {
    a = b = editing = null;
    get('correction').hidden = mode.value !== 'QT';
    get('panPaper').checked = false;
    get('panPaper').onchange();
    draw();
  };
  mode.onchange();
  get('clearMarks').onclick = () => { arrows.length = 0; rr.value = ''; list(); mode.onchange(); };
  get('saveMarks').onclick = () => {
    const copy = svg.cloneNode(true);
    copy.removeAttribute('style');
    download('annotated.svg', new Blob([copy.outerHTML], { type: 'image/svg+xml' }));
  };
  get('zoom').oninput = e => { svg.style.width = `${e.target.value}%`; };
  get('march').onchange = get('model').onchange = rr.oninput = get('correctionMethod').onchange = draw;
}

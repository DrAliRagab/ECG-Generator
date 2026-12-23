import { generateECG } from '../src/engine/generator.js';
import { segmentMeasurements } from '../src/measurements/intervals.js';
import { getPreset } from '../src/presets.js';
import { scenarios, timelineSpec, timelinePresets, editTimeline } from '../src/education/scenarios.js';
import { toolText, toolPaper } from './tools.js';

export function timelineTool({ root, ecg, open, applyScenario, data, timelineDraft, saveDraft }) {
  const get = id => root.querySelector('#' + id);
  const options = timelinePresets.map(p => `<option value="${p.id}">${toolText(p.name)}</option>`).join('');
  let rows = data?.rows ?? timelineDraft, recording;
  root.innerHTML = `<div class="toolrow"><label>Scenario <select id="scenario">${Object.keys(scenarios).map(s => `<option>${s}</option>`).join('')}</select></label>
    <button id="loadScenario">Load example</button><button id="addSegment">Add segment</button>
    <button class="primary" id="previewTimeline">Generate preview</button>
    <button id="playTimeline">Play</button><button id="applyTimeline">Load into generator</button></div>
    <p>Set each length in seconds (120 s total maximum). This draft stays here until you reload the page. Examples compress time for teaching. Segments use each preset’s rhythm and heart, with recording-wide default noise and standard lead placement.</p>
    <output id="totalTime"></output><div id="timeBar"></div><div id="segments"></div>
    <div id="segmentTable"></div><div class="sheet" id="timelinePaper"></div>`;
  function invalidate() {
    saveDraft(rows);
    recording = null;
    get('playTimeline').disabled = get('applyTimeline').disabled = true;
    for (const id of ['timeBar','timelinePaper','segmentTable']) get(id).replaceChildren();
    try {
      const spec = timelineSpec(rows, ecg.seed);
      get('totalTime').textContent = `${spec.duration} s · ${rows.length} segments`;
      get('previewTimeline').disabled = false;
      let t = 0;
      rows.forEach(({ id, duration }, i) => {
        const bar = document.createElement('span');
        bar.style.flex = `${duration} 1 0`;
        bar.textContent = `${i + 1}. ${t}s · ${getPreset(id).name}`;
        bar.title = `${bar.textContent} (${duration} s)`;
        get('timeBar').append(bar);
        t += duration;
      });
    } catch (e) {
      get('totalTime').textContent = e.message;
      get('previewTimeline').disabled = true;
    }
  }
  function edit() {
    get('segments').replaceChildren();
    rows.forEach((item, i) => {
      const row = document.createElement('div');
      row.className = 'toolrow';
      row.innerHTML = `<b>${i + 1}.</b><select aria-label="Segment ${i + 1}">${options}</select>
        <label>Seconds <input type="number" min=".5" max="120" step=".5" value="${item.duration}"></label>`;
      const select = row.querySelector('select');
      select.value = item.id;
      select.onchange = () => { item.id = select.value; invalidate(); };
      row.querySelector('input').oninput = e => { item.duration = +e.target.value; invalidate(); };
      for (const action of ['Earlier','Later','Duplicate','Delete']) {
        const button = document.createElement('button');
        button.textContent = action;
        button.disabled = (i === 0 && action === 'Earlier') || (i === rows.length - 1 && action === 'Later');
        button.onclick = () => { rows = editTimeline(rows, i, action); edit(); };
        row.append(button);
      }
      get('segments').append(row);
    });
    invalidate();
  }
  get('addSegment').onclick = () => { rows.push({ id: 'normal', duration: 10 }); edit(); };
  get('loadScenario').onclick = () => {
    rows = scenarios[get('scenario').value].map(id => ({ id, duration: 10 }));
    edit();
  };
  get('previewTimeline').onclick = () => {
    try {
      recording = generateECG(timelineSpec(rows, ecg.seed));
      const metrics = segmentMeasurements(recording);
      const fields = ['ventricularRate','pr','qrs','qt','qtc'];
      get('segmentTable').innerHTML = `<h3>Model measurements by segment</h3>
        <table><thead><tr><th>Segment</th><th>bpm</th><th>PR (ms)</th><th>QRS (ms)</th><th>QT (ms)</th><th>QTc (ms)</th></tr></thead>
        <tbody>${metrics.map((m,i) => `<tr><td>${i + 1}. ${toolText(getPreset(rows[i].id).name)}</td>${fields.map(f => `<td>${m[f] ?? '—'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      toolPaper(get('timelinePaper'), recording, { layout: 'strip', stripLeads: ['II','V3'] });
      get('playTimeline').disabled = get('applyTimeline').disabled = false;
    } catch (e) { invalidate(); get('totalTime').textContent = e.message; }
  };
  get('playTimeline').onclick = () => open('Monitor', { ecg: recording, name: 'Timeline', rows });
  get('applyTimeline').onclick = () => applyScenario(recording.spec);
  if (rows) edit(); else get('loadScenario').click();
  get('previewTimeline').click();
}

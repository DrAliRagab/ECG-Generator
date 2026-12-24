import { describeTracing, LEADS } from '../src/index.js';
import { teachingMarks, placeMarks } from '../src/education/explanations.js';
import { toolPaper, toolText } from './tools.js';

export function explainTool({ root, ecg, display }) {
  const get = id => root.querySelector('#' + id);
  root.innerHTML = `<div class="toolrow"><label>Lead <select id="explainLead">${[...LEADS,'-aVR'].map(l => `<option>${l}</option>`).join('')}</select></label>
    <label>Zoom <input type="range" min="100" max="400" step="25" value="100" id="explainZoom"></label>
    <div class="toolrow" id="layers"></div></div>
    <div id="mechanism"></div>
    <p>Select a marker or step through the visible events. PR bars are in ms. P× means non-conducted. QRS peaks and ST shifts are estimates from this lead; other marks use model times and may be hidden in the waveform.</p>
    <div class="toolrow"><button id="prevMark">Previous</button><button id="nextMark">Next</button><span id="markText" role="status"></span></div>
    <div class="sheet" id="explainSheet"></div>`;
  const lead = get('explainLead'), sheet = get('explainSheet');
  lead.value = display.layout === 'strip' && LEADS.includes(display.stripLeads[0]) ? display.stripLeads[0] : 'II';
  const descriptions = describeTracing(ecg).map(s => [s.label, ...s.groups.flatMap(g => g.items)].filter(Boolean).join(' · '));
  get('mechanism').innerHTML = descriptions.map(s => `<p>${toolText(s)}</p>`).join('');
  if (ecg.sim.segments.some(s => s.rhythm.av.block === 'wenckebach')) {
    get('mechanism').innerHTML += '<b>Follow the PR bars.</b> A progressively slower AV node delays each conducted beat. A blocked P wave gives it time to recover. Look for a shorter PR after the pause and QRS complexes in groups.';
  }
  const colors = { 'P / PR': '#1745aa', Beats: '#8547ab', Pacing: '#a83800', QRS: '#087160', 'J / ST': '#a01b31', 'T / U / Delta': '#6b4196' };
  function render() {
    const { svg, layer, cells } = toolPaper(sheet, ecg, { layout: 'strip', stripLeads: [lead.value], speed: display.speed,
      gain: display.gain, rowHeight: Math.max(48, display.gain * 4), rowDuration: 150 / display.speed });
    const marks = placeMarks(cells, teachingMarks(ecg, lead.value));
    const groups = Object.keys(colors).filter(g => marks.some(m => m.group === g));
    if (!groups.length) get('layers').textContent = 'No discrete landmarks';
    else get('layers').innerHTML = groups.map(g => `<label><input type="checkbox" value="${g}" ${['P / PR','Beats','Pacing'].includes(g) || groups[0] === g ? 'checked' : ''}>${g}</label>`).join('');
    let visible, active;
    function focus(i, scroll) {
      if (!visible.length) return;
      layer.children[active]?.removeAttribute('class');
      active = (i + visible.length) % visible.length;
      const node = layer.children[active], m = visible[active];
      node.setAttribute('class','selectedMark');
      get('markText').textContent = `${active + 1}/${visible.length} · ${m.t.toFixed(3)} s · ${m.label} — ${m.why}`;
      if (scroll) node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    function draw() {
      const enabled = [...get('layers').querySelectorAll(':checked')].map(el => el.value);
      visible = marks.filter(m => enabled.includes(m.group));
      get('nextMark').disabled = get('prevMark').disabled = !visible.length;
      get('markText').textContent = visible.length ? '' : 'No marks in the selected layers.';
      layer.innerHTML = visible.map(({ x, y, endX, label, group, cell }, i) => {
        const bar = endX > x, color = label === 'P×' ? '#b00020' : colors[group];
        const top = bar ? cell.top + 11 : Math.max(cell.top + 4, y - 4 - (i % 2) * 3);
        const middle = bar ? (x + endX) / 2 : x;
        return `<g data-mark="${i}" fill="${color}" style="cursor:pointer"><title>${label}</title>
          ${bar ? `<path d="M${x} ${top}v2H${endX}v-2" stroke="${color}" fill="none" stroke-width=".5"/>` :
          `<path d="M${x} ${top}V${y}" stroke="${color}" stroke-width=".3"/><circle cx="${x}" cy="${y}" r="1"/>`}
          <text x="${middle}" y="${top}" font-size="2.8" font-weight="bold" text-anchor="middle" stroke="white" stroke-width=".8" paint-order="stroke">${label}</text></g>`;
      }).join('');
      focus(0,false);
    }
    get('explainZoom').oninput = () => { svg.style.width = `${get('explainZoom').value}%`; };
    get('explainZoom').oninput();
    get('prevMark').onclick = () => focus(active - 1,true);
    get('nextMark').onclick = () => focus(active + 1,true);
    get('layers').onchange = draw;
    layer.onclick = e => {
      const node = e.target.closest('[data-mark]');
      if (node) focus(+node.dataset.mark,false);
    };
    draw();
  }
  lead.onchange = render;
  render();
}

import { generateECG, LEADS } from '../src/index.js';
import { hexAxes, vectorView, vectorWindows, vectorSample } from '../src/measurements/phys-vector.js';

export function vectorTool({ root, ecg: original }) {
  const ecg = generateECG({ ...original.spec, seed: original.seed }, { includeVector: true });
  const codes = vectorWindows(ecg);
  const get = id => root.querySelector('#' + id);
  const colors = ['#8996ac','#57d5ef','#ffb256','#86e0a6'];
  root.innerHTML = `<div class="toolrow">
    <button id="vectorPlay" class="primary">Play</button>
    <label>Speed <select id="vectorSpeed"><option>0.1</option><option selected>0.25</option><option>0.5</option><option>1</option></select>×</label>
    <label>Lead <select id="vectorLead">${LEADS.map(l => `<option>${l}</option>`).join('')}</select></label>
    <label>Time <input type="range" id="vectorTime" min="0" max="${codes.length - 1}" value="0"></label>
    <label>Rotate <input id="yaw" type="range" min="-180" max="180" value="30"></label>
    <label>Tilt <input id="tilt" type="range" min="-90" max="90" value="20"></label></div>
    <div class="vectorBoard">
      <div class="toolrow">${['Other','P','QRS','T'].map((s,i) => `<label style="color:${colors[i]}"><input type="checkbox" checked value="${i}">${s}</label>`).join('')}
      <span id="vectorReadout"></span></div>
      <div class="vectorPlots">${['Spatial · drag to rotate','Frontal · X / Y','Horizontal · X / Z','Sagittal · Z / Y','Hexaxial · limb leads'].map((s,i) =>
        `<div>${s}<canvas width="380" height="380" id="loop${i}" aria-label="${s}"></canvas></div>`).join('')}</div>
      <canvas width="1400" height="200" id="vectorTrace" aria-label="Projection and recorded ECG"></canvas>
      <span style="color:#57d5ef">Dipole projection</span> · <span style="color:#ffb256">Recorded ECG</span>
    </div>
    <p>Drag the spatial view or use the sliders. Hide QRS to enlarge smaller loops. All four views scale together over a two-second window. X points left, Y inferiorly and Z posteriorly. Colours show approximate model timing, including overlapping activity. The hexaxial arrow follows the instantaneous I/aVF direction.</p>
    <p>The projection is the dot product of the simulated dipole and selected lead vector. Local waves, pacer spikes, noise and recording effects can make the measured voltage differ.</p>`;
  const lead = get('vectorLead'), time = get('vectorTime'), yaw = get('yaw'), tilt = get('tilt');
  lead.value = 'II';
  const layers = [...root.querySelectorAll('.vectorBoard input')];
  const plots = [...root.querySelectorAll('canvas')].map(c => c.getContext('2d'));
  let position = 0, last, frame;
  const first = ecg.beats.find(b => b.t >= 0 && b.t < ecg.duration);
  if (first) position = (first.t + first.qrsDuration / 2000) * ecg.fs;
  const views = [v => vectorView(v,+yaw.value,+tilt.value), v => v, ([x,y,z]) => [x,z], ([x,y,z]) => [z,y]];
  function line(ctx,x,y,u,v,color,width = 1) {
    ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(u,v);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  }
  function draw() {
    const sample = i => vectorSample(ecg,i,lead.value);
    const now = sample(position);
    time.value = now.i;
    const count = Math.min(codes.length, Math.round(2 * ecg.fs));
    const start = Math.max(0, Math.min(codes.length - count, now.i - Math.floor(count / 2)));
    const data = [];
    const enabled = layers.map(el => el.checked);
    let magnitude = 0.01, voltage = 0.4;
    for (let k = start; k < start + count; k++) {
      const s = sample(k);
      data.push(s);
      if (enabled[codes[k]]) magnitude = Math.max(magnitude, Math.hypot(...s.v));
      voltage = Math.max(voltage, Math.abs(s.projected), Math.abs(s.recorded));
    }
    const scale = 155 / magnitude;
    get('vectorReadout').textContent = `${(now.i / ecg.fs).toFixed(3)} s · ${lead.value} · projected ${now.projected.toFixed(3)} mV · recorded ${now.recorded.toFixed(3)} mV · axis ${now.angle == null ? '—' : Math.round(now.angle) + '°'} · loop radius ${magnitude.toFixed(2)} mV`;
    plots.forEach(ctx => {
      ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
      ctx.font = '20px system-ui'; ctx.fillStyle = '#dbe4ef'; ctx.textAlign = 'center';
    });
    views.forEach((view,n) => {
      const ctx = plots[n];
      for (const [k,label] of ['X','Y','Z'].entries()) {
        const [x,y] = view([+(k===0),+(k===1),+(k===2)]);
        if (Math.hypot(x,y) < .1) continue;
        line(ctx,190-155*x,190-155*y,190+155*x,190+155*y,'#51617b',2);
        ctx.fillText(label,190+171*x,197+171*y);
      }
      // Stroke contiguous portions together and never bridge hidden windows.
      let previous;
      for (const s of data) {
        const code = codes[s.i];
        if (previous !== code && previous != null) ctx.stroke();
        if (!enabled[code]) { previous = null; continue; }
        const [x,y] = view(s.v);
        if (previous !== code) {
          ctx.beginPath(); ctx.strokeStyle = colors[code]; ctx.lineWidth = 3;
        }
        ctx.lineTo(190+x*scale,190+y*scale);
        previous = code;
      }
      if (previous != null) ctx.stroke();
      if (!enabled[codes[now.i]]) return;
      const [x,y] = view(now.v);
      line(ctx,190,190,190+x*scale,190+y*scale,'white',4);
      ctx.beginPath(); ctx.arc(190+x*scale,190+y*scale,6,0,Math.PI*2); ctx.fill();
    });
    const hex = plots[4];
    for (const [label, angle] of Object.entries(hexAxes)) {
      const x = Math.cos(angle*Math.PI/180), y = Math.sin(angle*Math.PI/180);
      line(hex,190-144*x,190-144*y,190+144*x,190+144*y,label === lead.value ? '#57d5ef' : '#687a90',3);
      hex.fillText(label,190+166*x,197+166*y);
    }
    if (now.angle != null) {
      const a = now.angle * Math.PI / 180;
      const x = 190+136*Math.cos(a), y = 190+136*Math.sin(a);
      line(hex,190,190,x,y,'#ffb256',5);
      for (const d of [-.5,.5]) line(hex,x,y,x-19*Math.cos(a+d),y-19*Math.sin(a+d),'#ffb256',5);
    }
    const trace = plots[5], X = i => (i-start)*1399/(count-1);
    line(trace,0,100,1400,100,'#51617b');
    for (const key of ['recorded','projected']) {
      trace.beginPath();
      data.forEach(s => trace.lineTo(X(s.i),100-88*s[key]/voltage));
      trace.strokeStyle = key === 'recorded' ? colors[2] : colors[1];
      trace.lineWidth = key === 'recorded' ? 6 : 2; trace.stroke();
    }
    line(trace,X(now.i),0,X(now.i),200,'white',2);
  }
  function tick(t) {
    position = (position + Math.max(0,t-last) * ecg.fs * +get('vectorSpeed').value / 1000) % codes.length;
    last = t; draw(); frame = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(frame); frame = null;
    get('vectorPlay').textContent = 'Play';
  }
  get('vectorPlay').onclick = e => {
    if (frame != null) return stop();
    last = performance.now(); frame = requestAnimationFrame(tick); e.target.textContent = 'Pause';
  };
  time.oninput = () => { position = +time.value; draw(); };
  for (const el of [yaw,tilt,lead,...layers]) el.onchange = el.oninput = draw;
  const spatial = get('loop0');
  spatial.onpointerdown = e => spatial.setPointerCapture(e.pointerId);
  spatial.onpointermove = e => {
    if (!spatial.hasPointerCapture(e.pointerId)) return;
    yaw.value = +yaw.value + e.movementX; tilt.value = +tilt.value - e.movementY; draw();
  };
  draw();
  return stop;
}

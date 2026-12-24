import { monitorEvents, monitorStatus } from '../src/render/monitor.js';
import { monitorCSV } from '../src/export/csv.js';
import { generateECG, PRESETS, getPreset, LEADS } from '../src/index.js';
import { toolText } from './tools.js';

export function monitorTool({ root, ecg, display, data, download, open }) {
  const get = id => root.querySelector('#' + id);
  const original = data?.ecg || ecg;
  let current = original, name = data?.name || display.title;
  let elapsed = 0, last = performance.now(), speed = 1, frame, audio, frozen = null, paused = false, recording;
  root.innerHTML = `<div class="toolrow">
    <button id="pauseMonitor">Pause</button><button id="freezeMonitor">Freeze</button>
    <label id="reviewBar" hidden>Review (s) <input type="range" id="reviewTime" min="0" step=".01"></label>
    <button id="recordMonitor">Record CSV</button>
    <label>Sweep <select id="sweep"><option>12.5</option><option selected>25</option><option>50</option></select> mm/s</label>
    <label>Playback <select id="playSpeed"><option>0.5</option><option selected>1</option><option>2</option><option>4</option></select>×</label>
    <label><input type="checkbox" id="qrsSound"> QRS sound</label>
    <label><input type="checkbox" id="alarms" checked> Alarms</label></div>
    <div class="toolrow" id="leadControls">Leads ${LEADS.map(l => `<label><input type="checkbox" value="${l}" ${['II','V1'].includes(l) ? 'checked' : ''}>${l}</label>`).join('')}</div>
    <div class="telemetry"><div class="toolrow"><strong id="monitorRate"></strong><span id="monitorName"></span>
      <b id="monitorAlarm" role="status"></b><span id="monitorTime"></span></div>
      <canvas id="traces" aria-label="Scrolling ECG traces"></canvas></div>
    <div class="toolrow"><label>Instructor <select id="rhythmChoice"><option value="">Original case</option>${PRESETS.map(p => `<option value="${p.id}">${toolText(p.name)}</option>`).join('')}</select></label>
      <button id="switchRhythm">Change rhythm</button>
      <button id="defib">Defibrillation example</button><button id="cardiovert">Cardioversion example</button></div>
    <p>Examples play a scripted conversion to sinus rhythm at 6 s. No shock physics or treatment guidance. The recording loops; the trace breaks at each restart. Rate uses recent QRS events. Simulated alarms use the age profile range (otherwise 50–120 bpm), no QRS for 3 s, or VF/flutter.</p>
    <p>Freeze holds the display while playback continues. Record saves up to 60 simulated seconds of the selected leads in mV. Stop and save before leaving the monitor or changing cases.</p>`;
  const canvas = get('traces'), ctx = canvas.getContext('2d'), slider = get('reviewTime');
  if (data?.rows) {
    const back = document.createElement('button');
    back.id = 'backTimeline';
    back.textContent = 'Back to timeline';
    back.onclick = () => open('Timeline', { rows: data.rows });
    root.firstElementChild.prepend(back);
  }
  const controls = [...root.querySelectorAll('#leadControls input')];
  const leads = () => controls.filter(c => c.checked).map(c => c.value);
  for (const c of controls) c.onchange = () => { if (!leads().length) c.checked = true; draw(); };
  function draw() {
    const t = frozen ?? elapsed;
    const status = monitorStatus(current, t);
    const selected = leads(), row = 136;
    const width = Math.max(1, canvas.clientWidth), height = row * selected.length;
    const scale = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
      canvas.style.height = height + 'px';
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    }
    ctx.clearRect(0, 0, width, height);
    const px = +get('sweep').value * 4;
    const start = Math.max(0, t - width / px);
    ctx.strokeStyle = '#15342e'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = width - (t * px % 20); x >= 0; x -= 20) { ctx.moveTo(x,0); ctx.lineTo(x,height); }
    for (let y = 0; y < height; y += 20) { ctx.moveTo(0,y); ctx.lineTo(width,y); }
    ctx.stroke();
    selected.forEach((lead, r) => {
      const samples = current.leads[lead];
      ctx.strokeStyle = '#63f6a7'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = Math.floor(start * current.fs); i <= Math.floor(t * current.fs); i++) {
        const seconds = i / current.fs;
        const j = Math.min(samples.length - 1, Math.round(seconds % current.duration * current.fs));
        const x = width - (t - seconds) * px, y = (r + 0.5) * row - samples[j] * 40;
        if (!j) ctx.moveTo(x,y); else ctx.lineTo(x,y);
      }
      ctx.stroke();
      ctx.font = 'bold 16px monospace'; ctx.fillStyle = '#b5ffd9';
      ctx.fillText(lead, 10, r * row + 22);
    });
    get('monitorRate').textContent = `${status.rate ?? '—'} bpm`;
    const segmentName = current === original && data?.rows ? getPreset(data.rows[status.segment].id).name : name;
    get('monitorName').textContent = `${segmentName} · Segment ${status.segment + 1}`;
    get('monitorAlarm').textContent = get('alarms').checked ? status.alarm : 'Alarms off';
    get('monitorTime').textContent = `${status.time.toFixed(1)} / ${current.duration} s${paused ? ' · Paused' : ''}${frozen != null ? ' · Frozen' : ''}${recording ? ' · Recording' : ''}`;
  }
  function beep() {
    const tone = audio.createOscillator(), gain = audio.createGain();
    tone.frequency.value = 850;
    gain.gain.setValueAtTime(0.08, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.07);
    tone.connect(gain).connect(audio.destination);
    tone.start(); tone.stop(audio.currentTime + 0.08);
  }
  function advance() {
    const now = performance.now(), previous = elapsed;
    if (!paused) elapsed += (now - last) * speed / 1000;
    last = now;
    if (audio && get('qrsSound').checked && frozen == null && monitorEvents(current, Math.max(previous, elapsed - 0.2), elapsed).length) beep();
    if (recording && elapsed - recording.start >= 60) stopRecording();
    draw();
  }
  function loop() { if (!paused) advance(); frame = requestAnimationFrame(loop); }
  get('qrsSound').onchange = e => {
    if (!e.target.checked) return;
    try { audio ??= new AudioContext(); audio.resume(); }
    catch { e.target.checked = false; e.target.disabled = true; }
  };
  get('pauseMonitor').onclick = e => {
    advance(); paused = !paused; e.target.textContent = paused ? 'Resume' : 'Pause'; draw();
  };
  get('playSpeed').onchange = e => { advance(); speed = +e.target.value; };
  get('alarms').onchange = get('sweep').onchange = draw;
  function freeze(value) {
    frozen = value;
    get('freezeMonitor').textContent = value == null ? 'Freeze' : 'Return live';
    get('reviewBar').hidden = value == null;
    if (value != null) {
      slider.min = Math.max(0, value - current.duration);
      slider.max = value; slider.value = value;
    }
    draw();
  }
  get('freezeMonitor').onclick = () => freeze(frozen == null ? elapsed : null);
  slider.oninput = () => { frozen = +slider.value; draw(); };
  function stopRecording() {
    const { selected, start } = recording;
    download('monitor.csv', new Blob([monitorCSV(current, selected, start, Math.min(elapsed, start + 60))], { type: 'text/csv' }));
    recording = null;
    get('recordMonitor').textContent = 'Record CSV';
    lock(false);
  }
  function lock(value) {
    for (const el of [...controls, get('switchRhythm'), get('defib'), get('cardiovert')]) el.disabled = value;
  }
  get('recordMonitor').onclick = () => {
    if (recording) return stopRecording();
    recording = { selected: leads(), start: elapsed };
    get('recordMonitor').textContent = 'Stop & save'; lock(true);
  };
  function switchTo(next, title) {
    current = next; name = title; elapsed = 0; last = performance.now(); paused = false;
    get('pauseMonitor').textContent = 'Pause'; freeze(null);
  }
  get('switchRhythm').onclick = () => {
    const p = getPreset(get('rhythmChoice').value);
    if (p) switchTo(generateECG({ ...p.spec, seed: original.seed }), p.name);
    else switchTo(original, data?.name || display.title);
  };
  function intervention(id, title) {
    const segments = [id, 'normal'].map(k => ({ duration: 6, rhythm: getPreset(k).spec.rhythm }));
    switchTo(generateECG({ segments, seed: original.seed, duration: 12 }), title);
  }
  get('defib').onclick = () => intervention('vf-coarse', 'Scripted VF → sinus');
  get('cardiovert').onclick = () => intervention('af-rvr', 'Scripted AF → sinus');
  loop();
  return () => { cancelAnimationFrame(frame); audio?.close(); };
}

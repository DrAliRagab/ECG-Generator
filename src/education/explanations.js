// Preserve the distinction between model times and observations in a particular lead.
export function teachingMarks(ecg, lead) {
  const sign = lead.startsWith('-') ? -1 : 1;
  const samples = ecg.leads[lead.replace(/^-/, '')];
  const index = t => Math.round(t * ecg.fs);
  const voltage = t => sign * samples[Math.min(samples.length - 1, index(t))];
  const marks = [];
  function add(group, label, t, why, end = t) {
    if (t >= 0 && t < ecg.duration) marks.push({ group, label, t, end, why, mv: voltage(t) });
  }
  for (const a of ecg.sim.atrial) {
    const { rhythm, heart } = ecg.sim.segments[a.seg];
    const vm = rhythm.ventricular.mechanism;
    if (['fib','flutter'].includes(a.kind) || ['vf','ventricular-flutter'].includes(vm) ||
        heart.conditions.hyperkalemia >= 3 || heart.p.amplitude === 0) continue;
    const independent = rhythm.av.block === 'complete' || ['vt','aivr','polymorphic-vt','torsades','bidirectional'].includes(vm);
    const blocked = !a.conducted && !independent && !['paced','retrograde'].includes(a.kind) && rhythm.pacing.mode === 'none';
    const why = blocked ? 'Non-conducted P: the model produced no ventricular activation from this impulse.'
      : independent && !a.conducted ? 'AV dissociation: look for P waves marching independently through the QRS complexes.'
      : `Model onset of ${a.kind} atrial activation. The P wave may overlap another wave.`;
    add('P / PR', blocked ? 'P×' : 'P', a.t, why);
    if (a.conducted && a.pr) {
      const end = a.t + a.pr / 1000;
      if (ecg.beats.some(b => b.kind === 'conducted' && Math.abs(b.t - end) < 0.002)) {
        add('P / PR', `${Math.round(a.pr)} ms`, a.t, 'PR: atrial onset to conducted QRS onset.', end);
      }
    }
  }
  for (const s of ecg.sim.spikes) {
    const activations = s.chamber === 'A' ? ecg.sim.atrial : ecg.sim.ventricular;
    const capture = activations.some(v => v.kind === 'paced' && Math.abs(v.t - s.t - 0.002) < 0.001);
    add('Pacing', `${s.chamber} spike`, s.t, capture ? 'Spike followed by paced activation (capture).' : 'No paced activation followed this spike.');
  }
  ecg.beats.forEach((b, i) => {
    const t = b.t, next = ecg.beats[i + 1], prev = ecg.beats[i - 1];
    if (t < 0 || t >= ecg.duration) return;
    const rhythm = ecg.sim.segments[b.seg].rhythm;
    if (b.kind === 'fusion') add('Beats', 'Fusion', t, 'Conducted and ventricular impulses contribute to one hybrid complex.');
    if (b.kind === 'conducted' && ['vt','aivr'].includes(rhythm.ventricular.mechanism)) {
      add('Beats', 'Capture', t, 'A conducted beat interrupts the ventricular rhythm.');
    }
    if (b.ectopic && b.kind === 'ventricular') {
      add('Beats', 'PVC', t, 'A premature activation starts in the ventricles.');
      const cycle = 60 / rhythm.atrial.rate;
      if (prev && next && prev.seg === b.seg && next.seg === b.seg && prev.kind === 'conducted' && next.kind === 'conducted' &&
          next.t - t > cycle && Math.abs(next.t - prev.t - 2 * cycle) < 0.15 * cycle) {
        add('Beats', 'Pause', t, 'Possible compensatory pause: the two surrounding RR intervals total about two sinus cycles.', next.t);
      }
    }
    const j = t + b.qrsDuration / 1000;
    const stop = Math.min(ecg.duration, next?.t ?? ecg.duration);
    if (j >= stop) return;
    const baseline = voltage(Math.max(0, t - 0.02));
    const component = tag => b.components.find(c => c.tag === tag);
    // Largest deflections in the model QRS window. QS complexes have no positive R.
    const peak = (from, to, polarity) => {
      let best = -1, size = 0.04;
      for (let k = from; k < to; k++) {
        const value = polarity * (sign * samples[k] - baseline);
        if (value > size) { best = k; size = value; }
      }
      return best;
    };
    const r = peak(index(t), index(j), 1);
    const q = peak(index(t), r < 0 ? index(j) : r, -1);
    const s = peak(r + 1, r < 0 ? 0 : index(j), -1);
    if (q >= 0) {
      const pathologic = component('q') && baseline - voltage(q / ecg.fs) >= 0.1;
      add('QRS', r < 0 ? 'QS' : 'Q', q / ecg.fs, pathologic ?
        'Negative deflection with a model infarct component (possible pathological Q wave).' : 'Initial negative deflection in the QRS window.');
    }
    if (r >= 0) add('QRS', 'R', r / ecg.fs, 'Largest positive deflection in the model QRS window.');
    if (s >= 0) add('QRS', 'S', s / ecg.fs, 'Negative deflection after the dominant R.');
    for (const [tag, label, reason] of [['t','T','Ventricular repolarisation'],['u','U','Late U-wave component'],['delta','Delta','Early pre-excitation via an accessory pathway']]) {
      const c = component(tag);
      if (c && t + c.t / 1000 < stop) add('T / U / Delta', label, t + c.t / 1000, `${reason}: model component centre; visibility depends on lead and overlap.`);
    }
    add('J / ST', 'J', j, 'Model QRS end and start of the ST segment.');
    if (j + 0.06 < stop && t >= 0.02) {
      const delta = voltage(j + 0.06) - baseline;
      // A rising T wave alone can move the sample away from baseline. Reserve
      // directional labels for beats with a modelled ST displacement.
      let label = 'ST';
      if (component('st')) label = delta > 0.05 ? 'ST ↑' : delta < -0.05 ? 'ST ↓' : 'ST';
      add('J / ST', label, j + 0.06, `Estimated ST displacement ${delta.toFixed(2)} mV at J + 60 ms versus 20 ms before QRS. Noise and overlapping waves affect this estimate.`);
    }
  });
  return marks.sort((a,b) => a.t - b.t);
}

export function placeMarks(cells, marks) {
  const placed = [];
  for (const cell of cells) for (const mark of marks) {
    if (mark.t < cell.t0 || mark.t >= cell.t1) continue;
    const x = cell.x + (mark.t - cell.t0) * cell.speed;
    const end = Math.min(cell.right, x + (mark.end - mark.t) * cell.speed);
    placed.push({ ...mark, x, endX: end, y: cell.base - mark.mv * cell.gain, cell });
  }
  return placed;
}

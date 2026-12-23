import { generateECG } from '../engine/generator.js';
import { getPreset } from '../presets.js';
import { deepMerge } from '../engine/math.js';

export const teachingPairs = [
  ['normal','avb1'], ['rbbb','lbbb'], ['vt','svt-aberrancy'], ['pericarditis','stemi-inferior'],
  ['early-repol','stemi-anterior'], ['wenckebach','mobitz2'], ['brugada1','brugada2'],
  ['hyperk-mild','hyperk-severe'], ['normal','la-ra-reversal'],
];

export function comparisonCases(original, ids, seeds, lockSeed, lockPatient) {
  const background = original.sim.segments[0].heart;
  const { amplitude, rotation, axis } = background.qrs;
  const shared = { heart: { qrs: { amplitude, rotation, axis }, p: { axis: background.p.axis } },
    noise: original.spec.noise, fs: original.fs };
  return ids.map((id, i) => {
    const spec = id ? getPreset(id).spec : original.spec;
    // Preserve explicit pathology overrides (e.g. left axis in LBBB).
    const input = lockPatient && id ? deepMerge(shared, spec) : spec;
    return generateECG({ ...input, seed: seeds[lockSeed ? 0 : i] });
  });
}

export function comparisonRows(a, b) {
  return ['ventricularRate','atrialRate','pr','qrs','qt','qtc','pAxis','qrsAxis','tAxis'].map(key => {
    const left = a[key], right = b[key];
    let delta = null;
    if (left != null && right != null && (key !== 'qtc' || a.qtcFormula === b.qtcFormula)) {
      delta = right - left;
      if (key.endsWith('Axis')) delta = (delta + 540) % 360 - 180;
    }
    return { key, left, right, delta };
  });
}

// Interpolate onto a common time base before computing voltage differences.
// Keep the last sample up to the edge of the recording.
export function comparisonWindow(a, b, lead, offset, seconds, threshold) {
  const fs = Math.max(a.fs, b.fs);
  const duration = Math.min(seconds, a.duration, b.duration);
  const start = Math.max(0, Math.min(offset, Math.min(a.duration,b.duration) - duration));
  const count = Math.round(duration * fs);
  const traces = [a,b].map(ecg => {
    const data = ecg.leads[lead];
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const pos = Math.min(data.length - 1, (start + i / fs) * ecg.fs);
      const k = Math.floor(pos);
      out[i] = data[k] + (pos - k) * (data[Math.min(k + 1, data.length - 1)] - data[k]);
    }
    return out;
  });
  const changed = [];
  let peak = 0;
  for (let i = 0; i < count; i++) {
    peak = Math.max(peak, Math.abs(traces[0][i]), Math.abs(traces[1][i]));
    if (Math.abs(traces[0][i] - traces[1][i]) < threshold) continue;
    const previous = changed.at(-1);
    if (previous && previous.end === i / fs) previous.end = (i + 1) / fs;
    else changed.push({ start: i / fs, end: (i + 1) / fs });
  }
  return { fs, start, duration, traces, changed, peak };
}

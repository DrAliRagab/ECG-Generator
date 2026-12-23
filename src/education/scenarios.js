import { PRESETS, getPreset } from '../presets.js';

export const scenarios = {
  'Sinus → PVCs → VT → VF': ['normal','pvc-bigeminy','vt','vf-coarse'],
  'Progressive AV block': ['normal','avb1','wenckebach','chb-narrow'],
  'AF → sinus': ['af','normal'],
  'Progressive hyperkalaemia': ['hyperk-mild','hyperk-moderate','hyperk-severe','hyperk-sine'],
  'Anterior infarction evolution': ['hyperacute-t','stemi-anterior','evolving-anterior','old-anterior'],
  'Pacemaker failure': ['paced-vvi','pacing-fail-capture','pacing-fail-sense'],
  'Tachycardia–bradycardia': ['sinus-brady','af-rvr','sinus-brady'],
};

// Noise and projection are recording-wide. Exclude presets that would lose
// their defining feature in a segment or require nested timelines.
export const timelinePresets = PRESETS.filter(({ spec }) => !spec.segments && !spec.leadReversal &&
  !spec.heart?.conditions?.dextrocardia && (spec.heart || spec.rhythm) && !spec.noise?.tremor);

export function timelineSpec(rows, seed) {
  if (!rows.length) throw new Error('Add a segment.');
  const segments = rows.map(({ id, duration }, i) => {
    const preset = getPreset(id);
    if (!timelinePresets.includes(preset)) throw new Error(`Unsupported segment ${i + 1}`);
    if (!Number.isFinite(duration) || duration < 0.5 || !Number.isInteger(duration * 2)) {
      throw new Error(`Segment ${i + 1}: enter at least 0.5 s in half-second steps.`);
    }
    const { heart, rhythm } = preset.spec;
    return { duration, heart, rhythm };
  });
  const duration = segments.reduce((sum, s) => sum + s.duration, 0);
  if (duration > 120) throw new Error('The timeline can contain up to 120 seconds.');
  return { duration, segments, seed };
}

export function editTimeline(rows, index, action) {
  const next = rows.slice();
  if (action === 'Duplicate') next.splice(index, 0, { ...rows[index] });
  else if (action === 'Delete') next.splice(index, 1);
  else {
    const to = index + (action === 'Earlier' ? -1 : 1);
    if (to >= 0 && to < rows.length) [next[index], next[to]] = [next[to], next[index]];
  }
  return next;
}

import { ageProfiles } from './phys-profile.js';

// Elapsed simulation seconds are monotonic, including across repeated recordings.
export function monitorEvents(ecg, from, to) {
  const beats = [];
  for (let loop = Math.floor(from / ecg.duration); loop <= Math.floor(to / ecg.duration); loop++) {
    const offset = loop * ecg.duration;
    for (const v of ecg.sim.ventricular) {
      if (v.t >= 0 && v.t < ecg.duration && offset + v.t > from && offset + v.t <= to) beats.push(offset + v.t);
    }
  }
  return beats;
}

export function monitorStatus(ecg, elapsed) {
  const time = elapsed % ecg.duration;
  const segment = ecg.sim.segments.find(s => time >= s.start && time < s.end);
  const mechanism = segment.rhythm.ventricular.mechanism;
  const events = ecg.sim.ventricular.filter(v => v.t >= Math.max(0, segment.start, time - 5) && v.t <= time);
  const last = events.at(-1)?.t ?? Math.max(0, segment.start);
  let rate = events.length >= 2 ? Math.round(60000 / ((last - events[0].t) * 1000 / (events.length - 1))) : null;
  const [low,high] = ageProfiles[ecg.spec.physiology?.age]?.hr ?? [50,120];
  let alarm = '';
  if (mechanism === 'vf' || mechanism === 'ventricular-flutter') alarm = 'Disorganised ventricular activity';
  else if (time - last >= 3) { alarm = 'No QRS for 3 s'; rate = null; }
  else if (rate !== null && rate < low) alarm = 'Low rate';
  else if (rate > high) alarm = 'High rate';
  return { alarm, rate, segment: segment.index, time };
}

export function monitorCSV(ecg, leads, start, end) {
  const rows = [['elapsed_s', ...leads].join(',')];
  const n = ecg.leads.I.length;
  for (let i = Math.ceil(start * ecg.fs); i < Math.ceil(end * ecg.fs); i++) {
    rows.push([(i / ecg.fs - start).toFixed(6), ...leads.map(l => ecg.leads[l][i % n])].join(','));
  }
  return rows.join('\n');
}

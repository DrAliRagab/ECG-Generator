export function monitorCSV(ecg, leads, start, end) {
  const rows = [['elapsed_s', ...leads].join(',')];
  const n = ecg.leads.I.length;
  for (let i = Math.ceil(start * ecg.fs); i < Math.ceil(end * ecg.fs); i++) {
    rows.push([(i / ecg.fs - start).toFixed(6), ...leads.map(l => ecg.leads[l][i % n])].join(','));
  }
  return rows.join('\n');
}

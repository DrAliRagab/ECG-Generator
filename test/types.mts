import { generateECG, renderPDF, renderSVG, type Measurements } from '../src/index.js';

const ecg = generateECG({ noise: { tremor: 0.1, tremorFreq: 5 } });
renderPDF(ecg, { trueScale: true });
renderSVG(ecg, { onCell(cell) {
  const t: number = cell.t0 + (cell.right - cell.x) / cell.speed;
  const name: string = cell.lead;
  // @ts-expect-error The coordinates are millimetres, not formatted strings.
  const bad: string = cell.base;
} });
const absent: Pick<Measurements, 'qrs' | 'qt' | 'qtc'> = { qrs: null, qt: null, qtc: null };
for (const field of ['qrs', 'qt', 'qtc'] as const) {
  const value = ecg.measurements[field];
  // @ts-expect-error A missing interval cannot be treated as a number.
  const invalid: number = value;
  if (value !== null) value.toFixed();
}

import { generateECG, renderPDF, renderSVG, type Measurements } from '../src/index.js';

const ecg = generateECG({ noise: { tremor: 0.1, tremorFreq: 5 } });
const spatial = generateECG({
  physiology: { age:'infant', blockSide:'LBBB', blockRate:160, ischaemia:'resolving', breathing:1.5 },
  recording: { electrode:'RA', contact:'pop', start:2, highPass:1, lowPass:40 },
}, { includeVector:true });
const z: Float32Array = spatial.vector.xyz[2];
const v3: [number,number,number] = spatial.vector.projection.V3;
// @ts-expect-error Normal recordings may omit the dipole.
ecg.vector.xyz;
// @ts-expect-error Recording effects use only the existing electrodes.
generateECG({ recording:{ electrode:'V7' } });
// @ts-expect-error Only the four supported examples are age profiles.
generateECG({ physiology:{ age:'toddler' } });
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

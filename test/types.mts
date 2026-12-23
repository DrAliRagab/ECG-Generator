import { generateECG, renderPDF, renderSVG, type Measurements, createECG, buildReport, leadLandmarks,
  resolveDisplay, type ECGSpec, type DisplayLead } from '../src/index.js';

const ecg = generateECG({ noise: { tremor: 0.1, tremorFreq: 5 } });
const spec: ECGSpec = {
  heart: { conduction:{lafb:-60,rbbb:'incomplete'}, conditions:{wellens:'A',hyperkalaemia:2},
    infarcts:[{territory:'inferior',stage:'reperfused',pattern:'biphasic'}],
    extraComponents:[{type:'g',t:10,sl:3,sr:4,v:[0,.2,0]},{type:'p',t0:1,t1:4,e0:1,e1:2,leads:{V1:.2}}] },
  rhythm: { atrial:{pAxis:null, pause:{ensure:false}}, ectopy:[{type:'PVC',focus:['RVOT',{axis:5,anterior:7}]}] },
  segments: [{duration:3},{rhythm:{pacing:{mode:'DDD'}}}],
};
const d = resolveDisplay({layout:'strip',stripLeads:['-aVR'],theme:{trace:'#ffe'},header:'compact'});
const l: DisplayLead = d.stripLeads[0];
const c = createECG({spec,...d,preset:'normal',presetVersion:1});
const v: number|undefined = c.preset?.version;
const mv: number = leadLandmarks(c.ecg,l)[0].mv;
const i: number = c.ecg.landmarks[0].sample;
const chamber: 'A'|'V' = c.ecg.sim.spikes[0].chamber;
const tag: string|undefined = c.ecg.beats[0].components[0].tag;
const block = buildReport(ecg,{display:d}).sections[0].blocks[0];
if (block.kind==='table') block.rows[0][0].toLowerCase();
// @ts-expect-error No open-ended top-level settings.
generateECG({heartRate:12});
// @ts-expect-error Wrong ventricular mechanism.
generateECG({rhythm:{ventricular:{mechanism:'sinus'}}});
// @ts-expect-error Unsupported automatic focus.
generateECG({rhythm:{ectopy:[{type:'PVC',focus:'unknown'}]}});
// @ts-expect-error Segment parameters have the same constraints.
generateECG({segments:[{heart:{qt:{qtc:'400'}}}]});
// @ts-expect-error A Gaussian needs both widths.
generateECG({heart:{extraComponents:[{type:'g',sl:1,t:5,v:[0,1,2]}]}});
// @ts-expect-error Unknown display fields.
renderSVG(ecg,{gian:10});
// @ts-expect-error Only standard and inverted standard leads.
leadLandmarks(ecg,'-V8');
// @ts-expect-error Event timestamps are numeric.
ecg.sim.atrial[0].t.trim();
// @ts-expect-error Version pins are numeric.
createECG({preset:'normal',presetVersion:'1'});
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

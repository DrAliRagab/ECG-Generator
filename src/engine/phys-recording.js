import { LEADS } from './leads.js';
import { makeRng } from './math.js';
import { checkedSettings } from './phys-profile.js';

const chest = LEADS.slice(6);
export const recordingFields = {
  contact: ['Contact fault', ['disconnected','intermittent','pop']],
  electrode: ['Electrode', ['RA','LA','LL','RL',...chest]],
  movement: ['Movement', ['CPR','transport','Parkinsonian tremor']],
  start: ['Fault / movement start (s)',0,600],
  end: ['Fault / movement end (s)',0,600],
  placement: ['Chest placement', ['V3-V4 swap','V5-V6 swap','V4 too lateral','V5 too medial']],
  gainError: ['Calibration multiplier (×)',.1,4],
  offset: ['Baseline offset (mV)',-10,10],
  clip: ['Clipping limit (±mV)',.05,10],
  highPass: ['High-pass cutoff (Hz)',.01,20],
  lowPass: ['Low-pass cutoff (Hz)',1,500],
};

export function validateRecording(value, duration, fs) {
  const r = checkedSettings('recording',value,recordingFields);
  if (!!r.contact !== !!r.electrode) throw new Error('Choose both a contact fault and an electrode');
  if ((r.start != null || r.end != null) && !r.contact && !r.movement) throw new Error('Timing requires a contact fault or movement');
  if ((r.start ?? 0) >= (r.end ?? duration) || r.end > duration) throw new Error(`Recording interval must start before its end and fit within ${duration} s`);
  if (r.lowPass >= fs/2) throw new Error(`Low-pass cutoff must be below ${fs/2} Hz at this sampling rate`);
  if (r.highPass >= r.lowPass) throw new Error('High-pass cutoff must be lower than the low-pass cutoff');
  return r;
}

export function filterCaption(r) {
  if (!r?.highPass && !r?.lowPass) return '0.05–150 Hz';
  return [r.highPass && `HP ${r.highPass}`,r.lowPass && `LP ${r.lowPass}`].filter(Boolean).join(' / ') + ' Hz';
}

// First-order causal Butterworth section (bilinear transform with prewarping).
// Initialize to the steady response to the first sample to avoid a false step.
function filterSection(samples, hz, fs, high) {
  const k = Math.tan(Math.PI*hz/fs);
  const b = (high ? 1 : k)/(1+k), feedback = (1-k)/(1+k);
  let x = samples[0], y = high ? 0 : x;
  for (let i=0;i<samples.length;i++) {
    const next = samples[i];
    y = b*(high ? next-x : next+x) + feedback*y;
    samples[i] = y;
    x = next;
  }
}

export function recordingChain(leads, r, fs) {
  const {gainError=1,offset=0,clip=Infinity,highPass,lowPass} = r;
  for (const samples of Object.values(leads)) {
    if (gainError !== 1 || offset || r.clip) {
      for (let i=0;i<samples.length;i++) {
        samples[i] = Math.max(-clip,Math.min(clip,gainError*samples[i]+offset));
      }
    }
    if (highPass) filterSection(samples,highPass,fs,true);
    if (lowPass) filterSection(samples,lowPass,fs,false);
  }
}

// Same mapping on the measured channels and the ideal projection matrix.
export function chestPlacement(input, placement) {
  if (!placement) return input;
  const output = { ...input };
  if (placement.endsWith('swap')) {
    const [a,b] = placement.slice(0,5).split('-');
    output[a] = input[b];
    output[b] = input[a];
  } else {
    const a = placement.slice(0,2), b = a === 'V4' ? 'V5' : 'V4';
    output[a] = input[a].map((x,i) => .35*x + .65*input[b][i]);
  }
  return output;
}

// Add the disturbance to one electrode before differencing. Limb changes
// also move the Wilson central terminal used by all six chest channels.
function limbDelta(leads, i, ra, la, ll) {
  leads.I[i] += la-ra;
  leads.II[i] += ll-ra;
  leads.III[i] += ll-la;
  leads.aVR[i] += ra-(la+ll)/2;
  leads.aVL[i] += la-(ra+ll)/2;
  leads.aVF[i] += ll-(ra+la)/2;
  const reference = (ra+la+ll)/3;
  for (const l of chest) leads[l][i] -= reference;
}

function contactFault(leads,i,t,electrode,mode,rng) {
  if (mode === 'intermittent' && t % 1.6 >= .55) return;
  const pop = mode === 'pop';
  const offset = pop ? 2.6*Math.exp(-t/.22)
    : 1.1 + .35*Math.sin(2*Math.PI*.7*t) + .24*(2*rng()-1);
  if (electrode === 'RL') {
    // Loss of the driven reference increases residual common-mode pickup.
    const pickup = pop ? offset : .45*Math.cos(2*Math.PI*50*t) + .15*offset;
    for (const lead of LEADS) leads[lead][i] += pickup;
  } else if (chest.includes(electrode)) {
    leads[electrode][i] = pop ? leads[electrode][i]+offset : offset;
  } else {
    // Estimate the missing electrode's potential relative to the old terminal.
    const ra = -(leads.I[i]+leads.II[i])/3;
    const previous = ra + (electrode === 'RA' ? 0 : leads[electrode === 'LA' ? 'I' : 'II'][i]);
    const delta = pop ? offset : offset-previous;
    limbDelta(leads,i,electrode==='RA'?delta:0,electrode==='LA'?delta:0,electrode==='LL'?delta:0);
  }
}

export function disturbRecording(leads,r,fs,seed) {
  if (!r.contact && !r.movement) return;
  const rng = makeRng(seed ^ 0x657), motion = makeRng(seed ^ 0x127);
  const start = Math.ceil((r.start ?? 0)*fs);
  const end = r.end == null ? leads.I.length : Math.min(leads.I.length,Math.ceil(r.end*fs));
  const phase = motion()*2*Math.PI;
  for (let i=start;i<end;i++) {
    const t = (i-start)/fs, a = t*2*Math.PI;
    if (r.movement === 'Parkinsonian tremor') {
      const env = .28 + .16*Math.sin(.27*a+phase);
      const v = env*Math.sin(5*a + .3*Math.sin(.6*a) + phase);
      limbDelta(leads,i,v,.12*v,0);
    } else if (r.movement) {
      let v;
      if (r.movement === 'CPR') {
        const cycle = a*110/60 + .07*Math.sin(.34*a);
        v = .85*Math.sin(cycle) + .36*Math.sin(2*cycle-.6) + .11*Math.sin(3*cycle);
      } else {
        const bump = Math.exp(-(((t%2.3)-.7)**2)/.012);
        v = .4*Math.sin(.51*a+phase) + .09*Math.sin(11*a) + bump*(.9+.4*motion());
      }
      limbDelta(leads,i,-.3*v,.18*v,.65*v);
      for (const [k,l] of chest.entries()) leads[l][i] += (1.2-.14*k)*v;
    }
    if (r.contact) contactFault(leads,i,t,r.electrode,r.contact,rng);
  }
}

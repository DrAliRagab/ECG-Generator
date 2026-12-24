// Observations use the recorded signal, including noise and recording faults.
// QR(S) labels are extrema in a model window, not an independent detector.
export function leadLandmarks(ecg,lead) {
  const key = lead.replace(/^-/,'');
  if (!Object.hasOwn(ecg.leads,key)) throw Error(`Unknown lead "${lead}"`);
  const samples = ecg.leads[key];
  const sign = lead.startsWith('-') ? -1 : 1;
  const index = t=>Math.min(samples.length-1,Math.round(t*ecg.fs));
  const points = [];
  ecg.beats.forEach((b,beatIndex)=>{
    const j = b.t+b.qrsDuration/1000;
    const stop = Math.min(ecg.duration,ecg.beats[beatIndex+1]?.t ?? ecg.duration);
    if (b.t<0 || j>=stop) return;
    const baseline = sign*samples[index(Math.max(0,b.t-.02))];
    const end = Math.min(samples.length,Math.round(j*ecg.fs));
    function peak(from,to,polarity) {
      let best = -1, size = .04;
      for (let k=from;k<to;k++) {
        const value = polarity*(sign*samples[k]-baseline);
        if (value>size) { best=k; size=value; }
      }
      return best;
    }
    function add(kind,sample) {
      if (sample<0) return;
      const mv = sign*samples[sample];
      points.push({kind,lead,beatIndex,seg:b.seg,sample,t:sample/ecg.fs,mv,delta:mv-baseline});
    }
    const start = index(b.t);
    const r = peak(start,end,1);
    add(r<0?'QS':'Q',peak(start,r<0?end:r,-1));
    if (r>=0) {
      add('R',r);
      add('S',peak(r+1,end,-1));
    }
    if (j+.06<stop && b.t>=.02) add('ST60',index(j+.06));
  });
  return points;
}

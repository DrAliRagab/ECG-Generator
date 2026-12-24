// Model timings use seconds. Keep the sub-sample instant and the nearest
// available sample separately; never move an off-paper event onto the paper.
export function visibleP(ecg,a) {
  const { rhythm,heart } = ecg.sim.segments[a.seg];
  return !['fib','flutter'].includes(a.kind) &&
    !['vf','ventricular-flutter'].includes(rhythm.ventricular.mechanism) &&
    !(heart.conditions.hyperkalemia >= 3) && heart.p.amplitude !== 0;
}

export function modelLandmarks(ecg) {
  const points = [];
  function mark(kind,t,event,source,eventIndex) {
    if (t>=0 && t<ecg.duration) {
      const sample = Math.min(ecg.leads.I.length-1,Math.round(t*ecg.fs));
      points.push({kind,t,sample,seg:event.seg,source,eventIndex});
    }
  }
  ecg.sim.atrial.forEach((a,i)=>{
    if (!a.waveDuration || !visibleP(ecg,a)) return;
    mark('P-onset',a.t,a,'atrial',i);
    mark('P-end',a.t+a.waveDuration/1000,a,'atrial',i);
  });
  ecg.sim.spikes.forEach((s,i)=>mark(`${s.chamber}-spike`,s.t,s,'spikes',i));
  ecg.beats.forEach((b,i)=>{
    const stop = ecg.beats[i+1]?.t ?? ecg.duration;
    function beatMark(kind,ms) {
      const t = b.t+ms/1000;
      if (t<stop) mark(kind,t,b,'beats',i);
    }
    beatMark('QRS-onset',0);
    beatMark('J',b.qrsDuration);
    for (const [tag,kind] of [['delta','Delta'],['t','T'],['u','U']]) {
      const wave = b.components.find(c=>c.tag===tag && c.type==='g' && Object.values(c.v ?? c.leads).some(Boolean));
      if (!wave) continue;
      if (tag==='t') {
        if (b.fast || b.torsadesPhase!==undefined || b.heart.conditions.hyperkalemia>=4) continue;
        beatMark('T-end',b.qt);
      }
      beatMark(kind+'-centre',wave.t);
    }
  });
  return points.sort((a,b)=>a.t-b.t);
}

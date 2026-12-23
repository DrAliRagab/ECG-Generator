// Engineering checks on the teaching examples. Thresholds here distinguish
// simulated patterns; they are not diagnostic cut-offs for patient recordings.
import { generateECG, leadLandmarks, renderSVG } from '../../src/index.js';

const median = values=>values.sort((a,b)=>a-b)[values.length>>1] ?? NaN;
const gaps = events=>events.slice(1).map((e,i)=>e.t-events[i].t);
const spread = values=>Math.max(...values)-Math.min(...values);
const counts = values=>new Set(values).size;
const pvc = b=>b.kind==='ventricular' && b.ectopic;
const conducted = b=>b.kind==='conducted';
// Compare voltage change over 80 ms across several projections. This excludes
// slow baseline wander and avoids relying on the largest excursion in lead II.
function activity(ecg) {
  const lag=Math.round(.08*ecg.fs);
  let sum=0,n=0;
  for (const lead of ['I','II','III','V2','V5']) {
    const v=ecg.leads[lead];
    for (let i=lag;i<v.length;i++) { sum+=(v[i]-v[i-lag])**2; n++; }
  }
  return Math.sqrt(sum/n);
}
const sequence = (list,...checks)=>list.some((_,i)=>i+checks.length<=list.length &&
  checks.every((check,j)=>check(list[i+j])));

function facts(ecg,display) {
  const visible = list=>list.filter(x=>x.t>=0 && x.t<ecg.duration);
  const a=visible(ecg.sim.atrial), b=visible(ecg.beats), spikes=visible(ecg.sim.spikes);
  const { ventricularRate:rate, atrialRate:ar, qrs, pr, qtc, qrsAxis:axis }=ecg.measurements;
  const at = (lead,t)=>ecg.leads[lead][Math.round(t*ecg.fs)];
  const wave = (lead,kind)=>median(ecg.landmarks.filter(p=>p.kind===kind && p.source==='beats')
    .filter(p=>ecg.beats[p.eventIndex].t>=.02)
    .map(p=>at(lead,p.t)-at(lead,ecg.beats[p.eventIndex].t-.02)));
  const observations = (lead,kind)=>leadLandmarks(ecg,lead).filter(p=>p.kind===kind);
  const st = lead=>median(observations(lead,'ST60').map(p=>p.delta));
  const t = lead=>wave(lead,'T-centre');
  const span = lead=>spread(ecg.leads[lead]);
  const tag = name=>b.some(beat=>beat.components.some(c=>c.tag===name));
  const cells = ()=>{
    const result=[];
    renderSVG(ecg,{...display,onCell:cell=>result.push(cell)});
    return result;
  };
  const af = a.some(p=>p.kind==='fib') && spread(gaps(b))>.06;
  const sinus = a.length>2 && a.every(p=>p.kind==='sinus');
  const flutter = a.some(p=>p.kind==='flutter') && ar>240;
  const junctional = b.length>2 && b.every(x=>x.kind==='junctional');
  const vt = rate>100 && b.filter(x=>x.kind==='ventricular').length>5;
  const blocked = sinus && a.every(p=>!p.conducted) && ar>rate && b.length>=3 && pr===null &&
    spread(b.map(x=>x.t-a.filter(y=>y.t<x.t).at(-1)?.t).filter(Number.isFinite))>.08;
  const pHeight = ()=>median(a.filter(p=>p.t>.02 && p.t+.11<ecg.duration).map(p=>
    Math.max(...ecg.leads.II.slice(Math.round(p.t*ecg.fs),Math.round((p.t+.11)*ecg.fs)))-at('II',p.t-.02)));
  const noise = ()=>Math.sqrt(ecg.leads.II.reduce((s,x,i,v)=>s+(x-(v[i-1]??x))**2,0)/ecg.leads.II.length);
  const capture = s=>b.some(x=>x.kind==='paced' && Math.abs(x.t-s.t-.002)<.001);
  return {ecg,a,b,spikes,rate,ar,qrs,pr,qtc,axis,at,wave,observations,st,t,span,tag,cells,
    af,sinus,flutter,junctional,vt,blocked,pHeight,noise,capture};
}

function distinctPVCs({b,at,cells}) {
  // Compare baseline-corrected QRS shapes in the same visible lead. Different
  // focus names alone cannot establish two distinguishable morphologies.
  const windows=cells();
  const ectopy=b.filter(pvc);
  return ectopy.some((x,i)=>ectopy.slice(i+1).some(y=>x.focus!==y.focus && windows.some(cell=>{
    if (cell.t0>Math.min(x.t,y.t)-.02 || cell.t1<Math.max(x.t+x.qrsDuration/1000,y.t+y.qrsDuration/1000)) return false;
    const sample=(beat,k)=>at(cell.lead,beat.t+k/1000)-at(cell.lead,beat.t-.02);
    let squared=0;
    for (let k=0;k<140;k+=5) squared+=(sample(x,k)-sample(y,k))**2;
    return Math.sqrt(squared/28)>.10;
  })));
}

function epsilon({b,at,cells}) {
  const windows=cells();
  return ['V1','V2'].every(lead=>b.some(beat=>{
    const j=beat.t+beat.qrsDuration/1000;
    if (!windows.some(c=>c.lead===lead && c.t0<=beat.t && c.t1>=j+.03 && c.speed>=50)) return false;
    const peak=at(lead,j+.014);
    return peak-Math.max(at(lead,j+.006),at(lead,j+.021))>.035;
  }));
}

function wenckebach({a,b}) {
  return a.some((p,i)=>{
    const [q,r,dropped,reset]=a.slice(i+1,i+5);
    return reset && p.pr<q.pr && q.pr<r.pr && !dropped.conducted && reset.pr<r.pr &&
      [p,q,r,reset].every(x=>x.conducted && b.some(y=>Math.abs(y.t-x.t-x.pr/1000)<.002)) &&
      !b.some(y=>y.t>dropped.t && y.t<reset.t);
  });
}

export const criteria = {
  normal:['regular sinus conduction and normal intervals',f=>f.sinus && f.rate>=60 && f.rate<=100 && f.pr>=120 && f.pr<=200 && f.qrs<110 && f.qtc<450],
  'sinus-brady':['slow sinus rhythm',f=>f.sinus && f.rate>0 && f.rate<60],
  'sinus-tachy':['fast sinus rhythm',f=>f.sinus && f.rate>100],
  'sinus-arrhythmia':['variable sinus cycles',f=>f.sinus && spread(gaps(f.a))>.15],
  'sinus-pause':['long P-P pause',f=>f.sinus && Math.max(...gaps(f.a))>1.8],
  'sa-exit-block':['doubled sinus interval',f=>f.sinus && gaps(f.a).some(x=>Math.abs(x/median(gaps(f.a))-2)<.16)],
  'sick-sinus':['AF then pause and sinus recovery',f=>f.af && f.a.some(p=>p.seg===2 && p.kind==='sinus') && Math.max(...gaps(f.b))>2],
  'sinus-node-reentry':['abrupt shorter sinus cycles',f=>f.sinus && median(gaps(f.a.filter(p=>p.seg===1)))<.55 && median(gaps(f.a.filter(p=>!p.seg)))>.65],
  af:['irregular fibrillatory rhythm',f=>f.af && f.pr===null],
  'af-rvr':['rapid irregular response',f=>f.af && f.rate>100],
  'af-coarse':['AF with coarse baseline undulations',f=>f.af && f.ecg.sim.segments[0].rhythm.atrial.fibAmplitude>.1],
  'af-slow':['slow irregular response',f=>f.af && f.rate<60],
  'flutter-2to1':['flutter with 2:1 response',f=>f.flutter && Math.abs(f.ar/f.rate-2)<.1],
  'flutter-4to1':['flutter with 4:1 response',f=>f.flutter && Math.abs(f.ar/f.rate-4)<.2],
  'flutter-variable':['variable flutter conduction',f=>f.flutter && spread(gaps(f.b))>.15],
  'atrial-tachy':['rapid ectopic atrial rhythm',f=>f.rate>130 && f.a.every(p=>p.kind==='ectopic')],
  'atrial-tachy-block':['rapid atrial rhythm with block',f=>f.ar>150 && f.ar>1.8*f.rate && f.a.some(p=>!p.conducted)],
  mat:['rapid multifocal atrial activity',f=>f.ar>100 && counts(f.a.map(p=>p.axis))>=3],
  wap:['wandering atrial axes',f=>f.ar<100 && counts(f.a.map(p=>p.axis))>=3],
  'low-atrial':['negative P axis',f=>f.ecg.measurements.pAxis<0 && f.a.some(p=>p.kind==='ectopic')],
  pacs:['premature atrial activation',f=>f.a.some(p=>p.kind==='pac')],
  'pac-bigeminy':['alternating sinus beats and PACs',f=>f.a.map(p=>p.kind[0]).join('').includes('spsp')],
  'blocked-pacs':['nonconducted PAC',f=>f.a.some(p=>p.kind==='pac' && !p.conducted)],
  'pac-aberrant':['PAC with wide aberrant response',f=>f.a.some(p=>p.kind==='pac') && f.b.some(x=>x.kind==='aberrant' && x.qrsDuration>=120)],
  ashman:['aberrant beat during AF',f=>f.af && f.b.some(x=>x.kind==='aberrant')],
  junctional:['junctional escape',f=>f.junctional && f.rate<60],
  'accel-junctional':['accelerated junctional rhythm',f=>f.junctional && f.rate>=60 && f.rate<=100],
  avnrt:['narrow tachycardia with buried retrograde activation',f=>f.junctional && f.rate>150 && f.qrs<120 && f.b.some(x=>x.retrogradeP==='buried')],
  avrt:['retrograde P after QRS',f=>f.junctional && f.rate>150 && f.a.some(p=>f.b.some(x=>Math.abs(p.t-x.t-.1)<.002))],
  pjcs:['premature junctional complex',f=>f.b.some(x=>x.kind==='junctional' && x.ectopic)],
  'junctional-tachy':['junctional tachycardia',f=>f.junctional && f.rate>100],
  'svt-aberrancy':['broad SVT with RBBB',f=>f.junctional && f.rate>150 && f.qrs>=120 && f.tag('rbbb')],
  avb1:['prolonged PR without dropped beats',f=>f.pr>200 && f.a.every(p=>p.conducted)],
  wenckebach:['three progressively longer PRs, dropped P and PR reset',wenckebach],
  mobitz2:['constant PR with dropped P',f=>f.a.some(p=>!p.conducted) && counts(f.a.filter(p=>p.conducted).map(p=>p.pr))===1],
  'avb-2to1':['two P waves per QRS',f=>f.sinus && Math.abs(f.ar/f.rate-2)<.1],
  'high-grade':['at least two consecutive blocked P waves',f=>f.rate>0 && sequence(f.a,p=>!p.conducted,p=>!p.conducted)],
  'chb-narrow':['AV dissociation with narrow escape',f=>f.blocked && f.qrs<120 && f.junctional],
  'chb-wide':['AV dissociation with ventricular escape',f=>f.blocked && f.qrs>=120 && f.b.every(x=>x.kind==='ventricular')],
  'lenegre-lev':['progression to ventricular escape',f=>f.b.some(conducted) && f.b.some(x=>x.seg>0 && x.escape)],
  pvcs:['premature ventricular activation',f=>f.b.some(pvc)],
  'pvc-bigeminy':['alternating conducted beats and PVCs',f=>sequence(f.b,conducted,pvc,conducted,pvc,conducted,pvc)],
  'pvc-trigeminy':['two conducted beats between PVCs',f=>sequence(f.b,pvc,conducted,conducted,pvc)],
  'pvc-multifocal':['distinct visible PVC shapes in a shared lead',distinctPVCs],
  'pvc-couplet':['consecutive PVCs',f=>sequence(f.b,pvc,pvc)],
  'pvc-interpolated':['PVC between conducted beats',f=>sequence(f.b,conducted,x=>pvc(x)&&x.interpolated,conducted)],
  'r-on-t':['early PVC during preceding QT',f=>f.b.some((x,i)=>i && pvc(x) && x.t<f.b[i-1].t+f.b[i-1].qt/1000)],
  nsvt:['self-terminating ventricular run',f=>sequence(f.b,pvc,pvc,pvc,conducted)],
  vt:['wide ventricular tachycardia',f=>f.vt && f.qrs>=120],
  'vt-rvot':['inferior-axis RVOT tachycardia',f=>f.vt && f.axis>60 && f.b.some(x=>x.focus==='RVOT')],
  'vt-fascicular':['leftward axis and RBBB in VT',f=>f.vt && f.axis<-30 && f.tag('rbbb')],
  'vt-slow-capture':['VT with capture or fusion',f=>f.vt && f.b.some(x=>conducted(x)||x.kind==='fusion')],
  'polymorphic-vt':['changing ventricular axes',f=>f.vt && counts(f.b.map(x=>x.focus?.axis))>5],
  torsades:['twisting ventricular activation after initial conducted beats',f=>f.b.some(conducted) && f.b.some(x=>x.torsadesPhase!==undefined)],
  'vf-coarse':['coarse disorganised signal without QRS',f=>!f.b.length && f.rate===null && activity(f.ecg)>.32],
  'vf-fine':['fine disorganised signal without QRS',f=>!f.b.length && f.rate===null && activity(f.ecg)>.05 && activity(f.ecg)<.32],
  'v-flutter':['rapid continuous ventricular flutter',f=>!f.b.length && f.rate>250 && f.span('II')>.5],
  'vt-to-vf':['VT followed by disorganised signal without beats',f=>f.vt && f.b.every(x=>x.seg===0) && spread(f.ecg.leads.II.slice(6*f.ecg.fs))>.5],
  aivr:['accelerated ventricular rhythm',f=>f.rate>50 && f.rate<110 && f.b.some(x=>x.kind==='ventricular')],
  idioventricular:['slow ventricular escape',f=>f.rate<50 && f.b.some(x=>x.kind==='ventricular')],
  asystole:['no atrial or ventricular activations',f=>!f.a.length && !f.b.length && activity(f.ecg)<.05],
  'p-wave-asystole':['P waves without ventricular activity',f=>f.sinus && !f.b.length],
  'fusion-beats':['hybrid ventricular activation',f=>f.b.some(x=>x.kind==='fusion' && x.fusion>0 && x.fusion<1)],
  'bidirectional-vt':['alternating ventricular origins',f=>f.vt && counts(f.b.map(x=>x.focus?.axis))===2],
  'paced-aai':['atrial pacing with conduction',f=>f.spikes.some(s=>s.chamber==='A') && f.a.some(x=>x.kind==='paced' && x.conducted)],
  'paced-vvi':['captured ventricular spike with broad QRS',f=>f.spikes.some(s=>s.chamber==='V' &&
    f.b.some(x=>x.kind==='paced' && Math.abs(x.t-s.t-.002)<.001 && x.qrsDuration>=120))],
  'paced-ddd':['paired atrial and ventricular pacing',f=>sequence(f.spikes,s=>s.chamber==='A',s=>s.chamber==='V' && f.capture(s))],
  'pacing-fail-capture':['visible ventricular spike without paced activation',f=>f.spikes.some(s=>s.chamber==='V' && s.t+.02<f.ecg.duration && !f.capture(s))],
  'pacing-fail-sense':['ventricular spike soon after intrinsic QRS',f=>f.spikes.some(s=>s.chamber==='V' && f.b.some(x=>conducted(x) && s.t>x.t && s.t-x.t<.3))],
  rbbb:['wide RBBB',f=>f.tag('rbbb') && f.qrs>=120],
  irbbb:['incomplete RBBB',f=>f.tag('rbbb') && f.qrs>=100 && f.qrs<120],
  lbbb:['broad left bundle pattern',f=>f.qrs>=140 && f.st('V1')>.15 && f.t('V6')<0],
  lafb:['left anterior fascicular axis',f=>f.axis<=-45 && f.qrs<120],
  lpfb:['rightward fascicular axis',f=>f.axis>90 && f.qrs<120],
  bifascicular:['RBBB with leftward axis',f=>f.tag('rbbb') && f.axis<-45],
  trifascicular:['RBBB, leftward axis and long PR',f=>f.tag('rbbb') && f.axis<-45 && f.pr>200],
  ivcd:['wide non-RBBB QRS',f=>f.qrs>=120 && !f.tag('rbbb')],
  wpw:['short PR and delta wave',f=>f.pr>0 && f.pr<120 && f.tag('delta')],
  'wpw-posteroseptal':['delta wave and superior axis',f=>f.tag('delta') && f.axis<0],
  lad:['left axis deviation',f=>f.axis<-30 && f.axis>=-90],
  rad:['right axis deviation',f=>f.axis>90],
  mbbb:['marked leftward RBBB pattern',f=>f.tag('rbbb') && f.axis<-60 && f.qrs>=120],
  'wpw-af':['rapid AF with pre-excitation',f=>f.af && f.tag('delta') && f.rate>150],
  lgl:['short PR without delta wave',f=>f.pr>0 && f.pr<120 && !f.tag('delta')],
  'axis-extreme':['extreme axis',f=>f.axis<-90],
  rwpt:['delayed lateral R peak',f=>median(f.observations('V6','R').map(p=>p.t-f.ecg.beats[p.beatIndex].t))>.05],
  lvh:['high left ventricular voltage',f=>f.span('V1')>2.6 && f.span('V6')>1.8],
  'lvh-strain':['high voltage with inverted lateral T',f=>f.span('V1')>3 && f.t('V6')<-.15],
  rvh:['rightward axis with RV forces',f=>f.tag('rvh') && f.axis>90],
  lae:['broad P waves',f=>f.a.some(p=>p.waveDuration>=120)],
  rae:['tall P waves',f=>f.pHeight()>.24],
  'biatrial-enlargement':['broad and tall P waves',f=>f.pHeight()>.24 && f.a.some(p=>p.waveDuration>=120)],
  'rv-strain':['rightward axis with anterior T inversion',f=>f.axis>90 && f.t('V2')<-.3],
  'biventricular-hypertrophy':['large precordial forces with RV component',f=>f.span('V2')>4 && f.tag('rvh')],
  'katz-wachtel':['very large mid-precordial voltage',f=>f.span('V2')>5 && f.span('V3')>4],
  hcm:['septal Q and high voltage',f=>f.tag('septalQ') && f.span('V1')>3],
  'apical-hcm':['giant inverted T waves',f=>f.t('V3')<-.9],
  dcm:['broad high-voltage complexes',f=>f.qrs>=120 && f.span('V2')>4],
  'restrictive-cm':['low voltage and long PR',f=>f.span('II')<.8 && f.pr>200],
  crochetage:['inferior notch component',f=>f.tag('notch')],
  'stemi-anterior':['anterior elevation',f=>f.st('V3')>.4 && f.st('V4')>.3],
  'stemi-anteroseptal':['septal elevation',f=>f.st('V1')>.2 && f.st('V2')>.4],
  'stemi-extensive-anterior':['anterior through lateral elevation',f=>f.st('V2')>.4 && f.st('V5')>.25 && f.st('I')>.12],
  'stemi-lateral':['lateral elevation',f=>f.st('V6')>.2 && f.st('I')>.15],
  'stemi-high-lateral':['high lateral elevation and inferior depression',f=>f.st('aVL')>.2 && f.st('III')<-.2],
  'stemi-inferior':['inferior elevation with reciprocal depression',f=>f.st('III')>.3 && f.st('II')>.2 && f.st('aVL')<-.15],
  'stemi-inferoposterior':['inferior elevation and anterior depression',f=>f.st('III')>.2 && f.st('V2')<-.1],
  'stemi-posterior':['anterior ST depression with upright T',f=>f.st('V2')<-.15 && f.t('V2')>.25],
  'stemi-inferior-chb':['inferior elevation with AV dissociation',f=>f.blocked && f.st('III')>.25],
  'hyperacute-t':['large anterior T',f=>f.t('V3')>.9],
  'evolving-anterior':['anterior Q component and T inversion',f=>f.tag('q') && f.t('V2')<0],
  'old-inferior':['inferior Q and settled ST',f=>f.tag('q') && f.axis<0 && Math.abs(f.st('III'))<.15],
  'old-anterior':['anterior Q component with reduced T',f=>f.tag('q') && f.t('V2')<.18],
  nstemi:['anterior ST depression',f=>f.st('V3')<-.14 && f.st('V4')<-.14],
  'left-main':['aVR elevation with diffuse depression',f=>f.st('aVR')>.05 && f.st('II')<-.1 && f.st('V5')<-.06],
  'wellens-a':['biphasic anterior T component',f=>f.tag('wellensA')],
  'wellens-b':['deep anterior T inversion',f=>f.t('V2')<-.4 && f.t('V3')<-.25],
  'de-winter':['large T with de Winter component',f=>f.tag('dewinter') && f.t('V3')>1],
  'stemi-lbbb':['wide QRS and inferior elevation',f=>f.qrs>=140 && f.st('III')>.4],
  'rv-infarction':['inferior and V1 elevation',f=>f.st('III')>.4 && f.st('V1')>.12],
  aslanger:['III elevation with lateral depression',f=>f.st('III')>.09 && f.st('V5')<-.1],
  omi:['hyperacute inferior T',f=>f.t('III')>.5 && f.st('aVL')<-.04],
  prwp:['reduced anterior R progression',f=>median(f.observations('V3','R').map(p=>p.delta))<.4 &&
    median(f.observations('V6','R').map(p=>p.delta))>.7],
  'lv-aneurysm':['Q component with persistent elevation',f=>f.tag('q') && f.st('V3')>.12],
  takotsubo:['diffuse precordial elevation',f=>f.st('V3')>.35 && f.st('V5')>.2],
  kounis:['inferolateral elevation and tachycardia',f=>f.rate>100 && f.st('II')>.25 && f.st('V5')>.3],
  bundgaard:['notched complex with depression',f=>f.tag('bundgaard') && f.st('V3')<-.1],
  'hyperk-mild':['peaked T with narrow QRS',f=>f.t('V4')>.9 && f.qrs<100],
  'hyperk-moderate':['peaked T with delayed AV conduction',f=>f.t('V4')>.9 && f.pr>200],
  'hyperk-severe':['loss of visible P and widening',f=>f.qrs>=150 && !f.ecg.landmarks.some(x=>x.kind==='P-onset')],
  'hyperk-sine':['very wide fused complex',f=>f.qrs>=180 && f.qtc===null],
  hypok:['flattened T and U wave',f=>Math.abs(f.t('V4'))<.15 && f.wave('V4','U-centre')>.15],
  hyperca:['shortened QTc',f=>f.qtc>0 && f.qtc<=360],
  hypoca:['prolonged QTc',f=>f.qtc>=470],
  digoxin:['scooped ST component',f=>f.tag('dig') && f.st('V5')<0],
  lqts:['marked QT prolongation',f=>f.qtc>=500],
  'short-qt':['very short QTc',f=>f.qtc>0 && f.qtc<330],
  tca:['sodium channel block and right axis',f=>f.tag('na') && f.axis>90 && f.qrs>=120],
  hypomagnesaemia:['long PR and QTc',f=>f.pr>200 && f.qtc>=480],
  carbamazepine:['sodium channel block and long PR',f=>f.tag('na') && f.pr>200],
  quetiapine:['tachycardia with long QTc',f=>f.rate>100 && f.qtc>=500],
  'bb-toxicity':['bradycardia and prolonged PR',f=>f.rate<50 && f.pr>200],
  'ccb-toxicity':['slow dissociated ventricular rhythm',f=>f.blocked && f.rate<45],
  toxicology:['wide QRS with long QTc',f=>f.qrs>=120 && f.qtc>=500],
  jlns:['very prolonged QTc',f=>f.qtc>=550],
  pericarditis:['diffuse elevation with aVR depression',f=>f.st('II')>.16 && f.st('V5')>.2 && f.st('aVR')<-.1],
  effusion:['low voltage with alternans',f=>f.span('II')<.8 && f.b.some(x=>x.alternans)],
  'low-voltage':['attenuated limb and precordial signal',f=>f.span('II')<.8 && f.span('V2')<1.2],
  pe:['S1Q3T3 pattern',f=>f.tag('pe-s') && f.tag('q3') && f.t('III')<0],
  brugada1:['right precordial elevation and negative T',f=>f.st('V2')>.25 && f.t('V2')<0],
  brugada2:['right precordial elevation and upright T',f=>f.st('V2')>.13 && f.t('V2')>0],
  'early-repol':['anterior elevation with upright T',f=>f.st('V4')>.16 && f.t('V4')>.55],
  hypothermia:['bradycardia and Osborn wave',f=>f.rate<60 && f.tag('osborn')],
  arvc:['slow terminal S and anterior T inversion',f=>f.tag('slowS') && f.t('V2')<-.3],
  dextrocardia:['inverted I and decreasing chest voltages',f=>f.t('I')<0 && f.span('V6')<.6],
  'la-ra-reversal':['inverted lead I with normal chest voltage',f=>f.t('I')<0 && f.span('V6')>1],
  artifact:['large sample-to-sample noise',f=>f.noise()>.04],
  'epsilon-wave':['visible post-QRS notch in displayed V1 and V2',epsilon],
  copd:['rightward axis with reduced lateral voltages',f=>f.axis>90 && f.span('V6')<.65],
  pediatric:['fast narrow QRS and juvenile T inversion',f=>f.rate>110 && f.qrs<80 && f.t('V2')<0],
  myocarditis:['tachycardia with diffuse ST elevation',f=>f.rate>100 && f.st('V5')>.2 && f.st('II')>.15],
  'osborn-wave':['J-wave component with delayed repolarisation',f=>f.tag('osborn') && f.qtc>450],
  hypothyroidism:['slow low-voltage signal',f=>f.rate<60 && f.span('II')<.8],
  hyperthyroidism:['fast sinus with strong lateral forces',f=>f.sinus && f.rate>110 && f.span('V6')>1.4],
  'raised-icp':['slow rate, prolonged QT and inverted anterior T',f=>f.rate<60 && f.qtc>500 && f.t('V4')<-.8],
  'la-ll-reversal':['near-horizontal axis with inverted III',f=>Math.abs(f.axis)<15 && f.t('III')<0],
  'v1v2-high':['high right precordial deflection',f=>f.tag('high-r') && f.t('V2')<0],
  tremor:['limb artefact near 5 Hz',f=>{
    // Isolate the artefact from cardiac harmonics. The engine independently
    // varies each electrode's tremor frequency by up to five percent.
    const clean=generateECG({...f.ecg.spec,seed:f.ecg.seed,noise:false});
    for (const lead of ['I','II','III']) for (let k=95;k<=105;k++) {
      let x=0,y=0;
      const samples=f.ecg.leads[lead];
      samples.forEach((v,i)=>{
        const phase=2*Math.PI*(k/20)*i/f.ecg.fs;
        const residual=v-clean.leads[lead][i];
        x+=residual*Math.cos(phase); y+=residual*Math.sin(phase);
      });
      if (2*Math.hypot(x,y)/samples.length>.03) return true;
    }
    return false;
  }],
  shivering:['strong muscle artefact',f=>f.noise()>.08],
};

export function checkTeachingCase(preset,ecg) {
  const [finding,passes]=criteria[preset.id];
  if (!passes(facts(ecg,preset.display))) throw Error(`${preset.id} seed ${ecg.seed}: missing ${finding}`);
}

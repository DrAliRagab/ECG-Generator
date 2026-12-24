import test from 'node:test';
import assert from 'node:assert/strict';
import { generateECG, getPreset, PRESETS, LEADS, checkSpec, buildReport, renderReportHTML, renderPDF, renderSVG, describeTracing } from '../src/index.js';
import { recordingChain, filterCaption } from '../src/engine/phys-recording.js';
import { quizDeck, quizQuestion } from '../src/education/quiz.js';
import { quizMark } from '../src/education/scoring.js';
import { hexAxes, vectorView, vectorWindows, vectorSample } from '../src/measurements/phys-vector.js';
import { ageProfiles, orientComponents } from '../src/engine/phys-profile.js';

const recording = (id, extras = {}) => generateECG({ ...getPreset(id).spec, seed: 7, ...extras }, { includeVector:true });
const visible = e => e.beats.filter(b => b.t >= 0 && b.t < e.duration);
const summary = e => JSON.stringify(describeTracing(e));
const recorded = (recording,extras={}) => generateECG({seed:7,noise:false,fs:250,duration:5,recording,...extras},{includeVector:true});

test('every preset supports combined physiology, electrode faults, filters and vector playback', () => {
  for (const {id,spec} of PRESETS) {
    const e = generateECG({...spec,seed:7,fs:250,
      physiology:{age:'child',breathing:1.5,blockRate:110,ischaemia:'increasing'},
      recording:{movement:'transport',contact:'intermittent',electrode:'RA',highPass:1,lowPass:35},
    },{includeVector:true});
    assert.deepEqual(Object.keys(e.leads).sort(),[...LEADS].sort(),id);
    for (const samples of Object.values(e.leads)) assert.ok(samples.every(Number.isFinite),id);
    assert.equal(vectorWindows(e).length,e.leads.I.length,id);
    assert.match(summary(e),/RA contact: intermittent/,id);
  }
});

function checkLimbs(e) {
  const {I,II,III,aVR,aVL,aVF} = e.leads;
  for (let i=0;i<I.length;i++) {
    assert.ok(Math.abs(II[i]-I[i]-III[i])<1e-6);
    assert.ok(Math.abs(aVR[i]+aVL[i]+aVF[i])<1e-6);
  }
}

test('all ten electrode faults start and recover on time with the expected channel dependencies', () => {
  const clean = recorded({});
  assert.deepEqual(clean.leads,recorded(undefined).leads);
  for (const electrode of ['RA','LA','LL','RL',...LEADS.slice(6)]) {
    for (const contact of ['disconnected','intermittent','pop']) {
      const settings = {contact,electrode,start:1,end:3};
      const e = recorded(settings);
      assert.deepEqual(e.measurements,clean.measurements);
      assert.deepEqual(e.vector.xyz,clean.vector.xyz);
      assert.match(summary(e),new RegExp(`${electrode} contact: ${contact}`));
      if (electrode!=='RL') checkLimbs(e);
      for (const l of LEADS) {
        const a = e.leads[l], b = clean.leads[l];
        const unaffected = electrode.startsWith('V') ? l!==electrode : l===({RA:'III',LA:'II',LL:'I'})[electrode];
        if (unaffected) { assert.deepEqual(a,b); continue; }
        assert.deepEqual(a.slice(0,250),b.slice(0,250));
        assert.notEqual(a[250],b[250]);
        assert.deepEqual(a.slice(750),b.slice(750));
        if (contact==='intermittent') {
          assert.deepEqual(a.slice(400,640),b.slice(400,640));
          assert.notEqual(a[700],b[700]);
        }
        if (contact==='pop') assert.ok(Math.abs(a[500]-b[500])<.03);
      }
    }
  }
  const pop = recorded({contact:'pop',electrode:'RA'});
  assert.ok(Math.abs(pop.leads.V1[0]-clean.leads.V1[0]+2.6/3)<1e-6);
});

test('CPR, transport and tremor preserve rhythm, limb identities, seed repeatability and bounds', () => {
  const clean = recorded({});
  for (const movement of ['CPR','transport','Parkinsonian tremor']) {
    const e = recorded({movement});
    assert.deepEqual(e.leads,recorded({movement}).leads);
    assert.deepEqual(e.sim,clean.sim);
    assert.ok(summary(e).includes(movement));
    checkLimbs(e);
    for (const l of LEADS) assert.ok(e.leads[l].every(v=>Math.abs(v)<5));
    const delta = e.leads.II.map((v,i)=>v-clean.leads.II[i]);
    const crossings = delta.filter((v,i)=>i && v>=0 && delta[i-1]<0).length;
    if (movement==='CPR') assert.ok(crossings>=8 && crossings<=10);
    if (movement==='Parkinsonian tremor') assert.ok(crossings>=24 && crossings<=26);
    if (movement==='transport') assert.ok(Math.max(...delta)>.8);
  }
  const fault = {contact:'disconnected',electrode:'V2',movement:'transport'};
  assert.notDeepEqual(recorded(fault).leads.V2,recorded(fault,{seed:8}).leads.V2);
});

test('existing chest channels can be swapped or shifted without changing the limb or dipole signals', () => {
  const clean = recorded({});
  for (const placement of ['V3-V4 swap','V5-V6 swap','V4 too lateral','V5 too medial']) {
    const e = recorded({placement});
    assert.ok(summary(e).includes(placement));
    assert.deepEqual(e.vector.xyz,clean.vector.xyz);
    assert.deepEqual(e.leads.I,clean.leads.I);
    const l = placement.slice(0,2);
    assert.notDeepEqual(e.leads[l],clean.leads[l]);
    if (placement.includes('swap')) assert.deepEqual(e.leads[l],clean.leads[placement.slice(3,5)]);
    for (let i=0;i<1250;i++) {
      const s = vectorSample(e,i,l);
      assert.ok(Math.abs(s.projected-s.recorded)<1e-6);
    }
  }
});

test('incomplete faults, invalid timing, unknown settings and extra electrodes fail explicitly', () => {
  for (const recording of [{contact:'pop'},{electrode:'RA'},{contact:'pop',electrode:'V7'},{start:1},{end:2},
    {movement:'CPR',start:2,end:1},{movement:'CPR',end:11},{movement:'CPR',start:10},{gainTypo:1}]) {
    assert.throws(()=>checkSpec({recording}),/recording|electrode|interval|Timing/);
  }
});

test('gain, DC saturation and clipping act on samples before filtering and leave the paper scale intact', () => {
  const clean = recorded({});
  const r = {gainError:2,offset:.25,clip:.5};
  const limited = recorded(r);
  for (const l of LEADS) {
    assert.deepEqual(limited.leads[l],clean.leads[l].map(x=>Math.max(-.5,Math.min(.5,x*2+.25))));
  }
  assert.ok(limited.leads.II.includes(.5));
  assert.deepEqual(limited.measurements,clean.measurements);
  assert.ok(renderSVG(limited).includes('10 mm/mV'));
  assert.match(summary(limited),/Input calibration.*Baseline offset.*Input clipping/);
  const saturated = recorded({offset:8,clip:1,highPass:.5});
  assert.ok(saturated.leads.I.every(x=>x===0));
  for (const recording of [{highPass:5,lowPass:5},{lowPass:125},{clip:0},{gainError:5},{offset:11},{highPass:0}]) {
    assert.throws(()=>recorded(recording),/cutoff|recording/);
  }
});

test('causal cutoffs give −3 dB at the requested frequency across sample rates and cause visible distortion', () => {
  for (const fs of [100,250,1000,4000]) {
    function amplitude(settings,freq) {
      const samples = Float32Array.from({length:fs*4},(_,i)=>Math.sin(2*Math.PI*freq*i/fs));
      recordingChain({II:samples},settings,fs);
      return Math.sqrt(samples.slice(2*fs).reduce((sum,x)=>sum+x*x,0)/fs);
    }
    for (const field of ['highPass','lowPass']) assert.ok(Math.abs(amplitude({[field]:5},5)-Math.SQRT1_2)<1e-5);
    assert.ok(amplitude({highPass:5},1)<.21);
    assert.ok(amplitude({lowPass:5},25)<.21);
    assert.ok(amplitude({highPass:1,lowPass:35},6)>.96);
  }
  const original = recorded({}), filtered = recorded({highPass:3,lowPass:35});
  const st = Math.round((visible(original)[0].t+.14)*original.fs);
  assert.ok(Math.abs(filtered.leads.II[st]-original.leads.II[st])>.04);
  assert.equal(filterCaption({lowPass:20}),'LP 20 Hz');
  assert.equal(filterCaption({highPass:1}),'HP 1 Hz');
  assert.match(summary(filtered),/High-pass filter 3 Hz.*Low-pass filter 35 Hz/);
  for (const output of [renderSVG(filtered),renderReportHTML(filtered),Buffer.from(renderPDF(filtered)).toString('latin1')]) {
    assert.ok(output.includes('HP 3 / LP 35 Hz'));
  }
  assert.deepEqual(filtered.leads,recorded(JSON.parse(JSON.stringify(filtered.spec.recording))).leads);
});

test('all ten artefact quiz cases have a matched clean reference and a unique graded choice', () => {
  const cards = quizDeck('Artefacts',true,10,{},0,()=>.31);
  assert.equal(new Set(cards.map(c=>c.id)).size,10);
  for (const card of cards) {
    const {fields,reference,ecg,explanation} = quizQuestion(card,true);
    assert.equal(ecg.seed,reference.seed);
    assert.deepEqual(ecg.measurements,reference.measurements);
    assert.ok(['II','V2','V5'].some(l=>ecg.leads[l].some((v,i)=>Math.abs(v-reference.leads[l][i])>.05)));
    assert.equal(fields[0].options.filter(o=>quizMark(fields,[o])[0]).length,1);
    assert.ok(explanation.length>30);
  }
});

test('QT adaptation follows rate transitions; intermittent conduction changes timing and morphology', () => {
  const segments = [60,120].map(rate => ({duration:5,rhythm:{atrial:{rate}}}));
  const response = qtAdaptation => visible(generateECG({seed:7,segments,physiology:{qtAdaptation}})).at(-1);
  const fixed = response(0), slow = response(.05), fast = response(1);
  assert.ok(fixed.qt > slow.qt && slow.qt > fast.qt);
  assert.equal(fast.rrQT,fast.rr);
  const e = recording('normal',{physiology:{preExciteEvery:2,qtAdaptation:0.2}});
  const beats = visible(e);
  assert.match(summary(e),/Intermittent pre-excitation/);
  assert.match(summary(e),/QT adaptation weight 0.2/);
  for (const [i,b] of beats.entries()) {
    if (i) assert.notEqual(b.preexcitation,beats[i-1].preexcitation);
    assert.equal(b.pr,b.preexcitation ? 110 : 160);
    assert.equal(b.qrsDuration,b.preexcitation ? 135 : 90);
    assert.ok(e.sim.atrial.some(a => Math.abs((b.t-a.t)*1000-b.pr)<1.1));
  }
});

test('rate block is beat-specific, respects fixed blocks and leaves segment defaults alone', () => {
  for (const blockSide of ['LBBB','RBBB']) {
    const e = recording('normal',{physiology:{blockRate:72,blockSide}});
    assert.equal(e.sim.segments[0].heart.conduction[blockSide.toLowerCase()],false);
    assert.match(summary(e),new RegExp('Rate-dependent '+blockSide));
    assert.equal(new Set(visible(e).map(b=>b.qrsDuration)).size,2);
    for (const b of visible(e)) assert.equal(b.qrsDuration >= 120,60/b.rr >= 72);
  }
  for (const id of ['rbbb','lbbb']) {
    const e = recording(id,{physiology:{blockRate:40}});
    assert.deepEqual(e.leads,recording(id).leads);
  }
  assert.throws(()=>checkSpec({physiology:{blockSide:'LBBB'}}),/blockRate/);
});

test('dynamic lateral ST displacement evolves in opposite directions at the same heart rate', () => {
  for (const ischaemia of ['increasing','resolving']) {
    const e = recording('normal',{noise:false,physiology:{ischaemia}});
    const samples = visible(e).filter(b=>b.t<9.8).map(b=>e.leads.V5[Math.round(b.t*e.fs)+140]);
    assert.ok((samples[0]-samples.at(-1))*(ischaemia==='increasing'?1:-1) > .14);
    assert.match(summary(e),new RegExp(ischaemia));
    assert.equal(e.sim.segments[0].heart.infarcts.length,0);
  }
});

test('fusion weighting changes morphology without moving activations', () => {
  const cases = [.15,.85].map(fusionShare=>recording('fusion-beats',{physiology:{fusionShare}}));
  const [a,b] = cases.map(e=>visible(e).filter(v=>v.kind==='fusion'));
  assert.deepEqual(a.map(v=>v.t),b.map(v=>v.t));
  assert.ok(a.length>0 && a.every((v,i)=>v.qrsDuration<b[i].qrsDuration));
  assert.match(summary(cases[1]),/85%/);
  assert.notDeepEqual(cases[0].leads.V1,cases[1].leads.V1);
});

test('DDD tracking ceiling, pacing site, undersensing and fallback intrinsic conduction', () => {
  const paced = physiology => generateECG({seed:7,physiology,rhythm:{atrial:{rate:140},av:{block:'complete'},pacing:{mode:'DDD',rate:60}}});
  const limited = paced({trackingLimit:100,pacingSite:'LV-apex'});
  assert.match(summary(limited),/DDD tracking ceiling/);
  assert.match(summary(limited),/LV-apex/);
  assert.ok(visible(limited).length < visible(paced({})).length);
  assert.ok(visible(limited).every(b=>b.focus==='LV-apex' && b.rr>=.6));
  assert.notDeepEqual(limited.leads.I,paced({trackingLimit:100,pacingSite:'RVOT'}).leads.I);
  const vvi = senseFailure=>generateECG({seed:7,rhythm:{pacing:{mode:'VVI',rate:50,senseFailure}}});
  assert.ok(vvi(1).sim.spikes.length>vvi(0).sim.spikes.length);
  assert.match(summary(vvi(1)),/undersensing/);
  const failed = generateECG({seed:7,rhythm:{pacing:{mode:'DDD',avDelay:80,rate:50,captureFailure:1}}});
  assert.ok(failed.sim.spikes.length>0 && visible(failed).length>10 && visible(failed).every(b=>b.kind==='conducted'));
  const noCapture = generateECG({seed:7,physiology:{trackingLimit:90},rhythm:{
    atrial:{rate:150},av:{block:'complete'},pacing:{mode:'DDD',captureFailure:1}}});
  const spikes = noCapture.sim.spikes.filter(s=>s.chamber==='V');
  assert.ok(spikes.length>3 && spikes.every((s,i)=>!i || s.t-spikes[i-1].t>=60/90));
});
test('vector rotation, timing and actual dipole projection across the existing 12 leads', () => {
  assert.equal(LEADS.length,12);
  assert.equal(hexAxes.aVL,-30);
  assert.ok(Math.abs(Math.hypot(...vectorView([3,4,0],45,-68))-5) < 1e-10);
  const plain = generateECG({ seed:7, noise:false });
  assert.ok(!('vector' in plain));
  for (const leadReversal of ['none','LA-RA','V1-V2','precordial-reversed']) {
    const e = generateECG({seed:7,noise:false,leadReversal},{includeVector:true});
    if (leadReversal === 'none') assert.deepEqual(e.leads,plain.leads);
    assert.deepEqual([...new Set(vectorWindows(e))].sort(),[0,1,2,3]);
    for (const lead of LEADS) for (let i=0;i<10000;i+=37) {
      const s = vectorSample(e,i,lead);
      assert.ok(Math.abs(s.projected-s.recorded)<1e-6);
      assert.ok(s.angle === null || Math.abs(s.angle)<=180);
    }
  }
  const flat = recording('asystole');
  assert.equal(vectorSample(flat,-5,'II').angle,null);
  assert.equal(vectorSample(flat,1e8,'II').i,9999);
  for (const id of ['asystole','af','vf-coarse','hyperk-severe']) assert.ok(!vectorWindows(recording(id)).includes(1));
  assert.ok(!vectorWindows(recording('normal',{heart:{p:{amplitude:0}}})).includes(1));
  assert.ok(!vectorWindows(recording('hyperk-sine')).includes(3));
  assert.ok(!vectorWindows(recording('vt')).includes(3));
  const paced = recording('paced-ddd');
  assert.ok(paced.sim.atrial.some(a=>a.kind==='paced' && a.waveDuration>=120));
  const wideP = recording('normal',{heart:{hypertrophy:{lae:true}}});
  const onset = wideP.sim.atrial.find(a=>a.t>=0).t;
  assert.equal(vectorWindows(wideP)[Math.round((onset+.125)*wideP.fs)],1);
});

test('age profiles: age-specific intervals and flags, reproducible settings and overriding explicit values', () => {
  for (const [age,qrs] of Object.entries({neonatal:50,infant:55,child:60,adolescent:70})) {
    const ecg = generateECG({ seed:7, physiology:{age} });
    const profile = ageProfiles[age], m = ecg.measurements;
    assert.equal(m.qrs,qrs);
    assert.equal(m.pr,profile.pr);
    assert.ok(Math.abs(m.ventricularRate-profile.rate)<3);
    const table = buildReport(ecg).sections.find(s => s.heading === 'Measurements').blocks[0];
    assert.equal(table.head[2],profile.label);
    for (const i of [0,1,2,3,7]) assert.equal(table.rows[i][3],'Normal');
    const html = renderReportHTML(ecg);
    assert.ok(html.includes(profile.label) && !/Typical adult range|Sinus tachycardia|Right axis deviation/.test(html));
    assert.ok(renderPDF(ecg).length>1000);
    assert.deepEqual(ecg.leads,generateECG(JSON.parse(JSON.stringify(ecg.spec))).leads);
  }
  const slow = recording('normal',{physiology:{age:'neonatal'},rhythm:{atrial:{rate:70}}});
  assert.equal(buildReport(slow).sections.find(s => s.heading === 'Measurements').blocks[0].rows[0][3],'Low');
  const flat = recording('asystole',{physiology:{age:'child'}});
  assert.equal(buildReport(flat).sections.find(s => s.heading === 'Measurements').blocks[0].rows[0][3],'No QRS complexes');
});

test('habitus, orientation and respiration modify the dipole consistently, keeping local terms intact', () => {
  const e = recording('normal');
  const slender = recording('normal',{physiology:{habitus:'slender'}});
  const broad = recording('normal',{physiology:{habitus:'broad'}});
  assert.ok(slender.measurements.qrsAxis > e.measurements.qrsAxis && broad.measurements.qrsAxis < e.measurements.qrsAxis);
  const resp = recording('normal',{physiology:{orientation:25,breathing:2,breaths:20}});
  assert.equal(resp.sim.segments[0].rhythm.atrial.respRate,20);
  assert.notDeepEqual(resp.leads.I,e.leads.I);
  assert.deepEqual(recording('normal',{physiology:{}}).leads,e.leads);
  const local = { leads:{ V1:2 } };
  orientComponents([local],{orientation:40},0);
  assert.deepEqual(local,{leads:{V1:2}});
  for (const physiology of [null,[],true,{bogus:1},{age:'baby'},{breathing:NaN},{breathing:-1},{orientation:91},{breaths:'20'},{breaths:15.5}]) {
    assert.throws(()=>checkSpec({physiology}), /physiology/);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { generateECG, checkSpec, PRESETS, resolveDisplay, renderSVG, renderPDF, renderReportHTML } from '../src/index.js';
import { recordingJSON } from '../src/export/json.js';
import { recordingCache } from '../src/runtime/recording.js';
import { simulationRunner, simulateMessage } from '../src/runtime/simulation.js';
import { leadLandmarks, getPreset, createECG } from '../src/index.js';
import { caseMetadata, savedPreset } from '../src/presets.js';
import { teachingMarks } from '../src/education/explanations.js';

test('all production modules are bundled once, imports resolve and simulation stays independent of presentation', async () => {
  const root = new URL('../',import.meta.url);
  const read = file=>readFileSync(new URL(file,root),'utf8');
  const bundle = [...read('scripts/build.mjs').split('];')[0].matchAll(/'((?:src|web)\/[\w./-]+\.js)'/g)].map(m=>m[1]);
  function modules(dir) {
    return readdirSync(new URL(dir,root),{withFileTypes:true}).flatMap(d=>{
      const name = dir+'/'+d.name;
      return d.isDirectory() ? modules(name) : name.endsWith('.js') ? [name] : [];
    });
  }
  assert.deepEqual(bundle.sort(),[...modules('src'),...modules('web')].sort());
  for (const file of bundle) {
    if (file.startsWith('src/')) await import(new URL(file,root));
    for (const [,dep] of read(file).matchAll(/^(?:import|export)\s*\{[^}]*\}\s*from\s*['"]([^'"]+)['"]/gm)) {
      const target=posix.join(posix.dirname(file),dep);
      assert.ok(bundle.includes(target),`${file} imports ${target}`);
      if (/^src\/(engine|measurements|validation)\//.test(file)) {
        assert.match(target,/^src\/(engine|measurements|validation)\//,file);
      }
    }
  }
});

test('recording export replays resolved defaults and samples', () => {
  const e = generateECG({seed:12});
  const replay = checkSpec(JSON.parse(recordingJSON(e,e.spec)));
  assert.deepEqual(replay,{seed:12,fs:1000,duration:10});
  assert.deepEqual(generateECG(replay).leads,e.leads);
});

test('stable preset ids, version-pinned reproduction and safe legacy or retired cases', () => {
  assert.equal(new Set(PRESETS.map(p=>p.id)).size,PRESETS.length);
  for (const p of PRESETS) {
    assert.ok(Number.isSafeInteger(p.version) && p.version>=1);
    assert.equal(savedPreset(p.id,p.version),p);
    assert.equal(caseMetadata(p,p.spec).presetVersion,p.version);
  }
  const {ecg,preset:p} = createECG({preset:'normal',presetVersion:1,seed:7});
  assert.equal(savedPreset(p.id),p);
  assert.equal(savedPreset(null),null);
  assert.throws(()=>createECG({preset:p.id,presetVersion:2}),/presetVersion/);
  for (const stale of [savedPreset('gone'),savedPreset(p.id,2)]) {
    assert.deepEqual(caseMetadata(stale,p.spec),{title:'Custom ECG'});
  }
  assert.equal(caseMetadata(p,{...p.spec,noise:false}).presetVersion,undefined);
  const meta = caseMetadata(p,ecg.spec);
  assert.match(renderReportHTML(ecg,meta),/normal v1/);
  const subject = Buffer.from(renderPDF(ecg,meta)).toString('latin1').match(/\/Subject <FEFF([\da-f]+)>/i)[1];
  assert.match(Buffer.from(subject,'hex').swap16().toString('utf16le'),/normal v1/);
  for (const presetVersion of [0,1.5]) assert.throws(()=>resolveDisplay({presetVersion}),/presetVersion/);
});

test('model landmarks link visible instants to events even for clipped or segmented beats', () => {
  const example = id=>generateECG({...getPreset(id).spec,seed:7});
  const types = e=>new Set(e.landmarks.map(m=>m.kind));
  for (const id of ['af','vf-coarse','asystole','flutter-2to1','hyperk-severe']) {
    assert.ok(!types(example(id)).has('P-onset'),id);
  }
  assert.ok(!types(example('vt')).has('T-end'));
  assert.ok(types(example('wpw')).has('Delta-centre'));
  const paced = types(example('paced-ddd'));
  assert.ok(paced.has('A-spike') && paced.has('V-spike'));
  const flat = generateECG({seed:7,heart:{p:{amplitude:0},t:{amplitude:0},u:{amplitude:0}}});
  assert.deepEqual(types(flat),new Set(['QRS-onset','J']));
  const local = generateECG({seed:7,heart:{u:{amplitude:0},extraComponents:[
    {type:'g',t:480,sl:15,sr:15,leads:{V1:.1},tag:'u'},
  ]}});
  assert.ok(types(local).has('U-centre'));
  const e = generateECG({seed:7,duration:4.067,fs:250,segments:[{duration:2},{rhythm:{atrial:{rate:95}}}]});
  assert.ok(e.landmarks.some(m=>m.seg===1));
  let last = 0;
  for (const m of e.landmarks) {
    assert.ok(m.t>=last && m.t<e.duration);
    last=m.t;
    assert.equal(m.sample,Math.min(e.leads.I.length-1,Math.round(m.t*e.fs)));
    const event = (m.source==='beats'?e.beats:e.sim[m.source])[m.eventIndex];
    assert.equal(m.seg,event.seg);
    if (m.kind==='J') assert.equal(m.t,event.t+event.qrsDuration/1000);
    if (m.kind==='P-end') assert.equal(m.t,event.t+event.waveDuration/1000);
  }
  for (const id of ['torsades','hyperk-sine','old-inferior','stemi-inferior']) {
    assert.ok(example(id).landmarks.length);
  }
});

test('observations match noisy samples and teaching marks, including inverted and flat leads', () => {
  const e = generateECG({seed:7,fs:250,noise:{muscle:.03},duration:4.067});
  assert.deepEqual(e.landmarks,generateECG({...e.spec,noise:false}).landmarks);
  assert.throws(()=>leadLandmarks(e,'V7'),/Unknown lead/);
  for (const lead of ['II','-II']) {
    const marks = teachingMarks(e,lead);
    const points = leadLandmarks(e,lead);
    assert.ok(points.some(m=>m.kind==='R') && points.some(m=>m.kind==='ST60'));
    for (const p of points) {
      assert.equal(p.mv,e.leads.II[p.sample]*(lead==='II'?1:-1));
      assert.ok(marks.some(m=>m.t===p.t && m.mv===p.mv));
    }
  }
  e.leads.II.fill(0);
  assert.ok(leadLandmarks(e,'II').every(p=>p.kind==='ST60' && p.delta===0));
});

test('transfer all lead buffers, surface engine errors and discard superseded generations', () => {
  const workers = [], results = [], errors = [];
  const runner = simulationRunner(()=>{
    const w = {jobs:[],postMessage(spec){this.jobs.push(spec);},terminate(){this.stopped=true;}};
    workers.push(w);
    return w;
  },e=>results.push(e),e=>errors.push(e.message));
  runner.run({seed:1});
  runner.invalidate();
  runner.run({seed:1});
  assert.equal(workers[0].jobs.length,1);
  runner.run({seed:2});
  assert.ok(workers[0].stopped);
  workers[0].onmessage({data:{}});
  workers[0].onerror();
  const reply = (data,transfer=[])=>{
    const copy = structuredClone(data,{transfer});
    if (data.ecg) {
      assert.equal(transfer.length,12);
      assert.equal(data.ecg.leads.I.byteLength,0);
    }
    workers[1].onmessage({data:copy});
  };
  simulateMessage(workers[1].jobs[0],reply);
  assert.deepEqual(results,[generateECG({seed:2})]);
  runner.run({duration:0});
  simulateMessage({duration:0},reply);
  assert.match(errors[0],/duration/);
  runner.run({seed:3});
  runner.invalidate();
  workers[1].onmessage({data:{}});
  runner.run({seed:4});
  workers[1].onmessageerror();
  assert.ok(workers[1].stopped);
  assert.deepEqual(results.map(e=>e.seed),[2,4]);
});

test('worker creation and delivery failures fall back without reviving invalid edits', () => {
  const results = [];
  const runner = simulationRunner(()=>{throw Error('blocked');},e=>results.push(e.seed),assert.fail);
  runner.run({seed:1});
  runner.run({seed:2});
  const worker = {postMessage(){},terminate(){}};
  const retired = simulationRunner(()=>worker,assert.fail,assert.fail);
  retired.run({seed:3});
  retired.invalidate();
  worker.onerror();
  const idle = simulationRunner(()=>worker,()=>{},assert.fail);
  idle.run({seed:4});
  worker.onmessage({data:{ecg:{}}});
  worker.onerror();
  assert.deepEqual(results,[1,2]);
});

test('one simulation for display changes; seed, signal and eviction invalidate the cache', () => {
  const cache = recordingCache();
  let calls = 0;
  function run(input) {
    const { spec,cached } = cache.prepare(input);
    if (cached) return cached;
    calls++;
    const result = generateECG(spec);
    cache.store(result);
    return result;
  }
  const input = {rhythm:{atrial:{rate:70}}};
  const first = run(input);
  assert.equal(input.seed,undefined);
  input.seed = first.seed;
  for (const options of [{gain:20},{theme:'blue'},{layout:'strip',speed:50}]) {
    assert.equal(run(input),first);
    assert.notEqual(renderSVG(first,options),renderSVG(first));
  }
  assert.throws(()=>run({...input,fs:NaN}),/fs/);
  assert.equal(run(input),first);
  assert.equal(calls,1);
  input.rhythm.atrial.rate++;
  assert.notDeepEqual(run(input).leads.II,first.leads.II);
  assert.notEqual(run({...input,seed:first.seed+1}).seed,first.seed);
  assert.notEqual(run(first.spec),first);
  assert.equal(calls,4);
});

test('resolve paper defaults and overrides without modifying the catalogue', () => {
  const before = JSON.stringify(PRESETS);
  for (const p of PRESETS) {
    const d = resolveDisplay({speed:undefined,gain:20},p.display);
    assert.equal(d.speed,p.display.speed ?? 25);
    assert.equal(d.gain,20);
    assert.deepEqual(d.stripLeads,p.display.stripLeads ?? p.display.rhythmLeads ?? ['II']);
    d.stripLeads.push('III');
  }
  assert.equal(JSON.stringify(PRESETS),before);
  assert.deepEqual(resolveDisplay().rhythmLeads,['II']);
  const opts = {layout:'strip',rhythmLeads:['-aVR'],header:'compact',theme:{trace:'#abc'},margin:0,
    notes:{summary:'case',features:['feature'],source:{url:'https://example.org',title:'test',license:'CC'}},
    generatedAt:new Date(),pdfBytes:new Uint8Array(),onCell(){}};
  assert.deepEqual(resolveDisplay(opts).stripLeads,['-aVR']);
  assert.match(renderReportHTML(generateECG({seed:7}),opts),/-aVR/);
  assert.equal(resolveDisplay({notes:false}).notes,false);
});

test('reject malformed rendering options before drawing any cells in every format', () => {
  const ecg = generateECG({seed:7});
  assert.throws(()=>renderSVG({...ecg,duration:600},{layout:'strip',stripLeads:['-II','I'],rowDuration:.1}),/10000 rows/);
  for (const options of [null,[],1,{gian:5},{theme:[]},{theme:{trace:'" onload="'}},{theme:{bad:'#abc'}},{theme:{bg:1}},
    {pageTheme:'night'},{margin:-1},{gain:Infinity},{rowDuration:0},{stripDuration:1001},{speed:'25'},
    {layout:'strip',stripLeads:[]},{rhythmLeads:1},{stripLeads:Array(25).fill('II')},{rhythmLeads:[null]},
    {stripLeads:['--II']},{header:1},{footer:1},{title:3},{onCell:true},{generatedAt:0},{generatedAt:new Date(NaN)},
    {pdfBytes:[]},{notes:true},{notes:[]},{notes:{summary:1}},{notes:{features:1}},{notes:{features:[0]}},
    ...[{}, {title:'a'}, {title:'a',url:'javascript:void(0)'}, {title:'a',url:'https://example.com',license:1}].map(source=>({notes:{source}}))]) {
    for (const draw of [renderSVG,renderPDF,renderReportHTML]) assert.throws(()=>draw(ecg,options),undefined,JSON.stringify(options));
  }
});

test('validate rhythm and heart fields in both global and segment overrides', () => {
  for (const {spec} of PRESETS) checkSpec(spec);
  const bad = [
    {heart:{qrs:{axis:null}}}, {heart:{conditions:{tca:1e10}}}, {heart:{conditions:{dextroAxis:361}}},
    {heart:{hypertrophy:{lvh:-1}}}, {heart:{conduction:{lafb:NaN}}}, {heart:{conduction:{lbbb:1}}},
    {heart:{t:{inverted:'no'}}}, {heart:{infarcts:[{territory:'anterior',pseudo:1}]}},
    ...[[0,0],[0,0,Infinity],{mv:NaN},{mv:1e8},{other:0},'60'].map(vector=>({heart:{st:{vector}}})),
    ...[{rsa:Infinity},{variability:-1},{exitBlock:1.5},{respRate:NaN},{fibFrequency:0},{flutterAmplitude:-1},
      {pause:{duration:0}},{pause:{probability:2}},{pause:{unknown:0}},{pause:false},{foci:[]},{foci:'a'},{foci:[NaN]}]
      .map(atrial=>({rhythm:{atrial}})),
    ...[{ratio:1.5},{cycle:2.5},{erp:-1},{increment:NaN},{dropProbability:2},{afIrregularity:100}]
      .map(av=>({rhythm:{av}})),
    ...[{runLength:Infinity},{runLength:1.5},{runRate:0},{coupling:-1},{focus:[]},{focus:{axis:40}},
      {focus:[{axis:1,anterior:0,width:-1}]},{focusAxis:361},{pAxis:null},{aberrancy:'yes'},{ensure:0}]
      .map(x=>({rhythm:{ectopy:[{type:'PVC',...x}]}})),
    {rhythm:{ventricular:{vfAmplitude:NaN}}},{rhythm:{pacing:{spikeAmplitude:-1}}},{rhythm:{escape:{retrogradeP:1}}},
  ];
  for (const input of bad) {
    assert.throws(()=>checkSpec(input),Error,JSON.stringify(input));
    assert.throws(()=>checkSpec({segments:[{},input]}),Error,JSON.stringify(input));
  }
  assert.throws(()=>checkSpec({fs:250.1}),/integer/);
  assert.throws(()=>generateECG({}, {includeVector:1}),/includeVector/);
  assert.throws(()=>checkSpec({segments:[null]}),/segment 1/);
  assert.throws(()=>checkSpec({segments:[{},{rhythm:{atrial:{rsa:2}}}]}),/segment 2 rhythm.atrial.rsa/);
  const focus = {axis:-45,anterior:0,width:180};
  const spec = {rhythm:{atrial:{foci:[-30,40],pause:{ensure:false}},ectopy:[{type:'PVC',focus,aberrancy:'auto'}]},
    heart:{conduction:{lafb:false},conditions:{dextroAxis:20},st:{vector:true}}};
  assert.deepEqual(checkSpec(spec),spec);
});

test('raw waves need finite timings, positive widths and a single valid output', () => {
  const g = {type:'g',t:45,sl:10,sr:20,v:[0,.1,0],tag:'custom',cusp:.2};
  const p = {type:'p',t0:70,t1:120,e0:3,e1:8,leads:{I:.1,II:.2}};
  const spec = extraComponents=>({heart:{extraComponents}});
  for (const x of [null,[],{...g,type:'x'},{...g,tag:1},{...g,sl:0},{...g,cusp:-1},{...g,t:NaN},
    {...g,v:[1,2]},{...p,t1:40},{...p,e0:-1},{...p,leads:{}},{...p,leads:{V7:.2}},
    {...p,leads:{II:Infinity}},{...p,v:g.v}]) assert.throws(()=>checkSpec(spec([x])),/extraComponents/);
  for (const x of [{},Array(129).fill(g)]) assert.throws(()=>checkSpec(spec(x)),/128/);
  const e = generateECG(spec([g,p]));
  for (const lead of Object.values(e.leads)) assert.ok(lead.every(Number.isFinite));
});

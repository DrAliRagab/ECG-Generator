import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { generateECG, checkSpec, PRESETS, resolveDisplay, renderSVG, renderPDF, renderReportHTML } from '../src/index.js';
import { recordingJSON } from '../src/export/json.js';
import { recordingCache } from '../src/runtime/recording.js';
import { simulationRunner, simulateMessage } from '../src/runtime/simulation.js';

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
  for (const options of [null,[],1,{theme:[]},{theme:{trace:'" onload="'}},{theme:{bad:'#abc'}},{theme:{bg:1}},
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

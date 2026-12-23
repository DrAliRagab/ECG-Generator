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

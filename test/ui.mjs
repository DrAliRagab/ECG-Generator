import test from 'node:test';
import assert from 'node:assert/strict';
import { editorLevel, editorModes, matchesSetting } from '../src/ui/settings.js';
import { libraryPage, rememberPreset, localList, thumbnailPath } from '../src/ui/library.js';
import { PRESETS, generateECG, renderSVG } from '../src/index.js';
import { editorHistory, editedKeys, resetKey, saveCase } from '../src/ui/history.js';
import { settingWarnings } from '../src/validation/consistency.js';

test('only the light red-grid paper uses the new white background; grid, ink and alternate styles persist', () => {
  const ecg = generateECG({seed:7});
  const svg = renderSVG(ecg);
  assert.match(svg,/<rect width="[^"]+" height="[^"]+" fill="#ffffff"/);
  assert.match(svg,/stroke="#f7c9c9" stroke-width="0.07"/);
  assert.match(svg,/stroke="#e88a8a" stroke-width="0.18"/);
  assert.match(svg,/<text [^>]*fill="#5a1d1d"/);
  assert.match(svg,/<polyline [^>]*stroke="#111111"/);
  assert.doesNotMatch(svg,/#fffafa/);
  assert.match(renderSVG(ecg,{paperStyle:'night'}),/fill="#262122"/);
  assert.match(renderSVG(ecg,{paperStyle:'grey'}),/fill="#c4c1bf"/);
  assert.match(renderSVG(ecg,{theme:'pink'}),/fill="#fff5f7"/);
});

test('settings guidance covers opposing conditions and inactive pacing without mutating the case', () => {
  const ecg = generateECG({seed:5,heart:{
    conduction:{rbbb:true,lbbb:true,lafb:true,lpfb:true,wpw:false},
    conditions:{hyperkalemia:1,hypokalemia:1,hypercalcemia:1,hypocalcemia:1}},
    rhythm:{pacing:{senseFailure:.5,captureFailure:.4},av:{block:'first'}},
    physiology:{preExciteEvery:3,blockRate:80,trackingLimit:120,pacingSite:'RVOT'}});
  const before = JSON.stringify([ecg.spec,ecg.sim]);
  const warnings = settingWarnings(ecg);
  assert.equal(warnings.length,11);
  for (const term of ['RBBB','LAFB','potassium','calcium','200 ms','Undersensing','Capture failure','ceiling','site','threshold','WPW']) {
    assert.ok(warnings.some(w=>w.includes(term)),term);
  }
  assert.equal(JSON.stringify([ecg.spec,ecg.sim]),before);
  const resolved = generateECG({physiology:{preExciteEvery:2,blockRate:90,trackingLimit:120,pacingSite:'RVOT'},
    rhythm:{pacing:{mode:'DDD',senseFailure:.2,captureFailure:.2}}});
  assert.deepEqual(settingWarnings(resolved),[]);
  assert.deepEqual(settingWarnings(generateECG({physiology:{age:'neonatal'},rhythm:{av:{block:'first'}}})),[]);
  assert.match(settingWarnings(generateECG({physiology:{preExciteEvery:2},rhythm:{atrial:{mechanism:'flutter'}}}))[0],/flutter/);
});

test('warnings use visible segments with inherited settings and respect explicit overrides', () => {
  const ecg = generateECG({duration:4,rhythm:{av:{block:'complete'},pacing:{mode:'AAI'}},
    segments:[{duration:2,rhythm:{pacing:{mode:'DDD'}}},{duration:3},{duration:1}]});
  assert.equal(settingWarnings(ecg).length,1);
  assert.match(settingWarnings(ecg)[0],/^Segment 2: Complete AV block/);
});

test('history snapshots are isolated, deduplicated, bounded and diverge on a new edit', () => {
  const h = editorHistory();
  assert.equal(h.move(-1),null);
  const first = {value:1};
  h.record(first); h.record(first);
  first.value=2; h.record(first);
  assert.equal(h.move(-1).value,1);
  assert.equal(h.canUndo,false);
  assert.equal(h.canRedo,true);
  assert.equal(h.move(1).value,2);
  h.move(-1); h.record({value:3});
  assert.equal(h.canRedo,false);
  for (let i=4;i<=60;i++) h.record({value:i});
  assert.equal(h.move(-50).value,10);
  assert.equal(h.canUndo,false);
});

test('individual resets preserve unrelated nested overrides and restore missing defaults', () => {
  const base = {a:{b:2,c:3},list:[1],same:1,old:{x:4},flag:false};
  const edit = {a:{b:5,c:3},list:[2],same:1,new:{y:4},flag:true};
  assert.deepEqual(editedKeys(base,edit),['a.b','list','old.x','flag','new.y']);
  const partial = resetKey(base,edit,'a.b');
  assert.deepEqual(partial.a,base.a);
  assert.equal(edit.a.b,5);
  assert.deepEqual(editedKeys(base,edit).reduce((x,k)=>resetKey(base,x,k),edit),base);
  assert.deepEqual(resetKey({a:{}},{a:{b:4}},'a.b'),{a:{}});
  assert.deepEqual(editedKeys({a:1},{a:{y:2}}),['a']);
});

test('saved case names are trimmed and never silently replace an existing case', () => {
  const items = saveCase([],'  Demo  ',{seed:5});
  assert.deepEqual(items,[{name:'Demo',caseData:{seed:5}}]);
  for (const name of [' ','a'.repeat(65),'DEMO']) assert.throws(()=>saveCase(items,name,{}));
  assert.equal(saveCase(items,'Follow-up',{}).length,2);
});

test('catalogue pagination, filters, recent order and every actual preview', () => {
  const all = [];
  for (let i=0;i<Math.ceil(PRESETS.length/12);i++) all.push(...libraryPage(PRESETS,null,'',i).entries);
  assert.deepEqual(all,PRESETS);
  for (const p of all) {
    const recording = generateECG({...p.spec,fs:250,seed:7,duration:4});
    assert.deepEqual(settingWarnings(recording),[],p.id);
    const path = thumbnailPath(recording.leads.II);
    assert.match(path,/^M0 \d+.*L239 \d+/);
    assert.doesNotMatch(path,/NaN|Infinity/);
  }
  const [a,b] = PRESETS;
  assert.deepEqual(libraryPage(PRESETS,[b.id,'bad',a.id],a.category,80).entries,[b,a].filter(p=>p.category===a.category));
  assert.equal(libraryPage([],[],null,-2).index,0);
  assert.deepEqual(rememberPreset(['a','b'],'b'),['b','a']);
  assert.equal(rememberPreset(all.map(p=>p.id),'new').length,20);
});

test('browser lists reject corrupt entries and retain session data if writes fail', () => {
  let value = null;
  const store = ()=>({getItem:()=>value,setItem:(_,v)=>{value=v;}});
  const list = ()=>localList('key',x=>x==='a',store);
  assert.deepEqual(list().items,[]);
  list().replace(['a','bad']);
  assert.deepEqual(list().items,['a']);
  value = '{';
  assert.equal(list().persistent,false);
  const blocked = localList('x',Boolean,()=>{throw Error();});
  blocked.replace(['b']);
  assert.deepEqual(blocked.items,['b']);
  assert.equal(blocked.persistent,false);
});

test('progressive disclosure and multiword setting search', () => {
  assert.deepEqual(editorModes,['Basic','Intermediate','Advanced']);
  assert.equal(editorLevel('Display','layout'),0);
  assert.equal(editorLevel('Display','title'),1);
  assert.equal(editorLevel('Display','heart.qrs.rotation'),2);
  assert.equal(editorLevel('JSON spec (advanced)','btnApplyJson'),2);
  assert.ok(matchesSetting('Atrial rate (bpm)','  BPM atrial '));
  assert.ok(!matchesSetting('Atrial rate (bpm)','rate ventricular'));
});

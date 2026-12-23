import test from 'node:test';
import assert from 'node:assert/strict';
import { editorLevel, editorModes, matchesSetting } from '../src/ui-settings.js';
import { libraryPage, rememberPreset, localList, thumbnailPath } from '../src/ui-library.js';
import { PRESETS, generateECG } from '../src/index.js';

test('catalogue pagination, filters, recent order and every actual preview', () => {
  const all = [];
  for (let i=0;i<Math.ceil(PRESETS.length/12);i++) all.push(...libraryPage(PRESETS,null,'',i).entries);
  assert.deepEqual(all,PRESETS);
  for (const p of all) {
    const path = thumbnailPath(generateECG({...p.spec,fs:250,seed:7,duration:4}).leads.II);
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

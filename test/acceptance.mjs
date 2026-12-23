import test from 'node:test';
import assert from 'node:assert/strict';
import { generateECG, getPreset, PRESETS } from '../src/index.js';
import { criteria, checkTeachingCase } from './quality/criteria.mjs';

const sample = id=>generateECG({...getPreset(id).spec,seed:7});

test('each preset has its own teaching requirement and meets it at seed 7',()=>{
  assert.deepEqual(Object.keys(criteria).sort(),PRESETS.map(p=>p.id).sort());
  const errors=[];
  for (const p of PRESETS) {
    try { checkTeachingCase(p,sample(p.id)); }
    catch (e) { errors.push(e.message); }
  }
  assert.equal(errors.length,0,errors.join('\n'));
});

test('criteria reject missing features even when preset identity is retained',()=>{
  const reject=(id,ecg,display=getPreset(id).display)=>assert.throws(
    ()=>checkTeachingCase({...getPreset(id),display},ecg),new RegExp(`${id} seed 7: missing`));
  const multi=sample('pvc-multifocal');
  for (const samples of Object.values(multi.leads)) samples.fill(0);
  reject('pvc-multifocal',multi);
  const block=sample('wenckebach');
  block.sim.atrial.forEach(p=>{ if(p.conducted) p.pr=180; });
  reject('wenckebach',block);
  for (const id of ['chb-narrow','chb-wide']) {
    const e=sample(id);
    e.sim.atrial.forEach(p=>{p.conducted=true;});
    reject(id,e);
  }
  const epsilon=sample('epsilon-wave');
  reject('epsilon-wave',epsilon,{layout:'strip',stripLeads:['II'],speed:50});
  epsilon.leads.V1.fill(0);
  reject('epsilon-wave',epsilon);
  reject('pvc-bigeminy',sample('pvc-trigeminy'));
  reject('pacing-fail-capture',sample('paced-ddd'));
  reject('pacing-fail-sense',sample('paced-ddd'));
  reject('tremor',sample('normal'));
  reject('prwp',sample('normal'));
});

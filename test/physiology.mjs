import test from 'node:test';
import assert from 'node:assert/strict';
import { generateECG, getPreset, LEADS, checkSpec, buildReport, renderReportHTML, renderPDF } from '../src/index.js';
import { hexAxes, vectorView, vectorWindows, vectorSample } from '../src/phys-vector.js';

const recording = (id, extras = {}) => generateECG({ ...getPreset(id).spec, seed: 7, ...extras }, { includeVector:true });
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
});

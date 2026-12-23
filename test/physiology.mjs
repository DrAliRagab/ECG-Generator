import test from 'node:test';
import assert from 'node:assert/strict';
import { generateECG, getPreset, LEADS, checkSpec, buildReport, renderReportHTML, renderPDF } from '../src/index.js';
import { hexAxes, vectorView, vectorWindows, vectorSample } from '../src/phys-vector.js';
import { ageProfiles, orientComponents } from '../src/phys-profile.js';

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
  assert.ok(!vectorWindows(recording('vt')).includes(3));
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

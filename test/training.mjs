import test from 'node:test';
import assert from 'node:assert/strict';
import { generateECG, renderSVG, getPreset } from '../src/index.js';
import { calipers, marchingTicks, paperCell } from '../src/render/annotations.js';
import { quizDeck, quizQuestion, quizTopics } from '../src/education/quiz.js';
import { quizMark, quizReview, quizSeconds } from '../src/education/scoring.js';
import { monitorEvents, monitorStatus } from '../src/render/monitor.js';
import { monitorCSV } from '../src/export/csv.js';
import { timelineSpec, scenarios, editTimeline } from '../src/education/scenarios.js';
import { segmentMeasurements } from '../src/measurements/intervals.js';
import { teachingMarks, placeMarks } from '../src/education/explanations.js';
import { comparisonCases, comparisonRows, comparisonWindow, teachingPairs } from '../src/education/compare.js';

const sampleCase = id => generateECG({ ...getPreset(id).spec, seed: 7 });
test('all nine comparisons use common background, preserve pathology and never edit the original', () => {
  const original = generateECG({seed:7,fs:500,heart:{qrs:{axis:44,amplitude:1.2}}});
  const before = JSON.stringify(original.spec);
  assert.equal(teachingPairs.length,9);
  for (const pair of teachingPairs) {
    const [a,b] = comparisonCases(original, pair,[7,42],true,true);
    assert.equal(a.seed,b.seed);
    assert.equal(a.fs,500);
    assert.equal(b.fs,500);
    assert.equal(a.spec.heart.qrs.amplitude,1.2);
    assert.equal(b.spec.heart.qrs.axis,pair[1] === 'lbbb' ? 15 : 44);
    assert.notDeepEqual(a.leads,b.leads);
  }
  const [a,b] = comparisonCases(original,['','normal'],[7,42],false,false);
  assert.equal(b.seed,42);
  assert.equal(b.fs,1000);
  assert.deepEqual(a.leads,original.leads);
  const segmented = generateECG({ seed: 7, duration: 4, segments: [{ duration: 2, heart: { qrs: { axis: -40 } } }, { duration: 2 }] });
  const [unchanged] = comparisonCases(segmented,[''],[7],true,true);
  assert.deepEqual(unchanged.leads,segmented.leads);
  assert.equal(JSON.stringify(original.spec),before);
  assert.deepEqual(comparisonWindow(a,a,'II',2,5,0.1).changed,[]);
});
test('comparison interpolates voltage, clips duration and splits highlights at threshold crossings', () => {
  const a = {duration:2,fs:2,leads:{I:[0,1,2,3]}};
  const b = {duration:1,fs:4,leads:{I:[0,1,2,1.5]}};
  const w = comparisonWindow(a,b,'I',2,5,0.1);
  assert.equal(w.start,0);
  assert.deepEqual([...w.traces[0]],[0,0.5,1,1.5]);
  assert.deepEqual(w.changed,[{start:0.25,end:0.75}]);
  const rows = comparisonRows({pr:160,qrsAxis:175,qtc:410,qtcFormula:'bazett'}, {pr:null,qrsAxis:-175,qtc:411,qtcFormula:'hodges'});
  assert.equal(rows.find(r=>r.key==='pr').delta,null);
  assert.equal(rows.find(r=>r.key==='qtc').delta,null);
  assert.equal(rows.find(r=>r.key==='qrsAxis').delta,10);
});
test('Wenckebach PR progression, blocked impulses and wrap boundaries', () => {
  const e = sampleCase('wenckebach');
  const marks = teachingMarks(e,'II');
  const bars = marks.filter(m => m.end > m.t);
  assert.deepEqual(bars.slice(0,4).map(m => m.label), ['180 ms','290 ms','345 ms','180 ms']);
  assert.ok(marks.some(m => m.label === 'P×' && m.t > bars[2].end && m.t < bars[3].t));
  const cell = { x: 10, right: 15, t0: 0, t1: 0.2, gain: 10, speed: 25, base: 20 };
  const clipped = placeMarks([cell], [...marks, {t:0.2}]);
  assert.equal(clipped.length,2);
  assert.equal(clipped[1].endX,15);
  assert.ok(clipped.every(m => m.x >= 10 && m.x < 15));
});
test('explanations come from visible lead samples, components, conduction and pacing', () => {
  for (const id of ['af','vf-coarse','asystole','hyperk-severe','flutter-2to1']) {
    assert.ok(!teachingMarks(sampleCase(id),'II').some(m => m.group === 'P / PR'));
  }
  for (const [preset,expected] of [
    ['normal',['P','R','S','T','U','J','ST']], ['old-inferior',['Q']], ['wpw',['Delta']], ['pvc-bigeminy',['PVC','Pause']],
    ['paced-ddd',['A spike','V spike']], ['vt-slow-capture',['Capture','Fusion']],
    ['stemi-inferior',['ST ↑']], ['hypok',['ST ↓']],
  ]) {
    const marks = teachingMarks(sampleCase(preset),'II');
    for (const label of expected) assert.ok(marks.some(m => m.label === label), `${preset}: ${label}`);
  }
  for (const [id,why] of [['chb-narrow','AV dissociation'],['old-inferior','pathological Q'],['pacing-fail-capture','No paced activation']]) {
    assert.ok(teachingMarks(sampleCase(id),'II').some(m => m.why.includes(why)), id);
  }
  const e = sampleCase('normal');
  assert.ok(!teachingMarks(e,'II').some(m => ['Q','ST ↑','ST ↓'].includes(m.label)));
  for (const lead of ['aVR','-aVR']) {
    const j = teachingMarks(e,lead).find(m => m.label === 'J');
    assert.equal(j.mv,e.leads.aVR[Math.round(e.fs*j.t)] * (lead[0] === '-' ? -1 : 1));
  }
});
test('timeline operations, duration validation and independent duplicate edits', () => {
  const rows = [{id:'af',duration:3},{id:'normal',duration:5}];
  assert.deepEqual(editTimeline(rows,0,'Earlier'), rows);
  assert.deepEqual(editTimeline(rows,0,'Later'), rows.slice().reverse());
  assert.deepEqual(editTimeline(rows,1,'Earlier'), rows.slice().reverse());
  const dup = editTimeline(rows,0,'Duplicate');
  dup[0].duration = 20;
  assert.equal(dup[1].duration,3);
  assert.deepEqual(editTimeline(dup,0,'Delete'), rows);
  for (const duration of [NaN,0,-1,1.25,121]) assert.throws(() => timelineSpec([{id:'normal',duration}]), /second/);
  assert.throws(() => timelineSpec([]), /Add/);
  assert.throws(() => timelineSpec([{ id: 'vt-to-vf' }]), /Unsupported/);
});
test('seven scenarios: matching duration, half-open boundaries, model measurements and exact replay', () => {
  assert.equal(Object.keys(scenarios).length, 7);
  for (const ids of Object.values(scenarios)) {
    const spec = timelineSpec(ids.map(id => ({id,duration:6})),7);
    const ecg = generateECG(spec);
    const metrics = segmentMeasurements(ecg);
    assert.equal(ecg.leads.II.length,ids.length * 6000);
    assert.deepEqual(ecg.leads.II,generateECG(JSON.parse(JSON.stringify(spec))).leads.II);
    ids.forEach((id,i) => {
      assert.equal(monitorStatus(ecg,i * 6).segment,i);
      assert.equal(Object.values(metrics[i].beatCounts).reduce((a,b) => a+b,0),ecg.beats.filter(v => v.t>=i*6 && v.t<(i+1)*6).length);
      if (id === 'vf-coarse') assert.equal(metrics[i].ventricularRate,null);
      if (id === 'normal') assert.equal(metrics[i].pr,160);
      if (id === 'af') assert.equal(metrics[i].pr,null);
    });
  }
});
test('monitor: beat sounds once across loop boundaries, no warmup events, CSV follows samples', () => {
  const ecg = sampleCase('normal');
  const events = monitorEvents(ecg, 0, 10);
  assert.equal(events.length, ecg.measurements.beatCounts.conducted);
  assert.deepEqual(monitorEvents(ecg, events[0], events[1]), [events[1]]);
  assert.deepEqual(monitorEvents(ecg, 9, 21), [0,10,20].flatMap(offset => events.map(t => t + offset)).filter(t => t > 9 && t <= 21));
  const csv = monitorCSV(ecg, ['I','II'], 9.999, 10.001).split('\n');
  assert.equal(csv[0], 'elapsed_s,I,II');
  assert.equal(csv[2], `0.001000,${ecg.leads.I[0]},${ecg.leads.II[0]}`);
});
test('monitor: rate and rhythm alarms clear at restart', () => {
  for (const [id,alarm] of [['normal',''],['vf-coarse','Disorganised'],['v-flutter','Disorganised'],['vt','High'],['asystole','No QRS'],['chb-wide','Low']]) {
    const ecg = sampleCase(id);
    assert.ok(monitorStatus(ecg, 6).alarm.startsWith(alarm), id);
    assert.equal(monitorStatus(ecg, 10).rate, null);
  }
  assert.equal(monitorStatus(sampleCase('normal'), 5).alarm, '');
  assert.equal(monitorStatus(generateECG({ seed:7, physiology:{age:'infant'} }),5).alarm,'');
});
test('quiz bank: unique options, generated numeric keys, grading and complete interpretations', () => {
  assert.equal(quizTopics.length, 11);
  for (const advanced of [true, false]) for (const topic of quizTopics) {
    const cards = quizDeck(topic, advanced, 6, {}, 10, () => 0.37);
    for (const [i, card] of cards.entries()) {
      const { fields, ecg } = quizQuestion({ ...card, seed: i }, advanced, () => 0.47);
      assert.equal(fields.length, topic === 'Full interpretation' ? 7 : 1);
      assert.ok(quizMark(fields, fields.map(f => f.answers.at(-1).toUpperCase())).every(Boolean));
      assert.ok(!quizMark(fields, fields.map(() => '')).some(Boolean));
      for (const f of fields) {
        assert.equal(f.options.length, new Set(f.options).size);
        assert.ok(f.options.includes(f.answers[0]));
        assert.equal(f.options.filter(s => quizMark([f], [s])[0]).length, 1);
        if (f.tolerance) {
          assert.ok(Object.values(ecg.measurements).includes(Number(f.answers[0])));
          assert.ok(quizMark([f], [String(Number(f.answers[0]) + f.tolerance)])[0]);
        }
      }
    }
  }
});
test('timed quiz and overdue scheduling use absolute deadlines', () => {
  const now = 2000000;
  const history = { 'Rhythm:af': { due: 10 }, 'Rhythm:normal': { due: now + 50 } };
  const cards = quizDeck('Mixed', true, 68, history, now, () => 0.2);
  assert.equal(cards[0].id, 'af');
  assert.equal(cards.at(-1).key, 'Rhythm:normal');
  assert.deepEqual(quizReview(null,false,now), { streak: 0, due: now + 600000 });
  assert.equal(quizReview({streak: 10},true,now).due, now + 30 * 86400000);
  assert.equal(quizReview(undefined,true,now).streak, 1);
  assert.deepEqual([null, now - 1, now + 1001].map(t => quizSeconds(t,now)), [null,0,2]);
});
test('calipers use the same coordinates as every layout, including wrapped rows', () => {
  const ecg = sampleCase('normal');
  for (const layout of ['3x4','cabrera','6x2','12x1','strip']) {
    const cells = [];
    const opts = { layout, rowDuration: 4, speed: 50, gain: 20 };
    assert.equal(renderSVG(ecg, { ...opts, onCell: c => cells.push(c) }), renderSVG(ecg, opts));
    for (const c of cells) {
      assert.equal(paperCell(cells, { x: c.x + 1, y: c.base }), c);
      assert.equal(c.right - c.x, (c.t1 - c.t0) * 50);
    }
    assert.equal(paperCell(cells, { x: 1, y: 1 }), undefined);
    if (layout === 'strip') assert.deepEqual(cells.map(c => c.t0), [0,4,8]);
  }
});

test('time, voltage, rate, QT corrections, reversed and zero intervals and marching bounds', () => {
  const c = { speed: 25, gain: 10, x: 2, right: 32 };
  const a = { x: 25, y: 10 }, b = { x: 15, y: 20 };
  assert.deepEqual(calipers(c, a, b, 1000, 'bazett'), { width: 10, height: 10, ms: 400, mv: 1, bpm: 150, qtc: 400 });
  for (const [formula, value] of Object.entries({ bazett: 566, fridericia: 504, hodges: 505, framingham: 477 })) {
    assert.equal(Math.round(calipers(c, b, a, 500, formula).qtc), value);
  }
  assert.equal(calipers(c, a, a).bpm, null);
  for (const rr of [0, 2501]) assert.equal(calipers(c, a, b, rr).qtc, null);
  assert.deepEqual(marchingTicks(c, 25, 15), [5,15,25]);
  assert.deepEqual(marchingTicks(c, 25, 25), []);
});

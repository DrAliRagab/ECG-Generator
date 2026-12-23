import test from 'node:test';
import assert from 'node:assert/strict';
import { generateECG, renderSVG, getPreset } from '../src/index.js';
import { calipers, marchingTicks, paperCell } from '../src/training-measure.js';
import { quizDeck, quizQuestion, quizTopics, quizMark, quizReview, quizSeconds } from '../src/training-quiz.js';
import { monitorEvents, monitorStatus, monitorCSV } from '../src/training-monitor.js';

const sampleCase = id => generateECG({ ...getPreset(id).spec, seed: 7 });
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
});
test('quiz bank: unique options, generated numeric keys, grading and complete interpretations', () => {
  assert.equal(quizTopics.length, 10);
  for (const advanced of [true, false]) for (const topic of quizTopics) {
    const cards = quizDeck(topic, advanced, 6, {}, 10);
    for (const [i, card] of cards.entries()) {
      const { fields, ecg } = quizQuestion({ ...card, seed: i }, advanced);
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
  const cards = quizDeck('Mixed', true, 58, history, now, () => 0.2);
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

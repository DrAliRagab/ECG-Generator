import test from 'node:test';
import assert from 'node:assert/strict';
import { generateECG, renderSVG, getPreset } from '../src/index.js';
import { calipers, marchingTicks, paperCell } from '../src/training-measure.js';

const sampleCase = id => generateECG({ ...getPreset(id).spec, seed: 7 });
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

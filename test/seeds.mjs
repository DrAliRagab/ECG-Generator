import assert from 'node:assert/strict';
import { PRESETS, generateECG } from '../src/index.js';
import { checkTeachingCase } from './quality/criteria.mjs';

const args=process.argv.slice(2);
const seeds=args.length ? args.map(Number) : [1,2,3,5,7,11,18,21,23,29,42,43,46,77,100];
assert.ok(seeds.every(s=>Number.isSafeInteger(s) && s>=0),'Use non-negative integer seeds');
let failed=0;
for (const p of PRESETS) {
  for (const seed of seeds) {
    try {
      const ecg=generateECG({...p.spec,seed});
      checkTeachingCase(p,ecg);
    } catch (error) {
      console.error(`${p.id} (${seed}): ${error.message}`);
      failed++;
    }
  }
}
console.log(`${PRESETS.length} presets × ${seeds.length} seeds = ${PRESETS.length*seeds.length} recordings; ${failed} failures`);
if (failed) process.exitCode=1;

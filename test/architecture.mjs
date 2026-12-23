import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { generateECG, checkSpec } from '../src/index.js';
import { recordingJSON } from '../src/export/json.js';

test('all production modules are bundled once, imports resolve and simulation stays independent of presentation', async () => {
  const root = new URL('../',import.meta.url);
  const read = file=>readFileSync(new URL(file,root),'utf8');
  const bundle = [...read('scripts/build.mjs').matchAll(/'((?:src|web)\/[\w./-]+\.js)'/g)].map(m=>m[1]);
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

// Compare drawing instructions directly, including every trace point. This
// avoids OS font and anti-aliasing differences when running CI across platforms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createECG } from '../src/index.js';

const cases = {
  normal: {},
  'stemi-inferior': {layout:'cabrera'},
  'paced-ddd': {layout:'6x2',gain:5},
  lbbb: {layout:'12x1',paperStyle:'grey'},
  'epsilon-wave': {},
  'vt-to-vf': {theme:'monitor'},
  wenckebach: {stripLeads:['II','V1'],paperStyle:'night',rowDuration:5},
};
const references = new URL('./references/',import.meta.url);
const failures = new URL('../out/visual/',import.meta.url);
const draw = preset=>createECG({preset,seed:7,notes:false,...cases[preset]}).svg;

function difference(expected,actual) {
  if (expected===actual) return '';
  let i=0;
  while (expected[i]===actual[i]) i++;
  const excerpt = text=>text.slice(Math.max(0,i-16),i+40);
  return `SVG changed at character ${i}: ${excerpt(expected)} → ${excerpt(actual)}`;
}

if (process.argv[2]==='--capture') {
  const id = process.argv[3];
  assert.ok(Object.hasOwn(cases,id),'Specify exactly one visual case to capture');
  mkdirSync(references,{recursive:true});
  writeFileSync(new URL(id+'.svg',references),draw(id)+'\n');
} else {
  for (const id of Object.keys(cases)) test(`visual reference: ${id}`,()=>{
    const expected=readFileSync(new URL(id+'.svg',references),'utf8').replace(/\r\n/g,'\n').trimEnd();
    const actual=draw(id);
    const diff=difference(expected,actual);
    if (diff) {
      mkdirSync(failures,{recursive:true});
      writeFileSync(new URL(id+'.svg',failures),actual);
      assert.fail(`${diff}\nCompare test/references/${id}.svg with out/visual/${id}.svg`);
    }
  });
  test('visual checks detect changes to the grid and sampled trace',()=>{
    const image=draw('normal');
    assert.ok(difference(image,image.replace('#e88a8a','#000000')));
    assert.ok(difference(image,image.replace(/points="(\d+\.\d+),[\d.]+ /,'points="$1,0 ')));
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createECG, getPreset, PRESETS, renderPDF, renderPDFCollection } from '../src/index.js';
import { caseMetadata } from '../src/presets.js';
import { engineRevision, reviewTarget, reviewReference, readReviews, reviewStatus, recordReview } from '../scripts/quality/reviews.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const engine=engineRevision(join(root,'src'));
const normal=getPreset('normal');
const target=reviewTarget(normal,engine,7);
const decision={reviewer:'Test fixture',date:'2025-01-02',decision:'approved',accuracy:4,
  feedback:'Fixture only',limitations:'Synthetic recording'};
const record={...target,...decision};
function temp(t) {
  const dir=mkdtempSync(join(tmpdir(),'ecg-reviews-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  return dir;
}

test('latest decision is scoped to its version, engine, teaching content and seed',t=>{
  const dir=temp(t);
  const write=r=>recordReview(dir,r,PRESETS,engine);
  assert.deepEqual(reviewStatus(readReviews(dir),normal,engine),{status:'unreviewed'});
  const first=write(record);
  const original=readFileSync(first);
  const history=readReviews(dir);
  assert.deepEqual(reviewStatus(history,normal,engine),{status:'approved',latest:record});
  assert.equal(reviewStatus(history,getPreset('af'),engine).status,'unreviewed');
  for (const change of [{version:normal.version+1},{summary:'Edited'},{display:{gain:20}},{spec:{duration:3}}]) {
    assert.equal(reviewStatus(history,{...normal,...change},engine).status,'needs-re-review');
  }
  assert.equal(reviewStatus(history,normal,'0'.repeat(64)).status,'needs-re-review');
  assert.throws(()=>write(record),/Duplicate/);
  assert.throws(()=>write({...record,date:'2024-12-31'}),/Out-of-order/);
  for (const change of [{presetId:'retired'},{presetVersion:2},{seed:18},{engine:'a'.repeat(64)},{caseRevision:'b'.repeat(64)}]) {
    assert.throws(()=>write({...record,...change}),/Stale/);
  }
  for (const outcome of ['changes-requested','rejected']) {
    write({...record,decision:outcome,accuracy:2});
    assert.equal(reviewStatus(readReviews(dir),normal,engine).status,outcome);
  }
  assert.equal(readReviews(dir).length,3);
  assert.deepEqual(readFileSync(first),original);
});

test('invalid and incomplete records fail closed on submission and on disk',t=>{
  const dir=temp(t);
  assert.throws(()=>reviewTarget(normal,engine,-1),/seed/);
  assert.throws(()=>reviewTarget(normal,engine,1.5),/seed/);
  for (const patch of [{reviewer:''},{feedback:' '},{limitations:[]},{date:'2025-02-30'},{date:'never'},
    {date:'2999-12-31'},{accuracy:0},{accuracy:6},{accuracy:1.1},{decision:'maybe'},{extra:'field'},
    {presetId:'bad id'},{presetVersion:0},{presetVersion:'1'},{seed:-1},{seed:.5},{caseRevision:'abc'}]) {
    assert.throws(()=>recordReview(dir,{...record,...patch},PRESETS,engine));
  }
  assert.throws(()=>recordReview(dir,null,PRESETS,engine),/record/);
  assert.deepEqual(readReviews(dir),[]);
  writeFileSync(join(dir,'000002.json'),JSON.stringify(record));
  assert.throws(()=>readReviews(dir),/misnumbered/);
  writeFileSync(join(dir,'000001.json'),'{}');
  assert.throws(()=>readReviews(dir),/reviewer/);
});

test('PDF sheets identify each case, keep comments and limitations separate and start undecided',()=>{
  const items=['normal','af-slow'].map(id=>{
    const {ecg,spec,preset}=createECG({preset:id,seed:7});
    const reviewReferenceText=reviewReference(reviewTarget(preset,engine,7));
    return {ecg,opts:{...caseMetadata(preset,spec),spec,reviewReference:reviewReferenceText}};
  });
  const pdf=Buffer.from(renderPDFCollection(items,{reviewSheet:true})).toString('latin1');
  const names=[...pdf.matchAll(/\/T \((ecg\d+_\w+)\)/g)].map(m=>m[1]);
  assert.equal(new Set(names).size,names.length);
  for (const [i,{opts}] of items.entries()) {
    const pre=`ecg${i+1}_`;
    assert.ok(pdf.includes(`${opts.presetId} v${opts.presetVersion} · seed 7 · ${opts.reviewReference}`));
    for (const field of ['reviewer','date','comments','limitations']) assert.ok(names.includes(pre+field));
    for (const [field,count] of [['accuracy',5],['decision',3]]) {
      const group=pdf.split(`/T (${pre+field}) /V /Off /Kids [`)[1].split(']')[0];
      assert.equal(group.match(/ 0 R/g).length,count);
    }
  }
  const untracked=Buffer.from(renderPDF(items[0].ecg,{reviewSheet:true})).toString('latin1');
  assert.match(untracked,/custom · seed 7 · Feedback only/);
});

test('CLI pairs a PDF with a blank decision, records it once and flags an engine edit',t=>{
  // Exercise the CLI in an isolated checkout. Never create fixture decisions in reviews/.
  const dir=temp(t);
  for (const file of ['src','package.json','scripts/quality','scripts/review.mjs']) {
    cpSync(join(root,file),join(dir,file),{recursive:true});
  }
  mkdirSync(join(dir,'reviews'));
  const run=(...args)=>execFileSync(process.execPath,['scripts/review.mjs',...args],
    {cwd:dir,encoding:'utf8',stdio:'pipe'});
  assert.match(run('status','--summary'),new RegExp(`"unreviewed":${PRESETS.length}`));
  run('prepare','normal');
  const out=join(dir,'out','reviews');
  const [json,pdf]=readdirSync(out).sort().map(name=>join(out,name));
  const draft=JSON.parse(readFileSync(json));
  assert.equal(draft.engine,engine);
  assert.equal(draft.decision,'');
  assert.ok(readFileSync(pdf,'latin1').includes(reviewReference(target)));
  assert.throws(()=>run('record',json),/Missing reviewer/);
  writeFileSync(json,JSON.stringify({...draft,...decision}));
  assert.throws(()=>run('prepare','normal'),/EEXIST/);
  run('record',json);
  assert.match(run(),/normal v1: approved/);
  assert.deepEqual(JSON.parse(run('history','normal')),[record]);
  const path=join(dir,'src','engine','rhythm.js');
  const source=readFileSync(path,'utf8');
  writeFileSync(path,source.replace(/\r?\n/g,'\r\n'));
  assert.equal(engineRevision(join(dir,'src')),engine);
  writeFileSync(path,source+'\n// changed\n');
  assert.match(run('status','--summary'),/normal v1: needs-re-review/);
  const nested=join(dir,'src','engine','nested');
  mkdirSync(nested);
  const before=engineRevision(join(dir,'src'));
  writeFileSync(join(nested,'notes.md'),'ignored');
  assert.equal(engineRevision(join(dir,'src')),before);
  writeFileSync(join(nested,'added.js'),'');
  assert.notEqual(engineRevision(join(dir,'src')),before);
});

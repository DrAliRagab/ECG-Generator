import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Recompute on every invocation, including in dirty worktrees and archives.
// Each preset's resolved data is fingerprinted separately from shared logic.
export function engineRevision(src) {
  const sources=['index.js'];
  function visit(dir) {
    for (const entry of readdirSync(join(src,dir),{withFileTypes:true})) {
      const path=dir+'/'+entry.name;
      if (entry.isDirectory()) visit(path);
      else if (entry.name.endsWith('.js')) sources.push(path);
    }
  }
  for (const dir of ['engine','measurements','validation','render','export']) visit(dir);
  return digest(sources.sort().map(path=>[path,readFileSync(join(src,path),'utf8').replace(/\r\n/g,'\n')]));
}

export function reviewTarget(preset,engine,seed) {
  if (!Number.isSafeInteger(seed) || seed<0) throw Error('Invalid review seed');
  return {
    presetId:preset.id, presetVersion:preset.version, seed, engine,
    caseRevision:digest({preset,engine,seed}),
  };
}

export function reviewReference(target) {
  return `Engine ${target.engine.slice(0,12)} / case ${target.caseRevision.slice(0,12)}`;
}

function validate(record) {
  if (!record || typeof record!=='object') throw Error('Expected a review record');
  for (const field of ['reviewer','feedback','limitations','presetId','date','engine','caseRevision']) {
    if (typeof record[field]!=='string' || !record[field].trim()) throw Error(`Missing ${field}`);
  }
  if (!/^[a-z0-9-]+$/.test(record.presetId) || !Number.isSafeInteger(record.presetVersion) ||
      record.presetVersion<1 || !Number.isSafeInteger(record.seed) || record.seed<0 ||
      ![record.engine,record.caseRevision].every(v=>/^[a-f0-9]{64}$/.test(v))) throw Error('Invalid review target');
  const date=new Date(record.date);
  if (!Number.isFinite(+date) || date.toISOString().slice(0,10)!==record.date || date>Date.now()) {
    throw Error('Use a real review date, YYYY-MM-DD, no later than today (UTC)');
  }
  if (!['approved','changes-requested','rejected'].includes(record.decision)) throw Error('Invalid decision');
  if (!Number.isInteger(record.accuracy) || record.accuracy<1 || record.accuracy>5) throw Error('Invalid accuracy (1-5)');
  if (Object.keys(record).length!==11) throw Error('Unexpected review fields');
}

function checkNext(history,record) {
  validate(record);
  const prior=history.filter(r=>r.presetId===record.presetId);
  if (prior.length && prior.at(-1).date>record.date) throw Error('Out-of-order review date');
  if (prior.some(r=>Object.keys(r).every(k=>r[k]===record[k]))) throw Error('Duplicate review');
}

export function readReviews(dir) {
  const history=[];
  for (const name of readdirSync(dir).filter(s=>s.endsWith('.json')).sort()) {
    if (name!==filename(history.length+1)) throw Error('Missing or misnumbered review: '+name);
    const record=JSON.parse(readFileSync(join(dir,name),'utf8'));
    checkNext(history,record);
    history.push(record);
  }
  return history;
}

const filename=n=>String(n).padStart(6,'0')+'.json';

function current(record,preset,engine) {
  return record.presetVersion===preset.version && record.engine===engine &&
    record.caseRevision===reviewTarget(preset,engine,record.seed).caseRevision;
}

export function reviewStatus(history,preset,engine) {
  const latest=history.filter(r=>r.presetId===preset.id).at(-1);
  if (!latest) return {status:'unreviewed'};
  return {status:current(latest,preset,engine)?latest.decision:'needs-re-review',latest};
}

export function recordReview(dir,record,presets,engine) {
  const history=readReviews(dir);
  checkNext(history,record);
  const preset=presets.find(p=>p.id===record.presetId);
  if (!preset || !current(record,preset,engine)) throw Error('Stale or unknown case; prepare a new review');
  const path=join(dir,filename(history.length+1));
  // Exclusive creation also prevents concurrent submissions overwriting history.
  writeFileSync(path,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
  return path;
}

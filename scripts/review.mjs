import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createECG, getPreset, PRESETS, renderPDF } from '../src/index.js';
import { caseMetadata } from '../src/presets.js';
import { engineRevision, reviewTarget, reviewReference, readReviews, reviewStatus, recordReview } from './quality/reviews.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const dir=join(root,'reviews');
const engine=engineRevision(join(root,'src'));
const [action='status',arg,seedArg='7']=process.argv.slice(2);
const history=readReviews(dir);
if (action==='status') {
  const counts={};
  for (const p of PRESETS) {
    const {status,latest}=reviewStatus(history,p,engine);
    counts[status]=(counts[status]??0)+1;
    if (arg!=='--summary' || status==='needs-re-review') {
      console.log(`${p.id} v${p.version}: ${status}`+(latest?` (last review: v${latest.presetVersion}, seed ${latest.seed}, ${latest.date}, ${latest.accuracy}/5)`:''));
    }
  }
  console.log(`Engine ${engine}\n${JSON.stringify(counts)}`);
} else if (action==='history' && arg) {
  console.log(JSON.stringify(history.filter(r=>r.presetId===arg),null,2));
} else if (action==='prepare' && getPreset(arg)) {
  const seed=Number(seedArg);
  const target=reviewTarget(getPreset(arg),engine,seed);
  const {ecg,preset,spec}=createECG({preset:arg,seed});
  const pdf=renderPDF(ecg,{...preset.display,...caseMetadata(preset,spec),spec,
    reviewSheet:true,reviewReference:reviewReference(target)});
  const output=join(root,'out','reviews');
  mkdirSync(output,{recursive:true});
  const base=join(output,`${arg}-v${preset.version}-${seed}-${target.caseRevision.slice(0,12)}`);
  const draft={...target,reviewer:'',date:'',decision:'',accuracy:null,feedback:'',limitations:''};
  writeFileSync(base+'.json',JSON.stringify(draft,null,2)+'\n',{flag:'wx'});
  writeFileSync(base+'.pdf',pdf,{flag:'wx'});
  console.log(`Review sheet: ${base}.pdf\nDecision form: ${base}.json`);
} else if (action==='record' && arg) {
  const record=JSON.parse(readFileSync(arg,'utf8'));
  console.log('Recorded '+recordReview(dir,record,PRESETS,engine));
} else {
  throw Error('Usage: npm run review -- status | history ID | prepare ID [SEED] | record FILE.json');
}

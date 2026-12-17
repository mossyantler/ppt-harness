import {existsSync} from 'node:fs';
import {inside,load} from '../core/paths.mjs';
import {hash,fileHash} from '../core/hashing.mjs';
import {checkDeck} from '../checks/deck.mjs';
import {approval} from './records.mjs';

export function fingerprint(cfg,id,deck){
  const files=[inside(cfg.slides,id,'index.tsx'),inside(cfg.slides,id,'slide-map.json'),
    ...['harness.config.json','tsconfig.json','open-slide.config.ts','package-lock.json'].map(f=>inside(cfg.root,f))];
  for(const d of deck.dependencies??[])if(d.kind!=='package')files.push(inside(cfg.root,d.to));
  return hash([...new Set(files)].sort().map(f=>[f,existsSync(f)?fileHash(f):null]));
}
export function status(cfg,plan){
  const {approved,last,digest,changes,changedScopes}=approval(plan);
  const id=plan.spec.deckId, entry=inside(cfg.slides,id,'index.tsx'),map=inside(cfg.slides,id,'slide-map.json');
  let state=last?'review_required':existsSync(inside(plan.out,'deck.json'))?'review_pending':'draft';
  if(approved){
    state='approved';
    if(existsSync(entry)&&existsSync(map)){
      state='implemented';
      const receipt=inside(cfg.artifacts,id,'validation','full','report.json');
      if(existsSync(receipt)){
        const r=load(receipt);
        const deck=checkDeck(id,{...cfg,profile:plan.profile});
        if(r.full===true && r.id===id && r.profile===plan.profile && r.count===deck.count &&
          Array.isArray(r.pages)&&r.pages.length===deck.count&&r.pages.every((p,i)=>p.slideId===plan.spec.slides[i]?.id&&p.image)&&
          typeof r.runId==='string'&&/^[a-f0-9-]{36}$/.test(r.runId)&&Array.isArray(r.formats)&&
          Array.isArray(r.issues)&&!r.issues.some(i=>i.blocking||['ERROR','SKIPPED'].includes(i.level))&&
          !deck.errors.length&&r.exitCode===0&&r.specHash===digest&&r.sourceHash===fingerprint(cfg,id,deck)&&
          r.approvalId===last?.approvalId&&r.mode==='release')state='validated';
        if(state==='validated'&&last&&existsSync(inside(plan.dir,'releases',r.runId+'.json'))){
          const record=load(inside(plan.dir,'releases',r.runId+'.json'));
          if(record.hash===hash(r)&&record.approvalId===last.approvalId)state='released';
        }
      }
    }
  }
  const next={draft:'plan',review_pending:'approve',review_required:'diff',approved:'implement',implemented:'validate --mode release',validated:'release',released:'done'};
  return {deckId:id,profile:plan.profile,state,approved,approvalId:last?.approvalId,revision:plan.spec.revision??last?.revision,
    hash:digest,slides:plan.spec.slides.length,changedScopes,changes,next:next[state]};
}

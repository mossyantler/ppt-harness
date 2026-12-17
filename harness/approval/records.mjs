import {existsSync,readdirSync} from 'node:fs';
import {inside,load,create,format} from '../core/paths.mjs';
import {hash} from '../core/hashing.mjs';
import {validateApproval} from '../schemas/index.mjs';
import {diff,scopes} from './diff.mjs';

export function approval(plan){
  const dir=inside(plan.dir,'approvals');
  const names=existsSync(dir)?readdirSync(dir).filter(n=>/^approval-\d+\.json$/.test(n)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})):[];
  const last=names.length?load(inside(dir,names.at(-1))):null;
  const digest=hash(plan.spec);
  if(last){
    validateApproval(last);
    if(last.deckId!==plan.spec.deckId||last.spec.deckId!==last.deckId||last.hash!==hash(last.spec)||
      hash(last.hashes)!==hash(scopes(last.spec))||hash(last.scope)!==hash(Object.keys(scopes(last.spec)))||last.approvalId+'.json'!==names.at(-1)||
      last.method!=='explicit-user-confirmation')throw Error('APPROVAL_INVALID 승인 기록을 확인하세요.');
  }
  const approved=last?last.hash===digest:Boolean(plan.legacyApproved);
  const current=scopes(plan.spec);
  const changedScopes=Object.keys(current).filter(k=>last?last.hashes[k]!==current[k]:!approved);
  return {approved,digest,changedScopes,changes:last?diff(last.spec,plan.spec):[],last,dir};
}
export function approve(plan,confirmation){
  if(plan.contentPending)throw Error('CONTENT_PENDING 주간 보고 내용을 확인하고 brief.md의 status를 confirmed로 변경하세요.');
  const {digest,last,dir}=approval(plan);
  if(confirmation!==digest)throw Error('CONFIRMATION_REQUIRED 검토한 명세의 전체 해시를 --confirm에 지정하세요.');
  if(last?.hash===digest)return last;
  const sequence=last?Number(last.approvalId.slice(9))+1:1;
  const revision=plan.spec.revision??sequence,approvalId='approval-'+String(sequence).padStart(6,'0');
  const hashes=scopes(plan.spec);
  const record={schemaVersion:'1.0',approvalId,deckId:plan.spec.deckId,revision,method:'explicit-user-confirmation',
    approvedAt:new Date().toISOString(),scope:Object.keys(hashes),hashes,hash:digest,spec:plan.spec};
  validateApproval(record);
  create(inside(dir,approvalId+'.json'),format(record));
  return record;
}

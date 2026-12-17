import {existsSync} from 'node:fs';
import {raw,inside,create,format} from '../../core/paths.mjs';
import {hash,fileHash} from '../../core/hashing.mjs';
import {validateSpec} from '../../schemas/index.mjs';
import {applyEdit,toLayout} from '../../review/generic.mjs';

export function initialize(id,dir,title=id){
  const spec={schemaVersion:'1.0',deckId:id,profile:'generic',title,language:'ko',revision:1,
    slides:[{id:'slide-1',role:'detail',title,layout:{type:'text'},blocks:[{id:'text-1',type:'text',content:'본문'}]}],
    assets:[]};
  const brief=inside(dir,'brief.md');
  if(existsSync(brief))spec.sourceHash=fileHash(brief);
  validateSpec(spec);
  create(inside(dir,'deck.json'),format(spec));
}
export function parseSource(id,dir){
  const file=inside(dir,'deck.json'),original=raw(file),spec=JSON.parse(original.replace(/^\uFEFF/,''));
  validateSpec(spec);
  if(spec.deckId!==id||spec.profile!=='generic')throw Error('PROFILE_MISMATCH '+id);
  const brief=inside(dir,'brief.md');
  if((existsSync(brief)?fileHash(brief):undefined)!==spec.sourceHash)throw Error('SOURCE_CONFLICT brief.md와 sourceHash를 대조하세요.');
  for(const a of spec.assets){
    if(fileHash(inside(dir,a.path))!==a.sha256.toLowerCase())throw Error('ASSET_CHANGED '+a.path+' 원본을 확인하고 sha256을 갱신하세요.');
  }
  return {file,dir,original,spec,layout:toLayout(spec,dir),hash:hash(spec)};
}

export const sourceName='deck.json';
export function stage(plan,edit){
  const spec=applyEdit(plan.spec,edit,plan.hash,plan.dir);
  if(hash(spec)===hash(plan.spec))return;
  spec.revision=(plan.spec.revision??0)+1;
  return {spec,text:format(spec),layout:{...toLayout(spec,plan.dir),pages:edit.pages}};
}

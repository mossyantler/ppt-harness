import {existsSync} from 'node:fs';
import {config} from '../core/config.mjs';
import {inside,create,replace,format,read,raw} from '../core/paths.mjs';
import {hash,sha} from '../core/hashing.mjs';
import {profiles,selectProfile} from '../profiles/registry.mjs';
import {validateSpec} from '../schemas/index.mjs';
import {writeReview} from '../review/layout.mjs';
import {diff} from '../approval/diff.mjs';
import {extractEdit,savePlan} from './data.mjs';

export function readPlan(id,cfg=config(),explicit){
  const profile=selectProfile(cfg,id,explicit),dir=inside(cfg.sources,id);
  const plan=profiles.get(profile).parseSource(id,dir);
  validateSpec(plan.spec);
  const out=inside(cfg.artifacts,id,'drafts',plan.hash.slice(0,12));
  return {...plan,profile,out,deck:plan.spec};
}
export function initialize(cfg,id,profile,title){
  const name=selectProfile(cfg,id,profile), dir=inside(cfg.sources,id);
  profiles.get(name).initialize(id,dir,title);
  return readPlan(id,cfg,name);
}
export function review(plan){
  savePlan(plan);
  const html=writeReview(plan.layout,plan.hash,plan.out);
  return {deckId:plan.spec.deckId,profile:plan.profile,hash:hash(plan.spec),reviewHash:plan.hash,html,deck:inside(plan.out,'deck.json')};
}
export function importEdit(cfg,plan,file,apply){
  const edit=extractEdit(read(file));
  const id=plan.spec.deckId;
  const profile=profiles.get(plan.profile);
  const staged=profile.stage(plan,edit);
  if(!staged)return {changes:[],applied:false};
  let {spec,text,layout}=staged;
  if(plan.original.startsWith('\uFEFF'))text='\uFEFF'+text;
  validateSpec(spec);
  const changes=diff(plan.spec,spec);
  const dest=inside(plan.out,'edits',hash(spec));
  const suffix=profile.sourceName;
  const save=(name,value)=>{
    const target=inside(dest,name);
    if(!existsSync(target))create(target,value);
    else if(raw(target)!==value)throw Error('기존 편집본과 충돌합니다. '+name);
  };
  save(suffix,text);
  save('changes.json',format(changes));
  const html=writeReview(layout,plan.hash,dest);
  if(!apply)return {changes,applied:false,html};
  const fresh=readPlan(id,cfg,plan.profile);
  if(fresh.hash!==plan.hash||fresh.original!==plan.original)throw Error('원본이 변경되었습니다.');
  const backup='original-'+sha(plan.original).slice(0,12)+'-'+suffix;
  save(backup,plan.original);
  replace(plan.file,text,plan.original);
  try{
    const updated=readPlan(id,cfg,plan.profile);
    if(hash(updated.spec)!==hash(spec))throw Error('적용한 기획이 미리보기와 다릅니다.');
    return {...review(updated),changes,applied:true,backup:inside(dest,backup)};
  }catch(error){
    replace(plan.file,plan.original,text);
    throw error;
  }
}

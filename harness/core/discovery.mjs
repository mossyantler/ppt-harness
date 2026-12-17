import {readdirSync,existsSync} from 'node:fs';
import {validId} from './ids.mjs';
import {inside} from './paths.mjs';

export function discover(cfg,target){
  const entries=target==='--all'?readdirSync(cfg.slides,{withFileTypes:true})
    .filter(e=>e.isDirectory()||e.isSymbolicLink()).map(e=>e.name).sort():[target];
  return entries.map(id=>{
    if(target==='--all'&&Object.hasOwn(cfg.exclude,id))return {id,excluded:cfg.exclude[id]};
    if(!validId(id))return {id,error:'INVALID_DECK_ID'};
    try{
      if(!existsSync(inside(cfg.slides,id,'index.tsx')))return {id,error:'MISSING_ENTRY'};
    }catch{return {id,error:'INVALID_PATH'}}
    return {id};
  });
}

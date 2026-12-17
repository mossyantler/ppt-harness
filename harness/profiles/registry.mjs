import {existsSync} from 'node:fs';
import {inside,load} from '../core/paths.mjs';
import {weeklyId,assertId} from '../core/ids.mjs';
import * as generic from './generic/index.mjs';
import * as weekly from './weekly/index.mjs';

export const profiles=new Map([['generic',generic],['weekly',weekly]]);
export function selectProfile(cfg,id,explicit){
  assertId(id);
  const dir=inside(cfg.sources,id),file=inside(dir,'deck.json');
  const configured=existsSync(file)?load(file).profile:undefined;
  const name=explicit??configured??(weeklyId(id)?'weekly':cfg.defaultProfile);
  if(!profiles.has(name))throw Error('UNKNOWN_PROFILE '+name);
  if(explicit&&configured&&configured!==explicit)throw Error('PROFILE_MISMATCH 저장된 프로필을 먼저 마이그레이션하세요.');
  return name;
}

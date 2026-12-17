import {profiles} from '../profiles/registry.mjs';
import {existsSync} from 'node:fs';
import {resolve,isAbsolute,sep,relative} from 'node:path';
import {inside,load,root} from './paths.mjs';

export const modes=['draft','review','release'];
const defaults={slides:'slides',sources:'sources',output:'output',artifacts:'.artifacts'};
function keys(object,allowed){
  if(!object||typeof object!=='object'||Array.isArray(object)||Object.keys(object).some(k=>!allowed.includes(k)))
    throw Error('설정 항목을 확인하세요. '+JSON.stringify(object));
}
export function config(dir=root){
  dir=resolve(dir);
  const file=inside(dir,'harness.config.json'), raw=existsSync(file)?load(file):{};
  keys(raw,['schemaVersion','defaultProfile','paths','validation','renderer','preview','exclude']);
  keys(raw.paths??{},Object.keys(defaults));
  keys(raw.validation??{},['defaultMode']);
  keys(raw.renderer??{},['name']);
  keys(raw.preview??{},['provider','enabled']);
  keys(raw.exclude??{},Object.keys(raw.exclude??{}));
  const mode=raw.validation?.defaultMode??'draft';
  if(!modes.includes(mode)||!profiles.has(raw.defaultProfile??'generic')||
    (raw.schemaVersion??'1.0')!=='1.0'||(raw.renderer?.name??'open-slide')!=='open-slide'||
    (raw.preview?.provider??'presenton')!=='presenton'||typeof(raw.preview?.enabled??false)!=='boolean'||
    Object.values(raw.exclude??{}).some(x=>typeof x!=='string'||!x.trim()))throw Error('지원하지 않는 하네스 설정입니다.');
  const paths={};
  for(const [key,value] of Object.entries({...defaults,...raw.paths})){
    if(typeof value!=='string'||isAbsolute(value)||value.split(/[\\/]/).includes('..'))throw Error('잘못된 경로 '+key);
    const path=inside(dir,value);
    if(/^(node_modules|\.git|harness)([\\/]|$)/i.test(relative(dir,path)))throw Error('예약된 경로입니다.');
    if(Object.values(paths).some(p=>{const a=(path+sep).toLowerCase(),b=(p+sep).toLowerCase();return a.startsWith(b)||b.startsWith(a)}))throw Error('프로젝트 경로가 중복됩니다.');
    paths[key]=path;
  }
  return {root:dir,...paths,mode,defaultProfile:raw.defaultProfile??'generic',exclude:raw.exclude??{},presenton:raw.preview?.enabled??false};
}

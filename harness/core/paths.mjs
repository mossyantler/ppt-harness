import {existsSync,lstatSync,readFileSync,writeFileSync,renameSync,unlinkSync,mkdirSync} from 'node:fs';
import {resolve,relative,isAbsolute,sep,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

export const root=resolve(fileURLToPath(new URL('../../',import.meta.url)));
export function inside(base,...parts){
  base=resolve(base);
  const file=resolve(base,...parts), rel=relative(base,file);
  if(!rel || isAbsolute(rel)||rel.split(sep).includes('..')) throw Error('프로젝트 밖의 경로입니다. '+file);
  for(let p=file;p!==base;p=dirname(p)){
    if(lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('연결 경로를 사용할 수 없습니다. '+p);
    if(dirname(p)===p)throw Error('경로 기준이 다릅니다.');
  }
  return file;
}
export const raw=file=>readFileSync(file,'utf8');
export const read=file=>raw(file).replace(/^\uFEFF/,'');
export const load=file=>JSON.parse(read(file));
export const format=value=>JSON.stringify(value,null,2)+'\n';
export function create(file,text){
  mkdirSync(dirname(file),{recursive:true});
  writeFileSync(file,text,{flag:'wx'});
}
export function replace(file,text,expected){
  const temporary=file+'.'+randomUUID()+'.tmp';
  try{
    create(temporary,text);
    if(!existsSync(file)||raw(file)!==expected)throw Error('원본이 변경되었습니다. 다시 검토하세요.');
    renameSync(temporary,file);
  }finally{if(existsSync(temporary))unlinkSync(temporary)}
}

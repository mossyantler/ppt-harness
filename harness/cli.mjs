import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {config,modes} from './core/config.mjs';
import {root,inside,load,format,create} from './core/paths.mjs';
import {assertId} from './core/ids.mjs';
import {hash} from './core/hashing.mjs';
import {initialize,readPlan,review,importEdit} from './planning/service.mjs';
import {compare} from './compare.mjs';
import {approve} from './approval/records.mjs';
import {status} from './approval/state.mjs';
import {validate} from './core/pipeline.mjs';
import {profiles} from './profiles/registry.mjs';

const options={
  init:['profile','title'],plan:['profile','apply','import'],preview:['profile','presenton','local'],
  approve:['confirm'],status:[],diff:[],doctor:[],report:['full'],
  validate:['all','profile','mode','full','formats'],release:['confirm']
};
function parse(argv){
  const [command,...args]=argv;
  if(!Object.hasOwn(options,command))throw Error('사용법 node harness/cli.mjs '+Object.keys(options).join('|')+' <id> [--json]');
  const allowed=['json',...options[command]];
  const {positionals,values:v}=parseArgs({args,allowPositionals:true,options:Object.fromEntries(allowed.map(k=>[k,{
    type:['json','all','full','local','presenton'].includes(k)?'boolean':'string'
  }]))});
  if(positionals.length!==(command==='doctor'||v.all?0:1)||v.apply&&v.import||v.presenton&&v.local)throw Error('명령 인수를 확인하세요.');
  if((v.profile!==undefined&&!profiles.has(v.profile))||(v.mode!==undefined&&!modes.includes(v.mode)))throw Error('프로필이나 검사 모드를 확인하세요.');
  const id=v.all?'--all':positionals[0];
  if(!v.all&&command!=='doctor')assertId(id);
  const formats=v.formats?.split(',')??(v.full?['pdf','pptx']:[]);
  if(formats.some(s=>!['pdf','pptx'].includes(s)))throw Error('지원 출력 형식은 pdf,pptx입니다.');
  return {command,id,v,formats};
}

export async function run(cfg,{command,id,v,formats}){
  if(command==='doctor'){
    const r=spawnSync(process.execPath,[resolve(root,'harness/doctor.mjs')],{encoding:'utf8',windowsHide:true});
    return {exitCode:r.status??1,checks:r.stdout.trim().split(/\r?\n/),error:r.stderr||undefined};
  }
  if(command==='validate'){
    const mode=v.mode??cfg.mode,full=Boolean(v.full||mode!=='draft'||formats.length);
    return validate(cfg,id,{profile:v.profile,mode,full,formats});
  }
  if(command==='report')return load(inside(cfg.artifacts,id,'validation',v.full?'full':'static','report.json'));
  if(command==='init'){
    const plan=initialize(cfg,id,v.profile,v.title);
    return {deckId:id,profile:plan.profile,file:plan.file,hash:hash(plan.spec)};
  }
  const plan=readPlan(id,cfg,v.profile);
  if(command==='plan')return v.apply||v.import?importEdit(cfg,plan,v.apply??v.import,Boolean(v.apply)):review(plan);
  if(command==='preview'){
    const result=await compare(plan,!v.local&&(v.presenton||cfg.presenton));
    return {...result,exitCode:result.skipped?3:0};
  }
  if(command==='approve'){
    const record=approve(plan,v.confirm);
    return {deckId:id,hash:record.hash,approvalId:record.approvalId};
  }
  const info=status(cfg,plan);
  if(command==='release'){
    const report=load(inside(cfg.artifacts,id,'validation','full','report.json'));
    if(!v.confirm||info.state!=='validated'||!info.approvalId||v.confirm!==report.runId)throw Error('출력 승인에는 유효한 검사 결과와 --confirm <runId>가 필요합니다.');
    const checked=await validate(cfg,id,{mode:'release',formats:report.formats,profile:plan.profile});
    const fresh=checked.results[0];
    if(checked.exitCode||fresh.sourceHash!==report.sourceHash||fresh.specHash!==report.specHash||
       fresh.approvalId!==report.approvalId)throw Error('출력 직전 재검증에 실패했습니다. 검사 결과를 확인하세요.');
    const file=inside(plan.dir,'releases',fresh.runId+'.json');
    create(file,format({approvalId:info.approvalId,hash:hash(fresh),confirmedRunId:v.confirm,releasedAt:new Date().toISOString()}));
    return {deckId:id,state:'released',file};
  }
  return info;
}

export async function main(argv){
  const json=argv.includes('--json');
  let exitCode=2;
  try{
    const parsed=parse(argv),cfg=config();
    for(const key of ['apply','import'])if(parsed.v[key])parsed.v[key]=resolve(parsed.v[key]);
    process.chdir(root);
    exitCode=1;
    const result=await run(cfg,parsed);
    process.exitCode=result.exitCode??0;
    if(!json&&result.results){
      for(const r of result.results){
        console.log(r.id,r.status,r.count+'장',r.report??'');
        for(const i of r.issues)if(i.level!=='PASS')console.log(' ',i.level,i.code,i.message);
        if(!r.exitCode&&r.mode==='release')console.log('runId',r.runId);
      }
      console.log(result.summary);
    }else console.log(json?JSON.stringify(result):format(result));
  }catch(e){
    process.exitCode=exitCode;
    if(json)console.log(JSON.stringify({exitCode,error:e.message}));
    else console.error(e.message);
  }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main(process.argv.slice(2));

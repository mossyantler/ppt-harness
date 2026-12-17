import {existsSync,mkdirSync,copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {inside,load} from './paths.mjs';
import {fileHash,hash} from './hashing.mjs';
import {validId} from './ids.mjs';
import {modes} from './config.mjs';
import {issue,finalize,summarize} from './results.mjs';
import {discover} from './discovery.mjs';
import {checkDeck} from '../checks/deck.mjs';
import {checkRoot} from '../checks/root.mjs';
import {readPlan} from '../planning/service.mjs';
import {profiles,selectProfile} from '../profiles/registry.mjs';
import {approval} from '../approval/records.mjs';
import {fingerprint} from '../approval/state.mjs';
import {checkConsistency} from '../checks/consistency.mjs';
import {validateMap,validateReport} from '../schemas/index.mjs';
import {report} from '../reports/report.mjs';

function baseline(out,id,pages,issues){
  const dir=join(out,'..','baseline'),file=inside(dir,'report.json');
  if(!existsSync(file))return;
  const ref=load(file);
  if(ref.id!==id||!ref.full||ref.pages.length!==pages.length){
    issues.push(issue('REVIEW','baseline.count','기준본과 덱 ID 또는 장 수가 다릅니다.'));
    return;
  }
  for(const [i,p] of pages.entries()){
    const image=inside(dir,ref.pages[i].image);
    if(fileHash(image)!==fileHash(inside(out,p.image))){
      p.baseline='before-'+(i+1)+'.png';
      copyFileSync(image,inside(out,p.baseline));
      issues.push(issue('REVIEW','baseline.changed','화면이 달라졌습니다. 마지막 그림이 기준본입니다.',{page:i+1}));
    }
  }
}
async function inspect(cfg,result,options,out){
  const {id,mode,issues,full}=result;
  const profile=result.profile=selectProfile(cfg,id,options.profile);
  const deck=checkDeck(id,{...cfg,profile});
  result.count=deck.count;
  result.dependencies=deck.dependencies;
  issues.push(...deck.errors,...deck.warnings);
  if(!deck.errors.length)issues.push(issue('PASS','deck','정적 구조와 자산 검사 완료'));
  const required=mode!=='draft';
  const add=(code,message,level=required?'ERROR':'REVIEW')=>issues.push(issue(level,code,message));
  const source=inside(cfg.sources,id,profiles.get(profile).sourceName);
  let plan,map;
  if(existsSync(source)){
    plan=readPlan(id,cfg,profile);
    const a=approval(plan);
    result.specHash=a.digest;
    result.approvalId=a.last?.approvalId;
    result.reviewHash=plan.hash;
    if(!a.approved||(mode==='release'&&!a.last))add(a.last?'APPROVAL_STALE':'APPROVAL_MISSING','검토 후 승인이 필요합니다. '+a.changedScopes.join(', '),mode==='release'?'ERROR':'REVIEW');
    if(plan.spec.slides.length!==deck.count)add('SLIDE_COUNT_CHANGED','기획 '+plan.spec.slides.length+'장, 실제 '+deck.count+'장');
    const mapFile=inside(cfg.slides,id,'slide-map.json');
    if(existsSync(mapFile))map=validateMap(load(mapFile));
    else add('MAP_MISSING','slide-map.json이 없습니다.');
  }else if(required)add('PLAN_MISSING','기획 명세가 없습니다.');
  if(deck.errors.some(i=>i.level==='ERROR'))return;
  if(required)profiles.get(profile).validateDeck?.(deck,add);
  result.sourceHash=fingerprint(cfg,id,deck);
  if(full && !(mode==='release'&&issues.some(i=>i.level==='ERROR'))){
    if(cfg.slides!==join(cfg.root,'slides')){
      add('RENDER_PATH','open-slide 화면 검사는 기본 slides 경로에서 실행하세요.','SKIPPED');
    }else{
      const {render}=await import('../checks/render/index.mjs');
      const rendered=await render(id,out,{profile});
      issues.push(...rendered.issues);
      if(!rendered.pages.length&&!rendered.issues.length)add('RENDER_EMPTY','화면을 확인할 수 없습니다.','SKIPPED');
      result.pages=rendered.pages;
      if(result.pages.length!==deck.count&&!rendered.issues.some(i=>i.level==='SKIPPED'))add('render.count','렌더링 장 수가 다릅니다.','ERROR');
      baseline(out,id,result.pages,issues);
    }
    if(options.formats.length){
      const {checkExports}=await import('../checks/export/index.mjs');
      for(const item of await checkExports(id,deck.count,result.pages,out,{output:cfg.output,formats:options.formats})){
        if(/\.(content|visual)$/.test(item.code)||item.code==='export.version')item.blocking=true;
        issues.push(item);
      }
    }
  }
  if(plan&&map){
    const evidence=result.pages.length>0;
    for(const item of checkConsistency({...cfg,spec:plan.spec,map,components:deck.components,pages:result.pages,full:evidence})){
      if(!evidence&&item.code==='consistency.render')continue;
      if(!required)item.level='REVIEW';
      issues.push(item);
    }
  }
  if(result.sourceHash!==fingerprint(cfg,id,deck))add('SOURCE_CHANGED','검사 중 덱이 변경됐습니다.','ERROR');
  if(plan){
    const fresh=approval(readPlan(id,cfg,profile));
    if(fresh.digest!==result.specHash||fresh.last?.approvalId!==result.approvalId)add('PLAN_CHANGED','검사 중 기획이 변경됐습니다.','ERROR');
  }
}

export async function validate(cfg,target,options={}){
  const mode=options.mode??cfg.mode,formats=options.formats??[];
  if(!modes.includes(mode)||!Array.isArray(formats)||formats.some(f=>!['pdf','pptx'].includes(f)))throw Error('검사 옵션을 확인하세요.');
  options={...options,mode,formats,full:Boolean(options.full||mode!=='draft'||formats.length)};
  const rootIssues=checkRoot(cfg.root);
  const results=[];
  for(const entry of discover(cfg,target)){
    const {id}=entry, {mode,full}=options;
    const data={schemaVersion:'1.0',runId:randomUUID(),deckId:id,id,mode,full,formats,profile:cfg.defaultProfile,count:0,
      pages:[],issues:rootIssues.map(m=>issue('ERROR','root',m))};
    let out;
    try{
      out=inside(cfg.artifacts,entry.error||!validId(id)?'_invalid/'+hash(id).slice(0,16):id,'validation',full?'full':'static');
      mkdirSync(out,{recursive:true});
      if(entry.excluded)data.issues.push(issue('SKIPPED','EXCLUDED',entry.excluded));
      else if(entry.error)data.issues.push(issue('ERROR',entry.error,'덱 이름, 경로와 index.tsx를 확인하세요. '+id));
      else await inspect(cfg,data,options,out);
    }catch(e){
      data.issues.push(issue('ERROR',/^[A-Z_]+ /.test(e.message)?e.message.split(' ')[0]:'VALIDATION_FAILED',e.message));
    }
    const result=finalize(data);
    if(entry.excluded){result.status='excluded';result.exitCode=0}
    if(out)try{
      result.report=inside(out,'report.html');
      inside(out,'report.json');
      validateReport(result);
      result.tally=report(out,result);
    }catch(e){
      result.issues.push(issue('ERROR','REPORT_FAILED',e.message));
      result.exitCode=1;result.status='failed';
    }
    results.push(result);
  }
  return summarize(results);
}

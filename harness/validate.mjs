import { existsSync, readFileSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs';
import { resolve,relative,isAbsolute,join } from 'node:path';
import { checkDeck } from './checks/deck.mjs';
import { checkRoot } from './checks/root.mjs';
import { root, readPlan,sha } from './planning/data.mjs';
import { report } from './reports/report.mjs';

const [target,...flags]=process.argv.slice(2);
const full=flags.includes('--full');
const valid=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
if(!target || target!=='--all'&&!valid.test(target) || flags.some(f=>f!=='--full')){
  console.error('node harness/validate.mjs <id>|--all [--full]');process.exit(2);
}
const ids=target==='--all'?readdirSync(join(root,'slides'),{withFileTypes:true}).filter(d=>d.isDirectory()&&valid.test(d.name)).map(d=>d.name).sort():[target];
if(!ids.length)process.exit(2);
const rootIssues=checkRoot(root);
for(const id of ids){
  const out=resolve(root,'.artifacts',id,'validation',full?'full':'static');
  mkdirSync(out,{recursive:true});
  const {count,errors,warnings}=checkDeck(id);
  const issues=[...errors,...warnings];
  const add=(level,code,message,page)=>issues.push({level,code,message,page});
  for(const message of rootIssues)add('ERROR','root',message);
  if(!errors.length)add('PASS','deck','정적 구조와 자산 검사 완료');
  let pages=[],plan;
  if(id.startsWith('weekly-')&&existsSync(join(root,'sources',id,'brief.md'))){
    try{
      plan=readPlan(id);
      if(plan.deck.status!=='confirmed')add('REVIEW','brief.pending','배치 승인 대기 중');
      if(plan.deck.slides.length!==count)add('REVIEW','brief.count','기획 '+plan.deck.slides.length+'장과 실제 '+count+'장의 변경 사유를 확인하세요.');
    }catch(e){add('ERROR','brief',e.message)}
  }
  if(full&&!errors.length){
    try{
      const {render}=await import('./checks/render/index.mjs');
      const result=await render(id,out);
      issues.push(...result.issues);
      pages=result.pages;
      if(pages.length!==count)add('ERROR','render.count','렌더링한 페이지 수가 다릅니다.');
      const normalized=s=>s.replace(/\s/g,'');
      if(plan)for(const slide of plan.deck.slides){
        if(!pages.some(p=>normalized(p.text??'').includes(normalized(slide.title))))
          add('REVIEW','brief.title','기획 제목과 실제 문구를 대조하세요. '+slide.title);
      }
      const baseline=resolve(out,'..','baseline');
      if(existsSync(join(baseline,'report.json'))){
        const ref=JSON.parse(readFileSync(join(baseline,'report.json'),'utf8'));
        if(ref.id!==id||!ref.full||ref.pages.length!==count) add('REVIEW','baseline.count','기준본과 덱 ID 또는 장 수가 다릅니다.');
        else for(const [i,p] of pages.entries()){
          const file=resolve(baseline,ref.pages[i]?.image??'');
          const rel=relative(baseline,file);
          if(!rel||rel.startsWith('..')||isAbsolute(rel)||!p.image)throw Error('기준 이미지 경로를 확인하세요.');
          if(sha(readFileSync(file))!==sha(readFileSync(resolve(out,p.image)))){
            p.baseline='before-'+(i+1)+'.png';copyFileSync(file,resolve(out,p.baseline));
            add('REVIEW','baseline.changed','화면이 달라졌습니다. 마지막 그림이 기준본입니다.',i+1);
          }
        }
      }
    }catch(e){add('ERROR','render.runtime',e.message)}
    try{
      const {checkExports}=await import('./checks/export/index.mjs');
      issues.push(...await checkExports(id,count,pages,out));
    }catch(e){add('ERROR','export.runtime',e.message)}
  }else if(full)add('SKIPPED','render','정적 오류로 화면과 출력물 검사를 생략했습니다.');
  const tally=report(out,{id,count,full,issues,pages,reviewHash:plan?.hash});
  console.log(id,count,tally,join(out,'report.html'));
  if(tally.ERROR)process.exitCode=1;
  else if(tally.SKIPPED&&!process.exitCode)process.exitCode=3;
}

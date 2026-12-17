import { readFileSync,writeFileSync,mkdirSync,copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readPlan,savePlan,reconcile,extractEdit,json } from './planning/data.mjs';
import { writeReview } from './review/layout.mjs';

const [id,op,file,...rest]=process.argv.slice(2);
if(!id || rest.length || (op && (!['--import','--apply'].includes(op)||!file))){
  console.error('node harness/plan.mjs <id> [--import|--apply <JSON 또는 HTML>]');
  process.exitCode=2;
}else try{
  const plan=readPlan(id);
  savePlan(plan);
  console.log(resolve(plan.out,'deck.json'));
  if(op){
    const r=reconcile(plan,extractEdit(readFileSync(file,'utf8')));
    if(!r.changes.length){
      console.log('변경 사항이 없어 원본 승인 상태를 유지합니다.');
      process.exit(0);
    }
    const dest=resolve(plan.out,'edits',r.hash);
    mkdirSync(dest,{recursive:true});
    writeFileSync(resolve(dest,'brief.md'),r.brief);
    json(resolve(dest,'changes.json'),r.changes);
    console.log(writeReview(r.layout,r.hash,dest),r.hash);
    console.log('변경 내역',r.changes);
    if(op==='--apply'){
      const target=resolve(plan.dir,'brief.md');
      if(readPlan(id).hash!==plan.hash || readFileSync(target,'utf8')!==plan.brief) throw Error('원본이 변경되었습니다.');
      copyFileSync(target,resolve(dest,'original.md'));
      writeFileSync(target,r.brief);
      console.log('검토 대기로 반영했습니다. 배치 승인 전에는 제작을 보류하세요.');
    }
  } else console.log(writeReview(plan.layout,plan.hash,plan.out));
}catch(e){console.error(e.message);process.exitCode=1}

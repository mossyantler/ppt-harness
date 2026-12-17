import { resolve } from 'node:path';
import { readPlan, savePlan, modes, json } from './planning/data.mjs';
import { writeReview } from './review/layout.mjs';

const [id,option,...extra]=process.argv.slice(2);
if(!id || extra.length || option!=='--presenton'){
  console.error('node harness/preview.mjs <id> --presenton');
  process.exitCode=2;
}else try{
  const plan=readPlan(id);
  savePlan(plan);
  const {layout,out,hash}=plan;
  for(const [index,p] of layout.pages.entries()){
    if(!modes.includes(p.mode)){
      if(index<2||p.intro)continue;
      const special=p.lines.includes('\t')?'table':p.lines.split('\n').length===2?'comparison':null;
      if(special)p.options=[p.mode,'text',special].map((mode,i)=>({mode,ratio:p.ratio,
        label:['원안','A','B'][i]+' '+({text:'본문',comparison:'비교',table:'표'})[mode]}));
      continue;
    }
    p.options=[p.mode,...modes.filter(mode=>mode!==p.mode)].map((mode,i)=>({
      mode, ratio:p.ratio, label:['원안','A','B'][i]+' '+({left:'왼쪽',right:'오른쪽',wide:'전폭'})[mode]
    }));
  }
  const dest=resolve(out,'compare');
  const links=[];
  try{
    const {probe,createPreview}=await import('./adapters/presenton/index.mjs');
    const status=await probe();
    if(!status.available) throw Error(status.message);
    for(const [i,label] of ['A','B'].entries()){
      const input=layout.pages.map((p,index)=>({
        title:p.title, lines:[p.intro,p.lines].filter(Boolean).join('\n'),
        mode:p.options?.[i+1].mode??(index===1?'summary':p.mode), ratio:p.ratio,
        image:modes.includes(p.mode)?layout.assets[p.fig]:''
      }));
      const url=new URL(await createPreview(id+' '+label,input));
      if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||!['http:','https:'].includes(url.protocol)) throw Error('로컬 편집 URL이 아닙니다.');
      links.push({label,url:url.href});
      console.log(label,url.href);
    }
  }catch(e){
    console.warn('SKIPPED · Presenton',e.message,'로컬 배치 비교를 사용하세요.');
    process.exitCode=3;
  }
  console.log(writeReview({...layout,links},hash,dest));
  json(resolve(dest,'links.json'),{hash,links});
}catch(e){console.error(e.message);process.exitCode=1}

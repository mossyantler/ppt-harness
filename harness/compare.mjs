import { resolve } from 'node:path';
import { savePlan, modes } from './planning/data.mjs';
import { writeReview } from './review/layout.mjs';

export function compare(plan){
  const id=plan.spec.deckId;
  savePlan(plan);
  const {layout,out,hash}=plan;
  for(const [index,p] of layout.pages.entries()){
    if(!modes.includes(p.mode)){
      if((!layout.generic&&index<2)||p.mode==="cover"||p.locked||p.intro)continue;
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
  return {html:writeReview(layout,hash,dest)};
}

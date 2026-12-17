import {existsSync} from 'node:fs';
import {create} from '../../core/paths.mjs';
import {inspectBrief,parse} from '../../checks/brief.mjs';
import {identify} from '../../review/layout.mjs';
import {sha} from '../../core/hashing.mjs';
import {inside,read,raw} from '../../core/paths.mjs';
import {weeklyId} from '../../core/ids.mjs';

const modes=['left','right','wide'];
export function parseSource(id,dir,override){
  if(!weeklyId(id))throw Error('주간 보고 ID를 확인하세요.');
  const activity=read(inside(dir,'activity.md')), brief=override??raw(inside(dir,'brief.md'));
  const {fields}=parse(brief);
  const {layout,hash}=inspectBrief(id,activity,brief,fields.layout_status==='awaiting_review',dir,undefined,true);
  // Legacy markdown has no IDs. Persist these on the first applied edit.
  const pages=identify(layout,sha(id));
  const assets=Object.entries(layout.assets).map(([path,url])=>({
    id:'asset-'+sha(path).slice(0,16),path,sha256:sha(Buffer.from(url.split(',')[1],'base64'))
  }));
  const slides=pages.map((p,i)=>{
    const key=p.slideId, figure=modes.includes(p.mode);
    const blocks=[p.mode==='table'?{id:key+'-table',type:'table',rows:p.lines.split('\n').map(line=>line.split('\t'))}:
      {id:key+'-text',type:'text',intro:p.intro,content:p.lines}];
    if(figure)blocks.unshift({id:key+'-figure',type:'figure',assetId:assets.find(a=>a.path===p.fig).id});
    return {id:key,role:['cover','summary'][i]??'detail',title:p.title,
      layout:figure&&p.mode!=='wide'?{type:'split',direction:p.mode,ratio:p.ratio/100}:{type:p.mode},
      activityIds:p.id==='-'?[]:p.id.split(',').map(x=>x.trim()),blocks,
      references:p.paper?['ref-'+key]:[],reviewNote:p.note};
  });
  const spec={schemaVersion:'1.0',deckId:id,profile:'weekly',title:pages[0].title,week:layout.week,
    sourceHash:hash,assets,slides,references:pages.filter(p=>p.paper).map(p=>({id:'ref-'+p.slideId,paper:p.paper}))};
  return {activity,brief,layout:{...layout,pages},hash,spec,dir,original:brief,file:inside(dir,'brief.md'),
    contentPending:fields.status!=='confirmed',legacyApproved:fields.layout_status==='confirmed'};
}

// 편집본의 논문 정보와 경로는 신뢰하지 않고 원본에서 다시 연결한다.
export function reconcile(plan, edit) {
  const {fields:b,body} = parse(plan.brief);
  const original = plan.layout.pages;
  if (edit.reviewHash!==plan.hash || edit.deck!==plan.layout.deck || !Array.isArray(edit.pages)
    || typeof edit.week!=='string') throw Error('원본 덱과 검토 해시를 확인하세요.');
  const seen = new Set(), changes=[], rows=[], images={}, meta=[];
  const [head,table] = body.split(/^## 장별 배치[ \t]*$/m);
  const [header,rule,...oldRows] = table.trim().split('\n');
  const papers = structuredClone(b.papers);
  for (const paper of Object.values(papers??{})) paper.pages={};
  const cell = s=>{
    if (typeof s!=='string'||!s.trim()||/[|\r\n]|<br>/i.test(s)) throw Error('빈 칸, 세로선, 줄바꿈과 <br> 입력을 확인하세요.');
    return s.trim();
  };
  if(edit.week!==plan.layout.week) changes.push({week:edit.week});
  for (const [i,p] of edit.pages.entries()) {
    const key=p.slideId;
    if(typeof key!=='string'||!/^[a-z0-9-]{1,80}$/.test(key)||seen.has(key)) throw Error('장 ID가 없거나 중복됩니다. 최신 검토본을 사용하세요.');
    seen.add(key);
    const j=original.findIndex(x=>x.slideId===key), prev=original[j];
    if ((i<2 && (i!==j || !p.inc)) || (j<0 && p.id!=='-') || (prev && p.id!==prev.id)
        || typeof p.inc!=='boolean') throw Error('표지, 활동 요약과 원본 활동 연결을 확인하세요.');
    const changed = ['title','intro','lines','note','mode','ratio','fig','inc'].filter(k=>String(p[k])!==String(prev?.[k]));
    if(changed.length || j!==i) changes.push({slideId:key,from:j+1,to:p.inc?rows.length+1:null,changed});
    if(!p.inc) continue;
    if(typeof p.lines!=='string'||typeof p.note!=='string'||typeof p.intro!=='string'
      || !(i===0? p.mode==='cover':['text','comparison','table',...modes].includes(p.mode))) throw Error('편집한 배치와 본문을 확인하세요.');
    const n=rows.length+1;
    if(modes.includes(p.mode)){
      if(typeof p.fig!=='string'||!Object.hasOwn(plan.layout.assets,p.fig)) throw Error('등록하지 않은 그림입니다.');
      images[n]={file:p.fig,mode:p.mode,ratio:Number(p.ratio)};
    }
    for(const [name,paper] of Object.entries(b.papers??{})){
      const link=paper.pages[j+1];
      if(link) papers[name].pages[n]=link;
    }
    const old=oldRows[j]?.split('|').map(x=>x.trim());
    const message=[cell(p.title),...p.lines.split(/\r?\n/).filter(s=>s.trim()).map(cell)].join('<br>');
    const placement=prev && !changed.some(k=>['mode','fig','ratio'].includes(k))?old[4]:
      ({text:'본문 중심',comparison:'두 항목 비교',table:'결과표',left:'그림 왼쪽',right:'그림 오른쪽',wide:'전폭 그림'})[p.mode];
    rows.push('| '+[n,p.id,message,placement,old?.[5]??'활동 연결과 추가 내용 검토'].join(' | ')+' |');
    meta.push({slideId:key,intro:p.intro,note:p.note,format:['table','comparison'].includes(p.mode)?p.mode:undefined});
  }
  if(original.some(p=>!seen.has(p.slideId))) throw Error('원본 장을 삭제하지 말고 제외 표시하세요.');
  Object.assign(b,{week_label:edit.week,images,page_meta:meta,layout_status:'awaiting_review',approved_hash:''});
  if(papers) b.papers=papers;
  const brief=['---',...Object.entries(b).map(([k,v])=>k+': '+JSON.stringify(v)),'---',head+'## 장별 배치',header,rule,...rows,''].join('\n');
  const reviewed=inspectBrief(edit.deck,plan.activity,brief,true,plan.dir,undefined,true);
  return {brief,changes,...reviewed};
}

export const sourceName='brief.md';
export {checkWeekly as checkStructure,inspectStyle} from './deck.mjs';
export function initialize(id,dir){
  if(!weeklyId(id))throw Error('주간 보고 ID를 확인하세요.');
    if(existsSync(inside(dir,'activity.md'))||existsSync(inside(dir,'brief.md')))throw Error('주간 보고 원본이 이미 있습니다.');
    for(const file of ['activity.md','brief.md']){
      const template=read(new URL('./templates/'+file,import.meta.url));
      create(inside(dir,file),template.replaceAll('weekly-2026-w51',id).replaceAll('2026 W51',id.slice(7,11)+' W'+id.slice(-2)));
    }

}
export function stage(plan,edit){
  const result=reconcile(plan,edit);
  if(!result.changes.length)return;
  const text=result.brief;
  const {spec}=parseSource(plan.spec.deckId,plan.dir,text);
  const layout={...plan.layout,pages:edit.pages,week:edit.week};
  return {text,spec,layout};
}

export function validateDeck(deck,add){
  if(!['Summary','Tasks'].includes(deck.components[1]))add('SUMMARY_MISSING','2장 활동 요약이 필요합니다.');
}

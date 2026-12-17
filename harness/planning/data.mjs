import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectBrief, parse } from '../checks/brief.mjs';
import { identify } from '../review/layout.mjs';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const sha = data => createHash('sha256').update(data).digest('hex');
export const json = (file, data) => writeFileSync(file, JSON.stringify(data,null,2)+'\n');
export const modes = ['left','right','wide'];

export function readPlan(id) {
  if (!/^weekly-\d{4}-w(?:0[1-9]|[1-4]\d|5[0-3])$/.test(id)) throw Error('주간 보고 ID를 확인하세요.');
  const dir = resolve(root,'sources',id);
  const read = name => readFileSync(resolve(dir,name+'.md'),'utf8');
  const activity = read('activity'), brief = read('brief');
  const {fields} = parse(brief);
  const {layout,hash} = inspectBrief(id,activity,brief,fields.layout_status==='awaiting_review');
  const pages = identify(layout,hash);
  const slides = pages.map((p,i) => ({
    slideId:p.slideId, activityIds:p.id==='-'?[]:p.id.split(',').map(s=>s.trim()),
    layout:{mode:p.mode,ratio:p.ratio}, title:p.title,
    blocks:[{type:'text',intro:p.intro,lines:p.lines},...(modes.includes(p.mode)?[{type:'figure',file:p.fig}]:[])],
    references:p.paper??null, speakerNotes:null, reviewNote:p.note,
    role:['cover','summary'][i]??'detail'
  }));
  const assets = Object.entries(layout.assets).map(([file,url])=>({file,sha256:sha(Buffer.from(url.split(',')[1],'base64'))}));
  const deck = {schemaVersion:'1.0',deckId:id,week:layout.week,reviewHash:hash,status:fields.layout_status,assets,slides};
  return {activity,brief,layout:{...layout,pages},hash,deck,dir,out:resolve(root,'.artifacts',id,'drafts',hash.slice(0,12))};
}

export function savePlan(plan) {
  mkdirSync(plan.out,{recursive:true});
  json(resolve(plan.out,'deck.json'),plan.deck);
}

export function extractEdit(text) {
  const s = text.trim();
  const raw = s.startsWith('{') ? s : s.match(/<script type="application\/json" id="seed">([\s\S]*?)<\/script>/)?.[1];
  if (!raw) throw Error('기획안 JSON 또는 편집본 HTML이 필요합니다.');
  return JSON.parse(raw);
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
  const reviewed=inspectBrief(edit.deck,plan.activity,brief,true,plan.dir);
  return {brief,changes,...reviewed};
}

import {hash} from '../core/hashing.mjs';

export function diff(before,after){
  const changes=[];
  const add=(code,slideId,blockId,from,to)=>{
    if(hash([from])!==hash([to]))changes.push({code,slideId,blockId,from,to});
  };
  const index=(items,key)=>new Map(items.map(item=>[item[key],item]));
  function compare(a,b,callback){
    const prev=index(a,'id'),next=index(b,'id');
    for(const id of new Set([...prev.keys(),...next.keys()]))callback(id,prev.get(id),next.get(id));
  }
  const {slides:a,assets:x,...meta}=before,{slides:b,assets:y,...updated}=after;
  for(const key of new Set([...Object.keys(meta),...Object.keys(updated)])){
    if(key==='revision')continue;
    add(({designSystem:'DESIGN_CHANGED',profile:'PROFILE_CHANGED',title:'TITLE_CHANGED',sourceHash:'SOURCE_CHANGED'})[key]??'METADATA_CHANGED',
      undefined,key,meta[key],updated[key]);
  }
  compare(x,y,(id,l,r)=>add('ASSET_CHANGED',undefined,id,l,r));
  compare(a,b,(id,l,r)=>{
    if(!l||!r)return add(l?'SLIDE_REMOVED':'SLIDE_ADDED',id,undefined,l,r);
    add('SLIDE_MOVED',id,undefined,a.indexOf(l)+1,b.indexOf(r)+1);
    const {blocks:p,...s}=l,{blocks:q,...t}=r;
    for(const k of new Set([...Object.keys(s),...Object.keys(t)]))
      add(({title:'TITLE_CHANGED',layout:'LAYOUT_CHANGED',notes:'NOTES_CHANGED'})[k]??'CONTENT_CHANGED',id,k,s[k],t[k]);
    add('BLOCK_ORDER_CHANGED',id,undefined,p.map(e=>e.id),q.map(e=>e.id));
    compare(p,q,(key,u,v)=>add(({figure:'ASSET_CHANGED',table:'TABLE_CHANGED',equation:'EQUATION_CHANGED'})[v?.type??u.type]??'CONTENT_CHANGED',id,key,u,v));
  });
  return changes;
}
export function scopes(spec){
  return Object.fromEntries(Object.entries({
    content:spec.slides.map(({id,title,role,blocks,references})=>({id,title,role,blocks,references})),
    layout:spec.slides.map(({id,layout})=>({id,layout})),assets:spec.assets,
    notes:spec.slides.map(s=>s.notes??''),profile:[spec.profile,spec.designSystem],
    metadata:[spec.title,spec.week,spec.language,spec.references,spec.sourceHash]
  }).map(([key,value])=>[key,hash(value)]));
}

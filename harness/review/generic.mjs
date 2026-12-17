import { readFileSync } from 'node:fs';
import { isAbsolute, extname } from 'node:path';
import { inside } from '../core/paths.mjs';
import { sha } from '../core/hashing.mjs';

const media = ['left','right','wide'];
const modes = [...media,'text','cover','comparison','table'];
const mime = new Map(Object.entries({
  '.png':'png','.jpg':'jpeg','.jpeg':'jpeg','.webp':'webp','.gif':'gif','.svg':'svg+xml'
}));

function images(spec, dir) {
  const assets = Object.create(null);
  for (const {id,path,sha256} of spec.assets) {
    if (isAbsolute(path)) throw Error('그림 경로는 원본 폴더 기준으로 입력하세요.');
    const file = inside(dir,path);
    const type = mime.get(extname(path).toLowerCase());
    if (!type) continue;
    const data = readFileSync(file);
    if (sha256 && sha(data)!==sha256.toLowerCase()) throw Error('원본 그림이 변경되었습니다. '+id);
    assets[id] = 'data:image/'+type+';base64,'+data.toString('base64');
  }
  return assets;
}

function pageOf(slide,assets) {
  const {id,title,layout,blocks} = slide;
  const text = blocks.find(b=>b.type==='text');
  const figure = blocks.find(b=>b.type==='figure');
  const table = blocks.find(b=>b.type==='table');
  const mode = layout.type==='split' ? layout.direction??'left' : layout.type;
  const locked = !modes.includes(mode) || blocks.length!==[text,figure,table].filter(Boolean).length
    || Boolean(table)!==(mode==='table') || Boolean(figure)!==media.includes(mode)
    || (figure && (!Object.hasOwn(assets,figure.assetId) || (layout.type==='split' && blocks[0]!==figure)))
    || (table && (text?.content || table.rows.some(row=>row.some(cell=>/[\t\r\n]/.test(cell)))));
  return {
    slideId:id, id, title, short:title.slice(0,9), inc:true, locked:Boolean(locked),
    mode:locked?'custom':mode, ratio:Number(((layout.ratio??0.65)*100).toFixed(10)),
    fig:figure?.assetId??Object.keys(assets)[0]??'',
    intro:text?.intro??'', lines:table?table.rows.map(row=>row.join('\t')).join('\n'):text?.content??'',
    notes:slide.notes??'', note:slide.reviewNote??''
  };
}

export function toLayout(spec,dir) {
  const assets = images(spec,dir);
  return {generic:true, deck:spec.deckId, week:spec.title, assets,
    pages:spec.slides.map(slide=>pageOf(slide,assets))};
}

function updateBody(slide,p,prev,ids) {
  const {blocks} = slide;
  const find = type=>blocks.find(b=>b.type===type);
  function add(type) {
    let id = slide.id+'-'+type;
    for (let i=2;ids.has(id);i++) id=slide.id+'-'+type+'-'+i;
    ids.add(id);
    const block = {id,type};
    if(type==='figure')blocks.unshift(block);
    else blocks.push(block);
    return block;
  }
  const split = ['left','right'].includes(p.mode);
  if (prev.mode!==p.mode || (split && Number(p.ratio)!==prev.ratio)) {
    slide.layout = split ? {type:'split',direction:p.mode,ratio:Number(p.ratio)/100} : {type:p.mode};
  }
  if (prev.mode===p.mode && prev.lines===p.lines && prev.intro===p.intro && prev.fig===p.fig) return;

  if (media.includes(p.mode)) (find('figure')??add('figure')).assetId=p.fig;
  const table = p.mode==='table';
  if (table) (find('table')??add('table')).rows=p.lines.split(/\r?\n/).map(row=>row.split('\t'));
  const content = table?'':p.lines;
  if (content || p.intro || find('text')) {
    const text = find('text')??add('text');
    text.content=content;
    if (p.intro || 'intro' in text) text.intro=p.intro;
  }
  slide.blocks=blocks.filter(b=>(b.type!=='figure'||media.includes(p.mode)) && (b.type!=='table'||table));
}

export function applyEdit(spec,edit,hash,dir) {
  if (typeof hash!=='string' || !hash || edit?.reviewHash!==hash || (edit.deck!==undefined && edit.deck!==spec.deckId)
      || !Array.isArray(edit.pages)) throw Error('검토 해시와 원본 덱을 확인하세요.');
  const next=structuredClone(spec);
  if (edit.week!==undefined) {
    if (typeof edit.week!=='string' || !edit.week.trim()) throw Error('발표 제목을 확인하세요.');
    next.title=edit.week;
  }
  const {assets,pages}=toLayout(next,dir);
  const originals=new Map(next.slides.map((s,i)=>[s.id,{slide:s,page:pages[i]}]));
  const ids=new Set(next.slides.flatMap(s=>s.blocks.map(b=>b.id)));
  const seen=new Set();
  next.slides=[];
  for (const p of edit.pages) {
    const id=p?.slideId;
    if (typeof id!=='string'||!id.trim()||seen.has(id)||typeof p.inc!=='boolean')
      throw Error('장 ID 중복 또는 포함 여부를 확인하세요.');
    seen.add(id);
    // Earlier exclusions can remain in a saved HTML after the spec has dropped them.
    if (!p.inc) continue;
    const original=originals.get(id);
    if (!original && (p.id!=='-' || !/^[a-zA-Z0-9_-]+$/.test(id))) throw Error('알 수 없는 장 ID입니다. '+id);
    const slide=original?.slide??{id,role:'detail',title:'',layout:{type:'text'},blocks:[]};
    const prev=original?.page??pageOf(slide,assets);
    if (['title','intro','lines','note','fig'].some(k=>typeof p[k]!=='string')
        || !p.title.trim() || (p.notes!==undefined && typeof p.notes!=='string')) throw Error('장 내용을 확인하세요. '+id);
    if (prev.locked) {
      if (['mode','lines','intro','fig','ratio'].some(k=>p[k]!==prev[k]))
        throw Error('복합 배치의 본문은 수정할 수 없습니다. '+id);
    } else {
      if (!modes.includes(p.mode) || (p.fig && !Object.hasOwn(assets,p.fig)) || (media.includes(p.mode)&&!p.fig)
          || !['number','string'].includes(typeof p.ratio) || !String(p.ratio).trim()
          || !(Number(p.ratio)>=0 && Number(p.ratio)<=100)) throw Error('배치, 그림과 너비를 확인하세요. '+id);
      updateBody(slide,p,prev,ids);
    }
    slide.title=p.title;
    if (p.note!==prev.note) slide.reviewNote=p.note;
    if (p.notes!==undefined && p.notes!==prev.notes) slide.notes=p.notes;
    next.slides.push(slide);
  }
  if (!next.slides.length || pages.some(p=>!seen.has(p.slideId))) throw Error('모든 원본 장을 유지하고 제외할 장을 표시하세요.');
  return next;
}

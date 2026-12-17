import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { json } from '../planning/data.mjs';

const esc = s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
export function report(out,data){
  const {id,issues,pages,count,full}=data;
  const tally=Object.fromEntries(['ERROR','SKIPPED','WARNING','REVIEW','PASS'].map(k=>[k,issues.filter(x=>x.level===k).length]));
  json(resolve(out,'report.json'),{...data,tally});
  const rows=list=>list.map(x=>'<li><b class="'+esc(x.level)+'">'+esc(x.level)+'</b> <small>'+esc(x.code)+'</small> '+esc(x.message)+' '+esc(x.file)+(x.line?' L'+esc(x.line):'')+'</li>').join('');
  const picture=(file,label)=>file?'<a href="'+esc(file)+'"><img loading="lazy" alt="'+esc(label)+'" src="'+esc(file)+'"></a>':'';
  const cards=Array.from({length:count},(_,i)=>{
    const p=pages[i]??{}, list=issues.filter(x=>x.page===i+1);
    if(!p.image&&!list.length)return '';
    return '<article><h2>'+String(i+1).padStart(2,'0')+'장</h2>'+picture(p.image,'원본')+picture(p.annotation,'검사 영역')+picture(p.baseline,'이전 기준')+'<ul>'+rows(list)+'</ul></article>';
  });
  const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <title>${esc(id)} 검사 결과</title><style>
  body{max-width:1220px;margin:4vh auto;background:#f2f5fa;color:#192e49;padding:0 3%;font:16px/1.55 "Malgun Gothic",sans-serif}
  article,section{background:white;border:1px solid #d4deeb;padding:18px;border-radius:10px;min-width:0}
  main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(460px,100%),1fr));gap:16px;margin-top:20px}
  h2{margin:0 0 12px}li{margin:7px 0;overflow-wrap:anywhere}ul{padding-left:20px}img{width:100%}small{color:#586780}
  b{color:#236654}.ERROR{color:#ac202f}.SKIPPED,.WARNING{color:#975000}.REVIEW{color:#2c53a0}
  </style><header>${full?'전체 검사':'정적 검사'} · ${count}장<h1>${esc(id)} · ${esc(data.mode)} · ${esc(data.status)}</h1>
  <p>${Object.entries(tally).map(([k,n])=>'<b class="'+k+'">'+k+' '+n+'</b>').join('　')}</p></header>
  <section><ul>${rows(issues.filter(x=>!x.page||x.page>count))}</ul></section><main>${cards.join('')}</main></html>`;
  writeFileSync(resolve(out,'report.html'),html);
  return tally;
}

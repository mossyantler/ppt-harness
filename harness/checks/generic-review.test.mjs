import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../core/paths.mjs';
import { sha } from '../core/hashing.mjs';
import { validateSpec } from '../schemas/index.mjs';
import { extractEdit } from '../planning/data.mjs';
import { writeReview } from '../review/layout.mjs';
import { applyEdit, toLayout } from '../review/generic.mjs';

function fixture(t) {
  const out=join(root,'.artifacts');
  mkdirSync(out,{recursive:true});
  const dir=mkdtempSync(join(out,'generic-review-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const assets=['one','two'].map(id=>{
    const path=id+'.png';
    writeFileSync(join(dir,path),id);
    return {id,path,sha256:sha(id)};
  });
  const spec={schemaVersion:'1.0',profile:'generic',deckId:'demo',title:'발표',assets,slides:[
    {id:'result',role:'results',title:'결과 </script>',layout:{type:'split',direction:'left',ratio:0.6},
      blocks:[{id:'f',type:'figure',assetId:'one',caption:'그림'},{id:'t',type:'text',content:'내용',emphasis:['내용']}],
      notes:'대본',references:['ref']},
    {id:'data',role:'detail',title:'표',layout:{type:'table'},
      blocks:[{id:'table',type:'table',rows:[['a','b'],['1','2']],unit:'m'}]},
    {id:'other',role:'detail',title:'수식',layout:{type:'custom'},
      blocks:[{id:'e',type:'equation',latex:'x'}]}
  ],references:['ref']};
  const seed=(deck=spec,hash='abc')=>extractEdit(readFileSync(writeReview(toLayout(deck,dir),hash,dir),'utf8'));
  return {dir,spec,seed};
}

test('one generic page opens at zero, retains stable IDs and escapes HTML',t=>{
  const {spec,dir,seed}=fixture(t);
  spec.slides.length=1;
  const edit=seed();
  assert.equal(edit.i,0);
  assert.equal(edit.generic,true);
  assert.equal(edit.pages[0].slideId,'result');
  assert.equal(edit.pages[0].ratio,60);
  assert.equal(toLayout(spec,dir).assets.one,'data:image/png;base64,b25l');
  assert.deepEqual(applyEdit(spec,edit,'abc',dir),spec);
  const weekly=writeReview({deck:'week',pages:[{},{}],assets:{}},'weekly',dir);
  assert.equal(extractEdit(readFileSync(weekly,'utf8')).i,1);
});

test('HTML and JSON edits preserve metadata, ordering and repeated exclusions',t=>{
  const {spec,dir,seed}=fixture(t);
  const original=structuredClone(spec);
  const edit=seed();
  const [result,data,other]=edit.pages;
  assert.equal(data.lines,'a\tb\n1\t2');
  Object.assign(result,{title:'새 결과',fig:'two',mode:'right',ratio:'85',intro:'요점',lines:'수정',notes:'노트',note:'확인'});
  Object.assign(data,{lines:'a\tb\n1\t3'});
  other.inc=false;
  edit.pages=[data,other,result,{...result,id:'-',slideId:'new',mode:'comparison',lines:'A\nB'}];
  const next=applyEdit(spec,extractEdit(JSON.stringify(edit)),'abc',dir);
  validateSpec(next);
  assert.deepEqual(spec,original);
  assert.deepEqual(next.slides.map(s=>s.id),['data','result','new']);
  assert.deepEqual(next.slides[0].blocks[0],{...spec.slides[1].blocks[0],rows:[['a','b'],['1','3']]});
  assert.deepEqual(next.slides[1],{...spec.slides[0],title:'새 결과',notes:'노트',reviewNote:'확인',
    layout:{type:'split',direction:'right',ratio:0.85},
    blocks:[{...spec.slides[0].blocks[0],assetId:'two'},{...spec.slides[0].blocks[1],intro:'요점',content:'수정'}]});
  assert.equal(next.slides[2].layout.type,'comparison');
  assert.deepEqual(applyEdit(next,{...edit,reviewHash:'def'},'def',dir),next);
  const again=seed(next,'def');
  again.pages[0].mode='wide';
  again.pages[1].inc=false;
  const final=applyEdit(next,again,'def',dir);
  assert.equal(final.slides[0].layout.type,'wide');
  assert.deepEqual(applyEdit(final,seed(final,'ghi'),'ghi',dir),final);
});

test('complex slides preserve source blocks and reject destructive edits',t=>{
  const {spec,dir,seed}=fixture(t);
  const edit=seed();
  const p=edit.pages[2];
  assert.equal(p.locked,true);
  p.title='식';
  p.locked=false;
  assert.deepEqual(applyEdit(spec,edit,'abc',dir).slides[2],{...spec.slides[2],title:'식'});
  p.lines='overwrite';
  assert.throws(()=>applyEdit(spec,edit,'abc',dir));
});

test('reject stale reviews, invalid edits and changed or escaping assets',t=>{
  const {spec,dir,seed}=fixture(t);
  const edit=seed();
  for (const change of [
    e=>e.reviewHash='old',e=>e.deck='other',e=>e.pages.pop(),e=>e.pages.push(e.pages[0]),
    e=>e.pages.forEach(p=>p.inc=false),e=>e.pages[0].fig='../bad.png',
    e=>e.pages[0].ratio='101',e=>e.pages[0].mode='invalid',e=>e.pages[0].inc='false'
  ]) {
    const copy=structuredClone(edit);
    change(copy);
    assert.throws(()=>applyEdit(spec,copy,'abc',dir));
  }
  writeFileSync(join(dir,'one.png'),'changed');
  assert.throws(()=>applyEdit(spec,edit,'abc',dir),/변경/);
  spec.assets[0].path='../outside.png';
  assert.throws(()=>toLayout(spec,dir),/경로/);
});

test('generic cover and split are optional at any position, including width limits',t=>{
  const {spec,dir,seed}=fixture(t);
  const edit=seed();
  edit.week='새 발표';
  edit.pages[1].mode='cover';
  edit.pages[0].inc=false;
  assert.equal(applyEdit(spec,edit,'abc',dir).slides[0].layout.type,'cover');
  edit.pages[0].inc=true;
  for (const ratio of [0,55,100]) {
    edit.pages[0].ratio=String(ratio);
    const next=applyEdit(spec,edit,'abc',dir);
    validateSpec(next);
    assert.equal(next.title,'새 발표');
    assert.equal(next.slides[0].layout.ratio,ratio/100);
    assert.equal(seed(next).pages[0].ratio,ratio);
    assert.equal(next.slides[1].layout.type,'cover');
  }
});

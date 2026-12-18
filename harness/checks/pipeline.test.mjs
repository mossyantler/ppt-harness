import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,cpSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {config} from '../core/config.mjs';
import {create,load,raw,format,inside} from '../core/paths.mjs';
import {hash,sha} from '../core/hashing.mjs';
import {validate} from '../core/pipeline.mjs';
import {initialize,importEdit,readPlan,review} from '../planning/service.mjs';
import {extractEdit} from '../planning/data.mjs';
import {approve,approval} from '../approval/records.mjs';
import {status} from '../approval/state.mjs';
import {diff} from '../approval/diff.mjs';
import {run} from '../cli.mjs';
import {compare} from '../compare.mjs';
const id='generic-basic';
function project(t,options={}){
  const dir=mkdtempSync(join(tmpdir(),'ppt-harness-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  create(join(dir,'harness.config.json'),format(options));
  const cfg=config(dir);
  cpSync(new URL('../fixtures/generic-basic/',import.meta.url),join(cfg.slides,id),{recursive:true});
  return cfg;
}
function setup(t){
  const cfg=project(t),plan=initialize(cfg,id,'generic','Example');
  return {cfg,plan};
}
const readEdit=result=>extractEdit(raw(result.html));

test('all reports invalid, empty, excluded, broken and valid entries exactly once',async t=>{
  const cfg=project(t,{exclude:{archive:'보관'}});
  for(const name of ['Invalid_ID','empty','archive','broken'])mkdirSync(join(cfg.slides,name));
  create(join(cfg.slides,'broken','index.tsx'),'export default [');
  const r=await validate(cfg,'--all');
  assert.deepEqual(r.summary,{discovered:5,passed:1,failed:3,warning:0,incomplete:0,excluded:1});
  assert.equal(r.exitCode,1);
  for(const code of ['INVALID_DECK_ID','EXCLUDED','MISSING_ENTRY','module.parse'])
    assert.ok(r.results.some(d=>d.issues.some(i=>i.code===code)),code);
  for(const d of r.results)assert.ok(existsSync(d.report));
});
test('generic and weekly initialization do not overwrite sources',t=>{
  const {cfg,plan}=setup(t);
  assert.throws(()=>initialize(cfg,id,'generic'));
  assert.equal(plan.spec.slides.length,1);
  assert.equal(readPlan(id,cfg).hash,plan.hash);
  const w=initialize(cfg,'weekly-2027-w02');
  assert.equal(w.spec.profile,'weekly');
  assert.throws(()=>approve(w,hash(w.spec)),/CONTENT_PENDING/);
  assert.equal(w.spec.slides[1].role,'summary');
  assert.throws(()=>readPlan('seminar-demo',cfg,'weekly'));
  assert.throws(()=>readPlan(id,cfg,'weekly'));
});
test('weekly staged review reimports against the original, then invalidates stale edits',t=>{
  const cfg=project(t),p=initialize(cfg,'weekly-2027-w02');
  const e=readEdit(review(p)),f=join(p.dir,'edit.json');
  e.pages[0].title='First';
  create(f,format(e));
  const staged=importEdit(cfg,p,f,false);
  const again=readEdit(staged);
  again.pages[0].title='Second';
  writeFileSync(f,format(again));
  const applied=importEdit(cfg,p,f,true);
  assert.equal(raw(applied.backup),p.original);
  const updated=readPlan(p.spec.deckId,cfg);
  assert.equal(updated.spec.title,'Second');
  assert.throws(()=>importEdit(cfg,updated,f,true));
});
test('generic staged HTML edits preserve BOM, backup, IDs, TSX and approval history',t=>{
  const {cfg,plan}=setup(t);
  const tsx=join(cfg.slides,id,'Intro.tsx'),source=raw(tsx);
  writeFileSync(plan.file,'\uFEFF'+plan.original);
  const p=readPlan(id,cfg);
  assert.equal(status(cfg,p).state,'draft');
  const e=readEdit(review(p));
  assert.equal(status(cfg,p).state,'review_pending');
  assert.throws(()=>approve(p,'incorrect'));
  approve(p,hash(p.spec));
  assert.equal(status(cfg,p).state,'implemented');
  const f=join(p.dir,'edit.json');
  e.pages[0].lines='First';
  create(f,format(e));
  const staged=importEdit(cfg,p,f,false);
  assert.equal(raw(p.file),p.original);
  const again=readEdit(staged);
  again.pages[0].lines='Second';
  writeFileSync(f,format(again));
  const applied=importEdit(cfg,p,f,true);
  assert.equal(raw(applied.backup),p.original);
  assert.equal(raw(p.file).charCodeAt(0),0xfeff);
  const current=readPlan(id,cfg);
  assert.equal(current.spec.slides[0].blocks[0].content,'Second');
  assert.equal(current.spec.slides[0].id,p.spec.slides[0].id);
  assert.equal(status(cfg,current).state,'review_required');
  assert.deepEqual(approval(current).changedScopes,['content']);
  assert.throws(()=>importEdit(cfg,current,f,true));
  assert.throws(()=>approve(current,hash(p.spec)));
  approve(current,hash(current.spec));
  assert.equal(readdirSync(join(p.dir,'approvals')).length,2);
  assert.equal(raw(tsx),source);
});
test('changed source after opening an edit cannot be overwritten',t=>{
  const {cfg,plan}=setup(t),e=readEdit(review(plan)),f=join(plan.dir,'edit.json');
  e.pages[0].lines='Revised';
  create(f,format(e));
  writeFileSync(plan.file,plan.original+' ');
  assert.throws(()=>importEdit(cfg,plan,f,true));
  assert.equal(raw(plan.file),plan.original+' ');
});
test('source conflict and same-name replacement are explicit',t=>{
  const {cfg,plan}=setup(t);
  create(join(plan.dir,'brief.md'),'draft');
  assert.throws(()=>readPlan(id,cfg),/SOURCE_CONFLICT/);
  plan.spec.sourceHash=sha('draft');
  plan.spec.assets=[{id:'a',path:'image.png',sha256:sha('original')}];
  create(join(plan.dir,'image.png'),'changed');
  writeFileSync(plan.file,format(plan.spec));
  assert.throws(()=>readPlan(id,cfg),/ASSET_CHANGED/);
});
test('release requires a plan, user approval, mapping, and rendering even when full is false',async t=>{
  const cfg=project(t);
  const release=()=>validate(cfg,id,{mode:'release',full:false});
  assert.equal((await validate(cfg,id)).exitCode,0);
  assert.equal((await release()).exitCode,1);
  const p=initialize(cfg,id);
  const pending=(await release()).results[0];
  assert.ok(pending.full&&pending.issues.some(i=>i.code==='APPROVAL_MISSING'));
  approve(p,hash(p.spec));
  writeFileSync(p.file,format({...p.spec,title:'changed'}));
  assert.ok((await release()).results[0].issues.some(i=>i.code==='APPROVAL_STALE'));
  rmSync(join(cfg.slides,id,'slide-map.json'));
  assert.ok((await release()).results[0].issues.some(i=>i.code==='MAP_MISSING'));
});
test('static report with edited mode and missing confirmation cannot authorize release',async t=>{
  const {cfg,plan}=setup(t);
  approve(plan,hash(plan.spec));
  const r=(await validate(cfg,id)).results[0];
  r.mode='release';
  delete r.runId;
  create(inside(cfg.artifacts,id,'validation/full/report.json'),format(r));
  assert.equal(status(cfg,plan).state,'implemented');
  await assert.rejects(run(cfg,{command:'release',id,v:{}}));
  assert.ok(!existsSync(join(plan.dir,'releases')));
});
test('status and diff are read only, local compare retains the review hash',async t=>{
  const {cfg,plan}=setup(t),before=readdirSync(cfg.root,{recursive:true});
  for(const command of ['status','diff'])await run(cfg,{id,command,v:{}});
  assert.deepEqual(readdirSync(cfg.root,{recursive:true}),before);
  const result=compare(plan);
  assert.equal(readEdit(result).reviewHash,plan.hash);
  assert.equal(readEdit(result).deck,id);
});
test('diff reports slide order, values, notes, layout and design separately',t=>{
  const {plan}=setup(t);
  const a=plan.spec;
  a.slides.push({...structuredClone(a.slides[0]),id:'b',blocks:[{type:'table',id:'t',rows:[['-1.5%']]}]});
  const b=structuredClone(a);
  b.slides.reverse();
  b.slides[0].blocks[0].rows=[['15%']];
  b.slides[0].layout.type='table';
  b.slides[1].notes='Note';
  b.designSystem={id:'new',version:'2'};
  const codes=diff(a,b).map(d=>d.code);
  for(const code of ['SLIDE_MOVED','TABLE_CHANGED','LAYOUT_CHANGED','NOTES_CHANGED','DESIGN_CHANGED'])assert.ok(codes.includes(code));
});
test('custom paths and invalid settings',async t=>{
  const cfg=project(t,{paths:{slides:'presentations',sources:'plans'}});
  initialize(cfg,id);
  assert.equal((await validate(cfg,id)).exitCode,0);
  for(const bad of [{paths:{sources:'../outside'}},{paths:{output:'slides'}},{validation:{defaultMode:'off'}},{unknown:true}]){
    writeFileSync(join(cfg.root,'harness.config.json'),format(bad));
    assert.throws(()=>config(cfg.root));
  }
});

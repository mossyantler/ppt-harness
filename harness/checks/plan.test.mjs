import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectBrief} from './brief.mjs';
import {identify} from '../review/layout.mjs';
import {extractEdit,reconcile} from '../planning/data.mjs';

const id='weekly-2026-w49';
const activity='---\nperiod_start: "2026-11-30"\n---\n## A01. 예제';
const brief=`---
deck_id: "weekly-2026-w49"
status: "confirmed"
layout_status: "awaiting_review"
approved_hash: ""
emphasize: ["A01"]
summarize: []
exclude: []
---
## 장별 배치
|장|활동|핵심 메시지|배치|점검 사항|
|---|---|---|---|---|
|1|-|예제|표지|연도|
|2|A01|이번 주 연구 진행 사항<br>요약|목록|기간|
|3|A01|가|본문|자료|
|4|A01|나|본문|자료|`;
const {layout,hash}=inspectBrief(id,activity,brief,true);
layout.pages=identify(layout,hash);
const plan={layout,hash,activity,brief};
const edit=()=>structuredClone({...layout,reviewHash:hash});
test('표와 비교 배치는 원문 순서와 셀 값을 유지한다',()=>{
  const e=edit();
  Object.assign(e.pages[2],{mode:'table',lines:'항목\t값\n예시\t10'});
  Object.assign(e.pages[3],{mode:'comparison',lines:'첫째\n둘째'});
  const result=reconcile(plan,e);
  assert.equal(result.layout.pages[2].lines,e.pages[2].lines);
  assert.equal(result.layout.pages[3].mode,'comparison');
  e.pages[2].lines='항목\t값\n예시';
  assert.throws(()=>reconcile(plan,e),/열 수/);
});

test('기획안 JSON과 편집본 HTML은 실행 없이 읽는다',()=>{
  const raw=JSON.stringify(edit());
  assert.deepEqual(extractEdit(raw),extractEdit('<script type="application/json" id="seed">'+raw+'</script><script>throw 1</script>'));
});
test('동일 활동의 두 장을 교환하고 고유 ID와 검토 메모를 보존한다',()=>{
  const e=edit();
  const last=e.pages.pop();
  last.note='검토';
  e.pages.splice(2,0,last);
  const r=reconcile(plan,e);
  assert.equal(r.layout.pages[2].slideId,last.slideId);
  assert.equal(r.layout.pages[2].note,last.note);
  assert.equal(r.layout.pages[2].title,'나');
  assert.notEqual(r.hash,hash);
  assert.throws(()=>inspectBrief(id,activity,r.brief,false),/배치/);
});
for(const [name,change] of [
  ['잘못된 해시',e=>e.reviewHash='x'],['표지 이동',e=>e.pages.reverse()],
  ['중복 장',e=>e.pages.push(e.pages[2])],['누락 장',e=>e.pages.pop()],
  ['미등록 그림',e=>Object.assign(e.pages[2],{mode:'right',fig:'../x.png'})],
  ['활동 변경',e=>e.pages[2].id='A02']
])test(name+' 거부',()=>{const e=edit();change(e);assert.throws(()=>reconcile(plan,e))});

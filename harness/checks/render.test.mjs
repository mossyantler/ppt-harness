import test from 'node:test'
import assert from 'node:assert/strict'
import { check, inspect, annotate } from './render/checks.mjs'
import { withBrowser } from './render/browser.mjs'
import { render } from './render/index.mjs'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'

const text = {kind:'text',x:120,y:100,w:100,h:40,size:35,label:'본문'}
const codes = boxes => check(boxes,true).map(f=>f.code)

test('정상 경계와 부모 배경은 겹침에서 제외한다',()=>{
  assert.deepEqual(codes([text,{...text,kind:'box'}, {...text,x:220}]),[])
})
test('캔버스 이탈, 잘림, 이미지 및 수식 실패를 검출한다',()=>{
  assert.deepEqual(codes([{...text,kind:'box',w:3000,clip:true},{...text,broken:true,kind:'image'},{math:true}]),
    ['clip','bounds','image','math'])
})
test('주간 보고의 글자 크기와 여백을 구분한다',()=>{
  const small = {...text,x:50,size:16}
  assert.deepEqual(codes([small]),['font','margin'])
  assert.deepEqual(check([small],false),[])
})
test('그림과 글자의 겹침은 검토 대상으로 표시한다',()=>{
  const [issue]=check([text,{...text,kind:'image'}],true)
  assert.equal(issue.level,'REVIEW')
  assert.equal(issue.code,'overlap')
})
test('잘못된 덱 경로를 차단한다',async()=>{
  await assert.rejects(render('../deck','.'),/덱 ID/)
})

test('Edge에서 실제 잘림과 겹침을 찾고 표시한다',{skip:process.env.RENDER_EDGE_TEST!=='1'},async()=>{
  const out=resolve('.artifacts/weekly-2026-w51/render-test')
  await mkdir(out,{recursive:true})
  await withBrowser(out,async b=>{
    await b.evaluate(`document.body.innerHTML='<main data-osd-preview><div style="width:3000px">wide</div><div style="height:5px;overflow:hidden">clip</div><img src="data:image/png;base64,AA=="><b style="position:absolute;left:200px;top:200px">test</b><i style="position:absolute;left:200px;top:200px">test</i></main>'`)
    const {boxes}=await b.evaluate('('+inspect+')()')
    const findings=check(boxes,false)
    for (const code of ['clip','bounds','image','overlap']) assert.ok(findings.some(f=>f.code===code),code)
    const before=await b.screenshot()
    await b.evaluate('('+annotate+')('+JSON.stringify(findings)+')')
    assert.notDeepEqual(await b.screenshot(),before)
  })
})

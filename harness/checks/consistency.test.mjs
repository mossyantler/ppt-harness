import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { checkConsistency } from './consistency.mjs'
import { inspect } from './render/checks.mjs'
import { withBrowser } from './render/browser.mjs'

const source = `import Result from './pages/Result'
const Cover = () => <main>Results</main>
const pages = [Cover, Result] as const
export default pages
export const notes = [undefined, 'note'] satisfies string[]`
const hash = bytes=>createHash('sha256').update(bytes).digest('hex')
function fixture(t) {
  mkdirSync('.artifacts',{recursive:true})
  const root=mkdtempSync(resolve('.artifacts/consistency-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const slides=join(root,'slides')
  const dir=join(slides,'demo')
  const index=join(dir,'index.tsx')
  const asset=join(root,'sources/demo/assets/a.png')
  mkdirSync(join(dir,'pages'),{recursive:true})
  mkdirSync(join(root,'sources/demo/assets'),{recursive:true})
  writeFileSync(index,source)
  writeFileSync(join(dir,'pages/Result.tsx'),'export default function Result(){return <main/>}')
  writeFileSync(asset,'original')
  const sha256=hash('original')
  const title='Results'
  const layout={type:'split',direction:'left',ratio:0.6}
  const spec={deckId:'demo',schemaVersion:'1.0',profile:'generic',title,
    assets:[{id:'a',path:'assets/a.png',sha256}],
    slides:[
      {id:'one',role:'results',title,layout:{type:'table'},blocks:[{id:'t',type:'table',rows:[['A','B'],['1','2']]}]},
      {id:'two',role:'results',title,layout,notes:'note',blocks:[
        {id:'f',type:'figure',assetId:'a',caption:'Graph'},
        {id:'p',type:'text',intro:'Intro',content:'Body'}]}
    ]}
  const map={deckId:'demo',schemaVersion:'1.0',slides:[
    {slideId:'one',component:'Cover',source:'index.tsx'},
    {slideId:'two',component:'Result',source:'pages/Result.tsx'}]}
  const pages=[
    {slideId:'one',title,text:'Results A B 1 2',layout:{type:'table'},blocks:[{id:'t',type:'table',rows:[['A','B'],['1','2']]}]},
    {slideId:'two',title,text:'Results Graph Intro Body',layout:{...layout},blocks:[
      {id:'f',type:'figure',assetId:'a',caption:'Graph',sha256,x:0,w:60},
      {id:'p',type:'text',intro:'Intro',text:'Body',x:60,w:40}]}]
  return {root,slides,index,asset,spec,map,components:['Cover','Result'],pages,full:true}
}

test('matching inline and imported slides with identical titles leave JSX untouched',t=>{
  const f=fixture(t)
  assert.deepEqual(checkConsistency(f),[])
  assert.equal(readFileSync(f.index,'utf8'),source)
})
for (const [code,change] of [
  ['map.duplicate',f=>f.map.slides[1].slideId='one'],
  ['order',f=>f.map.slides.reverse()],
  ['map.count',f=>f.map.slides.pop()],
  ['components.count',f=>f.components.pop()],
  ['pages.count',f=>f.pages.pop()],
  ['slideId',f=>f.pages.reverse()],
  ['component',f=>writeFileSync(f.index,source.replace('[Cover, Result]','[Result, Cover]'))],
  ['source',f=>f.map.slides[1].source='index.tsx'],
  ['source',f=>f.map.slides[1].source='../../sources/demo/assets/a.png'],
  ['notes',f=>writeFileSync(f.index,source.replace("'note'","'other'"))],
  ['title',f=>f.pages[1].title='Changed'],
  ['text',f=>f.pages[1].text='Results'],
  ['block.p.content',f=>f.pages[1].blocks[1].text='Body plus extra'],
  ['block.p.intro',f=>f.pages[1].blocks[1].intro='Other'],
  ['block.t.rows',f=>f.pages[0].blocks[0].rows=[['A','B','1','2']]],
  ['block.f.caption',f=>f.pages[1].blocks[0].caption='Other'],
  ['block.f.assetId',f=>f.pages[1].blocks[0].assetId='b'],
  ['block.f.sha256',f=>f.pages[1].blocks[0].sha256=hash('changed')],
  ['asset.sha256',f=>writeFileSync(f.asset,'changed')],
  ['layout.type',f=>f.pages[1].layout.type='wide'],
  ['layout.width',f=>f.pages[1].blocks[0].w=40],
  ['layout.position',f=>f.pages[1].blocks[0].x=100]
]) test(code+' mismatch '+change,t=>{
  const f=fixture(t)
  change(f)
  const issues=checkConsistency(f)
  assert.ok(issues.some(v=>v.code==='consistency.'+code && v.level==='ERROR'),JSON.stringify(issues))
  assert.ok(issues.every(v=>v.blocking===true))
})
test('missing evidence and dynamic notes block verification',t=>{
  const f=fixture(t)
  writeFileSync(f.index,source.replace("'note'",'dynamic()'))
  delete f.pages[1].blocks[0].sha256
  const issues=checkConsistency(f)
  for (const code of ['notes','block.f.sha256'])
    assert.ok(issues.some(v=>v.level==='UNVERIFIED' && v.page===2 && v.slideId==='two' && v.blocking && v.code.endsWith(code)))
  assert.ok(checkConsistency({...f,full:false,pages:[]}).every(v=>v.level==='UNVERIFIED'))
})
test('Edge collects visible DOM and hashes the actual img source',{skip:process.env.RENDER_EDGE_TEST!=='1'},async t=>{
  const f=fixture(t)
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20"/></svg>'
  await withBrowser(f.root,async (browser,origin)=>{
    await browser.evaluate('location.href='+JSON.stringify(origin))
    for (let i=0;i<100;i++) {
      if (await browser.evaluate('location.origin==='+JSON.stringify(origin)+' && document.readyState==="complete"').catch(()=>false)) break
      await new Promise(done=>setTimeout(done,50))
    }
    const html=`<main data-osd-preview><section data-harness-slide-id="two" data-harness-layout="split" data-harness-direction="left" data-harness-ratio="0.6">
    <h1 data-harness-title>Results</h1><div style="display:flex">
    <figure style="width:60%;margin:0" data-harness-block-id="f" data-harness-block-type="figure" data-harness-asset-id="a">
    <img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"><figcaption>Graph</figcaption></figure>
    <div style="width:40%" data-harness-block-id="p" data-harness-block-type="text"><b data-harness-intro>Intro</b> <span data-harness-content>Body</span></div></div>
    <div hidden data-harness-block-id="hidden">ignored</div></section></main>`
    await browser.evaluate(`(async()=>{document.body.innerHTML=${JSON.stringify(html)};await document.querySelector('img').decode()})()`)
    f.pages[1]=await browser.evaluate('('+inspect+')()')
    const table = '<main data-osd-preview><div data-harness-slide-id="one" data-harness-layout="table"><h1 data-harness-title>Results</h1><table data-harness-block-id="t" data-harness-block-type="table"><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></div></main>'
    await browser.evaluate('document.body.innerHTML='+JSON.stringify(table))
    f.pages[0]=await browser.evaluate('('+inspect+')()')
    writeFileSync(f.asset,svg)
    f.spec.assets[0].sha256=hash(svg)
    assert.deepEqual(checkConsistency(f),[])
  })
})

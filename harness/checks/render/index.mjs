import { mkdir, writeFile,readFile } from 'node:fs/promises'
import {checkDeck} from '../deck.mjs'
import { resolve, join } from 'node:path'
import { withBrowser } from './browser.mjs'
import { inspect, check, annotate } from './checks.mjs'

export async function render(id,outDir,{profile=id.startsWith('weekly-')?'weekly':'generic'}={}) {
  const issues = [], pages = []
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw Error('잘못된 덱 ID')
  const out=resolve(outDir)
  for (const dir of ['screenshots','annotations']) await mkdir(join(out,dir),{recursive:true})
  try {
    const version=JSON.parse(await readFile('node_modules/@open-slide/core/package.json','utf8')).version
    const legacyCount=version.startsWith('2.0.')?checkDeck(id,{profile}).count:0
    await withBrowser(out,async (browser,origin)=>{
      let total=1
      for (let page=1;page<=total;page++) {
        const state=await browser.navigate(origin+'/s/'+id+(legacyCount?'':'/preview')+'?p='+page,legacyCount)
        if (state.osdPreview==='error') throw Error(await browser.evaluate('document.body.innerText'))
        if (page===1) total=Number(state.osdPreviewTotal)
        if (!Number.isInteger(total) || total!==Number(state.osdPreviewTotal) || Number(state.osdPreviewPage)!==page)
          throw Error('페이지 번호 또는 장수 불일치')
        const {boxes,fonts,...evidence}=await browser.evaluate('('+inspect+')()')
        const file=String(page).padStart(3,'0')+'.png'
        const image='screenshots/'+file
        await writeFile(join(out,image),await browser.screenshot())
        pages.push({...evidence,image})
        if (fonts.length) issues.push({page,level:'WARNING',code:'font-load',message:fonts.join(', ')+' 로드 실패'})
        const findings=check(boxes,profile==='weekly')
        if (findings.length) {
          pages.at(-1).annotation='annotations/'+file
          findings.forEach(({box,message,...issue},i)=>issues.push({...issue,page,message:'#'+(i+1)+' '+message+' · annotations/'+file}))
          await browser.evaluate('('+annotate+')('+JSON.stringify(findings)+')')
          await writeFile(join(out,'annotations',file),await browser.screenshot())
        }
      }
    })
    if (!issues.length) issues.push({level:'PASS',code:'render',message:pages.length+'장 렌더링 검사 통과'})
  } catch (e) {
    issues.push({level:e.message.includes('Edge 실행 파일 없음')?'SKIPPED':'ERROR',code:'render',message:pages.length+'장 캡처 후 검사 중단 · '+e.message})
  }
  return {issues,pages}
}

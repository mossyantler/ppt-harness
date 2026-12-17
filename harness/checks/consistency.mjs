import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { resolver } from '../adapters/open-slide/resolver.mjs'
import { parse } from '@babel/parser'

const clean = s => typeof s === 'string' ? s.normalize().replace(/\s+/gu,' ').trim() : undefined
const list = items => Array.isArray(items) ? items : []

function localFile(dir, path) {
  if (!path || typeof path !== 'string' || isAbsolute(path) || path.includes(':')) return
  try {
    const file = realpathSync(resolve(dir,path))
    const rel = relative(realpathSync(dir),file)
    if (!isAbsolute(rel) && !rel.startsWith('..'+sep) && statSync(file).isFile()) return file
  } catch { return }
}

function unwrap(node, bindings) {
  const seen = new Set()
  while (node && !seen.has(node)) {
    seen.add(node)
    if (['TSAsExpression','TSSatisfiesExpression','TSNonNullExpression'].includes(node.type)) node=node.expression
    else if (node.type==='Identifier' && bindings?.has(node.name)) node=bindings.get(node.name)
    else return node
  }
}

// Read bindings without evaluating the user's slide code.
function readModule(file) {
  const {program} = parse(readFileSync(file,'utf8'),{sourceType:'module',plugins:['typescript','jsx']})
  const bindings = new Map(), exports = new Map()
  for (const stmt of program.body) {
    if (stmt.type==='ImportDeclaration' && stmt.importKind!=='type') {
      for (const item of stmt.specifiers) if (item.importKind!=='type')
        bindings.set(item.local.name,{type:'Import',path:stmt.source.value,name:item.imported?.name ?? 'default'})
    }
    const exported = stmt.type==='ExportNamedDeclaration'
    if (stmt.type==='ExportDefaultDeclaration') exports.set('default',stmt.declaration)
    if (exported) for (const item of stmt.specifiers)
      if (!stmt.source) exports.set(item.exported.name,item.local)
    const decl = exported ? stmt.declaration : stmt
    if (!decl || decl.declare) continue
    if (['FunctionDeclaration','ClassDeclaration'].includes(decl.type) && decl.id) {
      bindings.set(decl.id.name,decl)
      if (exported) exports.set(decl.id.name,decl)
    }
    if (decl.type==='VariableDeclaration') for (const {id,init} of decl.declarations) {
      if (id.type!=='Identifier') continue
      bindings.set(id.name,init)
      if (exported) exports.set(id.name,id)
    }
  }
  return {bindings,exports,get:name=>unwrap(exports.get(name),bindings)}
}

function sourceCheck(entry,dir,load,lookup,item,index,flag) {
  const file = localFile(dir,item.source)
  if (!file) flag('source','매핑한 소스 파일이 없거나 덱 범위를 벗어났습니다.')
  const pages = entry?.get('default')
  const name = unwrap(pages?.elements?.[index])?.name
  if (!name || pages.type!=='ArrayExpression') flag('source','실제 페이지 배열을 해석할 수 없습니다.',true)
  else if (name!==item.component) flag('component','실제 페이지 컴포넌트가 다릅니다. '+name)
  let binding = unwrap(entry?.bindings.get(name),entry?.bindings)
  let actual = localFile(dir,'index.tsx')
  if (binding?.type==='Import') {
    const result = lookup?.(actual,binding.path)
    actual = result?.kind==='module' ? result.path : undefined
    binding = actual && actual===file ? load(actual)?.get(binding.name) : undefined
  }
  if (actual && file && actual!==file) flag('source','실제 컴포넌트 파일이 매핑과 다릅니다.')
  if (!['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression','ClassDeclaration','ClassExpression'].includes(binding?.type))
    flag('source','컴포넌트 정의를 확인할 수 없습니다.',true)
}

function noteCheck(entry,index,expected,flag) {
  if (!entry) return flag('notes','노트 소스를 읽을 수 없습니다.',true)
  const notes = entry.get('notes')
  if (entry.exports.has('notes') && (notes?.type!=='ArrayExpression' || notes.elements.some(n=>n?.type==='SpreadElement')))
    return flag('notes','노트 배열을 해석할 수 없습니다.',true)
  const node = unwrap(notes?.elements[index],entry.bindings)
  let value = ''
  if (node?.type==='StringLiteral') value=node.value
  else if (node?.type==='TemplateLiteral' && !node.expressions.length) value=node.quasis[0].value.cooked
  else if (node && node.name!=='undefined') return flag('notes','동적 노트를 확인할 수 없습니다.',true)
  if (clean(value)!==clean(expected ?? '')) flag('notes','발표 노트가 다릅니다.')
}

function layoutCheck(expected,actual,blocks,compare,flag) {
  for (const key of ['type','direction','ratio']) if (expected?.[key]!=null)
    compare('layout.'+key,expected[key],actual?.[key])
  if (!expected?.type || expected.type==='custom') flag('layout','배치 유형을 자동 검증할 수 없습니다.',true)
  if (expected?.type!=='split' && expected?.direction==null && expected?.ratio==null) return
  const [a,b] = blocks
  if (blocks.length!==2 || !blocks.every(v=>Number.isFinite(v?.x) && Number.isFinite(v.w) && v.w>0))
    return flag('layout','두 영역의 실제 너비와 위치가 필요합니다.',true)
  if (Math.min(a.x+a.w,b.x+b.w)>Math.max(a.x,b.x)+1) flag('layout','분할 영역이 가로로 겹칩니다.')
  if (expected.direction) compare('layout.position',expected.direction,a.x<b.x?'left':'right')
  if (expected.ratio!=null && Math.abs(a.w/(a.w+b.w)-expected.ratio)>0.01)
    flag('layout.width','실제 분할 너비 비율이 다릅니다.')
}

function rendered(slide,page,assets,flag) {
  function compare(key,expected,actual) {
    if (actual==null) flag(key,key+' 확인에 필요한 DOM 정보가 없습니다.',true)
    else if (expected!==actual) flag(key,key+' 값이 명세와 다릅니다.')
  }
  if (!page) return flag('render','렌더링 결과가 없습니다.',true)
  if (page.unmappedText) flag('unmapped','블록에 연결되지 않은 텍스트가 있습니다. '+page.unmappedText.slice(0,60),true)
  if (page.frameCount!=null) compare('frame',1,page.frameCount)
  compare('slideId',slide.id,page.slideId)
  compare('title',clean(slide.title),clean(page.title))
  const text = clean(page.text)
  if (text==null) flag('text','화면 텍스트를 확인할 수 없습니다.',true)
  else for (const value of [slide.title,...slide.blocks.flatMap(b=>[b.content,b.intro,b.caption,...(b.rows?.flat() ?? [])])]) {
    if (value && !text.includes(clean(value))) {
      flag('text','명세에 있는 문구가 화면에 없습니다. '+value.slice(0,60))
      break
    }
  }
  const blocks = list(page.blocks)
  layoutCheck(slide.layout,page.layout,blocks,compare,flag)
  if (!Array.isArray(page.blocks)) flag('blocks','블록 목록을 확인할 수 없습니다.',true)
  else compare('blocks.count',slide.blocks.length,blocks.length)
  for (const [i,block] of slide.blocks.entries()) {
    const actual = blocks[i]
    const key = 'block.'+block.id
    compare(key+'.id',block.id,actual?.id)
    compare(key+'.type',block.type,actual?.type)
    if (block.type==='text') {
      compare(key+'.content',clean(block.content),clean(actual?.text))
      if (block.emphasis?.length) compare(key+'.emphasis',JSON.stringify(block.emphasis.map(clean)),
        actual?.emphasis && JSON.stringify(actual.emphasis.map(clean)))
      if (block.intro || actual?.intro) compare(key+'.intro',clean(block.intro),clean(actual?.intro))
    } else if (block.type==='figure') {
      if (block.alt!=null) compare(key+'.alt',block.alt,actual?.alt)
      if (block.source!=null) compare(key+'.source',clean(block.source),clean(actual?.source))
      compare(key+'.assetId',block.assetId,actual?.assetId)
      if (actual?.broken) flag(key+'.image','그림 로드에 실패했습니다.')
      const asset = assets.get(block.assetId)
      if (!asset) flag(key+'.asset','명세에 그림 자산이 없습니다.')
      else compare(key+'.sha256',asset.sha256.toLowerCase(),actual?.sha256)
    } else if (block.type==='table') {
      const cells = rows=>JSON.stringify(rows.map(row=>row.map(clean)))
      if (block.unit!=null) compare(key+'.unit',clean(block.unit),clean(actual?.unit))
      compare(key+'.rows',cells(block.columns?[block.columns,...block.rows]:block.rows),Array.isArray(actual?.rows)?cells(actual.rows):undefined)
    } else flag(key,'지원하지 않는 블록입니다.',true)
    if (block.caption || actual?.caption) compare(key+'.caption',clean(block.caption),clean(actual?.caption))
  }
}

export function checkConsistency({spec,map,components,pages,root,slides,sources=join(root,'sources'),full=false}) {
  const issues = []
  const report = (page,slideId) => (code,message,unknown=false) => issues.push({
    level:unknown?'UNVERIFIED':'ERROR',code:'consistency.'+code,message,page,slideId,blocking:true
  })
  const global = report(undefined,undefined)
  if (!/^[a-z0-9][a-z0-9-]*$/.test(spec?.deckId) || !spec?.slides?.length) {
    global('spec','덱 명세를 확인할 수 없습니다.',true)
    return issues
  }
  const dir = join(slides,spec.deckId)
  let lookup
  try { lookup = resolver(root,slides,dir) } catch { global('resolver','모듈 경로 설정을 읽을 수 없습니다.',true) }
  const modules = new Map()
  function load(file) {
    if (!file) return
    if (!modules.has(file)) {
      try { modules.set(file,readModule(file)) } catch { modules.set(file,null) }
    }
    return modules.get(file)
  }
  const entry = load(localFile(dir,'index.tsx'))
  const count = spec.slides.length
  if (entry?.get('notes')?.elements?.length>count) global('notes.count','페이지 수보다 노트가 많습니다.')
  if (map?.deckId!==spec.deckId || map?.schemaVersion!=='1.0') global('map','매핑의 덱 ID 또는 버전이 다릅니다.')
  for (const [key,items] of Object.entries({map:map?.slides,components,source:entry?.get('default')?.elements,
    ...(full || pages?.length ? {pages} : {})})) {
    if (!Array.isArray(items)) global(key+'.count',key+' 장수를 확인할 수 없습니다.',true)
    else if (items.length!==count) global(key+'.count',key+' 장수가 명세와 다릅니다.')
  }
  const assets = new Map(list(spec.assets).map(a=>[a.id,a]))
  for (const asset of assets.values()) {
    const index = spec.slides.findIndex(s=>s.blocks.some(b=>b.assetId===asset.id))
    const flag = index<0 ? global : report(index+1,spec.slides[index].id)
    const file = localFile(join(sources,spec.deckId),asset.path)
    if (!file) flag('asset.path','승인 자산을 찾을 수 없습니다. '+asset.id)
    else try {
      if (createHash('sha256').update(readFileSync(file)).digest('hex')!==asset.sha256.toLowerCase())
        flag('asset.sha256','승인 파일의 해시가 다릅니다. '+asset.id)
    } catch { flag('asset.sha256','승인 파일을 읽지 못했습니다. '+asset.id,true) }
  }
  for (const [key,ids] of Object.entries({spec:spec.slides.map(s=>s.id),map:list(map?.slides).map(s=>s?.slideId),
    rendered:list(pages).map(p=>p?.slideId)})) {
    const seen = new Set()
    ids.forEach((id,i)=>{
      if (id && seen.has(id)) report(i+1,id)(key+'.duplicate','슬라이드 ID가 중복됩니다.')
      seen.add(id)
    })
  }
  spec.slides.forEach((slide,i)=>{
    const flag = report(i+1,slide.id)
    const item = map?.slides?.[i]
    if (!item?.slideId || item.slideId!==slide.id) flag('order','슬라이드 ID가 누락되었거나 순서가 다릅니다.')
    if (!components?.[i]) flag('component','페이지 컴포넌트를 확인할 수 없습니다.',true)
    else if (item?.component!==components[i]) flag('component','분석한 페이지 순서와 매핑이 다릅니다.')
    if (item) sourceCheck(entry,dir,load,lookup,item,i,flag)
    noteCheck(entry,i,slide.notes,flag)
    rendered(slide,pages?.[i],assets,flag)
  })
  return issues
}

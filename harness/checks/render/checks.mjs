export async function inspect() {
  const root = document.querySelector('[data-osd-preview]')
  const boxes = []
  const rect = r => ({x:r.x,y:r.y,w:r.width,h:r.height})
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('svg,math,.katex,script,style,[aria-hidden=true]') || !el.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue
    const r = el.getBoundingClientRect()
    const css = getComputedStyle(el)
    const broken = el.matches('img') && !el.naturalWidth
    const kind = el.matches('img,canvas,video') ? 'image' : 'box'
    if (!broken && (!r.width || !r.height)) continue
    const clip = ['hidden','clip'].includes(css.overflowY) && el.scrollHeight > el.clientHeight+2 ||
      ['hidden','clip'].includes(css.overflowX) && el.scrollWidth > el.clientWidth+2
    const image = el.matches('img') && el.naturalWidth && !/\.svg([?#]|$)|^data:image\/svg/i.test(el.currentSrc)
    const stretched = image && css.objectFit==='fill' && Math.abs(r.width/r.height*el.naturalHeight/el.naturalWidth-1)>0.05
    const upscaled = image && Math.min(r.width/el.naturalWidth,r.height/el.naturalHeight)>1.25
    const numeric = el.matches('td') && /^[-+−]?[\d,]+(?:\.\d+)?%?$/.test(el.innerText.trim())
    const alignment = numeric && !['right','end'].includes(css.textAlign)
    boxes.push({...rect(r),kind,broken,clip,stretched,upscaled,alignment,label:el.alt || el.tagName})
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !node.textContent.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const line of range.getClientRects()) if (line.width && line.height)
        boxes.push({...rect(line),kind:'text',size:parseFloat(css.fontSize),label:node.textContent.trim().slice(0,36)})
    }
  }
  for (const el of root.querySelectorAll('.katex-error, merror'))
    boxes.push({...rect(el.getBoundingClientRect()),math:true,label:el.textContent.slice(0,36)})
  const visible = el => el && !el.closest('[aria-hidden=true]') &&
    el.checkVisibility({opacityProperty:true,visibilityProperty:true}) && el.getClientRects().length &&
    el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0
  const all = (parent,selector) => [...parent.querySelectorAll(selector)].filter(visible)
  const frames = all(root,'[data-harness-slide-id]')
  const frame = frames[0] || root
  const data = frame.dataset
  const titles = all(frame,'[data-harness-title]')
  const blocks = []
  for (const el of all(frame,'[data-harness-block-id]')) {
    const {harnessBlockId:id,harnessBlockType:type,harnessAssetId:assetId} = el.dataset
    const block = {id,type,text:el.innerText,...rect(el.getBoundingClientRect())}
    for (const key of ['intro','content','source','unit']) {
      const fields = all(el,'[data-harness-'+key+']')
      if (fields.length===1) block[key==='content'?'text':key] = fields[0].innerText
    }
    if (type==='text') block.emphasis = all(el,'strong,em,[data-harness-emphasis]').map(node=>node.innerText)
    const tables = el.matches('table') ? [el] : all(el,'table')
    if (tables.length===1) block.rows = [...tables[0].rows].filter(visible)
      .map(row=>[...row.cells].filter(visible).map(cell=>cell.innerText))
    const captions = all(el,'[data-harness-caption],figcaption,caption')
    if (captions.length===1) block.caption = captions[0].innerText
    const images = el.matches('img') ? [el] : all(el,'img')
    if (images.length===1) {
      const img = images[0]
      block.alt = img.getAttribute('alt')
      block.assetId = assetId ?? img.dataset.harnessAssetId
      block.broken = !img.naturalWidth
      try {
        const url = new URL(img.currentSrc)
        if (!block.broken && (url.protocol==='data:' || url.origin===location.origin)) {
          const response = await fetch(url,{cache:'force-cache',redirect:'error',signal:AbortSignal.timeout(4000)})
          if (response.ok) {
            const digest = await crypto.subtle.digest('SHA-256',await response.arrayBuffer())
            block.sha256 = Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
          }
        }
      } catch { /* Missing digest is reported by the consistency checker. */ }
    }
    blocks.push(block)
  }
  const unmapped = []
  if (frames.length) {
    const walker = document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      const parent = node.parentElement
      if (node.textContent.trim() && visible(parent) &&
        !parent.closest('[data-harness-title],[data-harness-block-id],[data-harness-chrome],script,style'))
        unmapped.push(node.textContent.trim())
    }
  }
  const evidence = frames.length || blocks.length ? {
    unmappedText:unmapped.join(' '),frameCount:frames.length,slideId:data.harnessSlideId,
    title:titles.length===1 ? titles[0].innerText : undefined,
    layout:{type:data.harnessLayout,direction:data.harnessDirection,
      ratio:data.harnessRatio?.trim() ? Number(data.harnessRatio) : undefined},
    blocks
  } : {}
  return {...evidence,text:root.innerText,boxes,fonts:[...document.fonts].filter(f=>f.status==='error').map(f=>f.family)}
}

export function check(boxes, weekly) {
  const findings = []
  const content = []
  const seen = new Set()
  function flag(box,level,code,message) {
    const key = [code,box.x,box.y,box.w,box.h].join('/')
    if (seen.has(key)) return
    seen.add(key)
    findings.push({box,level,code,message:message+' · '+box.label+' ('+Math.round(box.x)+', '+Math.round(box.y)+')'})
  }
  for (const b of boxes) {
    if (b.broken) flag(b,'ERROR','image','이미지 로드 실패')
    if (b.math) flag(b,'ERROR','math','수식 렌더링 실패')
    if (b.stretched) flag(b,'REVIEW','figure.aspect','그림 종횡비가 원본과 다릅니다')
    if (b.upscaled) flag(b,'REVIEW','figure.resolution','원본보다 125% 넘게 확대된 그림입니다')
    if (weekly && b.alignment) flag(b,'REVIEW','table.number','숫자 열의 오른쪽 정렬을 확인하세요')
    if (b.clip) flag(b,'WARNING','clip','숨겨진 영역에 내용이 있어요')
    if (b.x < -2 || b.y < -2 || b.x+b.w > 1922 || b.y+b.h > 1082)
      flag(b,'ERROR','bounds','캔버스 초과')
    if (b.kind === 'text' && weekly) {
      if (b.size < 22) flag(b,'WARNING','font','22px 미만 글자 확인 · '+b.size+'px')
      if (b.x < 118 || b.x+b.w > 1802) flag(b,'REVIEW','margin','본문 좌우 여백 120px 확인')
    }
    if (!['text','image'].includes(b.kind)) continue
    for (const a of content) {
      const w = Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)
      const h = Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)
      if (w>3 && h>3 && w*h>0.25*Math.min(a.w*a.h,b.w*b.h)) {
        flag(b,'REVIEW','overlap','겹침 확인 · '+a.label)
        break
      }
    }
    content.push(b)
  }
  return findings
}

export function annotate(findings) {
  const canvas = document.createElement('canvas')
  canvas.width = 1920
  canvas.height = 1080
  canvas.style.cssText='position:fixed;inset:0;z-index:2147483647;pointer-events:none'
  document.body.append(canvas)
  const ctx = canvas.getContext('2d')
  ctx.lineWidth = 4
  ctx.font = 'bold 18px Arial'
  findings.forEach(({box:b,level},i)=>{
    ctx.strokeStyle = ctx.fillStyle = level==='ERROR' ? '#e11d48' : '#b45309'
    const x=Math.max(2,Math.min(1870,b.x)), y=Math.max(2,Math.min(1054,b.y))
    ctx.strokeRect(x,y,Math.max(10,Math.min(1918,x+b.w)-x),Math.max(10,Math.min(1078,y+b.h)-y))
    ctx.fillRect(x,y,44,24)
    ctx.fillStyle='#fff'
    ctx.fillText(String(i+1),x+3,y+19)
  })
}

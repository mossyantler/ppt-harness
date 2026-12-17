// Presenton V2 uses a 1280 × 720 canvas.
function box(x, y, width, height) {
  return { position: { x, y }, size: { width, height } }
}

function text(value, rect, size, color, bold = false) {
  return {
    type: 'text', ...rect, runs: [{ text: value }],
    font: { size, family: 'Pretendard', color, bold, line_height: 1.25 },
    alignment: { horizontal: 'left', vertical: 'top' },
  }
}

export function layout({ title, lines, mode, image = '', ratio = 65 }) {
  const cover = mode === 'cover'
  const side = mode === 'left' || mode === 'right'
  const wide = mode === 'wide'
  if (typeof title !== 'string' || typeof lines !== 'string' ||
      !(cover || side || wide || ['text','summary','comparison','table'].includes(mode))) throw Error('시안 페이지 형식 오류')
  if (typeof image !== 'string' || (image && !/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(image))) {
    throw Error('내장된 래스터 이미지만 허용해요.')
  }
  if (side && (!Number.isInteger(ratio) || ratio < 35 || ratio > 80)) throw Error('그림 너비 범위는 35~80%예요.')
  const background = cover ? '#133d73' : '#ffffff'
  const elements = [{
    type: 'vector', shape: 'polygon', closed: true, decorative: true,
    points: [{ x: 0, y: 0 }, { x: 1280, y: 0 }, { x: 1280, y: 720 }, { x: 0, y: 720 }],
    fill: { color: background },
  }]
  const split = image && (side || cover)
  const width = Math.round(1144 * (side ? ratio : 45) / 100)
  const left = mode === 'left'
  const bodyWidth = split ? 1144 - width : 1168
  const y = cover ? 328 : 144
  elements.push(text(title, box(56, cover ? 150 : 36, cover ? bodyWidth : 1168, cover ? 164 : 96),
    cover ? 48 : 36, cover ? '#ffffff' : '#133d73', true))
  const bodyHeight = image && !split ? (lines ? 150 : 0) : 672 - y
  if (['summary','comparison','table'].includes(mode)) {
    const rows = lines.split('\n')
    const cols = mode==='comparison'?2:1
    const height = Math.floor(528 / Math.ceil(rows.length/cols))
    if (image || height<34 || (cols===2 && rows.length!==2)) throw Error('비교 항목 또는 행 수를 확인하세요.')
    for (const [i,row] of rows.entries()) {
      const cells=mode==='table'?row.split('\t'):[row]
      if(mode==='table' && (cells.length<2 || cells.length!==rows[0].split('\t').length)) throw Error('표 열 개수가 다릅니다.')
      const width=Math.floor(1192/cols/cells.length)
      cells.forEach((value,j)=>{
        const cell=text(value,box(56+(i%cols)*596+j*width,y+Math.floor(i/cols)*height,width-24,height),
          24,!i?'#133d73':'#333b48',!i && mode!=='comparison')
        if(mode==='table' && j) cell.alignment.horizontal='right'
        elements.push(cell)
      })
    }
  } else if (lines) elements.push(text(lines, box(split && left ? 80 + width : 56, y, bodyWidth, bodyHeight),
    bodyWidth < 450 ? 20 : 24, cover ? '#ffffff' : '#333b48'))
  if (image) {
    const rect = split ? box(left ? 56 : 1224 - width, 144, width, 528)
      : box(56, y + bodyHeight + 12, 1168, 660 - y - bodyHeight)
    elements.push({ type: 'image', ...rect, data: image, fit: 'contain', decorative: false })
  }
  return { id: '__blank_slide__', description: 'Preview', background, components: [], elements }
}

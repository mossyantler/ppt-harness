import { randomUUID } from 'node:crypto'
import { Agent, request } from 'node:http'
import { isDeepStrictEqual } from 'node:util'
import { layout } from './layout.mjs'

const ppt = '/api/v1/ppt'
const decks = ppt + '/presentation'
const required = [
  [ppt + '/template/all', 'get'],
  [decks + '/create/blank', 'post'],
  [decks + '/update', 'patch'],
  [decks + '/{id}', 'get'],
]
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

// Direct loopback connections only. Never follow redirects or proxy credentials.
const agent = new Agent({ keepAlive: true, timeout: 4000 })
function client() {
  const port = Number(process.env.PRESENTON_PORT || 5001)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PRESENTON_PORT 설정 오류')
  const origin = 'http://127.0.0.1:' + port
  if (process.env.PRESENTON_URL && process.env.PRESENTON_URL.replace(/\/$/, '') !== origin) {
    throw Error('Presenton 주소는 ' + origin + '만 허용해요.')
  }
  const key = process.env.PRESENTON_API_KEY
  if (key && !/^[!-~]+$/.test(key)) throw Error('PRESENTON_API_KEY 설정 오류')
  function call(path, method = 'GET', content) {
    const headers = { Accept: 'application/json' }
    if (key) headers.Authorization = 'Bearer ' + key
    if (content) headers['Content-Type'] = 'application/json'
    return new Promise((resolve, reject) => {
      const signal = AbortSignal.timeout(method === 'GET' ? 8000 : 30000)
      const req = request(origin + path, { method, headers, signal, agent }, res => {
        res.on('error', () => reject(Error('Presenton 응답 중단')))
        const status = res.statusCode
        if (status !== 200 && status !== 201) {
          res.resume()
          const hint = [401,403,428].includes(status) ? ' 계정 설정과 PRESENTON_API_KEY를 확인하세요.' : ''
          return reject(Error(method + ' ' + path + ' HTTP ' + status + hint))
        }
        const chunks = []
        let size = 0
        res.on('data', chunk => {
          size += chunk.length
          if (size > 110 * 1024 ** 2) return res.destroy(Error('응답 크기 초과'))
          chunks.push(chunk)
        })
        res.on('end', () => {
          try { resolve(JSON.parse(Buffer.concat(chunks).toString())) }
          catch { reject(Error(path + ' JSON 응답 오류')) }
        })
      })
      req.on('error', err => reject(Error('Presenton ' + origin + (signal.aborted ? ' 시간 초과' : ' 연결 실패 ' + err.code))))
      req.end(content)
    })
  }
  return { origin, call }
}

async function capabilities({ call }) {
  const spec = await call('/openapi.json')
  for (const [path, verb] of required) {
    if (!spec?.paths?.[path]?.[verb]) throw Error('Presenton 미지원 경로 ' + verb + ' ' + path)
  }
  const list = await call(ppt + '/template/all?page_size=1')
  if (!Array.isArray(list?.items)) throw Error('Presenton 템플릿 응답 형식 불일치')
}

export async function probe() {
  try {
    const api = client()
    await capabilities(api)
    return { available: true, message: api.origin + ' 템플릿 조회 성공, 빈 덱 생성·수정·조회 API 확인' }
  } catch (error) {
    return { available: false, message: error.message }
  }
}

export async function createPreview(title, pages) {
  if (typeof title !== 'string' || !title.trim() || !Array.isArray(pages) ||
      pages.length < 1 || pages.length > 50) throw Error('제목과 1~50장의 시안이 필요해요.')
  const slides = Array.from(pages, (page, index) => ({
    id: randomUUID(), index, layout_group: 'blank', layout: '__blank_slide__',
    content: {}, properties: null, speaker_note: '', ui: layout(page),
  }))
  if (Buffer.byteLength(JSON.stringify({ title, slides })) > 95 * 1024 ** 2) {
    throw Error('시안 용량이 95 MiB를 초과해요.')
  }
  const api = client()
  await capabilities(api)
  const blank = await api.call(decks + '/create/blank', 'POST', '{}')
  const id = blank?.id
  if (typeof id !== 'string' || !uuid.test(id) || blank.slides?.length !== 1 ||
      blank.slides[0]?.layout !== '__blank_slide__') throw Error('빈 덱 응답 형식 불일치')
  for (const slide of slides) slide.presentation = id
  const url = api.origin + '/presentation?id=' + id
  try {
    await api.call(decks + '/update', 'PATCH', JSON.stringify({ id, title, n_slides: slides.length, slides }))
    const saved = await api.call(decks + '/' + id)
    if (saved?.id !== id || saved.title !== title || saved.slides?.length !== slides.length ||
        slides.some(({ index, ui }) => saved.slides[index]?.index !== index ||
          !isDeepStrictEqual(saved.slides[index].ui, ui))) throw Error('저장된 시안이 입력과 달라요.')
    return url
  } catch (error) {
    throw Error(error.message + ' 미완료 시안 ' + url)
  }
}

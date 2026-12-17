import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { probe, createPreview } from '../adapters/presenton/index.mjs'

const base = '/api/v1/ppt/presentation'
const templates = '/api/v1/ppt/template/all'
const id = '203dc2d0-758f-488d-8d3f-6f3ea2ed4761'
const image = 'data:image/png;base64,AAAA'
const pages = ['cover','text','left','right','wide'].map((mode, i) => ({
  mode, title: '제목 ' + i, lines: 'A\n10% → 0%', ratio: 60, image: i > 1 ? image : '',
}))

async function mock(t, scenario) {
  const requests = []
  let saved
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push([req.method, req.url])
    const send = value => res.end(JSON.stringify(value))
    if (req.headers.authorization !== 'Bearer local-test' || scenario === 'auth') {
      res.statusCode = 401
      return send('local-test')
    }
    if (scenario === 'redirect') {
      res.writeHead(307, { location: '/redirected' })
      return res.end()
    }
    if (req.url === '/openapi.json') return send({ paths: {
      [templates]: { get: {} }, [base + '/create/blank']: { post: {} },
      [base + '/update']: scenario === 'missing' ? {} : { patch: {} },
      [base + '/{id}']: { get: {} },
    } })
    if (req.url === templates + '?page_size=1') return send({ items: [] })
    if (req.url === base + '/create/blank') return send({
      id: scenario === 'bad' ? '../other' : id, slides: [{ layout: '__blank_slide__' }],
    })
    if (req.url === base + '/update') {
      saved = JSON.parse(body)
      return send(saved)
    }
    if (scenario === 'changed') saved.slides[1].ui.elements.pop()
    send(saved)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = String(server.address().port)
  const env = { PRESENTON_PORT: port, PRESENTON_API_KEY: 'local-test', PRESENTON_URL: '' }
  for (const [key, value] of Object.entries(env)) {
    const prev = process.env[key]
    t.after(() => { if (prev === undefined) delete process.env[key]; else process.env[key] = prev })
    process.env[key] = value
  }
  t.after(() => server.close())
  return { requests, port, saved: () => saved }
}

test('probe is read-only, preview writes only the new blank presentation and reads it back', async t => {
  const api = await mock(t)
  assert.equal((await probe()).available, true)
  assert.deepEqual(api.requests, [['GET','/openapi.json'],['GET',templates + '?page_size=1']])
  assert.equal(await createPreview('합성', pages), 'http://127.0.0.1:' + api.port + '/presentation?id=' + id)
  assert.deepEqual(api.requests.slice(-3), [['POST',base+'/create/blank'],['PATCH',base+'/update'],['GET',base+'/'+id]])
  const { slides, n_slides } = api.saved()
  assert.equal(n_slides, 5)
  assert.equal(new Set(slides.map(s => s.id)).size, 5)
  slides.forEach(({ presentation, ui }, i) => {
    assert.equal(presentation, id)
    assert.equal(ui.elements[1].runs[0].text, pages[i].title)
    assert.equal(ui.elements[2].runs[0].text, pages[i].lines)
    if (i > 1) assert.equal(ui.elements[3].data, image)
  })
  assert.equal(slides[2].ui.elements[3].position.x, 56)
  assert.equal(slides[3].ui.elements[3].size.width, 686)
  assert.equal(slides[4].ui.elements[3].size.width, 1168)
})

for (const scenario of ['auth','missing','redirect']) test('probe rejects ' + scenario, async t => {
  const api = await mock(t, scenario)
  const result = await probe()
  assert.equal(result.available, false)
  assert.doesNotMatch(result.message, /local-test/)
  await assert.rejects(createPreview('합성', pages))
  assert.deepEqual(api.requests, [['GET','/openapi.json'],['GET','/openapi.json']])
})

test('reject invalid input and remote endpoint before sending', async t => {
  const api = await mock(t)
  await assert.rejects(createPreview('합성', Array(51).fill(pages[0])))
  await assert.rejects(createPreview('합성', [{...pages[2], image:'https://example.invalid/x'}]))
  process.env.PRESENTON_URL = 'https://example.invalid'
  await assert.rejects(createPreview('합성', pages), /127\.0\.0\.1/)
  assert.equal(api.requests.length, 0)
})

test('invalid blank id prevents PATCH', async t => {
  const api = await mock(t, 'bad')
  await assert.rejects(createPreview('합성', pages), /빈 덱/)
  assert.equal(api.requests.at(-1)[0], 'POST')
})

test('readback mismatch fails closed', async t => {
  await mock(t, 'changed')
  await assert.rejects(createPreview('합성', pages), /입력과 달라요/)
})

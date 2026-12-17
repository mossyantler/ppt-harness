import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

async function poll(fn, label, timeout = 25000) {
  const deadline = Date.now() + timeout
  do {
    const value = await fn()
    if (value) return value
    await delay(100)
  } while (Date.now() < deadline)
  throw Error(label + ' 시간 초과')
}

async function freePort() {
  const socket = createServer().listen(0, 'localhost')
  await once(socket, 'listening')
  const port = socket.address().port
  await new Promise(resolve => socket.close(resolve))
  return port
}

async function connect(url) {
  const ws = new WebSocket(url)
  const pending = new Map()
  let seq = 0
  ws.onmessage = ({data}) => {
    const { id, result, error } = JSON.parse(data)
    const op = pending.get(id)
    if (op) error ? op.reject(Error(error.message)) : op.resolve(result)
  }
  ws.onclose = () => {
    for (const op of pending.values()) op.reject(Error('Edge 연결 종료'))
  }
  await once(ws, 'open', {signal: AbortSignal.timeout(8000)})
  const call = async (method, params = {}) => {
    if (ws.readyState !== 1) throw Error('Edge 연결 종료')
    const id = ++seq
    const op = Promise.withResolvers()
    const timer = setTimeout(() => op.reject(Error(method + ' 시간 초과')), 15000)
    pending.set(id, op)
    try {
      ws.send(JSON.stringify({id, method, params}))
      return await op.promise
    } finally {
      clearTimeout(timer)
      pending.delete(id)
    }
  }
  const evaluate = async expression => {
    const { result, exceptionDetails } = await call('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true})
    if (exceptionDetails) throw Error(result.description || exceptionDetails.text)
    return result.value
  }
  return { call, evaluate, close: () => ws.close(),
    async screenshot() {
      const { data } = await call('Page.captureScreenshot', {format:'png', optimizeForSpeed:true})
      return Buffer.from(data,'base64')
    },
    async navigate(url,legacyCount) {
      const { errorText } = await call('Page.navigate',{url})
      if (errorText) throw Error(errorText)
      if(legacyCount){
        await poll(()=>evaluate('location.href === '+JSON.stringify(url)+' && !!document.querySelector("main [data-osd-canvas] > *")')
          .catch(()=>false),'open-slide 2.0 캔버스')
        // Use the top layer to preserve CSS inheritance and the active React tree.
        await evaluate(`(async()=>{
          const c=document.querySelector('main [data-osd-canvas]');
          const frame=c.parentElement;
          frame.popover='manual';
          frame.style.cssText+=';position:fixed;inset:0;margin:0;padding:0;border:0;transform:none;width:1920px;height:1080px;max-width:none;max-height:none;border-radius:0;visibility:visible;color:inherit;background:white';
          c.style.transform='none';
          c.dataset.osdPreview='ready';
          frame.showPopover();
          const style=document.createElement('style');
          style.textContent='[popover]:popover-open:has(>[data-osd-preview]){position:fixed!important;inset:0!important;width:1920px!important;height:1080px!important;transform:none!important;visibility:visible!important} [data-osd-preview]{transform:none!important}';
          document.head.append(style);
          await document.fonts.ready;
          await Promise.all([...c.querySelectorAll('img')].map(img=>img.decode().catch(()=>{})));
          await new Promise(done=>setTimeout(done,450));
          const r=c.getBoundingClientRect();
          if(Math.abs(r.x)>1||Math.abs(r.y)>1||Math.abs(r.width-1920)>1||Math.abs(r.height-1080)>1)
            throw Error('캔버스 크기가 다릅니다. '+JSON.stringify(r));
        })()`)
        return {osdPreview:'ready',osdPreviewPage:new URL(url).searchParams.get('p'),osdPreviewTotal:legacyCount}
      }
      return poll(async () => {
        const state = await evaluate('location.href === ' + JSON.stringify(url) + ' && ({...document.querySelector("[data-osd-preview]")?.dataset})')
          .catch(e => { if (!/context|navigat/i.test(e.message)) throw e })
        return ['ready','error'].includes(state?.osdPreview) && state
      }, 'open-slide 미리보기')
    }
  }
}

export async function withBrowser(out, run) {
  const edge = ['ProgramFiles(x86)','ProgramFiles','LOCALAPPDATA'].map(k =>
    join(process.env[k] || '', 'Microsoft/Edge/Application/msedge.exe')).find(existsSync)
  if (!edge) throw Error('Edge 실행 파일 없음')
  const port = await freePort()
  const origin = 'http://localhost:' + port
  const profile = await mkdtemp(join(out,'edge-'))
  const children = []
  let browser
  function start(exe,args) {
    const child = spawn(exe,args,{windowsHide:true,stdio:'ignore'})
    children.push(child)
    child.on('error', e => { child.failure = e })
    return () => {
      if (child.failure) throw child.failure
      if (child.exitCode !== null) throw Error(exe + ' 종료 ' + child.exitCode)
    }
  }
  try {
    const serverAlive = start(process.execPath,['node_modules/@open-slide/core/bin.js','dev','--port',String(port),'--no-skills-check'])
    start(edge,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking',
      '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'])
    const target = await poll(async () => {
      // Edge can relaunch the browser process.
      const file = await readFile(join(profile,'DevToolsActivePort'),'utf8').catch(()=>null)
      if (!file) return
      const list = await fetch('http://127.0.0.1:'+parseInt(file)+'/json/list',{signal:AbortSignal.timeout(1200)})
        .then(r=>r.json()).catch(()=>[])
      return list.find(t=>t.type==='page' && t.url==='about:blank')
    }, 'Edge CDP')
    browser = await connect(target.webSocketDebuggerUrl)
    await browser.call('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false})
    await poll(async () => {
      serverAlive()
      return fetch(origin,{signal:AbortSignal.timeout(1500)}).then(r=>r.ok).catch(()=>false)
    }, 'open-slide 서버')
    return await run(browser, origin)
  } finally {
    if (browser) {
      await browser.call('Browser.close').catch(()=>{})
      browser.close()
      await delay(350)
    }
    for (const child of children) if (child.pid && child.exitCode === null) {
      const exit = once(child,'exit',{signal:AbortSignal.timeout(2500)}).catch(()=>{})
      child.kill()
      await exit
    }
    await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:120})
  }
}

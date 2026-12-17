import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {root} from './planning/data.mjs';
function report(ok,label,detail=''){
  console.log(ok?'PASS':'SKIPPED',label,detail);
  if(!ok) process.exitCode=3;
}
const core=resolve(root,'node_modules/@open-slide/core/package.json');
report(typeof WebSocket==='function','Node',process.version);
report(existsSync(core),'open-slide',existsSync(core)?JSON.parse(readFileSync(core)).version:'');
for(const [label,cmd,args] of [
  ['Docker','docker',['version','--format','{{.Server.Version}}']],
  ['Compose','docker',['compose','version']],
  ['PDF 검사','python',['-c','import pymupdf;print(pymupdf.__version__)']]
]){
  const opts={encoding:'utf8',timeout:10000,windowsHide:true};
  let r=spawnSync(cmd,args,opts);
  if(cmd==='docker' && r.error?.code==='ENOENT' && process.platform==='win32'){
    r=spawnSync('wsl',['-d','Ubuntu','-u','root','-e','docker',...args],opts);
  }
  report(r.status===0,label,r.stdout?.trim());
}
try{
  const {probe}=await import('./adapters/presenton/index.mjs');
  const status=await probe();
  report(status.available,'Presenton',status.message);
}catch(e){report(false,'Presenton',e.message)}

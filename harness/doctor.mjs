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
const pdf=spawnSync('python',['-c','import pymupdf;print(pymupdf.__version__)'],
  {encoding:'utf8',timeout:10000,windowsHide:true});
report(pdf.status===0,'PDF 검사',pdf.stdout?.trim());

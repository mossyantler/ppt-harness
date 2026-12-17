import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readdir, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./check_exports.py', import.meta.url));

function inspect(input) {
  return new Promise((done, fail) => {
    const child = execFile('python', ['-X', 'utf8', script], {
      windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error) return fail(Object.assign(error, { detail: stderr.trim().slice(-500) }));
      try { done(JSON.parse(stdout)); } catch (err) { fail(err); }
    });
    child.stdin.on('error', () => {}); // Process failure is reported by execFile.
    child.stdin.end(JSON.stringify(input));
  });
}

export async function checkExports(id, count, pages, outDir, {output='output',formats=['pdf','pptx']}={}) {
  const issues = [];
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(id) || !Number.isInteger(count) || count < 1)
    return [{ level: 'ERROR', code: 'export.input', message: '덱 ID와 예상 장 수를 확인하세요.' }];
  try {
    const dir = resolve(output, id);
    const entries = await readdir(dir, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const files = {};
    for (const ext of formats) {
      const candidates = entries.filter(e => e.isFile() && !e.name.startsWith('~$') &&
        e.name.toLowerCase().endsWith('.' + ext));
      const versions = await Promise.all(candidates.map(async e => {
        const file = join(dir, e.name);
        return { file, time: (await stat(file)).mtimeMs };
      }));
      versions.sort((a,b) => b.time - a.time || b.file.localeCompare(a.file, 'en', { numeric: true }));
      if (versions.length) files[ext] = versions[0].file;
      else issues.push({ level: 'SKIPPED', code: ext + '.missing', message: ext.toUpperCase() + ' 출력물이 없습니다.' });
    }
    if (!Object.keys(files).length) return issues;
    if (files.pdf && files.pptx && files.pdf.slice(0,-4) !== files.pptx.slice(0,-5))
      issues.push({ level: 'WARNING', code: 'export.version', message: '형식별 최신 수정 파일의 이름이 다릅니다. 같은 버전인지 확인하세요.' });
    let pptScreens=false;
    if(files.pptx && process.env.CHECK_POWERPOINT==='1' && pages.length===count){
      try{
        await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-File',
          join(script,'..','powerpoint.ps1'),files.pptx,resolve(outDir,'powerpoint')],
          {windowsHide:true,timeout:120000});
        pptScreens=true;
      }catch(e){issues.push({level:'SKIPPED',code:'pptx.runtime',message:e.message.slice(-350)})}
    }
    issues.push(...await inspect({ files, count, pages, pptScreens, outDir: resolve(outDir) }));
  } catch (error) {
    issues.push({ level: error.code === 'ENOENT' ? 'SKIPPED' : 'ERROR', code: 'export.runtime',
      message: '출력물 검사 실행 실패 · ' + (error.detail || error.message) });
  }
  return issues;
}

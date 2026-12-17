import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkExports } from './export/index.mjs';

const python = spawnSync('python', ['-c', 'import pymupdf']).status === 0;
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'weekly-export-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'output/sample'), { recursive: true });
  return cwd;
}

function inspect(cwd, pages = []) {
  const url = new URL('./export/index.mjs', import.meta.url);
  const code = `import {checkExports} from '${url.href}';
    console.log(JSON.stringify(await checkExports('sample', 2, ${JSON.stringify(pages)}, '.')))`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd }));
}

test('출력물이 없는 경우 형식별로 미검증을 반환한다', async t => {
  assert.deepEqual(inspect(fixture(t)).map(i => i.level), ['SKIPPED', 'SKIPPED']);
  assert.equal((await checkExports('../bad', 2, [], '.'))[0].level, 'ERROR');
});

test('손상된 출력물은 각각 오류로 기록한다', { skip: !python }, t => {
  const cwd = fixture(t);
  for (const ext of ['pdf', 'pptx']) writeFileSync(join(cwd, 'output/sample/a.' + ext), 'broken');
  assert.deepEqual(inspect(cwd).filter(i => i.level === 'ERROR').map(i => i.code), ['pdf.read', 'pptx.read']);
});

test('PDF 장 수와 화면 차이, PPTX 표시 순서와 그림 누락 및 편집 가능성을 검사한다', { skip: !python }, t => {
  const cwd = fixture(t);
  execFileSync('python', ['-c', `
import pymupdf, zipfile
doc = pymupdf.open()
p = doc.new_page(width=640,height=360)
p.insert_text((30,50), "Alpha")
p.get_pixmap().save("same.png")
p.draw_rect((0,90,640,360), fill=(0,0,0))
doc.save("output/sample/a.pdf")
with zipfile.ZipFile("output/sample/a.pptx","w") as z:
 z.writestr("ppt/presentation.xml", '<presentation xmlns:r="r"><sldIdLst><sldId r:id="b"/><sldId r:id="a"/></sldIdLst></presentation>')
 z.writestr("ppt/_rels/presentation.xml.rels", '<Relationships><R Id="a" Type="slide" Target="slides/slide1.xml"/><R Id="b" Type="slide" Target="slides/slide2.xml"/></Relationships>')
 z.writestr("ppt/slides/slide1.xml", '<sld xmlns:r="r"><blip r:embed="missing"/></sld>')
 z.writestr("ppt/slides/slide2.xml", '<sld><txBody><t>Alpha</t></txBody></sld>')
`], { cwd });
  const issues = inspect(cwd, [{ text: 'Alpha', image: 'same.png' }, { text: 'Beta' }]);
  for (const code of ['pdf.count', 'pptx.editable', 'pptx.image']) {
    assert.ok(issues.some(i => i.code === code && i.level === 'ERROR'), JSON.stringify(issues));
  }
  assert.ok(issues.some(i => i.code === 'pdf.visual' && i.page === 1));
  assert.deepEqual(issues.filter(i => i.code === 'pptx.content').map(i => i.page), [2]);
  assert.ok(!issues.some(i => i.code.endsWith('.read')));
});

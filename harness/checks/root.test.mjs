import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkRoot } from './root.mjs';

function workspace(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'weekly-root-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of files) writeFileSync(join(root, name), '');
  return root;
}

test('운영 문서, 설정, 하위 폴더를 허용한다', t => {
  const root = workspace(t, ['readme.md', 'AGENTS.md', '.gitignore', 'package.json']);
  mkdirSync(join(root, 'output', 'weekly-2026-w49'), { recursive: true });
  writeFileSync(join(root, 'output', 'weekly-2026-w49', 'report.pdf'), '');
  assert.deepEqual(checkRoot(root), []);
});

test('제거한 HTML 편집기 파일이 루트에 다시 생기면 보고한다', t => {
  const files = ['SKILL.md', 'styles.css', '_ds_manifest.json', '_adherence.oxlintrc.json'];
  assert.equal(checkRoot(workspace(t, files)).length, files.length);
});

test('루트의 PDF와 PPTX에 출력 경로를 안내한다', t => {
  const root = workspace(t, ['report.PDF', 'report.pptx']);
  const issues = checkRoot(root);
  assert.equal(issues.length, 2);
  for (const issue of issues) assert.match(issue, /output\/<id>\//);
});

test('숨김 파일과 확장자 없는 작업 파일도 감지하고 원본을 보존한다', t => {
  const files = ['.codegraph', 'verbose_-', 'preview.png', '2026-09-14.md'];
  const root = workspace(t, files);
  const issues = checkRoot(root);
  for (const name of files) assert.ok(issues.some(issue => issue.startsWith(name + ' —')));
  assert.deepEqual(readdirSync(root).sort(), files.sort());
});

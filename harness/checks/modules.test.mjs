import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDeck } from './deck.mjs';

const id = 'weekly-2026-w49';
const folder = 'presentations/' + id + '/';
function fixture(t, entry, files = {}) {
  const root = mkdtempSync(fileURLToPath(new URL('./modules-', import.meta.url)));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, source] of Object.entries({ [folder + 'index.tsx']: entry, ...files })) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  }
  return (profile = 'generic') => checkDeck(id, { root, slides: join(root, 'presentations'), profile });
}

test('분리된 페이지와 노트, 별칭, 재수출, 공유 컴포넌트의 의존성을 추적한다', t => {
  const check = fixture(t, "export { pages as default, notes } from './pages'", {
    'tsconfig.json': '{"compilerOptions":{"paths":{"@ui/*":["components/*"],"@theme":["themes/default"]},}}',
    [folder + 'pages/index.ts']: `
      import Title from './Title'
      import { Results as Data } from './barrel'
      export const pages = [Title, Data] as const
      const note = "talk"
      export const notes = [note, undefined]`,
    [folder + 'pages/Title.tsx']: `
      import React from 'react'
      import {Figure} from '@ui/Figure'
      import '@theme'
      throw Error('never execute')
      export default function Title(){return <Figure/>}`,
    [folder + 'pages/barrel.js']: "export * from './Data.jsx'",
    [folder + 'pages/Data.jsx']: "import {Figure} from '@ui/Figure'; export const Results = () => <Figure/>",
    'components/Figure.tsx': `
      import data from './data.json'
      import logo from '@assets/logo.svg?url'
      export const Figure = () => <><img src={logo}/><div>결과입니다.</div></>`,
    'components/data.json': '[]',
    'assets/logo.svg': '<svg/>',
    'themes/default/index.ts': "import './theme.css'",
    'themes/default/theme.css': '',
  });
  const result = check();
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.count, 2);
  assert.deepEqual(result.components, ['Title', 'Data']);
  assert.deepEqual(new Set(result.dependencies.map(d => d.kind)), new Set(['package', 'module', 'asset', 'data', 'style']));
  assert.equal(result.dependencies.filter(d => d.to === 'components/Figure.tsx').length, 2);
  assert.equal(result.dependencies.filter(d => d.to === 'assets/logo.svg').length, 1);
  const weekly = check('weekly');
  assert.ok(weekly.errors.some(e => e.code === 'order.cover'));
  assert.ok(weekly.warnings.some(e => e.code === 'style'));
});

test('중첩 컴포넌트의 이미지 누락과 범위 이탈에 파일과 줄을 표시한다', t => {
  const result = fixture(t, "import Title from './Title'; export default [Title]", {
    [folder + 'Title.tsx']: "import '../../components/Figure'; export default () => <div/>",
    'components/Figure.tsx': "import '@assets/missing.jpg';\nconst F = () => <><img src=\"@assets/other.png\"/><image href=\"../private.svg\"/></>",
    'private.svg': '<svg/>',
  })();
  assert.deepEqual(result.errors.map(e => [e.code, e.file, e.line]), [
    ['asset.missing', 'components/Figure.tsx', 1],
    ['asset.missing', 'components/Figure.tsx', 2],
    ['asset.scope', 'components/Figure.tsx', 2],
  ]);
});

test('순환 경로를 한 번만 보고하고 별칭으로 중복된 페이지를 식별한다', t => {
  const result = fixture(t, "import A from './A'; import { B } from './B'; export default [A,B]", {
    [folder + 'A.tsx']: "import './B'; export default () => <div/>",
    [folder + 'B.ts']: "export {default as B} from './A'",
  })();
  assert.deepEqual(result.warnings.map(w => w.code), ['module.cycle']);
  assert.deepEqual(result.errors.map(e => e.code), ['page.duplicate']);
});

for (const [code, entry] of [
  ['module.missing', "import './absent'"],
  ['module.export', "import {Missing} from './Page'"],
  ['module.export', "export {default as Other} from './Page'"],
  ['module.scope', "import '../../../outside.ts'"],
  ['data.invalid', "import './bad.json'"],
  ['data.missing', "import './missing.json'"],
  ['style.missing', "import './missing.css'"],
  ['package.missing', "import 'ppt-harness-nonexistent-package'"],
  ['module.missing', "import('./missing.js')"],
  ['module.dynamic', "import(path)"],
  ['page.invalid', "import Bad from './assets/bad.png'; export default [Bad]"],
  ['page.invalid', "import Bad from './table.json'; export default [Bad]"],
  ['page.invalid', 'const Bad = createPage(); export default [Bad]'],
  ['structure', 'export default buildPages()'],
]) {
  test(code + ' ' + entry, t => {
    const result = fixture(t, entry.includes('export default') ? entry : entry + '; function A(){} export default [A]', {
      [folder + 'Page.tsx']: 'export const Page = () => <div/>',
      [folder + 'bad.json']: '{',
      [folder + 'assets/bad.png']: '',
      [folder + 'table.json']: '[]',
    })();
    assert.ok(result.errors.some(e => e.code === code), JSON.stringify(result));
  });
}

test('서로 다른 모듈에서 같은 이름을 재수출하면 모호한 페이지를 거부한다', t => {
  const result = fixture(t, "import {Page} from './pages'; export default [Page]", {
    [folder + 'pages.ts']: "export * from './A'; export * from './B'",
    [folder + 'A.tsx']: 'export function Page() {}',
    [folder + 'B.tsx']: 'export function Page() {}',
  })();
  assert.ok(result.errors.some(e => e.code === 'module.export'));
});

test('네임스페이스와 문자열 동적 import를 해석한다', t => {
  const result = fixture(t, "import * as Pages from './pages'; import('./extra'); export default [Pages.Title]", {
    [folder + 'pages.tsx']: 'export function Title() {}',
    [folder + 'extra.ts']: "import './more.css'",
    [folder + 'more.css']: '',
  })();
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.components, ['Title']);
  assert.ok(result.dependencies.some(d => d.to.endsWith('more.css')));
});

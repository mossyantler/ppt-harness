import { realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeModules, unwrap } from '../adapters/open-slide/analyzer.mjs';
import { resolver } from '../adapters/open-slide/resolver.mjs';
import { profiles,selectProfile } from '../profiles/registry.mjs';
import {config} from '../core/config.mjs';
import {discover} from '../core/discovery.mjs';

const defaultRoot = fileURLToPath(new URL('../../', import.meta.url));
const validId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const componentTypes = new Set(['FunctionDeclaration', 'ClassDeclaration', 'ArrowFunctionExpression',
  'FunctionExpression', 'ClassExpression', 'ImportSpecifier', 'ImportDefaultSpecifier']);

function analyze(id, options, profile) {
  const errors = [], warnings = [];
  const fail = (message, page, code = 'structure') =>
    errors.push({ level: 'ERROR', message, code, ...(page ? { page } : {}) });
  const { main, get, resolveValue, dependencies } = analyzeModules({
    ...options, issues: errors, warnings, inspectStyle: profiles.get(profile)?.inspectStyle,
  });
  function arraySize(node, label) {
    const items = node?.elements;
    if (!items || items.some(x => !x || x.type === 'SpreadElement')) {
      fail(label + ' 배열의 길이를 정적으로 확인할 수 없습니다.');
      return;
    }
    return items.length;
  }
  const pages = get('default');
  const count = arraySize(pages?.node, '페이지');
  if (count === 0) fail('슬라이드가 없습니다.');
  const seen = new Map();
  const components = pages?.node?.elements?.map((item, index) => {
    const page = index + 1;
    const expr = unwrap(item);
    const { node } = resolveValue(pages.mod, item);
    const name = expr?.name ?? expr?.property?.name ?? node?.id?.name;
    if (!componentTypes.has(node?.type)) {
      fail(page + '장 페이지 컴포넌트를 확인하세요. ' + (name ?? item?.type ?? '빈 항목'), page, 'page.invalid');
    } else if (seen.has(node)) {
      fail(page + '장 페이지 중복 (' + seen.get(node) + '장과 동일)', page, 'page.duplicate');
    } else seen.set(node, page);
    return name ?? null;
  }) ?? [];
  const notes = get('notes');
  if (notes) {
    const n = arraySize(notes.node, 'notes');
    notes.node?.elements?.forEach((item, index) => {
      const { node } = resolveValue(notes.mod, item);
      if (node?.type !== 'StringLiteral' && node?.type !== 'TemplateLiteral' && node?.name !== 'undefined') {
        fail((index + 1) + '장 notes는 문자열 또는 undefined여야 합니다.', index + 1, 'notes.type');
      }
    });
    if (n > count) fail('notes ' + n + '개가 페이지 수(' + count + '장)를 초과합니다.');
  }
  if (profiles.get(profile)?.checkStructure) {
    const values = new Map();
    for (const [key, value] of main.bindings) values.set(key, resolveValue(main, value).node?.value);
    profiles.get(profile).checkStructure({ id, count, names: components, bindings: main.bindings, values, meta: get('meta')?.node, fail });
  }
  return { count, components, dependencies, errors, warnings };
}

// Source-only callers provide an asset predicate and no module filesystem.
export function inspect(source, id, hasAsset) {
  function lookup(from, raw, jsx) {
    if (jsx && /^(?:https?:|data:|blob:|\/\/|#)/i.test(raw)) return;
    let spec = raw.split(/[?#]/)[0];
    if (jsx && spec.startsWith('assets/')) spec = './' + spec;
    if (!jsx && !/^(?:\.|@assets\/|\/)/.test(spec)) return;
    if (!/^(?:\.\/|@)assets\//.test(spec) || spec.split('/').includes('..') || spec.includes('\\')) {
      return { error: 'asset.scope', message: '자산 범위 밖의 경로 ' + spec };
    }
    if (!hasAsset(spec)) return { error: 'asset.missing', message: '자산 누락 ' + spec };
  }
  const { count, errors, warnings } = analyze(id, { root: defaultRoot, entry: join(defaultRoot, 'index.tsx'), source, lookup }, 'weekly');
  return { count, errors: errors.map(e => e.message), warnings: warnings.map(w => w.message) };
}

export function checkDeck(id, { root = defaultRoot, slides = join(root, 'slides'), profile = typeof id==='string'&&id.startsWith('weekly-')?'weekly':'generic' } = {}) {
  try {
    if (typeof id !== 'string' || !validId.test(id)) throw new Error('잘못된 덱 ID입니다.');
    if (!isAbsolute(root) || !isAbsolute(slides)) throw new Error('root와 slides는 절대 경로여야 합니다.');
    if (!profiles.has(profile)) throw new Error('지원하지 않는 프로필 ' + profile);
    const dir = join(slides, id);
    const entry = join(dir, 'index.tsx');
    if (relative(realpathSync(entry), join(realpathSync(slides), id, 'index.tsx'))) {
      throw new Error('덱 진입점의 연결 경로를 확인하세요.');
    }
    const result = analyze(id, { root, entry, lookup: resolver(root, slides, dir) }, profile);
    return { ...result, count: result.count ?? 0 };
  } catch (error) {
    return { count: 0, components: [], dependencies: [], errors: [{ level: 'ERROR', code: 'deck.load', message: error.message }], warnings: [] };
  }
}

function main(args) {
  const cfg=config();
  const ids=args.length===1&&args[0]==='--all'?discover(cfg,'--all').filter(e=>{
    if(e.excluded)console.log(e.id,'EXCLUDED',e.excluded);
    return !e.excluded;
  }).map(e=>e.id):args;
  if (!ids.length || ids.some(id => !validId.test(id))) {
    console.error('사용법  node harness/checks/deck.mjs <덱 ID> 또는 --all');
    process.exitCode = 2;
    return;
  }
  for (const id of ids) {
    const { count, errors, warnings } = checkDeck(id,{...cfg,profile:selectProfile(cfg,id)});
    if (errors.length) {
      console.error(id, errors.map(e => e.message).join('\n  '));
      process.exitCode = 1;
    } else console.log(id, count + '장 통과' + (warnings.length ? ` (경고 ${warnings.length}건)` : ''));
    for (const w of warnings) console.warn('  경고:', w.message);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));

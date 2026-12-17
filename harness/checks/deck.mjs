import { parse } from '@babel/parser';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const slides = join(root, 'slides');

function unwrap(node) {
  while (['TSSatisfiesExpression', 'TSAsExpression'].includes(node?.type)) node = node.expression;
  return node;
}

function arraySize(node, label, fail) {
  const items = unwrap(node)?.elements;
  if (!items || items.some(x => !x || x.type === 'SpreadElement')) {
    fail(label + ' 배열의 길이를 정적으로 확인할 수 없습니다.');
    return;
  }
  return items.length;
}

const TEXT_PROPS = new Set(['label', 'point', 'name', 'note', 'footer', 'head']);
const MATH_TAGS = new Set(['M', 'Eq', 'MathBlock', 'Frac', 'Sqrt', 'math']);
const MIDDLE_DOT_RE = /[·ㆍ・∙⋅]/u;
const BULLET_TAGS = new Set(['li', 'td', 'Td', 'Lead', 'Title']);
const COLON_TITLE_RE = /(?:^|[^\d])[:：]\s+\S/;
const QUOTE_RE = /[“"][^”"]*[”"]|‘[^’]*’/g;
const WRAPPED_QUOTE_RE = /^(?:“[^”]*”|"[^"]*"|‘[^’]*’)$/;
const POLITE_ALLOW_RE = /(?:감사|고맙)합니다/g;
const B_NIDA_RE = /([가-힣])니[다까](?=[.?!,\s)\]]|$)/g;
const HAEYO_RE = /(?:해요|예요|에요|세요|나요|까요|네요|거든요|아요|어요|여요|돼요)(?=[.?!,\s)\]]|$)/;
const TRAILING_DOT_RE = /[가-힣)\]]\.$/;
const SLOP_PATTERNS = [
  /\btake-home(?:\s+(?:summary|message))?\b/i,
  /\breproducibility\s+snapshot\b/i,
  /\binterpretation\s+boundary\b/i,
  /\bscope\s+boundary\b/i,
  /\bcore\s+claim\b/i,
  /\bkey\s+(?:insight|takeaway)s?\b/i,
  /\btalk\s+thesis\b/i,
  /\bdiscussion\s+prompt\b/i,
  /\bnext\s+steps?\b/i,
  /\bwhat\s+to\s+see\b/i,
  /\breading\s+the\s+figure\b/i,
  /\bexecutive\s+summary\b/i,
  /핵심\s*인사이트/,
  /해석\s*경계/,
  /체계적\s*정립/,
  /시사점\s*도출/,
  /핵심\s*요지/,
];

function findColloquial(text) {
  const stripped = text.replace(QUOTE_RE, '').replace(POLITE_ALLOW_RE, '');
  for (const m of stripped.matchAll(B_NIDA_RE)) {
    const code = m[1].charCodeAt(0) - 0xac00;
    if (code >= 0 && code % 28 === 17) return m[0];
  }
  const h = HAEYO_RE.exec(stripped);
  return h ? h[0] : null;
}

function jsxTagName(nameNode) {
  if (!nameNode) return '';
  if (nameNode.type === 'JSXIdentifier') return nameNode.name;
  if (nameNode.type === 'JSXMemberExpression') return `${jsxTagName(nameNode.object)}.${nameNode.property.name}`;
  return '';
}

function collectVisibleText(node) {
  if (!node) return '';
  if (node.type === 'JSXText') return node.value;
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TemplateLiteral') return node.quasis.map(q => q.value.cooked ?? q.value.raw).join(' ');
  if (node.type === 'JSXExpressionContainer') return collectVisibleText(node.expression);
  if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
    return (node.children ?? []).map(collectVisibleText).join('');
  }
  return '';
}

function checkTextSnippet(raw, loc, warnings, inQuote = false, inMath = false) {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return;
  const line = loc?.start?.line;
  const prefix = line ? `L${line} ` : '';
  const preview = text.length > 36 ? text.slice(0, 36) + '…' : text;
  if (text.includes('—')) {
    warnings.push(`${prefix}본문에 em-dash(—)가 있습니다: "${preview}"`);
  }
  for (const re of SLOP_PATTERNS) {
    const m = re.exec(text);
    if (m) {
      warnings.push(`${prefix}AI·컨설팅투 표현("${m[0]}")을 랩미팅 실무 표현으로 바꾸세요.`);
    }
  }
  if (!inQuote) {
    const dot = !inMath && MIDDLE_DOT_RE.exec(text.replace(QUOTE_RE, ''));
    if (dot) {
      warnings.push(`${prefix}가운뎃점(${dot[0]}) 대신 쉼표, 연결어 또는 여백을 사용하세요: "${preview}"`);
    }
    const colloquial = findColloquial(text);
    if (colloquial) {
      warnings.push(`${prefix}본문에 구어체("${colloquial}")가 있습니다. 개조식으로 줄이고 설명은 notes로 옮기세요: "${preview}"`);
    }
  }
}

function inspectStyle(program, warnings, checkAsset) {
  const seen = new Set();
  function walk(node, inStyleTag = false, inQuote = false, inMath = false) {
    if (!node || typeof node !== 'object') return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item, inStyleTag, inQuote, inMath);
      return;
    }
    if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
      const tag = jsxTagName(node.openingElement?.name);
      const nextMath = inMath || MATH_TAGS.has(tag) || node.openingElement?.attributes.some(
        attr => attr.name?.name === 'role' && attr.value?.value === 'math'
      );
      const nextStyle = inStyleTag || tag === 'style';
      const elemText = !nextStyle ? collectVisibleText(node).replace(/\s+/g, ' ').trim() : '';
      const nextQuote = inQuote || tag === 'q' || tag === 'blockquote' || WRAPPED_QUOTE_RE.test(elemText);
      if (tag === 'Title') {
        if (COLON_TITLE_RE.test(elemText)) {
          const line = node.loc?.start?.line;
          warnings.push(`${line ? `L${line} ` : ''}콜론 제목을 피하고 토픽 제목과 <Lead>로 나누세요: "${elemText}"`);
        }
      }
      if (!nextStyle && !nextQuote && BULLET_TAGS.has(tag) && TRAILING_DOT_RE.test(elemText) && !findColloquial(elemText)) {
        const line = node.loc?.start?.line;
        const preview = elemText.length > 36 ? elemText.slice(0, 36) + '…' : elemText;
        warnings.push(`${line ? `L${line} ` : ''}개조식 항목 끝의 마침표(.)를 생략하세요: "${preview}"`);
      }
      for (const attr of node.openingElement?.attributes ?? []) {
        if (attr.type !== 'JSXAttribute') continue;
        const propName = attr.name?.name;
        if ((tag === 'img' && propName === 'src') ||
            (tag === 'image' && ['href', 'xlinkHref'].includes(propName))) {
          const src = unwrap(attr.value?.expression ?? attr.value);
          if (src?.type === 'StringLiteral') checkAsset(src.value, true);
          if (src?.type === 'TemplateLiteral' && !src.expressions.length) {
            checkAsset(src.quasis[0].value.cooked, true);
          }
        }
        if (TEXT_PROPS.has(propName) || (tag === 'CoverMeta' && propName === 'value')) {
          if (attr.value?.type === 'StringLiteral') {
            checkTextSnippet(attr.value.value, attr.value.loc, warnings, inQuote, nextMath);
          } else if (attr.value?.type === 'JSXExpressionContainer') {
            const expr = attr.value.expression;
            if (expr?.type === 'StringLiteral' || expr?.type === 'TemplateLiteral') {
              checkTextSnippet(collectVisibleText(expr), expr.loc, warnings, inQuote, nextMath);
            } else {
              walk(expr, nextStyle, inQuote, nextMath);
            }
          }
        } else if (propName !== 'style') {
          walk(attr.value, nextStyle, nextQuote, nextMath);
        }
      }
      if (!nextStyle) {
        for (const child of node.children ?? []) {
          if (child.type === 'JSXText') {
            checkTextSnippet(child.value, child.loc, warnings, nextQuote, nextMath);
          } else if (child.type === 'JSXExpressionContainer') {
            const expr = child.expression;
            if (expr?.type === 'StringLiteral' || expr?.type === 'TemplateLiteral') {
              checkTextSnippet(collectVisibleText(expr), expr.loc, warnings, nextQuote, nextMath);
            } else {
              walk(expr, nextStyle, nextQuote, nextMath);
            }
          } else {
            walk(child, nextStyle, nextQuote, nextMath);
          }
        }
      }
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'loc' || k === 'start' || k === 'end' || k === 'extra' || k === 'leadingComments' || k === 'trailingComments' || k === 'innerComments') continue;
      if (v && typeof v === 'object') walk(v, inStyleTag, inQuote, inMath);
    }
  }
  walk(program.body, false, false);
}

// 덱의 코드를 실행하지 않고 정적 선언만 검사한다.
function analyze(source, id, hasAsset) {
  const { program } = parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
  const { body } = program;
  const issues = [];
  const fail = (message, page, code = 'structure') =>
    issues.push({ level: 'ERROR', message, code, ...(page ? { page } : {}) });
  const warnings = [];
  const values = new Map();
  const bindings = new Map();
  function checkAsset(raw, jsx = false) {
    if (jsx && /^(?:https?:|data:|blob:|\/\/|#)/i.test(raw)) return;
    let spec = raw.split(/[?#]/)[0];
    if (jsx && spec.startsWith('assets/')) spec = './' + spec;
    if (!/^(?:\.\/|@)assets\//.test(spec) || spec.split('/').includes('..') || spec.includes('\\')) {
      fail('자산 범위 밖의 경로 ' + spec, undefined, 'asset.scope');
    } else if (!hasAsset(spec)) fail('자산 누락 ' + spec, undefined, 'asset.missing');
  }
  let pages, notes, meta;
  for (const node of body) {
    if (node.type === 'ImportDeclaration') {
      const spec = node.source.value.split(/[?#]/)[0];
      if (spec.startsWith('.') || spec.startsWith('@assets/') || spec.startsWith('/')) checkAsset(spec);
      for (const item of node.specifiers) {
        if (node.importKind !== 'type' && item.importKind !== 'type') bindings.set(item.local.name, item);
      }
    }
    if (node.type === 'ExportDefaultDeclaration') pages = node.declaration;
    const exported = node.type === 'ExportNamedDeclaration';
    const decl = exported ? node.declaration : node;
    if (['FunctionDeclaration', 'ClassDeclaration'].includes(decl?.type) && !decl.declare) {
      bindings.set(decl.id.name, decl);
    }
    if (decl?.type !== 'VariableDeclaration') continue;
    for (const { id: key, init } of decl.declarations) {
      const value = unwrap(init);
      if (key.type === 'Identifier' && !decl.declare) bindings.set(key.name, value);
      if (value?.type === 'StringLiteral') values.set(key.name, value.value);
      if (exported && key.name === 'notes') notes = value;
      if (exported && key.name === 'meta') meta = value;
    }
  }
  function resolveValue(node) {
    const seen = new Set();
    node = unwrap(node);
    while (node?.type === 'Identifier' && node.name !== 'undefined') {
      if (seen.has(node.name)) return;
      seen.add(node.name);
      node = bindings.get(node.name);
    }
    return node;
  }
  pages = resolveValue(pages);
  const count = arraySize(pages, '페이지', fail);
  if (count === 0) fail('슬라이드가 없습니다.');
  const seenPages = new Map();
  const names = pages?.elements?.map((item, index) => {
    const page = index + 1;
    const name = unwrap(item)?.name;
    const value = resolveValue(item);
    if (!value || value.type === 'NullLiteral' || value.name === 'undefined' ||
        /Literal$/.test(value.type) || ['ObjectExpression', 'ArrayExpression', 'JSXElement', 'JSXFragment'].includes(value.type)) {
      fail(page + '장 페이지 컴포넌트를 확인하세요. ' + (name ?? item?.type ?? '빈 항목'), page, 'page.invalid');
    } else if (seenPages.has(value)) {
      fail(page + '장 페이지 중복 (' + seenPages.get(value) + '장과 동일)', page, 'page.duplicate');
    } else seenPages.set(value, page);
    return name;
  }) ?? [];
  if (notes !== undefined) {
    notes = resolveValue(notes);
    const n = arraySize(notes, 'notes', fail);
    notes?.elements?.forEach((item, index) => {
      const value = resolveValue(item);
      if (value?.type !== 'StringLiteral' && value?.type !== 'TemplateLiteral' && value?.name !== 'undefined') {
        fail((index + 1) + '장 notes는 문자열 또는 undefined여야 합니다.', index + 1, 'notes.type');
      }
    });
    // 마지막 장부터 연속된 빈 노트는 생략할 수 있다.
    if (n > count) fail('notes ' + n + '개가 페이지 수(' + count + '장)를 초과합니다.');
  }
  const weekly = /^weekly-(\d{4})-w(\d{2})$/.exec(id);
  if (id.startsWith('weekly-') && !weekly) fail('주간 보고 ID는 weekly-YYYY-wNN 형식이어야 합니다.');
  if (weekly) {
    if (count && names[0] !== 'Cover') fail('주간 보고 표지(Cover)는 첫 장에 있어야 합니다.', 1, 'order.cover');
    if (count && (bindings.has('Tasks') || bindings.has('Summary')) && !['Tasks', 'Summary'].includes(names[1])) {
      fail('활동 요약(Tasks 또는 Summary)은 두 번째 장에 있어야 합니다.', 2, 'order.summary');
    }
    const [, year, number] = weekly;
    const week = 'W' + number;
    if (values.get('YEAR') !== year || values.get('WEEK') !== week) fail('덱 ID와 YEAR 또는 WEEK가 다릅니다.');
    const title = meta?.properties?.find(p => (p.key?.name ?? p.key?.value) === 'title')?.value?.value;
    const tokens = typeof title === 'string' ? title.split(/[^A-Za-z0-9]+/) : [];
    if (!tokens.includes(week) || !tokens.includes(year)) {
      fail('meta.title의 연도와 주차를 확인하세요.');
    }
  }
  inspectStyle(program, warnings, checkAsset);
  return { count, errors: issues, warnings: warnings.map(message => ({ level: 'WARNING', code: 'style', message })) };
}

// 기존 호출자는 메시지 문자열 배열을 사용한다.
export function inspect(source, id, hasAsset) {
  const { count, errors, warnings } = analyze(source, id, hasAsset);
  return { count, errors: errors.map(e => e.message), warnings: warnings.map(w => w.message) };
}

const validId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function checkDeck(id) {
  try {
    if (typeof id !== 'string' || !validId.test(id)) throw new Error('잘못된 덱 ID입니다.');
    const dir = join(slides, id);
    const source = readFileSync(join(dir, 'index.tsx'), 'utf8');
    const result = analyze(source, id, spec => {
      const file = spec.startsWith('@') ? join(root, spec.slice(1)) : join(dir, spec);
      return statSync(file, { throwIfNoEntry: false })?.isFile();
    });
    return { ...result, count: result.count ?? 0 };
  } catch (error) {
    return { count: 0, errors: [{ level: 'ERROR', code: 'deck.load', message: error.message }], warnings: [] };
  }
}

function main(args) {
  const ids = args.length === 1 && args[0] === '--all'
    ? readdirSync(slides, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name).sort()
    : args;
  if (!ids.length || ids.some(id => !validId.test(id))) {
    console.error('사용법  node harness/checks/deck.mjs <덱 ID> 또는 --all');
    process.exitCode = 2;
    return;
  }
  for (const id of ids) {
    const { count, errors, warnings } = checkDeck(id);
    if (errors.length) {
      console.error(id, errors.map(e => e.message).join('\n  '));
      process.exitCode = 1;
    } else console.log(id, count + '장 통과' + (warnings.length ? ` (경고 ${warnings.length}건)` : ''));
    for (const w of warnings) console.warn('  경고:', w.message);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));

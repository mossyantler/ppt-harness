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

export function inspectStyle(program, warnings) {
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

export function checkWeekly({ id, count, names, bindings, values, meta, fail }) {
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
}

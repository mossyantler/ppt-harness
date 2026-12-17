import { parse } from '@babel/parser';
import { readFileSync } from 'node:fs';
import { relative, sep } from 'node:path';

export function unwrap(node) {
  while (['TSSatisfiesExpression', 'TSAsExpression', 'TSNonNullExpression', 'TSTypeAssertion'].includes(node?.type)) node = node.expression;
  return node;
}

const nameOf = node => node?.name ?? node?.value;
function literal(node) {
  node = unwrap(node);
  if (node?.type === 'StringLiteral') return node.value;
  if (node?.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis[0].value.cooked;
}

function walk(node, visit) {
  if (!node?.type) return;
  visit(node);
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) child.forEach(item => walk(item, visit));
    else if (child?.type) walk(child, visit);
  }
}

export function analyzeModules({ root, entry, source, lookup, issues, warnings, inspectStyle }) {
  const modules = new Map();
  const active = new Set();
  const dependencies = [];
  const imports = [];
  const display = path => relative(root, path).split(sep).join('/');

  function load(path) {
    if (modules.has(path)) return modules.get(path);
    const file = display(path);
    function report(node, code, message, level = 'ERROR') {
      const line = node?.loc?.start.line ?? 1;
      (level === 'WARNING' ? warnings : issues).push({ file, line, code, level,
        message: file + ':' + line + ' ' + message });
    }
    const mod = { bindings: new Map(), exports: new Map(), stars: [], report };
    modules.set(path, mod);
    let program;
    try {
      const plugins = ['typescript'];
      if (!path.endsWith('.ts')) plugins.push('jsx');
      program = parse(source ?? readFileSync(path, 'utf8'), { sourceType: 'module', plugins, createImportExpressions: true }).program;
    } catch (e) {
      report({ loc: { start: e.loc ?? { line: 1 } } }, 'module.parse', e.message);
      return mod;
    }
    active.add(path);
    function link(node, spec, jsx = false) {
      const result = lookup(path, spec, jsx);
      if (!result) return;
      if (result.error) return report(node, result.error, result.message);
      const { kind, path: target } = result;
      dependencies.push({ from: file, to: kind === 'package' ? target : display(target), kind });
      if (kind === 'data') {
        try { JSON.parse(readFileSync(target, 'utf8')); }
        catch { report(node, 'data.invalid', '잘못된 JSON ' + spec); }
      }
      if (kind !== 'module') return;
      if (active.has(target)) report(node, 'module.cycle', '순환 참조 ' + spec, 'WARNING');
      return load(target);
    }

    for (const node of program.body) {
      if (node.importKind === 'type' || node.exportKind === 'type') continue;
      if (node.source) {
        const specs = node.specifiers?.filter(s => s.importKind !== 'type' && s.exportKind !== 'type');
        if (node.specifiers?.length && !specs.length) continue;
        const target = link(node, node.source.value);
        if (node.type === 'ExportAllDeclaration') {
          if (target) mod.stars.push(target);
          continue;
        }
        for (const s of specs) {
          const namespace = s.type.includes('Namespace');
          const key = s.type === 'ImportDefaultSpecifier' ? 'default' : nameOf(s.imported ?? s.local);
          const ref = target ? { target, key, namespace }
            : source !== undefined ? s : { type: 'OpaqueImport' };
          if (target && !namespace) imports.push({ mod, node: s, target, key, spec: node.source.value });
          if (s.exported) mod.exports.set(nameOf(s.exported), ref);
          else mod.bindings.set(s.local.name, ref);
        }
        continue;
      }
      const named = node.type === 'ExportNamedDeclaration';
      const decl = node.declaration ?? node;
      if (decl.declare) continue;
      if (node.type === 'ExportDefaultDeclaration') mod.exports.set('default', decl);
      for (const s of node.specifiers ?? []) {
        if (s.exportKind !== 'type') mod.exports.set(nameOf(s.exported), s.local);
      }
      function bind(id, value) {
        if (id?.type !== 'Identifier') return;
        mod.bindings.set(id.name, value);
        if (named) mod.exports.set(id.name, id);
      }
      if (decl.type === 'VariableDeclaration') {
        for (const item of decl.declarations) bind(item.id, item.init);
      } else if (['FunctionDeclaration', 'ClassDeclaration'].includes(decl.type)) bind(decl.id, decl);
    }
    walk(program, node => {
      if (node.type === 'ImportExpression' || node.callee?.type === 'Import') {
        const spec = literal(node.source ?? node.arguments[0]);
        if (spec === undefined) report(node, 'module.dynamic', '동적 import 경로를 확인할 수 없습니다.', 'UNVERIFIED');
        else link(node, spec);
      }
      if (node.type !== 'JSXOpeningElement') return;
      const tag = node.name.name;
      for (const attr of node.attributes) {
        const key = attr.name?.name;
        if (!(tag === 'img' && key === 'src' || tag === 'image' && ['href', 'xlinkHref'].includes(key))) continue;
        let expr = unwrap(attr.value?.expression ?? attr.value);
        if (expr?.type === 'Identifier') expr = mod.bindings.get(expr.name);
        const spec = literal(expr);
        if (spec !== undefined) link(attr, spec, true);
      }
    });
    if (inspectStyle) {
      const messages = [];
      inspectStyle(program, messages);
      for (const message of messages) warnings.push({ level: 'WARNING', code: 'style', file, message });
    }
    active.delete(path);
    return mod;
  }

  // Preserve the declaring scope of imported arrays and the identity of aliases.
  function exported(mod, key, seen = new Set()) {
    if (mod.exports.has(key)) {
      const node = mod.exports.get(key);
      if (node?.type === 'Identifier' && !mod.bindings.has(node.name)) return;
      return { mod, node };
    }
    if (key === 'default' || seen.has(mod)) return;
    seen.add(mod);
    let result;
    for (const star of mod.stars) {
      const found = exported(star, key, seen);
      if (!found) continue;
      // Two independent star exports cannot supply the same named import.
      if (result && result.node !== found.node) return;
      result = found;
    }
    return result;
  }
  function resolveValue(mod, node, seen = new Set()) {
    node = unwrap(node);
    if (!node || seen.has(node)) return {};
    seen.add(node);
    if (node.type === 'Identifier' && node.name !== 'undefined') {
      return resolveValue(mod, mod.bindings.get(node.name), seen);
    }
    if (node.type === 'MemberExpression' && !node.computed) {
      const obj = resolveValue(mod, node.object, seen).node;
      if (obj?.namespace) node = { target: obj.target, key: node.property.name };
    }
    if (node.target?.exports && !node.namespace) {
      const found = exported(node.target, node.key);
      return found ? resolveValue(found.mod, found.node, seen) : {};
    }
    return { mod, node };
  }
  const main = load(entry);
  for (const { mod, node, target, key, spec } of imports) {
    if (!exported(target, key)) mod.report(node, 'module.export', spec + '에 export가 없습니다. ' + key);
  }
  function get(key) {
    const found = exported(main, key);
    return found && resolveValue(found.mod, found.node);
  }
  return { main, get, resolveValue, dependencies };
}

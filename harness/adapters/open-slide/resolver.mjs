import { parseExpression } from '@babel/parser';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const extensions = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.cjs'];
const file = path => statSync(path, { throwIfNoEntry: false })?.isFile();
function inside(base, path) {
  const rel = relative(base, path);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

// Read only literal compiler options. JSONC comments and trailing commas are legal.
function aliases(root) {
  const config = join(root, 'tsconfig.json');
  if (!file(config)) return [];
  const prop = (node, key) => node?.properties?.find(p => (p.key.value ?? p.key.name) === key)?.value;
  const options = prop(parseExpression(readFileSync(config, 'utf8')), 'compilerOptions');
  const base = resolve(root, prop(options, 'baseUrl')?.value ?? '.');
  return (prop(options, 'paths')?.properties ?? []).map(({ key, value }) => {
    const [prefix, suffix] = (key.value ?? key.name).split('*');
    return { prefix, suffix, targets: value.elements.map(e => resolve(base, e.value)) };
  }).sort((a, b) => b.prefix.length - a.prefix.length);
}

function installed(from, spec) {
  const req = createRequire(from);
  try {
    req.resolve(spec);
    return true;
  } catch (e) {
    // Some ESM packages (including open-slide) expose only import/types.
    if (e.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') return false;
    const parts = spec.split('/');
    const name = parts.splice(0, spec.startsWith('@') ? 2 : 1).join('/');
    for (const dir of req.resolve.paths(name) ?? []) {
      const manifest = join(dir, name, 'package.json');
      if (!file(manifest)) continue;
      const { exports } = JSON.parse(readFileSync(manifest, 'utf8'));
      const key = parts.length ? './' + parts.join('/') : '.';
      const target = exports[key] ?? (key === '.' ? exports : null);
      const dest = target?.import ?? target?.default ?? target?.types;
      return typeof dest === 'string' && file(resolve(dirname(manifest), dest));
    }
    return false;
  }
}

export function resolver(root, slides, deck) {
  const paths = aliases(root);
  const roots = [root, slides].map(p => realpathSync(p));
  const allowed = path => roots.some(base => inside(base, path));
  return function lookup(from, raw, jsx = false) {
    if (jsx && /^(?:https?:|data:|blob:|\/\/|#)/i.test(raw)) return;
    const spec = raw.split(/[?#]/)[0];
    const ext = extname(spec).toLowerCase();
    const kind = jsx ? 'asset' : ext === '.json' ? 'data' : ext === '.css' ? 'style'
      : !ext || extensions.includes(ext) ? 'module' : 'asset';
    const error = (reason, message) => ({ error: kind + '.' + reason, message: message + ' ' + spec });
    if (!spec || isAbsolute(spec) || spec.includes('\\')) return error('scope', '범위 밖의 경로');
    const alias = paths.find(({ prefix, suffix }) => suffix === undefined ? spec === prefix
      : spec.startsWith(prefix) && spec.endsWith(suffix));
    let bases;
    if (alias) {
      const match = spec.slice(alias.prefix.length, spec.length - (alias.suffix?.length ?? 0));
      bases = alias.targets.map(t => t.replace('*', () => match));
    } else if (spec.startsWith('@assets/')) bases = [join(root, spec.slice(1))];
    else if (jsx || spec.startsWith('.')) bases = [resolve(dirname(from), spec)];
    else return installed(from, spec) ? { kind: 'package', path: spec }
      : { error: 'package.missing', message: '패키지 해석 실패 ' + spec };

    for (const base of bases) {
      const candidates = [base];
      if (!ext) for (const name of [base, join(base, 'index')]) {
        for (const suffix of extensions) candidates.push(name + suffix);
      }
      if (ext === '.js' || ext === '.jsx') candidates.push(base.slice(0, -ext.length) + '.ts', base.slice(0, -ext.length) + '.tsx');
      for (const candidate of candidates) {
        const exists = file(candidate);
        const path = exists ? realpathSync(candidate) : resolve(candidate);
        if (!allowed(path)) return error('scope', '범위 밖의 경로');
        if (kind === 'asset' && (!inside(join(root, 'assets'), path) && !inside(join(deck, 'assets'), path)
          || /(?:^|\/)assets\/.*\.\.(?:\/|$)/.test(spec))) return error('scope', '자산 범위 밖의 경로');
        if (exists) return { kind, path };
      }
    }
    return error('missing', kind === 'asset' ? '자산 누락' : '파일 누락');
  };
}

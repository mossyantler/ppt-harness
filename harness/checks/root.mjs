import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const allowed = new Set([
  '.git', '.gitignore', 'agents.md', 'architecture.md', 'claude.md', 'design.md', 'readme.md',
  'harness.config.json', 'package.json', 'package-lock.json', 'open-slide.config.ts', 'tsconfig.json',
  'netlify.toml', 'vercel.json',
]);

export function checkRoot(root) {
  const issues = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory() || allowed.has(entry.name.toLowerCase())) continue;
    const hint = /\.(pdf|pptx)$/i.test(entry.name)
      ? '최종 출력물은 output/<id>/에 저장하세요.'
      : '원본은 sources/<id>/에, 작업 파일은 .artifacts/<id>/에 저장하세요.';
    issues.push(`${entry.name} — ${hint}`);
  }
  return issues;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const issues = checkRoot(new URL('../../', import.meta.url));
  if (issues.length) {
    console.error(issues.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('루트 파일 검사 통과');
  }
}

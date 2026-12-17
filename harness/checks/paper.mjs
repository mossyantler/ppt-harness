import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectBrief } from './brief.mjs';
import { local } from './paper-links.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [id, flag, ...rest] = process.argv.slice(2);
  if (!/^weekly-\d{4}-w(?:0[1-9]|[1-4]\d|5[0-3])$/.test(id) || rest.length || (flag && flag !== '--fixture')) {
    console.error('node harness/checks/paper.mjs weekly-YYYY-wNN [--fixture]');
    process.exitCode = 2;
  } else try {
    const source = resolve(root, 'sources', id);
    const records = flag ? resolve(root, 'harness/fixtures', id) : source;
    const brief = local(records, 'brief.md').toString('utf8');
    const review = /^layout_status: "awaiting_review"\s*$/m.test(brief);
    const { layout, hash } = inspectBrief(id, local(source, 'activity.md').toString('utf8'), brief, review, source, records);
    console.log(layout.paperHashes ? '논문 연결 검사 통과 ' + Object.keys(layout.paperHashes).join(', ') : '등록된 논문 없음');
    if (flag) {
      const { writeReview } = await import('../review/layout.mjs');
      console.log(writeReview(layout, hash, resolve(root, '.artifacts', id, 'paper-review')));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

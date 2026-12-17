import { readFileSync, realpathSync, existsSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';


const root = fileURLToPath(new URL('../../', import.meta.url));
const text = value => typeof value === 'string' && value.trim();
const key = /^[a-z][a-z0-9-]*$/;

export function local(base, file) {
  assert(text(file) && !isAbsolute(file), '근거 파일은 상대 경로로 지정하세요.');
  const path = realpathSync(resolve(base, file));
  const rel = relative(realpathSync(base), path);
  assert(!isAbsolute(rel) && !rel.split(sep).includes('..'), '근거 파일이 자료 폴더 밖에 있습니다.');
  return readFileSync(path);
}

function inventory(review, expected, name) {
  assert(Array.isArray(expected) && expected.length && expected.every(id => text(id) && key.test(id))
    && new Set(expected).size === expected.length, name + ' 원본 항목 목록을 확인하세요.');
  const items = new Map();
  for (const line of review.split(/\r?\n/)) {
    if (!line.startsWith('- [')) continue;
    const match = /^- \[(method|formula|summary|experiment):([a-z][a-z0-9-]*)\] (상세|요약|제외) \| (.+?) \| (.+?) \| (.+)$/.exec(line);
    assert(match && match.slice(4).every(text), name + ' 항목 형식 또는 선별 근거 누락 ' + line);
    const [, type, id, choice, label, evidence, reason] = match;
    assert(expected.includes(id) && !items.has(id), name + ' 미등록 또는 중복 항목 ' + id);
    items.set(id, { type, id, choice, label, evidence, reason });
  }
  for (const id of expected) assert(items.has(id), name + ' 선별 기록 누락 ' + id);
  return items;
}

export function attachPapers(layout, papers, source = resolve(root, 'sources', layout.deck), records = source) {
  if (papers === undefined) {
    assert(!existsSync(resolve(records, 'papers')), '논문 분석 폴더가 있습니다. papers 연결을 확인하세요.');
    return;
  }
  assert(papers && typeof papers === 'object' && !Array.isArray(papers) && Object.keys(papers).length, '논문 목록을 확인하세요.');
  layout.paperHashes = {};
  for (const [name, config] of Object.entries(papers)) {
    assert(key.test(name), '논문 ID 오류');
    const hash = createHash('sha256');
    function read(base, file) {
      const data = local(base, file);
      hash.update(createHash('sha256').update(data).digest());
      return data.toString('utf8');
    }
    assert(text(read(source, config.source)), name + ' 원본 리뷰 누락');
    const review = read(records, 'papers/' + name + '/review.md');
    const items = inventory(review, config.inventory, name);
    const figures = JSON.parse(read(records, 'papers/' + name + '/figures.json'));
    assert(Array.isArray(figures), name + ' 그림 목록 오류');
    const byId = new Map();
    for (const f of figures) {
      assert(/^fig[1-9]\d*[a-z]?$/.test(f.id) && !byId.has(f.id) && items.has(f.item)
        && typeof f.selected === 'boolean', name + ' 그림 번호 또는 항목 오류 ' + f.id);
      for (const field of ['page','caption','conditions','comparison','reading','result','limits','reason','quality','evidence']) {
        assert(text(f[field]), name + ' ' + f.id + ' 누락 ' + field);
      }
      if (f.selected) assert(local(source, f.file).length, name + ' 빈 그림 파일');
      byId.set(f.id, f);
    }
    const used = new Set(), shown = new Set();
    assert(config.pages && !Array.isArray(config.pages) && Object.keys(config.pages).length, name + ' 배치 누락');
    for (const [number, link] of Object.entries(config.pages)) {
      const page = layout.pages[Number(number)-1];
      const prefix = name + ' ' + number + '장 ';
      assert(page && /^[1-9]\d*$/.test(number) && !page.paper && Array.isArray(link.items)
        && link.items.length, prefix + '잘못된 배치');
      const refs = link.items.map(id => {
        const item = items.get(id);
        assert(item && item.choice !== '제외', prefix + '미등록 또는 제외 항목 ' + id);
        used.add(id);
        return item;
      });
      const figure = byId.get(link.figure);
      const hasImage = ['left','right','wide'].includes(page.mode);
      if (link.figure !== undefined || hasImage) {
        assert(figure?.selected && hasImage && figure.file === page.fig && link.items.includes(figure.item),
          prefix + '선정한 그림과 배치 또는 분석 항목 불일치');
        shown.add(figure.id);
      }
      if (refs.some(item => item.type === 'experiment')) {
        for (const field of ['조건','결과','분석']) {
          assert(new RegExp('^(?:실험 )?' + field + '(?:[ \\t]+|[：:] *)\\S','m').test(page.lines),
            prefix + '실험 ' + field + ' 누락');
        }
      }
      page.paper = { name, source: config.source, refs, figure, lines: page.lines, title: page.title };
    }
    for (const item of items.values()) assert(item.choice === '제외' || used.has(item.id), name + ' 배치 누락 ' + item.id);
    for (const f of figures) assert(!f.selected || shown.has(f.id), name + ' 선정 그림 누락 ' + f.id);
    layout.paperHashes[name] = hash.digest('hex');
  }
}

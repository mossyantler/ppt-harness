import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkBrief, inspectBrief } from './brief.mjs';
import { writeReview } from '../review/layout.mjs';

const template = path => readFileSync(new URL('../../sources/weekly-2026-w51/' + path, import.meta.url), 'utf8');
const activity = template('activity.md');
const draft = template('brief.md');
const id = 'weekly-2026-w51';
const review = text => checkBrief(id, activity, text, true);
const hash = review(draft);
const approved = draft.replace('awaiting_review', 'confirmed').replace('approved_hash: ""', 'approved_hash: "' + hash + '"');

test('내용 확정 후 배치 검토는 가능하지만 제작은 보류한다', () => {
  assert.throws(() => checkBrief(id, activity, draft), /배치/);
  assert.equal(checkBrief(id, activity, approved), hash);
});
test('승인 후 활동이나 배치가 바뀌면 재검토한다', () => {
  assert.throws(() => checkBrief(id, activity + '추가 기록', approved), /검토본/);
  assert.throws(() => checkBrief(id, activity, approved.replace('왼쪽', '오른쪽')), /검토본/);
});
for (const [name, from, to] of [
  ['2장 제목 없음', '이번 주 연구 진행 사항', '상세 설명'],
  ['요약 문장 누락', '<br>계산 격자를 생성하고 출력 파일을 확인했다.', ''],
  ['표지 누락', '표지 중앙', '화면 중앙'],
  ['다른 덱', 'w51', 'w50'], ['내용 미확정', 'confirmed', 'draft'],
  ['중복 분류', 'summarize: []', 'summarize: ["A01"]'],
  ['미분류', '["A02"]', '[]'], ['알 수 없는 활동', '["A02"]', '["A99"]'],
  ['제외 활동 재사용', '| A01 |', '| A02 |'], ['배치 누락', '| A01 |', '| - |'],
  ['순서 오류', '| 2 |', '| 3 |'], ['빈 배치', '표지 중앙에 보고 제목', ''],
]) test(name, () => assert.throws(() => review(draft.replace(from, to))));

test('요약은 선택한 활동만 빠짐없이 포함한다', () => {
  const two = draft.replace('summarize: []', 'summarize: ["A02"]').replace('exclude: ["A02"]', 'exclude: []');
  assert.throws(() => review(two), /2장/);
  assert.ok(review(two.replace('| 2 | A01 |', '| 2 | A01, A02 |')));
});

test('다른 주차로 HTML을 생성하고 그림 변경 시 재검토한다', t => {
  const dir = mkdtempSync(join(tmpdir(), 'weekly-review-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const img = join(dir, 'grid.png');
  writeFileSync(img, 'first');
  const next = draft.replaceAll('w51', 'w52').replace('W51', 'W52')
    .replace('images: {}', 'images: {"3":{"file":"grid.png","mode":"left","ratio":60}}')
    .replace('결과 확인', '결과 확인 </script>');
  const run = () => inspectBrief('weekly-2026-w52', activity, next, true, dir);
  const { hash, layout } = run();
  const html = readFileSync(writeReview(layout, hash, dir), 'utf8');
  const seed = JSON.parse(html.match(/id="seed">(.+?)<\/script>/)[1]);
  assert.equal(seed.deck, 'weekly-2026-w52');
  assert.equal(seed.i, 1);
  assert.equal(seed.pages[1].title, '이번 주 연구 진행 사항');
  assert.match(seed.pages[1].intro, /12-07.*12-13/);
  assert.equal(seed.pages[2].ratio, 60);
  assert.match(seed.pages[2].lines, /<\/script>/);
  assert.ok(html.includes('data:image/png;base64,'));
  writeFileSync(img, 'second');
  assert.notEqual(run().hash, hash);
});

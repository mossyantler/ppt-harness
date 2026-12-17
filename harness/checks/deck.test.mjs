import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { checkDeck, inspect } from './deck.mjs';

const id = 'weekly-2026-w49';
const fixture = new URL('../fixtures/' + id + '/', import.meta.url);
const source = readFileSync(new URL('index.tsx', fixture), 'utf8');
const check = text => inspect(text, id, spec => existsSync(new URL(spec, fixture)));

test('본문과 노트 안의 쉼표는 페이지 수에 영향을 주지 않는다', () => {
  assert.deepEqual(check(source), { count: 2, errors: [], warnings: [] });
});
test('노트가 없는 덱도 허용한다', () => {
  assert.deepEqual(check(source.split('export const notes')[0]).errors, []);
});
test('마지막 장의 빈 노트는 생략할 수 있다', () => {
  const three = source.replace('[Cover, Content]', '[Cover, Content, End]') + '\nfunction End() { return <div /> }';
  assert.deepEqual(check(three), { count: 3, errors: [], warnings: [] });
});
for (const [pages, expected] of [
  ['Content, Cover', '표지'],
  ['Cover, Missing', 'Missing'],
  ['Cover, null', '컴포넌트'],
  ['Cover, undefined', '컴포넌트'],
  ['Cover, Content, Cover', '중복'],
  ['Cover, Content, Alias', '중복'],
  ['Cover, Content, Summary', '활동 요약'],
]) {
  test('페이지 검사 ' + pages, () => {
    const text = source.replace('[Cover, Content]', '[' + pages + ']') +
      '\nconst Alias = Content;' + (pages.includes('Summary') ? 'const Summary = () => <div />;' : '');
    assert.ok(check(text).errors.some(message => message.includes(expected)));
  });
}
test('기존 Tasks와 새 Summary 모두 활동 요약으로 허용한다', () => {
  for (const name of ['Tasks', 'Summary']) {
    assert.deepEqual(check(source.replaceAll('Content', name)).errors, []);
  }
});
test('문자열 노트와 undefined만 허용한다', () => {
  for (const value of ['42', 'false', 'null', '{}', 'missing']) {
    assert.match(check(source.replace('[undefined,', '[' + value + ',')).errors[0], /1장 notes/);
  }
  assert.deepEqual(check(source.replace('[undefined,', '[`주차 ${WEEK}`,')).errors, []);
});
test('JSX 이미지의 로컬 경로, 공유 경로, 쿼리, 범위 이탈을 확인한다', () => {
  const replace = src => source.replace('src={logo}', 'src=' + src);
  for (const src of ['"./assets/missing.png"', '{"@assets/missing.png"}', '{`./assets/missing.png`}']) {
    assert.ok(check(replace(src)).errors.some(message => message.includes('자산 누락')));
  }
  assert.match(check(replace('"./assets/../outside.svg"')).errors[0], /범위 밖/);
  assert.deepEqual(check(replace('"./assets/logo.svg?v=1#icon"')).errors, []);
  assert.deepEqual(check(replace('"https://example.org/logo.svg"')).errors, []);
  assert.deepEqual(inspect(replace('"@assets/logo.svg"'), id,
    path => ['./assets/logo.svg', '@assets/logo.svg'].includes(path)).errors, []);
});
test('일반 덱에는 주간 보고 순서를 적용하지 않는다', () => {
  const result = inspect('function Intro(){return <div/>} export default [Intro]', 'talk', () => false);
  assert.deepEqual(result, { count: 1, errors: [], warnings: [] });
});
test('checkDeck은 잘못된 ID와 파일 누락도 구조화된 오류로 반환한다', () => {
  for (const bad of ['../outside', 'missing-deck-for-test']) {
    const result = checkDeck(bad);
    assert.equal(result.count, 0);
    assert.equal(result.errors[0].level, 'ERROR');
    assert.equal(typeof result.errors[0].message, 'string');
    assert.deepEqual(result.warnings, []);
  }
});
test('checkDeck은 실제 덱에서 장 수와 구조화된 문체 경고를 반환한다', () => {
  const result = checkDeck(id);
  assert.ok(result.count > 0);
  assert.deepEqual(result.errors, []);
  for (const issue of result.warnings) {
    assert.equal(issue.level, 'WARNING');
    assert.equal(typeof issue.message, 'string');
  }
});
for (const [before, after, expected] of [
  ['logo.svg', 'missing.svg', '자산 누락'],
  ['./assets/', '../other/assets/', '범위 밖'],
  ['[Cover, Content]', '[]', '슬라이드가 없습니다'],
  ['[Cover, Content]', '[Cover]', 'notes'],
  ['[Cover, Content]', '[...pages]', '정적으로'],
  ["WEEK = 'W49'", "WEEK = 'W48'", 'YEAR 또는 WEEK'],
  ['Report 2026 W49', 'Report 2026 W48', 'meta.title'],
]) {
  test(expected, () => {
    assert.ok(check(source.replace(before, after)).errors.some(e => e.includes(expected)));
  });
}
for (const [before, after, expected] of [
  ['<div>격자 크기</div>', '<Title>예제 결과: 첫 번째 비교</Title>', '콜론 제목'],
  ['<div>격자 크기</div>', '<div>항목 — 세부 내용</div>', 'em-dash'],
  ['<div>격자 크기</div>', '<div>TAKE-HOME SUMMARY</div>', 'AI·컨설팅투'],
  ['<div>격자 크기</div>', '<Panel label="해석 경계">내용</Panel>', 'AI·컨설팅투'],
  ['<div>격자 크기</div>', '<div>[Next Step] 추가 실험 진행</div>', 'AI·컨설팅투'],
  ['<div>격자 크기</div>', '<li>발산을 확인했습니다.</li>', '구어체'],
  ['<div>격자 크기</div>', '<p>결과가 잘 보여요</p>', '구어체'],
  ['<div>격자 크기</div>', '<li>작은 셀 하나가 전체 계산 시간을 늘림.</li>', '마침표'],
]) {
  test('문체 경고: ' + expected, () => {
    const res = check(source.replace(before, after));
    assert.deepEqual(res.errors, []);
    assert.ok(res.warnings.some(w => w.includes(expected)));
  });
}
test('시각(04:00), en-dash(–), 감사합니다, 원문 인용은 문체 경고에서 제외한다', () => {
  const snippet = '<><Title>04:00 이후 두 예제 비교</Title><h1>감사합니다</h1><p>“<M>H</M>는 왜 커집니까?”</p><li>격자 크기 기준 정리 (n = 30)</li></>';
  const res = check(source.replace('<div>격자 크기</div>', snippet));
  assert.deepEqual(res.warnings, []);
});
test('인용문 사이에 낀 본문 구어체는 경고하고 구어체+마침표는 중복 경고하지 않는다', () => {
  const snippet = '<div><p>“첫 인용입니다”</p><li>발산을 확인했습니다.</li><p>“둘째 인용입니다”</p></div>';
  const res = check(source.replace('<div>격자 크기</div>', snippet));
  assert.equal(res.warnings.length, 1);
  assert.ok(res.warnings[0].includes('구어체'));
});

test('가운뎃점 구분자를 제목, 본문, 소제목, 표지, 꼬리말에서 각각 한 번 경고한다', () => {
  const snippet = [
    '<Title>격자 · 수심</Title>',
    '<>본토ㆍ섬</>',
    '<Item head="설정・결과" />',
    '<CoverMeta value={`${YEAR} ∙ ${WEEK}`} />',
    '<Frame footer={"논문 ⋅ Fig. 2"} />',
    '<span>{WEEK} &middot; {YEAR}</span>',
    '<p>“원문·인용” 이후 격자·수심 비교</p>',
  ];
  for (const jsx of snippet) {
    const res = check(source.replace('<div>격자 크기</div>', jsx));
    assert.deepEqual(res.errors, []);
    assert.equal(res.warnings.length, 1, jsx);
    assert.match(res.warnings[0], /^L\d+ 가운뎃점/);
  }
});

test('수식 곱셈, 원문 인용, 코드 속성, 발표 노트의 점은 경고하지 않는다', () => {
  const jsx = '<><Eq><V>a</V> ⋅ <V>b</V></Eq><M>m·s</M><span role="math">a·b</span>' +
    '<p>“수위·유속” 비교</p><blockquote>해안·외해</blockquote><div id="a·b">수위와 유속</div></>';
  const res = check(source.replace('<div>격자 크기</div>', jsx).replace('수심, 유속', '수심·유속'));
  assert.deepEqual(res.warnings, []);
});

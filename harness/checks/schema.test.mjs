import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSpec, validateMap, validateApproval, validateReport } from '../schemas/index.mjs';

const base = { schemaVersion: '1.0', deckId: 'demo' };
const hash = 'a'.repeat(64);
const slide = {
  id: 'results', role: 'results', title: '결과',
  layout: { type: 'split', direction: 'left', ratio: 0.6 },
  blocks: [
    { id: 't', type: 'text', intro: '', content: '본문' },
    { id: 'l', type: 'list', items: ['항목'], ordered: true },
    { id: 'f', type: 'figure', assetId: 'image', caption: '사진' },
    { id: 'b', type: 'table', rows: [['열'], ['값']] },
    { id: 'e', type: 'equation', latex: 'x^2' },
    { id: 'g', type: 'chart', data: [1, 2] },
    { id: 'c', type: 'citation', referenceId: 'paper' },
    { id: 'x', type: 'custom', component: 'Widget', props: {} },
  ],
  references: ['paper'], notes: '', reviewNote: '', activityIds: ['a1'],
};
const spec = {
  ...base, profile: 'generic', title: '발표', language: 'ko', revision: 3,
  sourceHash: hash, designSystem: { id: 'default', version: '1.0.0' },
  slides: [slide], assets: [{ id: 'image', path: 'assets/result.png', sha256: hash }],
  references: [{ id: 'paper', title: '논문' }],
};
const map = { ...base, slides: [{ slideId: 'results', component: 'Results', source: 'pages/Results.tsx' }] };
const approval = {
  ...base, approvalId: 'approval-001', spec, hash, hashes: { content: hash },
  scope: ['content'], revision: 3, method: 'explicit-user-confirmation',
  approvedAt: '2026-12-18T10:00:00+09:00',
};
const report = {
  ...base, profile: 'generic', mode: 'review', status: 'failed', tally: { ERROR: 1 },
  issues: [{ level: 'ERROR', code: 'ASSET_MISSING', message: '그림 없음', page: 1 }],
};

for (const [name, validate, value, required] of [
  ['deck', validateSpec, spec, ['schemaVersion', 'deckId', 'profile', 'title', 'slides', 'assets']],
  ['slide-map', validateMap, map, Object.keys(map)],
  ['approval', validateApproval, approval, Object.keys(approval)],
  ['report', validateReport, report, ['schemaVersion', 'deckId', 'profile', 'mode', 'status', 'issues']],
]) {
  test(name + ' validates version and required fields without mutating input', () => {
    const copy = structuredClone(value);
    validate(copy);
    assert.deepEqual(copy, value);
    assert.throws(() => validate({ ...value, schemaVersion: '2.0' }), /schemaVersion/);
    for (const key of required) {
      const partial = { ...value };
      delete partial[key];
      assert.throws(() => validate(partial), new RegExp(key));
    }
  });
}

test('shared assets and inclusive ratio bounds', () => {
  validateSpec({ ...spec, slides: [0, 1].map(ratio => ({
    ...slide, id: 'page-' + ratio, layout: { ...slide.layout, ratio },
    blocks: [{ id: 'fig-' + ratio, type: 'figure', assetId: 'image' }],
  })) });
});

test('rejects malformed layout, block payloads and assets', () => {
  for (const layout of [{ type: 'other' }, { type: 'text', direction: 'up' },
    { type: 'split', ratio: -0.1 }, { type: 'split', ratio: 1.1 }]) {
    assert.throws(() => validateSpec({ ...spec, slides: [{ ...slide, layout }] }), /layout/);
  }
  for (const block of [
    { type: 'text', content: [] }, { type: 'text', content: '', intro: 1 },
    { type: 'table', rows: ['a'] }, { type: 'table', rows: [[1]] },
    { type: 'figure' }, { type: 'unknown' },
  ]) {
    assert.throws(() => validateSpec({ ...spec, slides: [{ ...slide, blocks: [{ id: 'bad', ...block }] }] }), /blocks/);
  }
  assert.throws(() => validateSpec({ ...spec, assets: [{ ...spec.assets[0], sha256: 'xyz' }] }), /sha256/);
});

test('rejects duplicate IDs and unresolved links', () => {
  for (const key of ['slides', 'assets', 'references']) {
    assert.throws(() => validateSpec({ ...spec, [key]: [...spec[key], ...spec[key]] }), /중복/);
  }
  assert.throws(() => validateSpec({ ...spec, slides: [{ ...slide, blocks: [...slide.blocks, slide.blocks[0]] }] }), /중복/);
  assert.throws(() => validateSpec({ ...spec, assets: [] }), /assetId/);
  assert.throws(() => validateSpec({ ...spec, references: [] }), /referenceId/);
  assert.throws(() => validateMap({ ...map, slides: [...map.slides, ...map.slides] }), /slideId/);
  assert.throws(() => validateMap({ ...map, slides: [{ ...map.slides[0], source: '' }] }), /source/);
});

test('checks approval timestamp, digest and embedded snapshot', () => {
  for (const patch of [
    { approvedAt: '2026-02-30T10:00:00Z' }, { approvedAt: '2026-12-18' },
    { hash: 'g'.repeat(64) }, { revision: 1.5 }, { deckId: 'different' },
    { spec: {} }, { spec: { ...spec, assets: [] } }, { scope: [1] },
  ]) assert.throws(() => validateApproval({ ...approval, ...patch }));
});

test('report issue needs level, code and message even when extra fields exist', () => {
  for (const field of ['level', 'code', 'message']) {
    const issue = { ...report.issues[0], severity: 'error' };
    delete issue[field];
    assert.throws(() => validateReport({ ...report, issues: [issue] }), new RegExp(field));
  }
});

test('approval sequence is independent of spec edits and supports embedded papers', () => {
  const paper = { name: 'Study', source: 'study.md', refs: [{ type: 'figure' }] };
  const snapshot = { ...spec, profile: 'weekly', week: 'W51', slides: [{ ...slide, references: [paper] }] };
  validateApproval({ ...approval, revision: 1, spec: snapshot });
});

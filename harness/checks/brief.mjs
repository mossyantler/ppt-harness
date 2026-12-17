import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareLayout, writeReview } from '../review/layout.mjs';
import { attachPapers } from './paper-links.mjs';

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}

// 양식은 YAML 중 한 줄 JSON 값만 사용한다.
export function parse(text) {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n'));
  requireValue(match, '문서 상단의 메타데이터를 확인하세요.');
  const fields = Object.create(null);
  for (const line of match[1].split('\n')) {
    const pair = /^(\w+):\s*(.+)$/.exec(line);
    requireValue(pair && !(pair[1] in fields), '메타데이터 누락 또는 중복을 확인하세요.');
    fields[pair[1]] = JSON.parse(pair[2]);
  }
  return { fields, body: match[2].trim() };
}

export function inspectBrief(id, activityText, briefText, review = false, source, records, allowDraft = false) {
  const activity = parse(activityText);
  const { fields: b, body } = parse(briefText);
  requireValue(b.deck_id === id, '기획과 덱 ID가 다릅니다.');
  requireValue(b.status === 'confirmed' || (review && allowDraft && b.status === 'draft'), '사용자에게 발표 내용을 확인받으세요.');
  const ids = [...activity.body.matchAll(/^## (A\d{2,})\.\s+\S/gm)].map(m => m[1]);
  requireValue(ids.length && new Set(ids).size === ids.length, '활동 ID 누락 또는 중복을 확인하세요.');
  for (const key of ['emphasize', 'summarize', 'exclude']) {
    requireValue(Array.isArray(b[key]), key + ' 배열이 필요합니다.');
  }
  const selected = [...b.emphasize, ...b.summarize];
  requireValue(selected.length, '발표할 활동을 선택하세요.');
  const all = [...selected, ...b.exclude];
  requireValue(all.length === ids.length && new Set(all).size === all.length &&
    ids.every(key => all.includes(key)), '활동 분류에 누락, 중복 또는 알 수 없는 ID가 있습니다.');

  const section = body.split(/^## 장별 배치[ \t]*$/m);
  requireValue(section.length === 2, '장별 배치가 필요합니다.');
  const [header, rule, ...rows] = section[1].trim().split('\n');
  requireValue(header?.replaceAll(' ', '') === '|장|활동|핵심메시지|배치|점검사항|' &&
    /^\|(?:-{3,}\|){5}$/.test(rule?.replaceAll(' ', '')) && rows.length, '배치표 양식을 확인하세요.');
  const plan = [];
  requireValue(rows.length >= 2, '표지 다음 2장에 활동 요약이 필요합니다.');
  for (const [index, line] of rows.entries()) {
    const row = line.trim().split('|').map(cell => cell.trim());
    requireValue(row.length === 7 && !row[0] && !row[6] && row[1] === String(index + 1)
      && row.slice(2, 6).every(Boolean), (index + 1) + '장 순서와 배치표의 빈 칸을 확인하세요.');
    plan.push(row.slice(1, 6));
    const [title, ...items] = row[3].split('<br>').map(x => x.trim());
    if (index === 0) requireValue(row[2] === '-' && row[4].includes('표지'), '1장은 표지여야 합니다.');
    if (index === 1) {
      const refs = row[2].split(',').map(x => x.trim());
      requireValue(title === '이번 주 연구 진행 사항' && items.length && items.every(Boolean)
        && selected.every(key => refs.includes(key)), '2장에 선택한 활동 전체의 이번 주 연구 진행 사항을 요약하세요.');
    }
    for (const ref of line.match(/\bA\d{2,}\b/g) ?? []) {
      requireValue(selected.includes(ref), '배치표에 제외하거나 등록하지 않은 활동이 있습니다. ' + ref);
    }
    if (row[2] === '-') continue;
    for (const ref of row[2].split(',').map(x => x.trim())) {
      requireValue(selected.includes(ref), '배치에 사용할 수 없는 활동입니다. ' + ref);
    }
  }
  const { layout_status, approved_hash, ...content } = b;
  const layout = prepareLayout(id, activity.fields, b, plan, source);
  if (b.page_meta !== undefined) {
    const ids = new Set();
    requireValue(Array.isArray(b.page_meta) && b.page_meta.length === plan.length, '장별 정보 개수가 다릅니다.');
    b.page_meta.forEach(({slideId, intro, note, format}, i) => {
      requireValue(typeof slideId === 'string' && /^[a-z0-9-]{1,80}$/.test(slideId) && !ids.has(slideId)
        && typeof intro === 'string' && typeof note === 'string', '장 ID와 검토 문구를 확인하세요.');
      ids.add(slideId);
      Object.assign(layout.pages[i], {slideId, intro, note});
      if(format!==undefined){
        const p=layout.pages[i], lines=p.lines.split('\n');
        const cols=lines[0].split('\t').length;
        requireValue(i>=2 && p.mode==='text' && !intro && (
          (format==='comparison' && lines.length===2) ||
          (format==='table' && cols>=2 && lines.every(x=>x.split('\t').length===cols))
        ), '비교는 두 항목, 표는 같은 열 수로 작성하세요. 핵심 메시지는 본문에 넣으세요.');
        p.mode=format;
      }
    });
  }
  attachPapers(layout, b.papers, source, records);
  const hash = createHash('sha256').update(JSON.stringify([activity, content, body, layout])).digest('hex');
  if (review) {
    requireValue(layout_status === 'awaiting_review' && approved_hash === '', '배치 검토 대기 상태를 확인하세요.');
  } else {
    requireValue(layout_status === 'confirmed', '사용자에게 배치를 확인받으세요.');
    requireValue(approved_hash === hash, '검토본과 다릅니다. 변경된 내용과 배치를 다시 확인받으세요.');
  }
  return { hash, layout };
}

export function checkBrief(...args) {
  return inspectBrief(...args).hash;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [id, ...args] = process.argv.slice(2);
  if (!/^weekly-\d{4}-w(?:0[1-9]|[1-4]\d|5[0-3])$/.test(id) ||
      (args.length && (args.length !== 1 || args[0] !== '--review'))) {
    console.error('node harness/checks/brief.mjs weekly-YYYY-wNN [--review]');
    process.exitCode = 2;
  } else {
    try {
      const {readPlan}=await import('../planning/service.mjs');
      const {approval}=await import('../approval/records.mjs');
      const plan=readPlan(id,undefined,'weekly');
      const {hash,layout}=plan;
      if(args.length)console.log(writeReview(layout,hash,plan.out));
      else if(!approval(plan).approved)throw Error('사용자에게 배치를 확인받으세요.');
      console.log(args.length ? '배치 검토 대기 · 제작 보류 ' + hash : '발표 기획 및 배치 승인 기록 검사 통과');
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}

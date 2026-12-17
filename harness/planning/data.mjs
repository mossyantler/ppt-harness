import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
export {root} from '../core/paths.mjs';
export {sha} from '../core/hashing.mjs';
export {reconcile} from '../profiles/weekly/index.mjs';
export {readPlan} from './service.mjs';
export const json=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2)+'\n');
export const modes=['left','right','wide'];

export function savePlan(plan) {
  mkdirSync(plan.out,{recursive:true});
  json(resolve(plan.out,'deck.json'),plan.deck);
}

export function extractEdit(text) {
  const s = text.trim();
  const raw = s.startsWith('{') ? s : s.match(/<script type="application\/json" id="seed">([\s\S]*?)<\/script>/)?.[1];
  if (!raw) throw Error('기획안 JSON 또는 편집본 HTML이 필요합니다.');
  return JSON.parse(raw);
}

export function issue(level,code,message,extra={}){
  return {level,code,message,...extra};
}
export function finalize(result){
  const {mode,issues}=result;
  for(const item of issues){
    if(item.level==='UNVERIFIED'){
      item.level='REVIEW';
      item.reason='UNVERIFIED';
      item.blocking=true;
    }
    if(mode==='release'&&item.blocking&&item.level==='REVIEW')item.level='ERROR';
    item.severity=item.level.toLowerCase();
  }
  const exitCode=issues.some(i=>i.level==='ERROR')?1:issues.some(i=>i.level==='SKIPPED')?3:0;
  return {...result,exitCode,status:exitCode===1?'failed':exitCode===3?'incomplete':issues.some(i=>['WARNING','REVIEW'].includes(i.level))?'warning':'passed'};
}
export function summarize(results){
  const summary={discovered:results.length,passed:0,failed:0,warning:0,incomplete:0,excluded:0};
  for(const result of results)summary[result.status]++;
  return {summary,exitCode:summary.failed?1:summary.incomplete?3:summary.passed+summary.warning?0:2,results};
}

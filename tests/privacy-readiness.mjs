// Run from the repository root. Emit aggregate evidence only. No raw TAP or data.
import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';

const groups={
  requests:['privacy-desk','privacy-review'],
  content:['review-erasure','onboarding-demo'],
  sessions:['customer-sessions','phase9a-leads','phase9b-drafts','phase9c-review'],
  lifecycle:readdirSync('tests').filter(f=>/^phase10[b-g]-.*\.test\.mjs$/.test(f))
    .map(f=>f.slice(0,-9)).sort()
};
const evidence={scope:'fictional-only',node:process.version,started:new Date().toISOString(),groups:{}};
for(const [group,files] of Object.entries(groups)){
  if(!files.length || (group==='lifecycle' && !'bcdefg'.split('').every(c=>files.some(f=>f.startsWith('phase10'+c+'-')))))
    throw Error('Missing suite');
  const result=spawnSync(process.execPath,['--test','--test-reporter=tap',...files.map(f=>'tests/'+f+'.test.mjs')],
    {encoding:'utf8',timeout:90000,env:{TZ:'UTC'}});
  const counts={};
  for(const key of ['tests','pass','fail','skipped','cancelled','todo']){
    const match=result.stdout?.match(new RegExp('^# '+key+' ([0-9]+)$','m'));
    counts[key]=match?Number(match[1]):null;
  }
  const ok=result.status===0 && counts.tests>=files.length && counts.tests===counts.pass &&
    ['fail','skipped','cancelled','todo'].every(k=>counts[k]===0);
  evidence.groups[group]={...counts,ok};
  if(!ok)process.exitCode=1;
}
evidence.status=process.exitCode?'investigate':'isolated_checks_passed';
console.log(JSON.stringify(evidence,null,2));

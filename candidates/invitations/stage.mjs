// Assemble into a fresh scratch directory only. Never edit the checkout or deploy.
import {mkdtempSync, cpSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

export function stage() {
  const root = mkdtempSync(join(tmpdir(),'ape-invitations-'));
  for (const dir of ['functions','lib','candidates/invitations'])
    cpSync(new URL('../../'+dir,import.meta.url),join(root,dir),{recursive:true});
  const path = join(root,'functions/api/admin/subscribers.js');
  const src = readFileSync(path,'utf8');
  const split = src.split('export async function onRequestPost(');
  if (split.length !== 2 || !split[0].startsWith("import {inviteApprovedCustomer} from '../../../lib/onboarding-invite.mjs';\n"))
    throw Error('Review admin handler before staging');
  const prefix = split[0].slice(split[0].indexOf('\n'));
  writeFileSync(path,`import {adminPost} from '../../../candidates/invitations/adapter.mjs';
${prefix}
export const onRequestPost = adminPost({authorized,readBounded,reply});
`);
  for (const mode of ['scheduled','standalone'])
    writeFileSync(join(root,mode+'.mjs'),`import {recoveryWorker} from './candidates/invitations/adapter.mjs';
export default recoveryWorker('${mode}');
`);
  // SQLite views cannot use UPSERT. Keep the handler's revision predicates and
  // let the trigger enforce uniqueness and insert both halves atomically.
  const drafts = join(root,'functions/api/customer/drafts.js');
  const code = readFileSync(drafts,'utf8');
  const upsert = 'ON CONFLICT(draft_id,revision) DO NOTHING RETURNING';
  if (code.split(upsert).length !== 3) throw Error('Review draft storage before staging');
  writeFileSync(drafts,code.replaceAll('ape_followup_draft_reviews','review_snapshots')
    .replaceAll(upsert,'RETURNING'));
  return root;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(stage());

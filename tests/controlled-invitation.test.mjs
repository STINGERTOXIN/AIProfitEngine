import test from 'node:test';
import assert from 'node:assert/strict';
import {inviteApprovedCustomer} from '../lib/onboarding-invite.mjs';
const origin='https://aiprofitengine.ai';
function env(allowed) {
 return {ONBOARDING_ENABLED:'true',AUTO_INVITATIONS_ENABLED:'true',ONBOARDING_ORIGIN:origin,ONBOARDING_ALLOWED_APPLICATION_ID:allowed,DB:{prepare(){throw new Error('Unexpected database access');}}};
}
for(const allowed of [undefined,'','0','-1','01','1.5',' 18','18 ','9007199254740992',18,'19']){
 test('blocks invalid or mismatched configuration: '+String(allowed),async()=>{
 assert.deepEqual(await inviteApprovedCustomer(env(allowed),18,origin),{sent:false,reason:'application_blocked'});
 });
}
test('disabled invitations stay disabled',async()=>{
 assert.deepEqual(await inviteApprovedCustomer({...env('18'),AUTO_INVITATIONS_ENABLED:'false'},18,origin),{sent:false,reason:'disabled'});
});
test('preview remains blocked',async()=>{
 assert.deepEqual(await inviteApprovedCustomer(env('18'),18,'https://preview.pages.dev'),{sent:false,reason:'environment_blocked'});
});
test('matching ID reaches approved applicant lookup only',async()=>{
 let calls=0;
 const e={...env('18'),DB:{prepare(sql){assert.match(sql,/status='approved'/);return {bind(id){assert.equal(id,18);calls++;return {async first(){return null;}};}};}}};
 assert.deepEqual(await inviteApprovedCustomer(e,18,origin),{sent:false,reason:'invalid_applicant'});
 assert.equal(calls,1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const script=readFileSync(new URL('../customer-sign-in-client.js',import.meta.url),'utf8');
const synthetic='a'.repeat(64);
function fixture(hash,reply={ok:true}){
 const calls=[],navigation=[],replacements=[],handlers={};
 const element=()=>({hidden:false,disabled:false,value:'',textContent:'',
  addEventListener(name,callback){this[name]=callback}});
 const form=element(),email=element(),confirm=element(),status=element(),send=element();
 form.querySelector=()=>send;
 const location={hash,pathname:'/customer-sign-in',assign:path=>navigation.push(path)};
 const history={replaceState(_state,_title,path){replacements.push(path);location.hash='';}};
 const document={getElementById:id=>({request:form,email,confirm,status})[id]};
 vm.runInNewContext(script,{document,location,history,URLSearchParams,window:{addEventListener:(name,fn)=>handlers[name]=fn},
  fetch:async(path,options)=>{calls.push({path,options});if(reply instanceof Error)throw reply;return reply;}});
 return {calls,navigation,replacements,form,email,confirm,status,send,location,handlers};
}
test('sign-in fragment is scrubbed immediately and confirmation requires an explicit click',async()=>{
 const f=fixture('#token='+synthetic);
 assert.deepEqual(f.replacements,['/customer-sign-in']);
 assert.equal(f.location.hash,'');assert.equal(f.form.hidden,true);assert.equal(f.confirm.hidden,false);
 assert.equal(f.calls.length,0);assert.deepEqual(f.navigation,[]);
 await f.confirm.click();
 assert.equal(f.calls.length,1);
 const [{path,options}]=f.calls;
 assert.equal(path,'/api/customer/login/confirm');assert.equal(options.method,'POST');
 assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');
 assert.deepEqual(JSON.parse(options.body),{token:synthetic});
 assert.deepEqual(f.navigation,['/customer-portal']);
 assert.equal(f.confirm.disabled,true);assert.equal(f.confirm.hidden,true);
});
for(const [name,hash] of [['malformed','#token=invalid'],['ambiguous','#token='+synthetic+'&token='+synthetic]])test('invalid fragment is never submitted: '+name,async()=>{
 const f=fixture(hash);assert.deepEqual(f.replacements,['/customer-sign-in']);assert.equal(f.form.hidden,false);
 assert.equal(f.confirm.hidden,true);await f.confirm.click();assert.equal(f.calls.length,0);
});
test('failed confirmation clears the token and lets the customer request another link',async()=>{
 const f=fixture('#token='+synthetic,{ok:false});await f.confirm.click();
 assert.equal(f.form.hidden,false);assert.equal(f.confirm.hidden,true);assert.deepEqual(f.navigation,[]);
 await f.confirm.click();assert.equal(f.calls.length,1);
});
test('request form submits only the entered email and shows generic acknowledgement',async()=>{
 const f=fixture('');f.email.value=' pilot@example.invalid ';
 await f.form.submit({preventDefault(){}});
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].path,'/api/customer/login/request');
 assert.deepEqual(JSON.parse(f.calls[0].options.body),{email:'pilot@example.invalid'});
 assert.match(f.status.textContent,/If your account is eligible/);
 assert.deepEqual(f.navigation,[]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {deliverSharedInvitation} from '../lib/shared-invitation-service.mjs';
test('disabled service never touches database or transport',async()=>{
 const db=new Proxy({}, {get(){throw Error('unexpected DB access')}});
 assert.equal(await deliverSharedInvitation({enabled:false,db,transport(){throw Error('unexpected send')}}),'disabled');
 assert.equal(await deliverSharedInvitation({enabled:'true',db}),'disabled');
});
test('missing transport blocks configuration',async()=>assert.equal(await deliverSharedInvitation({enabled:true,db:{}}),'configuration_blocked'));
function fixture({begin=true,finish=true}={}){
 let hash,calls=0;
 const db={prepare(sql){return {bind(...args){return {sql,args,async run(){return {meta:{changes:begin?1:0}}}}}}},async batch(stmts){calls++;if(calls===1){hash=stmts[0].args[3];return Array.from({length:5},()=>({meta:{changes:1}}))}return [{results:[{state:finish?'accepted':'review'}]}]}};
 return {db,getHash:()=>hash};
}
test('composed service hashes token and invokes injected transport once',async()=>{
 const f=fixture();let calls=0;
 assert.equal(await deliverSharedInvitation({enabled:true,db:f.db,app:18,email:'pilot@example.invalid',source:'direct',transport:async({token,email,expires})=>{calls++;assert.equal(createHash('sha256').update(token).digest('hex'),f.getHash());assert.equal(email,'pilot@example.invalid');assert.ok(expires>Date.now()/1000);return {sent:true}}}),'provider_accepted');assert.equal(calls,1);
});
test('denied authorization never calls transport',async()=>{const f=fixture({begin:false});assert.equal(await deliverSharedInvitation({enabled:true,db:f.db,app:18,email:'pilot@example.invalid',source:'direct',transport:()=>assert.fail('unexpected transport')}),'review_required')});

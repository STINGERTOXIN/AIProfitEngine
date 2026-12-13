import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../customer-portal-client.js',import.meta.url),'utf8');
class Element {
 constructor(tag='div'){this.tag=tag;this.children=[];this.events={};this.hidden=true;this.textContent='';this.value='';this.style={};}
 setAttribute(name,value){this[name]=String(value);}
 prepend(...items){this.children.unshift(...items);}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=[...items];}
 reset(){this.values={};}
 querySelectorAll(tag){return this.children.flatMap(c=>[...(c.tag===tag?[c]:[]),...c.querySelectorAll(tag)]);}
 addEventListener(type,fn){this.events[type]=fn;}
 fire(type){return this.events[type]?.({preventDefault(){}});}
}
const account={account:{status:'active',businessName:'Test business'}};
const lead={id:12,customer_name:'<img src=x onerror=alert(1)>',status:'new',notes:'private',inquiry:'test'};
const response=(body,status=200)=>({status,ok:status>=200&&status<300,json:async()=>body});
const tick=()=>new Promise(r=>setImmediate(r));
function setup(handler){
 const elements=new Map(),events={},calls=[],copied=[];
 const el=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
 vm.runInNewContext(source,{navigator:{clipboard:{writeText:async text=>{copied.push(text);}}},document:{getElementById:el,createElement:tag=>new Element(tag)},addEventListener:(k,f)=>events[k]=f,fetch:async(url,options)=>{calls.push({url,options});return handler(url,options);},FormData:class{constructor(form){return Object.entries(form.values||{});}}});
 return {el,events,calls,copied};
}
test('disabled leads remain hidden and account remains available',async()=>{
 const s=setup(url=>url.endsWith('/account')?response(account):response({},503));
 await s.events.pageshow();assert.equal(s.el('account').hidden,false);assert.equal(s.el('leads').hidden,true);assert.equal(s.el('lead-list').children.length,0);
});
test('render as text, page older leads, clear all private content on logout',async()=>{
 const s=setup(url=>url.endsWith('/account')?response(account):url.endsWith('/logout')?response({}):url.includes('?before=')?response({leads:[{...lead,id:11}],nextBefore:null}):response({leads:[lead],nextBefore:12}));
 await s.events.pageshow();assert.equal(s.el('leads').hidden,false);assert.equal(s.el('lead-list').children[0].children[0].textContent,lead.customer_name);
 s.el('lead-more').fire('click');await tick();assert.equal(s.el('lead-list').children.length,2);assert.equal(s.el('lead-more').hidden,true);
 await s.el('logout').fire('click');assert.equal(s.el('lead-list').children.length,0);assert.equal(s.el('leads').hidden,true);assert.equal(s.el('business').textContent,'');
});
test('late response after pagehide cannot restore private leads',async()=>{
 let resolve;const pending=new Promise(r=>resolve=r);
 const s=setup(url=>url.endsWith('/account')?response(account):pending);
 const loading=s.events.pageshow();await tick();s.events.pagehide();resolve(response({leads:[lead]}));await loading;
 assert.equal(s.el('leads').hidden,true);assert.equal(s.el('lead-list').children.length,0);
});
test('create and edit use only intended fields and expired session clears UI',async()=>{
 const s=setup((url,o)=>url.endsWith('/account')?response(account):o.method==='POST'?response({id:13},201):o.method==='PATCH'?response({},401):response({leads:[lead],nextBefore:null}));
 await s.events.pageshow();s.el('lead-create').values={customer_name:'Test',inquiry:'Test inquiry'};s.el('lead-create').fire('submit');s.el('lead-create').fire('submit');await tick();
 const posts=s.calls.filter(c=>c.options.method==='POST');assert.equal(posts.length,1);assert.deepEqual(JSON.parse(posts[0].options.body),{customer_name:'Test',inquiry:'Test inquiry'});
 const edit=s.el('lead-list').querySelectorAll('form')[0];edit.fire('submit');await tick();
 const patch=s.calls.find(c=>c.options.method==='PATCH');assert.deepEqual(JSON.parse(patch.options.body),{id:12,notes:'private',status:'new'});
 assert.equal(s.el('account').hidden,true);assert.equal(s.el('leads').hidden,true);assert.equal(s.el('signin').hidden,false);
});

test('AI draft controls require explicit confirmation and late output stays hidden after logout',async()=>{
 let resolve;const pending=new Promise(r=>resolve=r);
 const s=setup(url=>url.endsWith('/account')?response(account):url.endsWith('/logout')?response({}):url.endsWith('/drafts')?pending:response({leads:[lead],draftsEnabled:true,nextBefore:null}));
 await s.events.pageshow();
 const article=s.el('lead-list').children[0], forms=article.querySelectorAll('form');
 assert.equal(forms.length,2);const form=forms[1], topic=form.querySelectorAll('textarea')[0], consent=form.querySelectorAll('input')[0];
 topic.value='Quote request';form.fire('submit');await tick();assert.equal(s.calls.filter(x=>x.url.endsWith('/drafts')).length,0);
 consent.checked=true;form.fire('submit');await tick();const call=s.calls.find(x=>x.url.endsWith('/drafts'));assert.deepEqual(JSON.parse(call.options.body),{id:12,topic:'Quote request',confirmed:true});
 await s.el('logout').fire('click');resolve(response({draft:'private draft'},201));await tick();assert.equal(s.el('lead-list').children.length,0);
});

test('draft review controls save distinct fields and approve only saved revisions',async()=>{
 const original='<img src=x onerror=alert(1)>';
 const s=setup((url,o)=>url.endsWith('/account')?response(account):url.endsWith('/logout')?response({}):url.includes('/drafts?')?response({reviewEnabled:true,drafts:[{id:7,draft:original,review:null,history:[]}]}):url.endsWith('/drafts')&&o.method==='PATCH'?(()=>{const p=JSON.parse(o.body);return response({review:{revision:p.revision+1,action:p.action,subject:'Subject',body:'Message'}});})():response({leads:[lead],draftsEnabled:true,nextBefore:null}));
 await s.events.pageshow();
 const article=s.el('lead-list').children[0];
 const button=label=>article.querySelectorAll('button').find(b=>b.textContent===label);
 button('View saved drafts').fire('click');await tick();
 assert.equal(article.querySelectorAll('pre')[0].textContent,original);
 assert.equal(button('Approve saved draft').disabled,true);
 const subject=article.querySelectorAll('input').find(n=>n.type==='text');
 const body=article.querySelectorAll('textarea').at(-1);
 subject.value='Subject';body.value='Message';body.fire('input');
 assert.equal(button('Approve saved draft').disabled,true);
 button('Save draft').fire('click');await tick();
 assert.equal(button('Approve saved draft').disabled,false);
 button('Approve saved draft').fire('click');await tick();
 assert.equal(button('Approve saved draft').disabled,true);
 const mutations=s.calls.filter(c=>c.options.method==='PATCH').map(c=>JSON.parse(c.options.body));
 assert.deepEqual(mutations,[{id:7,lead:12,revision:0,action:'save',subject:'Subject',body:'Message'},{id:7,lead:12,revision:1,action:'approve'}]);
 assert.equal(s.calls.filter(c=>c.options.method==='POST').length,0);
 button('Copy subject and message').fire('click');await tick();assert.deepEqual(s.copied,['Subject: Subject\n\nMessage']);
 await s.el('logout').fire('click');assert.equal(s.el('lead-list').children.length,0);
});

test('filter loaded leads without network calls or changing records; reset on logout',async()=>{
 const s=setup(url=>url.endsWith('/account')?response(account):url.endsWith('/logout')?response({}):response({leads:[lead,{...lead,id:13,status:'contacted'}],nextBefore:12}));
 await s.events.pageshow();
 const filter=s.el('lead-filter'), list=s.el('lead-list'), summary=s.el('lead-summary');
 assert.equal(summary.textContent,'Showing 2 of 2 loaded leads; load older leads for more.');
 const count=s.calls.length;filter.value='contacted';filter.fire('change');
 assert.equal(list.children[0].hidden,true);assert.equal(list.children[1].hidden,false);
 assert.equal(summary.textContent,'Showing 1 of 2 loaded leads; load older leads for more.');
 assert.equal(s.calls.length,count);
 await s.el('logout').fire('click');assert.equal(summary.textContent,'');assert.equal(filter.value,'all');
});

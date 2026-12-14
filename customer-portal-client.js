(() => {
 const el=id=>document.getElementById(id), status=el('status'), panel=el('account'), signin=el('signin'), logout=el('logout');
 const leads=el('leads'), list=el('lead-list'), form=el('lead-create'), fields=el('lead-fields'), message=el('lead-status'), more=el('lead-more'), refresh=el('lead-refresh');
 const filter=el('lead-filter'), summary=el('lead-summary');
 let generation=0, cursor=null, busy=false;
 const leadStates=new Map();
 function applyFilter(){let visible=0;for(const [article,state] of leadStates){article.hidden=filter.value&&filter.value!=='all'&&filter.value!==state;if(!article.hidden)visible++;}summary.textContent=`Showing ${visible} of ${leadStates.size} loaded leads`+(cursor!==null?'; load older leads for more.':'.');}
 filter.addEventListener('change',applyFilter);
 const request=(url,options={})=>fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'error',...options});
 function lock(value){busy=value;fields.disabled=value;filter.disabled=value;more.disabled=value;refresh.disabled=value;for(const f of list.querySelectorAll('fieldset'))f.disabled=value;}
 function clearLeads(){leads.hidden=true;list.replaceChildren();leadStates.clear();filter.value='all';summary.textContent='';form.reset();message.textContent='';cursor=null;more.hidden=true;lock(true);}
 function clear(){clearLeads();panel.hidden=true;for(const id of ['business','email','plan','state','activated'])el(id).textContent='';}
 function expired(){++generation;clear();status.textContent='Sign-in required.';signin.hidden=false;}
 function node(tag,value){const n=document.createElement(tag);if(value!==undefined)n.textContent=String(value??'');return n;}
 function render(row,draftsEnabled=false){
  const article=node('article');article.hidden=false;article.append(node('h4',row.customer_name),node('p','Email: '+(row.customer_email||'Not provided')),node('p','Contact: '+(row.contact||'Not provided')),node('p',row.inquiry),node('p','Status: '+row.status),node('p','Created: '+row.created_at));
  const edit=node('form'), fs=node('fieldset'), legend=node('legend','Edit lead'), label=node('label','Status'), select=node('select');
  for(const s of ['new','contacted']){const o=node('option',s);o.value=s;select.append(o);}
  if(!['new','contacted'].includes(row.status)){const o=node('option',row.status);o.value=row.status;o.disabled=true;select.append(o);}
  select.value=row.status;label.append(select);
  const notesLabel=node('label','Notes'), notes=node('textarea');notes.maxLength=4000;notes.value=row.notes||'';notesLabel.append(notes);
  const save=node('button','Save changes');save.type='submit';fs.append(legend,label,notesLabel,save);edit.append(fs);article.append(edit);
  edit.addEventListener('submit',e=>{e.preventDefault();const body={id:row.id,notes:notes.value};if(['new','contacted'].includes(select.value))body.status=select.value;void write('PATCH',body);});
  if(draftsEnabled){
   const df=node('form'), ds=node('fieldset'), topicLabel=node('label','Non-identifying follow-up topic (review before sending to AI)'), topic=node('textarea');
   topic.maxLength=500;topic.required=true;topicLabel.append(topic);
   const consentLabel=node('label','I confirm this topic contains no personal or confidential information.'), consent=node('input');consent.type='checkbox';consent.required=true;consentLabel.append(consent);
   const generate=node('button','Generate AI draft');generate.type='submit';
   const history=node('button','View saved drafts');history.type='button';
   const result=node('div');result.setAttribute?.('role','status');
   ds.append(node('legend','AI follow-up drafts'),node('p','Draft only. No email is sent. One attempt per lead per UTC day; five per pilot business.'),topicLabel,consentLabel,generate,history);df.append(ds);article.append(df,result);
   function reviewCard(d){
    const card=node('fieldset'), original=node('pre',d.draft), review=d.review;
    original.style.whiteSpace='pre-wrap';
    const title=node('legend','Saved draft #'+d.id);
    const subjectLabel=node('label','Subject'), subject=node('input');subject.type='text';subject.maxLength=200;subject.value=review?.subject||'';
    const bodyLabel=node('label','Message'), body=node('textarea');body.maxLength=4000;body.rows=8;body.value=review?.body||'';
    subjectLabel.append(subject);bodyLabel.append(body);
    const historyList=node('ul');for(const entry of (d.history||[]))historyList.append(node('li','Revision '+entry.revision+' — '+entry.action+' — '+entry.created_at));
    const state=node('p'), notice=node('p');notice.setAttribute('role','status');
    const saveReview=node('button','Save draft'), approve=node('button','Approve saved draft'), reject=node('button','Reject saved draft'), copy=node('button','Copy subject and message');
    for(const button of [saveReview,approve,reject,copy])button.type='button';
    let currentReview=review;
    const statusText=()=>currentReview?(currentReview.action==='approve'?'Approved':currentReview.action==='reject'?'Rejected':'Saved — awaiting review'):'Unreviewed';
    function sync(){
     const dirty=subject.value!== (currentReview?.subject||'')||body.value!==(currentReview?.body||'');
     state.textContent=statusText()+(dirty?' (unsaved changes)':'');
     approve.disabled=reject.disabled=dirty||currentReview?.action!=='save';
     saveReview.disabled=!dirty||!subject.value.trim()||!body.value.trim();
    }
    subject.addEventListener('input',sync);body.addEventListener('input',sync);
    async function update(action){
     if(busy||leads.hidden)return;
     const epoch=generation;
     const payload={id:d.id,lead:row.id,revision:currentReview?.revision||0,action};
     if(action==='save'){payload.subject=subject.value;payload.body=body.value;}
     else if(subject.value!==currentReview?.subject||body.value!==currentReview?.body||currentReview?.action!=='save')return;
     lock(true);notice.textContent='Saving review…';
     try{
      const r=await request('/api/customer/drafts',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      if(epoch!==generation)return;
      if(r.status===401){expired();return;}
      if(!r.ok){notice.textContent=r.status===409?'Draft changed. Copy any unsaved text, then reload saved drafts.':'Review not confirmed. Check saved drafts before retrying.';return;}
      const data=await r.json();if(epoch!==generation)return;
      if(!data.review)throw Error('Review unavailable');
      currentReview=data.review;subject.value=currentReview.subject;body.value=currentReview.body;notice.textContent='Review saved. No email sent.';historyList.prepend(node('li','Revision '+currentReview.revision+' — '+currentReview.action+' — just now'));
     }catch{if(epoch===generation)notice.textContent='Review not confirmed. Check saved drafts before retrying.';}
     finally{if(epoch===generation){lock(false);sync();}}
    }
    saveReview.addEventListener('click',()=>void update('save'));
    approve.addEventListener('click',()=>void update('approve'));
    reject.addEventListener('click',()=>void update('reject'));
    copy.addEventListener('click',async()=>{
     const epoch=generation;
     try{await navigator.clipboard.writeText('Subject: '+subject.value+'\n\n'+body.value);if(epoch===generation)notice.textContent='Copied.';}
     catch{if(epoch===generation)notice.textContent='Copy unavailable. Select and copy the text manually.';}
    });
    card.append(title,node('p','Original AI draft'),original,state,subjectLabel,bodyLabel,saveReview,approve,reject,copy,notice,node('p','Recent review history'),historyList);sync();return card;
   }
   async function drafts(create){
    if(busy||leads.hidden)return;
    const current=generation;lock(true);result.replaceChildren(node('p','Working…'));
    try{
     const r=await request('/api/customer/drafts'+(create?'':'?lead='+encodeURIComponent(row.id)),create?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:row.id,topic:topic.value,confirmed:consent.checked===true})}:{});
     if(current!==generation)return;
     if(r.status===401){expired();return;}
     if(!r.ok){result.replaceChildren(node('p',r.status===429?'Daily limit reached. View saved drafts.':'Draft unavailable. Review topic or try later.'));return;}
     const data=await r.json();if(current!==generation)return;
     const drafts=create?[data]:data.drafts;
     if(!Array.isArray(drafts))throw Error('Unavailable');
     result.replaceChildren(...(drafts.length?drafts.map(d=>data.reviewEnabled===true?reviewCard(d):node('pre',d.draft)): [node('p','No saved drafts.')]));
     if(create){topic.value='';consent.checked=false;}
    }catch{if(current===generation)result.replaceChildren(node('p','Draft unavailable. Check saved drafts before retrying.'));}
    finally{if(current===generation)lock(false);}
   }
   df.addEventListener('submit',e=>{e.preventDefault();if(consent.checked===true)void drafts(true);});
   history.addEventListener('click',()=>void drafts(false));
  }
  return article;
 }
 async function loadLeads(current,append=false,notice=''){
  lock(true);
  try{
   const r=await request('/api/customer/leads'+(append&&cursor?'?before='+encodeURIComponent(cursor):''));
   if(current!==generation)return;
   if(r.status===401){expired();return;}
   if(!r.ok)throw Error('Unavailable');
   const data=await r.json();if(current!==generation)return;
   if(!Array.isArray(data.leads))throw Error('Unavailable');
   const rows=data.leads.map(row=>render(row,data.draftsEnabled===true));
   if(!append){list.replaceChildren();leadStates.clear();}
   for(let i=0;i<rows.length;i++)leadStates.set(rows[i],data.leads[i].status);
   list.append(...rows);cursor=Number.isSafeInteger(data.nextBefore)&&data.nextBefore>0?data.nextBefore:null;
   more.hidden=cursor===null;leads.hidden=false;applyFilter();
   message.textContent=notice||(!list.children.length?'No leads yet.':'Your leads are shown below.');
   lock(false);
  }catch{if(current===generation){clearLeads();status.textContent=notice?'Your private pilot account — lead list unavailable; refresh the page to check the result.':'Your private pilot account';}}
 }
 async function write(method,body){
  if(busy||leads.hidden)return;
  const current=generation;lock(true);message.textContent='Saving…';
  try{
   const r=await request('/api/customer/leads',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   if(current!==generation)return;
   if(r.status===401){expired();return;}
   if(r.status===503||r.status===404){await loadLeads(current,false,'Save not confirmed. Review the list before retrying.');return;}
   if(!r.ok){message.textContent='Save rejected. Check the entered values.';lock(false);return;}
   if(method==='POST')form.reset();
   await loadLeads(current,false,'Lead saved.');
  }catch{if(current===generation){message.textContent='Save could not be confirmed. Refresh before retrying.';lock(false);}}
 }
 form.addEventListener('submit',e=>{e.preventDefault();if(busy||leads.hidden)return;void write('POST',Object.fromEntries(new FormData(form)));});
 refresh.addEventListener('click',()=>{if(!busy&&!leads.hidden)void loadLeads(generation);});
 more.addEventListener('click',()=>{if(!busy&&!leads.hidden&&cursor)void loadLeads(generation,true);});
 async function load(){
  const current=++generation;clear();signin.hidden=true;status.textContent='Verifying your session…';
  try{
   const r=await request('/api/customer/account');
   if(current!==generation)return;
   if(r.status===401){expired();return;}
   if(!r.ok)throw Error('Unavailable');
   const {account}=await r.json();if(current!==generation)return;
   if(!account||account.status!=='active')throw Error('Unavailable');
   for(const [id,key] of Object.entries({business:'businessName',email:'email',plan:'plan',state:'status',activated:'activatedAt'}))el(id).textContent=String(account[key]??'Not available');
   status.textContent='Your private pilot account';panel.hidden=false;
   await loadLeads(current);
  }catch{if(current===generation){clear();status.textContent='Account temporarily unavailable.';signin.hidden=false;}}
 }
 logout.addEventListener('click',async()=>{
  const current=++generation;clear();status.textContent='Signing out…';
  try{const r=await request('/api/customer/logout',{method:'POST'});if(current!==generation)return;status.textContent=r.ok?'Signed out.':'Server-side sign-out could not be confirmed.';}
  catch{if(current!==generation)return;status.textContent='Sign-out could not be confirmed. Reconnect and try again.';}
  signin.hidden=false;
 });
 addEventListener('pagehide',()=>{++generation;clear();});
 addEventListener('pageshow',load);
})();

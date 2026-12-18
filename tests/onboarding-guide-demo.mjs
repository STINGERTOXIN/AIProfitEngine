// Injected by the offline browser harness only. No network or storage access.
export function installGuide() {
  addEventListener('DOMContentLoaded',()=>{
    const panel=document.querySelector('#account');
    const leads=document.querySelector('#leads');
    if (!panel || !leads) return;
    const style=document.createElement('style');
    style.textContent=`
      #guide {background:linear-gradient(115deg,#252026,#16191f);border-color:#5c424e}
      #guide small {color:#ffa5af;letter-spacing:.12em;font-weight:bold}
      #guide h3 {font-size:clamp(24px,4vw,34px);margin:10px 0}
      #guide p {line-height:1.55;margin:8px 0 16px;color:#d6d8df}
      #guide ol {list-style:none;display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:0}
      #guide li {border-top:3px solid #53545e;padding:10px 2px;color:#bfc1cd;font-size:15px}
      #guide [aria-current] {border-color:#ff7588;color:white;font-weight:bold}
      #guide button {margin:0;font-weight:bold;cursor:pointer}
      @media(max-width:520px){#guide li {font-size:13px}}
    `;
    document.head.append(style);
    const card=document.createElement('section');
    card.id='guide';
    card.hidden=true;
    card.innerHTML=`<small>GUIDED PRACTICE</small>
      <h3>Try your first follow-up</h3>
      <ol><li>1 · Add lead</li><li>2 · Draft</li><li>3 · Review</li></ol>
      <p role="status"></p><button type="button">Fill fictional example</button>
      <p>Use fictional details only. Approval records your decision. It never sends email.</p>`;
    panel.before(card);
    const form=document.querySelector('#lead-create');
    const list=document.querySelector('#lead-list');
    const button=card.querySelector('button');
    const status=card.querySelector('p');
    const name=form.elements.customer_name;
    const inquiry=form.elements.inquiry;
    function update(){
      card.hidden=panel.hidden || leads.hidden;
      if (card.hidden) return;
      const row=list.querySelector('article:not([hidden])');
      const hasDraft=row?.querySelector('pre');
      const review=row?.querySelector('pre + p')?.textContent;
      const step=!row?0:hasDraft?2:1;
      card.querySelectorAll('li').forEach((item,i)=>{
        if(i===step)item.setAttribute('aria-current','step');
        else item.removeAttribute('aria-current');
      });
      button.hidden=!!list.children.length || hasValues();
      button.disabled=form.querySelector('fieldset').disabled;
      status.textContent=!list.children.length
        ? 'Practice with a sample repair inquiry. Check the form before selecting Add lead.'
        : !row ? 'Clear the lead filter to continue.'
        : review==='Approved' ? 'Practice complete. Your decision is saved. No message was sent.'
        : review?.includes('unsaved changes') ? 'Your changes are unsaved. Save the draft and review it again.'
        : review==='Rejected' ? 'Draft rejected. Edit and save a new revision to continue.'
        : review ? 'Check the wording and facts. Save your edits before approving or rejecting the draft.'
        : hasDraft ? 'Open View saved drafts to edit and review your message.'
        : row.querySelector('input[type=checkbox]') ? 'Try “Repair estimate” as your topic. Leave out names, contact details and private information.'
        : 'Drafts are unavailable for this account. You can still organize fictional leads.';
    }
    function hasValues(){
      return Array.from(form.elements).some(field=>field.name && field.value);
    }
    button.onclick=()=>{
      if(card.hidden || button.disabled || list.children.length || hasValues())return;
      name.value='Demo Client';
      inquiry.value='Can I book an estimate for a repair next week?';
      update();
      inquiry.focus();
    };
    form.addEventListener('input',update);
    const observer=new MutationObserver(update);
    observer.observe(leads,{attributes:true,attributeFilter:['hidden','disabled'],childList:true,subtree:true});
    observer.observe(panel,{attributes:true,attributeFilter:['hidden']});
    update();
  });
}

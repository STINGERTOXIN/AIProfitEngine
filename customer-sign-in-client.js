(() => {
 const form=document.getElementById('request'), email=document.getElementById('email'), confirm=document.getElementById('confirm'), status=document.getElementById('status'), send=form.querySelector('button');
 let token=null, busy=false;
 async function post(path,body){return fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'same-origin',cache:'no-store',redirect:'error'});}
 function readLink(){
  if(!location.hash)return;
  const params=new URLSearchParams(location.hash.slice(1));
  const values=params.getAll('token');
  history.replaceState(null,'',location.pathname);
  if(busy)return;
  token=values.length===1&&/^[a-f0-9]{64}$/.test(values[0])?values[0]:null;
  form.hidden=!!token;confirm.hidden=!token;confirm.disabled=!token;
  status.textContent=token?'Confirm your secure sign-in.':'Invalid sign-in link. Request a new link.';
 }
 confirm.addEventListener('click',async()=>{
  if(!token||busy)return;
  busy=true;confirm.disabled=true;
  try{const r=await post('/api/customer/login/confirm',{token});if(r.ok){token=null;status.textContent='Signed in.';location.assign('/customer-portal');return;}status.textContent='Sign-in could not be confirmed. Request a new link.';}catch{status.textContent='Connection interrupted. Request a new link if needed.';}
  finally{busy=false;token=null;confirm.hidden=true;confirm.disabled=true;form.hidden=false;}
 });
 send.disabled=false;
 form.addEventListener('submit',async e=>{e.preventDefault();if(busy)return;send.disabled=true;try{const r=await post('/api/customer/login/request',{email:email.value.trim()});if(!token)status.textContent=r.ok?'If your account is eligible, a sign-in link will be sent.':'Sign-in temporarily unavailable. Try again later.';}catch{if(!token)status.textContent='Connection interrupted. Try again later.';}finally{send.disabled=false;}});
 window.addEventListener('hashchange',readLink);
 readLink();
})();
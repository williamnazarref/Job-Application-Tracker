'use strict';
const form=document.getElementById('login-form'),code=document.getElementById('access-code'),submit=document.getElementById('login-submit'),feedback=document.getElementById('login-feedback'),label=document.getElementById('button-text'),spinner=document.querySelector('.spinner');
let verifying=false;
function showMessage(text,error=false){feedback.textContent=text;feedback.classList.toggle('error',error);code.setAttribute('aria-invalid',String(error))}
function busy(on){verifying=on;submit.disabled=on;code.readOnly=on;spinner.hidden=!on;label.textContent=on?'Verifying…':'Unlock tracker';form.setAttribute('aria-busy',String(on))}
form.addEventListener('submit',async e=>{
 e.preventDefault();if(verifying)return;const value=code.value.trim();
 if(!value){showMessage('Please enter your access code.',true);code.focus();return}
 busy(true);showMessage('');
 try{
  const res=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json','X-Tracker-Request':'1'},body:JSON.stringify({code:value}),cache:'no-store'});
  if(res.ok){code.value='';showMessage('Access granted. Opening tracker…');location.replace('/tracker');return}
  if(res.status===429){showMessage('Too many attempts. Please try again in 15 minutes.',true)}
  else if(res.status===401){showMessage('Invalid or expired access code. Please try again.',true)}
  else{showMessage('Unable to verify right now. Please try again later.',true)}
 }catch{showMessage('Unable to connect. Check your connection and try again.',true)}
 code.value='';busy(false);code.focus();
});
code.addEventListener('input',()=>{if(!verifying)showMessage('')});

/* Job Application Tracker: optional encrypted cross-device sync.
   Local saves remain independent of the network. */
(() => {
'use strict';
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const keys=(...x)=>[...new Set(x.flatMap(v=>Object.keys(v||{})))].sort();
const canonical=x=>x===undefined?'undefined':x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(canonical).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
const same=(a,b)=>canonical(a)===canonical(b);
const record=a=>{if(!a)return a;const x={...a};delete x.updatedAt;return x};
const recordSame=(a,b)=>same(record(a),record(b));
const mapApps=x=>new Map((x?.apps||[]).map(a=>[a.id,a]));
async function conflictId(id,value){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id+'|'+canonical(record(value))));return 'sync-conflict-'+Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('').slice(0,32)}
function mergeMap(base,local,remote,choose){
 const out=Object.create(null);
 for(const k of keys(base,local,remote)){
  const b=base?.[k],l=local?.[k],r=remote?.[k];
  const v=same(l,r)?l:same(l,b)?r:same(r,b)?l:choose(b,l,r,k);
  if(v!==undefined)out[k]=clone(v);
 }
 return out;
}
function payload(s){return {apps:(s?.apps||[]).map(record).sort((a,b)=>String(a.id).localeCompare(String(b.id))),checks:s?.checks||{},weeklyMetrics:s?.weeklyMetrics||{},alarmReceipts:s?.alarmReceipts||{}}}
const contentSame=(a,b)=>same(payload(a),payload(b));
async function merge(base,local,remote){
 const bm=mapApps(base),lm=mapApps(local),rm=mapApps(remote),out=new Map();let conflicts=0;
 const ids=[...new Set([...bm.keys(),...lm.keys(),...rm.keys()])];
 for(const id of ids){
  const b=bm.get(id),l=lm.get(id),r=rm.get(id);let v;
  if(recordSame(l,r))v=l;
  else if(recordSame(l,b))v=r;
  else if(recordSame(r,b))v=l;
  else if(!l||!r){v=l||r;conflicts++} // preserve edits when another device deletes
  else {
   const overlap=keys(b,l,r).filter(k=>k!=='updatedAt'&&!same(l[k],r[k])&&!same(l[k],b?.[k])&&!same(r[k],b?.[k]));
   v={...l,...mergeMap(b,l,r,(_b,lv)=>lv),updatedAt:[l.updatedAt||'',r.updatedAt||''].sort().at(-1)};
   // preserve remote record when both edit the same field differently
   if(overlap.length){const copy={...r,id:await conflictId(id,r),notes:'[Cloud sync conflict copy — compare with '+id+']\n'+(r.notes||'')};out.set(copy.id,copy);conflicts++}
  }
  if(v)out.set(id,clone(v));
 }
 const checks=mergeMap(base?.checks,local.checks,remote.checks,(_b,l,r)=>l===undefined?r:l);
 const weeklyMetrics=mergeMap(base?.weeklyMetrics,local.weeklyMetrics,remote.weeklyMetrics,(b,l,r)=>{
  if(!l||!r)return l||r;
  return mergeMap(b,l,r,(bv,lv,rv,k)=>{
   if(['network','linkedin','practice'].includes(k)&&Number.isFinite(lv)&&Number.isFinite(rv)&&Number.isFinite(bv)&&lv>=bv&&rv>=bv)return lv+rv-bv;
   return lv===undefined?rv:lv;
  });
 });
 const alarmReceipts=mergeMap(base?.alarmReceipts,local.alarmReceipts,remote.alarmReceipts,(_b,l,r)=>Math.max(l||0,r||0));
 return {state:{...local,apps:[...out.values()],checks,weeklyMetrics,alarmReceipts,updatedAt:Math.max(local.updatedAt||0,remote.updatedAt||0)},conflicts};
}
const CFG='jobTrackerCloudConfigV1',OWNER='jobTrackerCloudOwnerV1';
function configValid(url,key){
 const u=new URL(url);if(u.protocol!=='https:'||!/^[-a-z0-9]+\.supabase\.co$/i.test(u.hostname)||u.pathname!=='/'||u.search||u.hash||u.port||u.username||u.password)throw Error('Use your HTTPS Supabase project URL, ending in .supabase.co.');
 if(!key.startsWith('sb_publishable_')){try{const p=key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');if(JSON.parse(atob(p)).role!=='anon')throw Error()}catch{throw Error('Use only the public publishable or legacy anon key. Never enter a secret/service-role key.')}}
 return {url:u.origin,key}
}
function getConfig(){
 const preset=globalThis.TRACKER_CLOUD_CONFIG;
 if(preset?.url&&preset?.key)return configValid(preset.url,preset.key);
 try {const s=JSON.parse(localStorage.getItem(CFG)||'null');return s?configValid(s.url,s.key):null}catch{return null}
}
function create(h){
 let client,config,session,channel,timer,interval,authListener,base,baseRevision=0,bound='',
     running=false,again=false,stopped=true,realtime=false,starting=false,loadingSdk;
 const el=id=>document.getElementById(id);
 const status=(msg,kind='muted')=>{el('cloudStatus').textContent=msg;el('cloudStatus').dataset.kind=kind;el('cloudTopStatus').textContent=msg;el('cloudTopStatus').dataset.kind=kind};
 const say=msg=>el('cloudFeedback').textContent=msg;
 const controls=()=>{
  el('cloudAuth').hidden=!!session;el('cloudConnected').hidden=!session;
  el('cloudAccount').textContent=session?.user?.email||'';
  el('cloudSyncNow').disabled=!session;el('cloudSignOut').disabled=!session;
 };
 async function sdk(){if(globalThis.supabase?.createClient)return globalThis.supabase;
  if(!loadingSdk)loadingSdk=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.js';s.onload=()=>globalThis.supabase?.createClient?resolve(globalThis.supabase):reject(Error('Cloud library unavailable.'));s.onerror=()=>reject(Error('Could not load cloud library. Check your internet connection.'));document.head.append(s)}).catch(e=>{loadingSdk=null;throw e});return loadingSdk
 }
 async function closeChannel(){if(channel&&client){try{await client.removeChannel(channel)}catch{}}channel=null;realtime=false}
 function checkpointId(){return 'cloud-checkpoint:'+config.url+':'+bound}
 async function getCheckpoint(){
  const check=await h.readCheckpoint(checkpointId());
  if(check&&Number.isSafeInteger(check.revision)&&check.state){base=check.state;baseRevision=check.revision}else{base=null;baseRevision=0}
 }
 function schedule(delay=300){if(stopped||!session)return;again=true;clearTimeout(timer);timer=setTimeout(run,delay)}
 async function subscribe(){
  await closeChannel();if(stopped||!session)return;
  channel=client.channel('job-tracker:'+session.user.id).on('postgres_changes',{event:'*',schema:'public',table:'job_tracker_cloud',filter:'owner_id=eq.'+session.user.id},()=>schedule(150)).subscribe(s=>{realtime=s==='SUBSCRIBED';if(realtime)schedule(100)});
 }
 async function useSession(s){
  session=s;controls();
  if(!s){base=null;bound='';await closeChannel();status('Cloud sync not connected');return}
  const owner=config.url+'|'+s.user.id;
  let old;try{old=localStorage.getItem(OWNER)}catch{}
  if(old&&old!==owner){status('Different cloud account — sync paused','error');say('Sign back into the original account. This browser will not upload your data to a different account.');session=null;controls();await closeChannel();return}
  if(bound===s.user.id){schedule(50);return}
  if(!old&&!confirm('Connect this browser to '+(s.user.email||'your cloud account')+'? Existing local and cloud applications will be merged.')){session=null;controls();await client.auth.signOut({scope:'local'});return}
  try{localStorage.setItem(OWNER,owner)}catch{}
  bound=s.user.id;await getCheckpoint();await subscribe();schedule(50);
 }
 async function initialize(){
  if(starting||stopped)return;starting=true;
  try{config=getConfig();if(!config){status('Cloud sync not configured');return}
   el('cloudUrl').value=config.url;el('cloudKey').value=config.key;
   const lib=await sdk();if(stopped)return;
   client=lib.createClient(config.url,config.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:'job-tracker-cloud-auth:'+new URL(config.url).hostname}});
   const {data,error}=await client.auth.getSession();if(error)throw error;
   authListener=client.auth.onAuthStateChange((_event,s)=>{setTimeout(()=>{if(!stopped)useSession(s).catch(e=>status(e.message,'error'))},0)}).data.subscription;
   await useSession(data.session);
  }catch(e){status('Cloud setup: '+e.message,'error')}finally{starting=false}
 }
 async function run(){
  if(stopped||!session||!client)return;if(running){again=true;return}
  if(!navigator.onLine){status('Offline · changes saved locally');return}
  if(!h.canApply()){schedule(1500);return}
  running=true;again=false;const user=session.user.id;let success=false;
  try {
   await h.waitLocal();if(stopped||!h.canApply())return;
   status('Syncing…');
   const {data,error}=await client.from('job_tracker_cloud').select('revision,envelope').eq('owner_id',user).maybeSingle();if(error)throw error;
   if(stopped||session?.user.id!==user)return;
   const remoteRevision=data?Number(data.revision):0;
   if(remoteRevision<baseRevision)throw Error('Cloud history moved backwards. Restore or contact support before syncing.');
   if(!h.canApply()){again=true;return}
   const local=h.snapshot();const remote=data?await h.decrypt(data.envelope):null;
   if(stopped||!h.canApply()||!same(h.snapshot(),local)){again=true;return}
   let result=remote?await merge(base,local,remote):{state:local,conflicts:0};
   let next=h.normalize(result.state);let revision=remoteRevision;
   if(!remote||!contentSame(next,remote)){
    if(!h.canApply()||!same(h.snapshot(),local)){again=true;return}
    const envelope=await h.encrypt(next);
    if(stopped||session?.user.id!==user||!h.canApply()||!same(h.snapshot(),local)){again=true;return}
    const write=await client.rpc('job_tracker_commit',{expected_revision:remoteRevision,next_envelope:envelope});if(write.error)throw write.error;
    if(write.data===null){again=true;return}revision=Number(write.data);
   }
   if(stopped||session?.user.id!==user)return;
   // Don't replace an open unsaved form. Retry against prior checkpoint.
   if(!h.canApply()){again=true;return}
   const latest=h.snapshot();
   const final=same(latest,local)?next:h.normalize((await merge(local,latest,next)).state);
   if(!h.canApply()||!same(h.snapshot(),latest)){again=true;return}
   if(!contentSame(latest,final)){
    const ok=await h.apply(final);if(!ok)throw Error('Could not save received changes locally. Export a backup.');
   }
   if(stopped||session?.user.id!==user)return;
   await h.writeCheckpoint(checkpointId(),{revision,state:next});
   base=clone(next);baseRevision=revision;
   success=true;
   status((realtime?'Live sync':'Cloud synced · reconnecting live updates')+' · '+new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}),'ok');
   if(result.conflicts)say(result.conflicts+' simultaneous edit conflict(s) preserved. Review records marked as cloud sync conflict copies; edits were retained when a deletion conflicted.');
   if(!contentSame(h.snapshot(),next))again=true;
  }catch(e){status('Cloud paused · '+(e.message||'connection failed')+' · local data retained','error')}
  finally{running=false;if(again&&!stopped)schedule(success?250:1500)}
 }
 async function start(){
  if(!stopped)return;stopped=false;controls();config=getConfig();
  if(config){el('cloudUrl').value=config.url;el('cloudKey').value=config.key;await initialize()}else status('Cloud sync not configured');
  interval=setInterval(()=>schedule(0),30000);
 }
 async function stop(){
  stopped=true;clearTimeout(timer);clearInterval(interval);authListener?.unsubscribe();await closeChannel();session=null;client=null;bound='';base=null;baseRevision=0;controls();
 }
 async function configure(){
  try{if(session)throw Error('Disconnect the cloud account before changing project settings.');
   const c=configValid(el('cloudUrl').value.trim(),el('cloudKey').value.trim());
   localStorage.setItem(CFG,JSON.stringify(c));await stop();await start();say('Configuration saved. Sign in to your cloud account.');
  }catch(e){say(e.message)}
 }
 async function sendLink(){
  try{if(!client)throw Error('Save your cloud project settings first.');const email=el('cloudEmail').value.trim();if(!email||!email.includes('@'))throw Error('Enter your cloud account email.');
   const redirect=location.origin+location.pathname;
   const {error}=await client.auth.signInWithOtp({email,options:{emailRedirectTo:redirect,shouldCreateUser:false}});if(error)throw error;say('Sign-in link sent. Open it on this device, then enter your usual tracker access code.');
  }catch(e){say(e.message)}
 }
 async function signIn(){
  try{if(!client)throw Error('Save your cloud project settings first.');const email=el('cloudEmail').value.trim(),password=el('cloudPassword').value;el('cloudPassword').value='';
   if(!email||!password)throw Error('Enter your cloud account email and password.');const {error}=await client.auth.signInWithPassword({email,password});if(error)throw error;say('Cloud account authenticated.');
  }catch(e){say(e.message)}
 }
 async function signOut(){try{if(!client)return;await client.auth.signOut({scope:'local'});await useSession(null);say('Disconnected on this device. Local records and cloud records have not been deleted.')}catch(e){say(e.message)}}
 el('cloudConfigure').onclick=configure;el('cloudSendLink').onclick=sendLink;el('cloudSignIn').onclick=signIn;el('cloudSyncNow').onclick=()=>schedule(0);el('cloudSignOut').onclick=signOut;
 window.addEventListener('online',()=>schedule(0));window.addEventListener('offline',()=>{if(session)status('Offline · changes saved locally')});
 window.addEventListener('focus',()=>schedule(0));document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(0)});
 return {start,stop,changed:()=>schedule(300)};
}
globalThis.TrackerCloud={create,merge,contentSame,configValid};
})();

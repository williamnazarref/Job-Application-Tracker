'use strict';
const STATUSES=['To Apply','Applied','Follow-up','Replied','Screening','Interview','Test task','Offer','Rejected','Withdrawn','Closed / No Response'];
const COLORS={'To Apply':'blue','Applied':'orange','Follow-up':'purple','Replied':'blue','Screening':'blue','Interview':'blue','Test task':'purple','Offer':'green','Rejected':'red','Withdrawn':'gray','Closed / No Response':'gray'};
const LEGACY={'Lead / saved':'To Apply','To tailor':'To Apply','Ready to apply':'To Apply','Follow-up due':'Follow-up','Assessment':'Test task','Ghosted / closed':'Closed / No Response','Ghosted/Closed':'Closed / No Response'};
const POSITIVE=new Set(['Replied','Screening','Interview','Test task','Offer']);
const TERMINAL=new Set(['Rejected','Withdrawn','Closed / No Response']);
const FIELDS=['company','role','source','hourly','retainer','date','resume','contact','status','jobUrl','next','nextDate','notes','jobText','cvText','coverText','extractText','followupMode','firstFollowupDate','finalFollowupDate','stageSince','interviewDate','interviewTime','interviewTimeZone'];
const BOOLS=['sent','replied','interviewed'];
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const newId=()=>globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2);
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const asBool=x=>x===true||x===1||x==='1'||String(x).toLowerCase()==='true';
function safeUrl(x){try{const u=new URL(String(x||'').trim());return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}}
function canonicalUrl(x){const raw=safeUrl(x);if(!raw)return '';const u=new URL(raw);u.hash='';for(const k of [...u.searchParams.keys()])if(/^utm_|^(fbclid|gclid|ref|trackingId|trk|source)$/i.test(k))u.searchParams.delete(k);u.searchParams.sort();return (u.hostname.toLowerCase().replace(/^www\./,'')+u.pathname.replace(/\/$/,'')+u.search).toLowerCase()}
const urls=t=>Array.from(String(t||'').matchAll(/https?:\/\/[^\s<>"']+/gi),m=>m[0].replace(/[),.;\]]+$/g,'')).filter(safeUrl);
function postingUrl(t){return urls(t).find(x=>/linkedin\.com\/jobs\/view|onlinejobs\.ph\/jobseekers\/job|upwork\.com\/(jobs|freelance-jobs)\/|indeed\.[^/]+\/viewjob|\/job[s]?\/|\/careers?\/|[?&](jk|jobid|job_id)=/i.test(x))||''}
function migrateRecord(a){
 if(!a||typeof a!=='object'||Array.isArray(a))throw Error('A record is not valid.');
 const out={};FIELDS.forEach(k=>out[k]=String(a[k]??''));
 out.id=String(a.id||newId());out.status=LEGACY[out.status]||out.status||'To Apply';if(!STATUSES.includes(out.status))out.status='To Apply';
 out.jobText=out.jobText||String(a.fullJobText||a.jobPostText||a.jobDescription||'');out.cvText=out.cvText||String(a.resumeText||a.cvUsed||'');out.coverText=out.coverText||String(a.coverLetter||'');
 out.jobUrl=safeUrl(out.jobUrl)||safeUrl(a.url)||safeUrl(a.jobLink)||postingUrl(out.notes)||urls(out.notes)[0]||postingUrl(out.jobText);
 out.sent=a.sent==null?(!['To Apply','Withdrawn','Closed / No Response'].includes(out.status)||((out.status==='Withdrawn'||out.status==='Closed / No Response')&&!!out.date)):asBool(a.sent);
 out.replied=a.replied==null?POSITIVE.has(out.status):asBool(a.replied);
 out.interviewed=a.interviewed==null?out.status==='Interview':asBool(a.interviewed);
 if(out.interviewed)out.replied=true;if(out.replied)out.sent=true;
 out.createdAt=String(a.createdAt||out.date||'');out.updatedAt=String(a.updatedAt||out.createdAt||'');
 // Keep earlier custom actions intact. Blank legacy schedules adopt the new plan.
 out.followupMode=['auto','manual'].includes(out.followupMode)?out.followupMode:(out.next||out.nextDate?'manual':'auto');
 out.stageSince=validDate(out.stageSince)?out.stageSince:(validDate(out.updatedAt.slice(0,10))?out.updatedAt.slice(0,10):validDate(out.date)?out.date:iso());
 out.firstFollowupDate=validDate(out.firstFollowupDate)?out.firstFollowupDate:'';
 out.finalFollowupDate=validDate(out.finalFollowupDate)?out.finalFollowupDate:'';
 out.interviewDate=validDate(out.interviewDate)?out.interviewDate:'';
 out.interviewTime=validTime(out.interviewTime)?out.interviewTime:'';
 if(!out.interviewDate){out.interviewTime='';out.interviewTimeZone=''}
 reschedule(out);return out;
}
function fresh(){return {apps:[],checks:{},metrics:{},weeklyMetrics:{},version:5,updatedAt:0}}
let db=fresh(),dbHandle=null,ready=false,active='dashboard',formBaseline='',saving=false,formStatus='To Apply';
function migrateState(s){if(!s||!Array.isArray(s.apps))throw Error('Invalid backup: applications array is missing.');
 const next=fresh(),ids=new Set();next.apps=s.apps.map(a=>{const x=migrateRecord(a);if(!x.company.trim()||!x.role.trim())throw Error('Every application needs a company and role.');if(ids.has(x.id))x.id=newId();ids.add(x.id);return x});
 next.checks=s.checks&&typeof s.checks==='object'&&!Array.isArray(s.checks)?s.checks:{};
 next.weeklyMetrics=s.weeklyMetrics&&typeof s.weeklyMetrics==='object'&&!Array.isArray(s.weeklyMetrics)?s.weeklyMetrics:{};
 if(s.metrics&&typeof s.metrics==='object'&&s.metrics.week)next.weeklyMetrics[s.metrics.week]=s.metrics;
 next.updatedAt=Number(s.updatedAt)||0;return next}
function iso(d=new Date()){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function validDate(x){if(!/^\d{4}-\d{2}-\d{2}$/.test(String(x)))return false;const [y,m,d]=x.split('-').map(Number),n=new Date(y,m-1,d,12);return iso(n)===x}
function localDate(x){const [y,m,d]=x.split('-').map(Number);return new Date(y,m-1,d,12)}
function addDays(x,n){const d=localDate(x);d.setDate(d.getDate()+n);return iso(d)}
function addBusinessDays(x,n){const d=localDate(x);while(n>0){d.setDate(d.getDate()+1);if(d.getDay()!==0&&d.getDay()!==6)n--}return iso(d)}
function scheduleFor(a,today=iso()){
 const anchor=validDate(a.stageSince)?a.stageSince:today;
 if(TERMINAL.has(a.status))return {next:'',nextDate:'',kind:'closed',info:'This status stops automatic reminders.'};
 if(POSITIVE.has(a.status)||a.replied){
  const labels={'Replied':'Respond to employer and confirm next steps','Screening':'Prepare for screening and confirm the schedule','Interview':'Prepare for interview and confirm the schedule','Test task':'Confirm test task instructions and deadline','Offer':'Review offer, contract and payment terms'};
  return {next:labels[a.status]||'Review employer reply and confirm next steps',nextDate:anchor,kind:'response',info:'A positive response stops the no-response plan. Switch to Manual to enter the agreed deadline or meeting date.'};
 }
 if(a.status==='To Apply'||(!a.sent&&!['Applied','Follow-up'].includes(a.status)))return {next:'Review job posting, tailor CV and apply',nextDate:anchor,kind:'draft',info:'This is a saved opportunity, not yet a submitted application.'};
 if(!validDate(a.date))return {next:'Enter the actual application date',nextDate:'',kind:'missing',info:'An actual application date is required before automatic follow-up can be scheduled.'};
 const first=addBusinessDays(a.date,5),close=addDays(a.date,30),hasFirst=validDate(a.firstFollowupDate),hasFinal=validDate(a.finalFollowupDate);
 const final=hasFirst?[addDays(a.date,14),addBusinessDays(a.firstFollowupDate,5)].sort().at(-1):addDays(a.date,14);
 const base='First check-in: '+first+' · Final check-in: '+(final<close?final:'skip')+' · Review and close: '+close+'.';
 if(today>=close||hasFinal||(hasFirst&&final>=close))return {next:'Review and close if no response',nextDate:close,kind:'close',info:base+' Confirm no pending employer timeline before changing the status to Closed / No Response.'};
 if(!hasFirst)return {next:'Send first follow-up',nextDate:first,kind:'first',info:base+' Mark the first follow-up sent only after contacting the employer.'};
 return {next:'Send final follow-up',nextDate:final,kind:'final',info:base+' No more than two follow-ups; respect the employer’s instructions.'};
}
function reschedule(a,today=iso()){if(a.followupMode==='auto'){const p=scheduleFor(a,today);a.next=p.next;a.nextDate=p.nextDate}return a}
function followupError(a,today=iso()){
 for(const [k,label] of [['firstFollowupDate','First follow-up'],['finalFollowupDate','Final follow-up']]){
  const d=a[k];if(d&&!validDate(d))return label+' date is invalid.';
  if(d&&d>today)return label+' cannot be logged in the future.';
  if(d&&(!validDate(a.date)||d<a.date))return label+' must be on or after the actual application date.';
 }
 if(a.firstFollowupDate&&a.finalFollowupDate&&a.finalFollowupDate<a.firstFollowupDate)return 'The final follow-up cannot be before the first follow-up.';
 return '';
}
function refreshFormSchedule(){
 const a=readForm(),today=iso(),auto=a.followupMode==='auto',p=scheduleFor(a,today),err=followupError(a,today);
 $('next').readOnly=auto;$('nextDate').readOnly=auto;
 $('firstFollowupDate').max=today;$('finalFollowupDate').max=today;
 if(auto){$('next').value=p.next;$('nextDate').value=p.nextDate}
 $('scheduleInfo').textContent=err||(auto?p.info:'Manual mode keeps your custom next action and date. Actual follow-up dates can still be recorded; switch to Automatic to recalculate the plan.');
 // Logging is safe only for the relevant unanswered, submitted application.
 const canLog=!err&&validDate(a.date)&&a.date<=today&&['Applied','Follow-up'].includes(a.status)&&!a.replied&&!a.finalFollowupDate&&(auto?['first','final'].includes(p.kind):true);
 $('logFollowup').disabled=!canLog;
 $('logFollowup').textContent=(a.firstFollowupDate?'Mark final follow-up':'Mark first follow-up')+' sent today';
}
function logFollowup(){
 const a=readForm(),today=iso(),p=scheduleFor(a,today);
 if($('logFollowup').disabled||followupError(a,today))return;
 const key=a.firstFollowupDate?'finalFollowupDate':'firstFollowupDate';
 if(a.followupMode==='auto'&&p.nextDate>today&&!confirm('This follow-up is scheduled for '+p.nextDate+'. Have you actually sent it early?'))return;
 if(!confirm('Confirm that you sent this '+(key==='firstFollowupDate'?'first':'final')+' follow-up today. No message will be sent by the tracker.'))return;
 $(key).value=today;
 if(a.status==='Applied'){$('status').value='Follow-up';stageChangedInForm()}else refreshFormSchedule();
 $('recordFeedback').textContent='Follow-up logged in this form. Save application to retain it.';
}
function refreshStoredSchedules(){let changed=false;for(const a of db.apps){const before=a.next+'|'+a.nextDate;reschedule(a);if(before!==a.next+'|'+a.nextDate)changed=true}if(changed&&ready)save();return changed}
let lastRefreshDay=iso();
function refreshDay(){const today=iso();if(today!==lastRefreshDay){lastRefreshDay=today;render();if(active==='record'&&!dirty()){const a=getRec($('appId').value);if(a){refreshFormSchedule();formBaseline=JSON.stringify(readForm())}}}}
function validTime(t){return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t))}
function interviewError(a){
 if(a.interviewDate&&!validDate(a.interviewDate))return 'Enter a valid interview date.';
 if(a.interviewTime&&!validTime(a.interviewTime))return 'Enter a valid interview time.';
 if(!a.interviewDate&&(a.interviewTime||a.interviewTimeZone))return 'Enter an interview date, or clear the interview schedule.';
 return '';
}
function isFollowupAction(a,p){
 if(a.followupMode==='auto')return ['first','final'].includes(p.kind);
 return /\bfollow[\s‐‑–—-]*up\b|\bcheck[\s‐‑–—-]*in\b|\b(?:check|request|ask for)\s+(?:an?\s+)?(?:status|update)\b/i.test(a.next||'');
}
function calendarEvents(apps=db.apps,today=iso()){
 const events=[];
 for(const a of apps){
  if(TERMINAL.has(a.status))continue;
  const auto=a.followupMode==='auto',p=auto?scheduleFor(a,today):{next:a.next,nextDate:a.nextDate};
  if(p.next&&validDate(p.nextDate)){
   const kind=isFollowupAction(a,p)?'followup':'action';
   events.push({id:a.id,company:a.company,role:a.role,status:a.status,kind,date:p.nextDate,title:p.next,overdue:p.nextDate<today,time:'',zone:''});
  }
  if(validDate(a.interviewDate))events.push({id:a.id,company:a.company,role:a.role,status:a.status,kind:'interview',date:a.interviewDate,title:'Interview',overdue:false,time:validTime(a.interviewTime)?a.interviewTime:'',zone:a.interviewTimeZone||''});
 }
 return events.sort((a,b)=>a.date.localeCompare(b.date)||Number(b.overdue)-Number(a.overdue)||((a.kind==='interview'?0:1)-(b.kind==='interview'?0:1))||(a.time||'').localeCompare(b.time||'')||a.company.localeCompare(b.company)||a.id.localeCompare(b.id));
}
function calColor(e){return e.overdue?'cal-overdue':e.kind==='interview'?'cal-interview':e.kind==='followup'?'cal-followup':'cal-action'}
function calendarDateLabel(d){return localDate(d).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'})}
function dayGap(a,b){const [ay,am,ad]=a.split('-').map(Number),[by,bm,bd]=b.split('-').map(Number);return Math.round((Date.UTC(by,bm-1,bd)-Date.UTC(ay,am-1,ad))/86400000)}
function eventRecordLink(e){return '<a href="#record" data-open="'+esc(e.id)+'" class="company">'+esc(e.company)+'</a><div class="sub">'+esc(e.role)+'</div>'}
function dayLate(e,today){const n=dayGap(e.date,today);return n+' day'+(n===1?'':'s')+' late'}
function attentionRow(e,today){return '<div class="attention-row"><div>'+eventRecordLink(e)+'</div><div class="agenda-desc"><strong>'+esc(e.title)+'</strong><div class="sub">Due '+esc(e.date)+' · '+esc(e.status)+'</div></div><span class="pill red">'+esc(dayLate(e,today))+'</span></div>'}
function renderOverdue(events,today=iso()){
 const overdue=events.filter(e=>e.overdue&&e.kind==='followup'),todayF=events.filter(e=>e.kind==='followup'&&e.date===today),other=events.filter(e=>e.overdue&&e.kind==='action');
 $('overduePanel').classList.toggle('has-overdue',overdue.length>0);
 $('overdueBadge').className='pill '+(overdue.length?'red':'green');$('overdueBadge').textContent=overdue.length+' overdue';
 $('overdueSummary').textContent=(overdue.length?overdue.length+' follow-up'+(overdue.length===1?' is':'s are')+' past the due date. Review the records below.':'No overdue follow-ups.')+' '+todayF.length+' due today.';
 $('overdueRows').innerHTML=overdue.map(e=>attentionRow(e,today)).join('');
 $('otherOverdueFold').classList.toggle('hidden',other.length===0);
 $('otherOverdueTitle').textContent='Other overdue next actions ('+other.length+')';
 $('otherOverdueRows').innerHTML=other.map(e=>attentionRow(e,today)).join('');
}
let calendarSelected=iso(),calendarMonthKey=calendarSelected.slice(0,7);
function monthDays(key){
 const first=key+'-01',start=localDate(first),offset=(start.getDay()+6)%7;
 const last=new Date(start.getFullYear(),start.getMonth()+1,0,12).getDate(),count=Math.ceil((offset+last)/7)*7;
 return Array.from({length:count},(_,i)=>addDays(first,i-offset));
}
function selectCalendarDay(date){if(!validDate(date))return;calendarSelected=date;calendarMonthKey=date.slice(0,7);renderCalendar()}
function shiftCalendar(delta){
 const start=localDate(calendarMonthKey+'-01');start.setMonth(start.getMonth()+delta);calendarMonthKey=iso(start).slice(0,7);
 const max=new Date(start.getFullYear(),start.getMonth()+1,0,12).getDate(),n=Math.min(Number(calendarSelected.slice(8)),max);
 calendarSelected=calendarMonthKey+'-'+String(n).padStart(2,'0');renderCalendar()
}
function renderCalendar(){
 const today=iso(),events=calendarEvents(db.apps,today),grouped=new Map();
 events.forEach(e=>{if(!grouped.has(e.date))grouped.set(e.date,[]);grouped.get(e.date).push(e)});
 renderOverdue(events,today);
 const m=localDate(calendarMonthKey+'-01'),monthEvents=events.filter(e=>e.date.slice(0,7)===calendarMonthKey);
 $('calendarMonth').textContent=m.toLocaleDateString('en-US',{month:'long',year:'numeric'});
 const interviews=monthEvents.filter(e=>e.kind==='interview').length,actions=monthEvents.length-interviews;
 $('calendarMonthSummary').textContent=actions+' next action'+(actions===1?'':'s')+' · '+interviews+' interview'+(interviews===1?'':'s');
 const headers=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<div class="cal-weekday">'+d+'</div>').join('');
 $('calendarGrid').innerHTML=headers+monthDays(calendarMonthKey).map(date=>{
  const list=grouped.get(date)||[],className='cal-day'+(date.slice(0,7)!==calendarMonthKey?' outside':'')+(date===today?' today':'')+(date===calendarSelected?' selected':'');
  const label=calendarDateLabel(date)+' · '+list.length+' scheduled '+(list.length===1?'entry':'entries');
  const day='<button type="button" class="cal-date-btn" data-cal-day="'+date+'" aria-label="'+esc(label)+'" aria-pressed="'+(date===calendarSelected)+'" '+(date===today?'aria-current="date"':'')+'><span>'+Number(date.slice(8))+'</span>'+(date===today?'<span class="cal-today-label">Today</span>':'')+'</button>';
  const entries=list.slice(0,3).map(e=>'<a href="#record" data-open="'+esc(e.id)+'" class="cal-event '+calColor(e)+'" title="'+esc(e.company+' · '+e.title+(e.time?' · '+e.time+' '+e.zone:''))+'" aria-label="'+esc(e.company+' — '+e.title)+'">'+esc((e.kind==='interview'?'Interview · ':e.kind==='followup'?'Follow-up · ':'')+e.company)+'</a>').join('');
  const more=list.length>3?'<button type="button" class="cal-more" data-cal-day="'+date+'" aria-label="View all '+list.length+' entries on '+esc(calendarDateLabel(date))+'">+'+(list.length-3)+' more</button>':'';
  return '<div class="'+className+'">'+day+entries+more+'</div>';
 }).join('');
 const selected=grouped.get(calendarSelected)||[];
 $('calendarDayHeading').textContent=calendarDateLabel(calendarSelected);
 $('calendarDayCount').textContent=selected.length+' entr'+(selected.length===1?'y':'ies');
 $('calendarDayRows').innerHTML=selected.map(e=>{
  const label=e.kind==='interview'?'Interview':e.overdue?dayLate(e,today):e.kind==='followup'?'Follow-up':'Next action';
  const desc=e.kind==='interview'?(e.time?e.time+' '+e.zone:'Time not entered'+(e.zone?' · '+e.zone:'')):e.title;
  return '<div class="agenda-row"><div>'+eventRecordLink(e)+'</div><div class="agenda-desc">'+esc(desc.trim())+'<div class="sub">'+esc(e.status)+'</div></div><span class="cal-key '+calColor(e)+'">'+esc(label)+'</span></div>';
 }).join('')||'<div class="empty">Nothing scheduled for this date.</div>';
}
const FOLLOWUP_TEMPLATES=[
 {key:'first',title:'First follow-up',when:'5th business day',subject:'Following up on my application – [Role]',body:'Hi [Contact],\n\nI hope you’re doing well. I’m following up on my application for the [Role] position at [Company]. I remain very interested in the opportunity and would be happy to provide any additional information about my accounting background, QuickBooks Online training, and availability.\n\nThank you for your time and consideration.\n\nBest regards,\nWilliam Fernan'},
 {key:'final',title:'Final follow-up',when:'Around day 14',subject:'Final follow-up – [Role] application',body:'Hi [Contact],\n\nI wanted to check in once more regarding my application for the [Role] position at [Company]. I understand your team may be busy, and I appreciate your consideration. If the role is still open, I would welcome the opportunity to discuss how I can support your bookkeeping needs.\n\nThank you again, and I wish your team all the best.\n\nBest regards,\nWilliam Fernan'},
 {key:'reply',title:'Respond to a recruiter',when:'After a positive reply',subject:'Re: [Role] opportunity',body:'Hi [Contact],\n\nThank you for getting back to me about the [Role] opportunity at [Company]. I’m interested in learning more about your bookkeeping requirements and the next steps. Please let me know the preferred schedule, time zone, and any information you need from me.\n\nBest regards,\nWilliam Fernan'},
 {key:'interview',title:'Post-interview thank-you',when:'Within 24 hours of interview',subject:'Thank you – [Role] interview',body:'Hi [Contact],\n\nThank you for taking the time to speak with me about the [Role] opportunity at [Company]. I appreciated learning more about your team and bookkeeping needs. I’m interested in the role and would be glad to provide any additional information or complete the next agreed step.\n\nBest regards,\nWilliam Fernan'},
 {key:'timeline',title:'Request an update after an agreed timeline',when:'After employer’s stated date',subject:'Checking in – [Role] hiring update',body:'Hi [Contact],\n\nI’m following up as we discussed regarding the [Role] position at [Company]. I remain interested and would appreciate any update on the expected next steps. Please let me know if there is anything else I can provide.\n\nThank you for your time.\n\nBest regards,\nWilliam Fernan'}
];
function templateMessage(t,scope){
 let msg='Subject: '+t.subject+'\n\n'+t.body;if(scope==='record'){const a=readForm();msg=msg.replace(/\[Company\]/g,()=>a.company||'[Company]').replace(/\[Role\]/g,()=>a.role||'[Role]').replace(/\[Contact\]/g,()=>a.contact&&!a.contact.includes('@')&&!/^https?:/i.test(a.contact)?a.contact:'[Contact]')}return msg
}
function renderTemplates(scope){const parent=$(scope==='record'?'recordTemplateList':'strategyTemplateList');parent.innerHTML=FOLLOWUP_TEMPLATES.map(t=>'<div class="followup-box"><div class="row"><strong>'+esc(t.title)+'</strong><span class="pill gray">'+esc(t.when)+'</span></div><pre class="template-text">'+esc(templateMessage(t,scope))+'</pre><button type="button" class="small" data-template="'+t.key+'" data-scope="'+scope+'">Copy template</button></div>').join('')}
async function copyTemplate(key,scope){
 const t=FOLLOWUP_TEMPLATES.find(x=>x.key===key);if(!t)return;const msg=templateMessage(t,scope),feedback=$(scope==='record'?'recordCopyFeedback':'strategyCopyFeedback');
 try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(msg);feedback.textContent='Template copied. Review and personalize before sending.';return}}catch{}
 try{const el=document.createElement('textarea');el.value=msg;el.style.cssText='position:fixed;opacity:0;left:0;top:0';document.body.append(el);el.select();const ok=document.execCommand('copy');el.remove();if(!ok)throw Error('Copy unavailable');feedback.textContent='Template copied. Review and personalize before sending.'}catch{feedback.textContent='Clipboard unavailable. Select and copy the template text manually.'}
}
function weekStart(d=new Date()){const x=new Date(d);x.setHours(0,0,0,0);x.setDate(x.getDate()-(x.getDay()+6)%7);return x}
function weekMetrics(){const key=iso(weekStart());return db.weeklyMetrics[key]??=( {week:key,network:0,linkedin:0,practice:0} )}
function indicator(msg,error=false){$('saveIndicator').textContent=msg;$('saveIndicator').classList.toggle('error',error)}
let serverRevision=0,saveConflict=false;
let queue=Promise.resolve();
async function load(){
 try{const response=await fetch('/api/state',{cache:'no-store'});if(response.status===401){location.replace('/login');return}
 if(!response.ok)throw Error('Server storage unavailable');
 const result=await response.json();serverRevision=result.revision;db=result.state==null?fresh():migrateState(result.state);
 ready=true;render();indicator('Server autosave ready');
 }catch{ready=false;indicator('Cannot load server data — reload to retry',true);alert('The tracker could not load saved server data. Reload to retry; no blank data has been saved.')}
}
function save(){
 db.updatedAt=Date.now();const snapshot=JSON.stringify(db);
 queue=queue.catch(()=>{}).then(async()=>{
  if(!ready||saveConflict)return false;
  try{
   const response=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json','X-Tracker-Request':'1'},body:'{"revision":'+serverRevision+',"state":'+snapshot+'}'});
   if(response.status===401){saveConflict=true;indicator('Session expired — export a backup before signing in',true);return false}
   if(response.status===409){saveConflict=true;indicator('Another tab saved changes — export backup, then reload',true);alert('Your saved server data changed in another tab. Export a backup of your current work before reloading. This tab will not overwrite the newer data.');return false}
   if(!response.ok)throw Error('Save failed');
   const result=await response.json();serverRevision=result.revision;indicator('Saved to server · '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}));return true
  }catch{indicator('Server save failed — export a backup now',true);return false}
 });return queue;
}
function optionList(selected){return STATUSES.map(s=>'<option class="status-'+COLORS[s]+'" '+(s===selected?'selected':'')+'>'+esc(s)+'</option>').join('')}
function styleSelect(el){el.classList.remove(...Object.values(COLORS).map(x=>'status-'+x));if(COLORS[el.value])el.classList.add('status-'+COLORS[el.value])}
function selectStatus(a){return '<select class="status-select status-'+COLORS[a.status]+'" data-status-id="'+esc(a.id)+'" aria-label="Status for '+esc(a.company)+'">'+optionList(a.status)+'</select>'}
function getRec(id){return db.apps.find(a=>a.id===id)}
function openRecordLink(a){return '<a href="#record" data-open="'+esc(a.id)+'" class="company">'+esc(a.company)+'</a><div class="sub">'+esc(a.role)+'</div>'}
function jobLink(a){const u=safeUrl(a.jobUrl);return u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">Open Job ↗</a>':'<span class="muted">—</span>'}
function sortedApps(){return [...db.apps].sort((a,b)=>(b.createdAt||b.date).localeCompare(a.createdAt||a.date))}
function renderSidebar(){const q=norm($('savedSearch').value);const arr=sortedApps().filter(a=>!q||norm(a.company+' '+a.role).includes(q));$('sideCount').textContent=db.apps.length;$('savedList').innerHTML=arr.map(a=>'<button class="savedlink '+(active==='record'&&$('appId').value===a.id?'active':'')+'" data-open="'+esc(a.id)+'"><span>'+esc(a.company)+'</span><span class="sub">'+esc(a.role)+'</span><span style="margin-top:4px;display:inline-flex" class="pill '+COLORS[a.status]+'">'+esc(a.status)+'</span></button>').join('')||'<div class="muted compact" style="padding:9px">No matching saved records.</div>'}
function setProgress(k,n,t){$('p'+k).textContent=n+' / '+t;$('bar'+k).style.width=Math.min(100,n/t*100)+'%'}
function renderStats(){
 const apps=db.apps,sent=apps.filter(a=>a.sent),replies=sent.filter(a=>a.replied).length,interviews=sent.filter(a=>a.interviewed).length,start=iso(weekStart()),end=new Date(weekStart());end.setDate(end.getDate()+7);
 const count=sent.filter(a=>a.date&&a.date>=start&&a.date<iso(end)).length,due=calendarEvents(apps,iso()).filter(e=>e.kind==='followup'&&e.date<=iso()).length;
 $('sTotal').textContent=apps.length;$('sWeek').textContent=count+' / 15';$('sInterviews').textContent=interviews;$('sDue').textContent=due;$('sResponse').textContent=sent.length?Math.round(replies/sent.length*100)+'%':'—';$('weekLabel').textContent='Week of '+start;
 setProgress('Apps',count,15);let m=weekMetrics();setProgress('Network',Number(m.network)||0,5);setProgress('Linkedin',Number(m.linkedin)||0,2);setProgress('Practice',Number(m.practice)||0,3);
 $('pipeline').innerHTML=STATUSES.map(s=>{let n=apps.filter(a=>a.status===s).length;return '<div class="listline"><div class="row"><span class="pill '+COLORS[s]+'">'+esc(s)+'</span><strong>'+n+'</strong></div><div class="progress" style="margin-top:5px"><span style="width:'+(apps.length?n/apps.length*100:0)+'%"></span></div></div>'}).join('');
 $('recentRows').innerHTML=sortedApps().slice(0,8).map(a=>'<tr><td>'+openRecordLink(a)+'</td><td>'+esc(a.source||'—')+'</td><td>'+esc(a.date||'—')+'</td><td>'+esc(a.resume||'—')+'</td><td>'+selectStatus(a)+'</td><td>'+jobLink(a)+'</td></tr>').join('');$('recentEmpty').classList.toggle('hidden',apps.length>0);
 const upcoming=apps.filter(a=>a.next&&a.nextDate&&!TERMINAL.has(a.status)).sort((a,b)=>a.nextDate.localeCompare(b.nextDate)).slice(0,12);
 $('nextActions').innerHTML=upcoming.map(a=>'<div class="listline"><div class="row">'+openRecordLink(a)+'<span class="pill '+(a.nextDate<=iso()?'orange':'gray')+'">'+esc(a.nextDate)+'</span></div><div class="muted">'+esc(a.next)+'</div></div>').join('')||'<div class="empty">No next actions scheduled.</div>';
 $('todayTasks').innerHTML=TASKS.map((t,i)=>'<label class="task '+(taskChecked(new Date(),i)?'done':'')+'"><input type="checkbox" data-task="'+i+'" '+(taskChecked(new Date(),i)?'checked':'')+'><span><span class="taskname">'+esc(t[0])+'</span><small>'+esc(t[1])+'</small></span></label>').join('');
}
function renderMetrics(key,target,empty,threshold){const groups=new Map();for(const a of db.apps.filter(a=>a.sent)){const label=a[key].trim()||'Unspecified',k=norm(label);let x=groups.get(k);if(!x)groups.set(k,x={label,sent:0,replies:0,interviews:0});x.sent++;if(a.replied)x.replies++;if(a.interviewed)x.interviews++}
 const list=[...groups.values()].sort((a,b)=>b.sent-a.sent||a.label.localeCompare(b.label));$(target).innerHTML=list.map(x=>{const rate=Math.round(x.replies/x.sent*100),verdict=x.sent<threshold?'Need '+(threshold-x.sent)+' more sends':x.replies?'Review performance':'Review targeting';return '<tr><td><strong>'+esc(x.label)+'</strong></td><td>'+x.sent+'</td><td>'+x.replies+'</td><td>'+rate+'%</td><td>'+x.interviews+'</td><td class="metricverdict">'+esc(verdict)+'</td></tr>'}).join('');$(empty).classList.toggle('hidden',list.length>0)}
function fillFilters(){let old=$('statusFilter').value,os=$('sourceFilter').value;$('statusFilter').innerHTML='<option value="">All statuses</option>'+optionList('');$('statusFilter').value=old;const sources=[...new Set(db.apps.map(a=>a.source).filter(Boolean))].sort();$('sourceFilter').innerHTML='<option value="">All sources</option>'+sources.map(s=>'<option>'+esc(s)+'</option>').join('');$('sourceFilter').value=sources.includes(os)?os:'';$('cvList').innerHTML=[...new Set(db.apps.map(a=>a.resume).filter(Boolean))].map(x=>'<option value="'+esc(x)+'"></option>').join('')}
function registerRowActions(a){const id=esc(a.id),label=esc(a.company+' · '+a.role),closed=TERMINAL.has(a.status);
 return '<div class="register-row-actions"><button type="button" class="small row-edit" data-open="'+id+'" aria-label="Edit '+label+'">Edit</button><button type="button" class="small row-close" data-close-id="'+id+'" aria-label="Close '+label+'" '+(closed?'disabled title="Already inactive"':'')+'>Close</button><button type="button" class="small row-delete" data-delete-id="'+id+'" aria-label="Delete '+label+'">Delete</button></div>'}
async function closeRecord(id){if(!ready||saving)return;const a=getRec(id);if(!a||TERMINAL.has(a.status))return;
 if(!confirm('Close '+a.company+' · '+a.role+' as Closed / No Response? Its history stays in the register, but active reminders and calendar entries stop.'))return;
 const before={...a};a.status='Closed / No Response';a.stageSince=iso();a.updatedAt=new Date().toISOString();a.next='';a.nextDate='';
 saving=true;try{const ok=await save();if(!ok){Object.assign(a,before);alert('The close action was not saved. The record was retained.')}render()}finally{saving=false}
}
async function deleteRecord(id){if(!ready||saving)return;const a=getRec(id);if(!a)return;
 if(!confirm('Permanently delete '+a.company+' · '+a.role+'? This removes its saved documents, history, reminders and calendar entries.'))return;
 const prior=db.apps;db.apps=prior.filter(x=>x.id!==id);saving=true;
 try{const ok=await save();if(!ok){db.apps=prior;alert('Deletion was not saved. The record was retained.')}else if(active==='record'&&$('appId').value===id){setView('applications')}render()}finally{saving=false}
}
function renderApps(){const q=norm($('search').value),st=$('statusFilter').value,so=$('sourceFilter').value;const arr=sortedApps().filter(a=>(!q||norm([a.company,a.role,a.contact,a.source,a.next,a.resume].join(' ')).includes(q))&&(!st||a.status===st)&&(!so||a.source===so));$('appRows').innerHTML=arr.map(a=>'<tr><td>'+openRecordLink(a)+'</td><td>'+esc(a.source||'—')+'</td><td>'+esc(a.hourly?'$'+a.hourly.replace(/^\$/,''):'—')+'</td><td>'+esc(a.retainer||'—')+'</td><td>'+esc(a.date||'—')+'</td><td>'+esc(a.resume||'—')+'</td><td>'+esc(a.contact||'—')+'</td><td>'+selectStatus(a)+'</td><td>'+esc(a.next||'—')+'</td><td>'+esc(a.nextDate||'—')+'</td><td>'+jobLink(a)+'</td><td>'+registerRowActions(a)+'</td></tr>').join('');$('noApps').classList.toggle('hidden',arr.length>0);$('recordCount').textContent='Showing '+arr.length+' of '+db.apps.length+' records.'}
function checkKey(d,i){return iso(d)+'_'+i}function taskChecked(d,i){return !!db.checks[checkKey(d,i)]}
function render(){refreshStoredSchedules();fillFilters();renderSidebar();renderStats();renderCalendar();renderApps();renderMetrics('resume','cvRows','cvEmpty',25);renderMetrics('source','sourceRows','sourceEmpty',20);renderTasks()}
function readForm(){const a={id:$('appId').value};for(const k of FIELDS)a[k]=['extractText','jobText','notes','cvText','coverText'].includes(k)?$(k).value:$(k).value.trim();for(const k of BOOLS)a[k]=$(k).checked;return a}
function dirty(){return active==='record'&&JSON.stringify(readForm())!==formBaseline}
function allowLeave(){return !dirty()||confirm('Discard unsaved changes to this application?')}
function setView(name){active=name;document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id===name));document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===name&&(name!=='record'||!$('appId').value)));renderSidebar();$('mainScroll').scrollTop=0;window.scrollTo(0,0)}
function navigate(name){if(!ready||saving||!allowLeave())return;if(name==='record')loadRecord();else setView(name)}
function expandText(el){if(el.offsetParent===null)return;el.style.height='auto';el.style.height=Math.max(130,el.scrollHeight+3)+'px'}
function expandVisible(){document.querySelectorAll('.fold textarea').forEach(expandText)}
function loadRecord(a){if(!ready)return;const isNew=!a;a=a||{status:'To Apply',followupMode:'auto',stageSince:iso()};reschedule(a);
 $('appForm').reset();$('appId').value=a.id||'';FIELDS.forEach(k=>$(k).value=a[k]||'');BOOLS.forEach(k=>$(k).checked=!!a[k]);$('status').value=a.status||'To Apply';formStatus=$('status').value;styleSelect($('status'));
 $('recordEyebrow').textContent=isNew?'APPLICATION RECORD':'SAVED APPLICATION RECORD';$('recordTitle').textContent=isNew?'Add New Application Record':a.company+' · '+a.role;$('recordSubtitle').textContent=isNew?'Save a new opportunity or paste a job advertisement to extract details.':'Edit this saved application and its original documents.';$('deleteApp').classList.toggle('hidden',isNew);
 $('extractResult').textContent='';$('recordFeedback').textContent='';document.querySelectorAll('#record details').forEach(d=>d.open=d.id==='extractFold'&&isNew);setView('record');refreshFormSchedule();renderTemplates('record');formBaseline=JSON.stringify(readForm());updateJobLink();showDuplicate();expandVisible();}
function openRecord(id){if(!ready||saving||!allowLeave())return;const a=getRec(id);if(a)loadRecord(a)}
function updateJobLink(){const u=safeUrl($('jobUrl').value),a=$('openJob');a.classList.toggle('hidden',!$('appId').value||!u);if(u)a.href=u;else a.removeAttribute('href')}
function applyStage(a,previous){if(a.status==='To Apply'){if(previous&&previous!=='To Apply'){/* Keep historical facts unless corrected manually. */}return a}
 if(!['Withdrawn','Closed / No Response'].includes(a.status))a.sent=true;
 if(POSITIVE.has(a.status))a.replied=true;
 if(a.status==='Interview')a.interviewed=true;
 if(a.interviewed)a.replied=true;if(a.replied)a.sent=true;
 if(a.sent&&!a.date)a.date=iso();return a}
function stageChangedInForm(){const a=applyStage(readForm());if(a.status!==formStatus){a.stageSince=iso();$('stageSince').value=a.stageSince;formStatus=a.status}BOOLS.forEach(k=>$(k).checked=a[k]);$('date').value=a.date;styleSelect($('status'));refreshFormSchedule();showDuplicate()}
function findDuplicates(a){let c=norm(a.company),r=norm(a.role),u=canonicalUrl(a.jobUrl||postingUrl(a.jobText));return db.apps.filter(b=>b.id!==a.id&&((c&&r&&norm(b.company)===c&&norm(b.role)===r)||(u&&canonicalUrl(b.jobUrl||postingUrl(b.jobText))===u)))}
function showDuplicate(){const a=readForm(),dupes=findDuplicates(a),box=$('duplicateWarning');box.classList.toggle('hidden',!dupes.length);box.innerHTML=dupes.length?'<strong>Possible duplicate job posting</strong><div>Review '+dupes.length+' matching saved record'+(dupes.length===1?'':'s')+' before saving. Matching company and role or job URL:</div>'+dupes.slice(0,5).map(b=>'<div><a href="#record" data-open="'+esc(b.id)+'">'+esc(b.company)+' · '+esc(b.role)+'</a> — '+esc(b.status)+' · '+esc(b.date||'no application date')+'</div>').join(''):'';
 return dupes;}
async function commitForm(e){
 e.preventDefault();if(!ready||saving)return;let a=readForm();if(!a.company||!a.role){$('recordFeedback').textContent='Company and role are required.';return}
 if(a.jobUrl&&!safeUrl(a.jobUrl)){$('recordFeedback').textContent='Enter a valid http:// or https:// job URL.';return}
 a.jobUrl=safeUrl(a.jobUrl);if(!a.jobText.trim()&&a.extractText.trim())a.jobText=a.extractText;if(a.interviewed)a.replied=true;if(a.replied)a.sent=true;
 if(a.status!=='To Apply'&&!['Withdrawn','Closed / No Response'].includes(a.status))a.sent=true;if(POSITIVE.has(a.status))a.replied=true;if(a.status==='Interview')a.interviewed=true;
 if(a.sent&&!a.date){$('recordFeedback').textContent='Enter the actual date of application before saving a submitted record.';$('date').focus();return}
 const problem=followupError(a)||interviewError(a);if(problem){$('recordFeedback').textContent=problem;return}reschedule(a);
 if(findDuplicates(a).length&&!confirm('Possible duplicate! Save anyway only if this is a separate posting or application.'))return;
 const old=getRec(a.id);a.id=a.id||newId();a.createdAt=old?.createdAt||new Date().toISOString();a.updatedAt=new Date().toISOString();const idx=db.apps.findIndex(x=>x.id===a.id);if(idx>=0)db.apps[idx]=a;else db.apps.push(a);
 saving=true;$('saveTop').disabled=true;const ok=await save();saving=false;$('saveTop').disabled=false;render();loadRecord(a);$('recordFeedback').textContent=ok?'Application saved.':'Application is in memory only. Back up now before closing.';
}
async function inlineStatus(id,status){const a=getRec(id);if(!a||a.status===status)return;const prev=a.status;a.status=status;a.stageSince=iso();applyStage(a,prev);reschedule(a);a.updatedAt=new Date().toISOString();await save();render()}
function fieldGuess(t){
 const result={};const label=(names)=>{const match=t.match(new RegExp('(?:^|\\n)\\s*(?:'+names+')\\s*[:：]\\s*([^\\r\\n]+)','i'));return match?.[1]?.trim()||''};
 result.company=label('company(?: name)?|employer|organization|hiring company|client|business name');
 result.role=label('job title|position(?: title)?|role|job role|title');
 result.source=label('source(?: / platform)?|platform|job board');
 result.jobUrl=label('job (?:posting )?(?:url|link)|url');result.jobUrl=safeUrl(result.jobUrl)||postingUrl(t)||'';
 if(!result.source){const str=result.jobUrl+' '+t;for(const [re,n] of [[/onlinejobs\.ph/i,'OnlineJobs.ph'],[/linkedin\.com|linkedin jobs/i,'LinkedIn'],[/upwork\.com/i,'Upwork'],[/indeed\./i,'Indeed'],[/flexjobs\.com/i,'FlexJobs'],[/remote\.co\b/i,'Remote.co']])if(re.test(str)){result.source=n;break}}
 // Conservative inference from short title-like lines; do not guess an employer from an unrelated sentence.
 if(!result.role){const lines=t.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);result.role=lines.slice(0,10).find(s=>s.length<=100&&/\b(bookkeeper|bookkeeping|accounting assistant|accountant|accounts payable|accounts receivable|quickbooks specialist)\b/i.test(s)&&!/(?:responsibilities|experience|looking for|about us|job description|we are|apply|\b(?:years?|skills)\b|[.!?]$)/i.test(s))||''}
 const hourly=label('hourly rate(?: \\(USD\\))?|rate per hour|hourly pay|pay per hour');
 if(hourly&&/(?:USD|\$|^\d)/i.test(hourly)&&!/(?:PHP|₱|EUR|€|GBP|£|CAD|AUD)/i.test(hourly))result.hourly=hourly.replace(/^(?:USD\s*|\$\s*)/i,'').replace(/\s*(?:USD\b|\/\s*(?:hour|hr)\b|per hour\b).*$/i,'').trim();
 if(!result.hourly){const m=t.match(/(?:USD\s*\$?|\$)\s*(\d+(?:\.\d+)?(?:\s*[-–]\s*\$?\s*\d+(?:\.\d+)?)?)\s*(?:USD\s*)?(?:\/\s*(?:hr|hour)\b|per\s+hour\b|an hour\b|hourly\b)/i);if(m)result.hourly=m[1]}
 const ret=label('retainer(?: rate)?(?: \\(USD\\))?|monthly retainer|monthly pay|monthly rate');
 if(ret&&!/(?:PHP|₱|EUR|€|GBP|£|CAD|AUD)/i.test(ret))result.retainer=ret;
 if(!result.retainer){const m=t.match(/(?:USD\s*\$?|\$)\s*([\d,]+(?:\.\d+)?(?:\s*[-–]\s*\$?\s*[\d,]+(?:\.\d+)?)?)\s*(?:USD\s*)?(?:\/\s*(?:mo|month)\b|per\s+month\b|monthly\b)/i);if(m)result.retainer='$'+m[1]+'/month'}
 const d=label('date of application|application date|date applied|applied on');if(/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(new Date(d).valueOf()))result.date=d;
 result.contact=label('contact(?: person)?|hiring manager|recruiter|contact email')||t.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/)?.[0]||'';
 return Object.fromEntries(Object.entries(result).filter(([k,v])=>v));
}
function extract(){const t=$('extractText').value;if(!t.trim()){$('extractResult').textContent='Paste a job post first.';return}
 const guess=fieldGuess(t),filled=[],skipped=[];for(const [k,v] of Object.entries(guess)){if(!$(k).value.trim()){$(k).value=v;if($(k).value)filled.push(k)}else if($(k).value.trim()!==v)skipped.push(k)}
 if(!$('jobText').value.trim()||$('jobText').value===t)$('jobText').value=t;else if(confirm('Replace the saved full job advertisement with this pasted text?'))$('jobText').value=t;
 $('extractResult').textContent=(filled.length?'Filled: '+filled.join(', ')+'. ':'No confident new fields found. ')+(skipped.length?'Kept existing values for: '+skipped.join(', ')+'. ':'')+'Review every field; ambiguous and missing details remain blank.';
 updateJobLink();showDuplicate();expandVisible();}
function download(name,data,type){const blob=new Blob([data],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
const CSV_COLS=['recordType','id',...FIELDS,...BOOLS,'createdAt','updatedAt','metadata'];
function csvEncode(v){let s=String(v??'');if(/^[\s]*[=+\-@\t\r]|^'/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
function csvDecode(s){return /^'(?:'|[\s]*[=+\-@\t\r])/.test(s)?s.slice(1):s}
function csvBackup(){const records=db.apps.map(a=>({...a,recordType:'application'}));records.push({recordType:'tracker-metadata',metadata:JSON.stringify({version:5,checks:db.checks,weeklyMetrics:db.weeklyMetrics})});download('job-application-tracker-'+iso()+'.csv','\uFEFF'+[CSV_COLS.join(','),...records.map(r=>CSV_COLS.map(k=>csvEncode(r[k])).join(','))].join('\r\n'),'text/csv;charset=utf-8');$('backupFeedback').textContent='CSV backup exported.'}
function parseCSV(s){s=s.replace(/^\uFEFF/,'');let rows=[],row=[],cell='',q=false;for(let i=0;i<s.length;i++){const c=s[i];if(q){if(c==='"'){if(s[i+1]==='"'){cell+='"';i++}else q=false}else cell+=c}else if(c==='"'&&cell==='')q=true;else if(c===','){row.push(cell);cell=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&s[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell=''}else cell+=c}if(q)throw Error('CSV contains an unclosed quoted field.');if(cell||row.length){row.push(cell);rows.push(row)}return rows.filter(r=>r.some(c=>c!==''))}
function fromCSV(s){let rows=parseCSV(s);if(!rows.length)throw Error('CSV is empty.');const headers=rows.shift().map(x=>x.trim());if(!headers.includes('company')||!headers.includes('role'))throw Error('CSV must have company and role columns. Use a tracker CSV backup.');
 const generated=headers.includes('recordType')&&headers.includes('metadata');let apps=[],meta=null;for(const r of rows){if(r.length!==headers.length)throw Error('CSV column count is inconsistent.');const a=Object.fromEntries(headers.map((k,i)=>[k,generated?csvDecode(r[i]):r[i]]));if(generated&&a.recordType==='tracker-metadata'){meta=JSON.parse(a.metadata||'{}');continue}if(generated&&a.recordType!=='application')throw Error('Unrecognized CSV row type.');apps.push(a)}
 return migrateState({apps,checks:meta?.checks||db.checks,weeklyMetrics:meta?.weeklyMetrics||db.weeklyMetrics})}
async function restore(e,kind){const f=e.target.files?.[0];e.target.value='';if(!f)return;try{const txt=await f.text(),incoming=kind==='JSON'?migrateState(JSON.parse(txt)):fromCSV(txt);
 if(!confirm('Restore '+incoming.apps.length+' applications? This replaces your current application register. Make a backup first if needed.'))return;
 db=incoming;const ok=await save();render();$('backupFeedback').textContent=ok?kind+' restored: '+db.apps.length+' applications.':'Restore loaded in memory, but could not save locally. Export a backup now.';
 }catch(err){$('backupFeedback').textContent='Could not restore '+kind+': '+err.message;alert('Could not restore: '+err.message)}}
function bumpMetric(k){if(!ready)return;const m=weekMetrics();m[k]=(Number(m[k])||0)+1;save().then(render)}
const TASKS=[
 ["Discover 8–12 relevant vacancies","Search for remote QBO/bookkeeping roles and shortlist the best 3–5."],
 ["Tailor one or more resumes","Match summary, skills and evidence to each selected job; save a version label."],
 ["Submit 2–3 quality applications","Prioritize fit and complete each tracker record immediately."],
 ["Networking touch","Send one thoughtful message or connection request to a relevant professional."],
 ["Follow-up and tracker hygiene","Check due actions, update statuses, record replies and schedule next steps."],
 ["Skill / interview practice","Practice QBO workflow explanations or a bookkeeping scenario for 20–30 minutes."]
];
const WEEKDAYS=["Monday","Tuesday","Wednesday","Thursday","Friday"];
const WEEKLY=[
 ["Applications submitted","15","Count only completed submissions."],["Relevant jobs shortlisted","20–25","Save only roles that meet your core criteria."],["Networking touches","5","Personalized messages or meaningful conversations."],["LinkedIn improvements","2","Concrete profile or portfolio updates."],["Interview practice","3 sessions","Technical QBO and behavioral practice."],["Follow-up review","2 blocks","Midweek and Friday follow-up checks."],["Weekly review","1","Analyze funnel, sources, resume versions and next week's focus."]
];
const PLATFORMS=[
 ["LinkedIn Jobs","Remote bookkeeping, QBO, accounting assistant and client referrals.","https://www.linkedin.com/jobs/"],
 ["Upwork","Contract bookkeeping, monthly close, cleanup and QBO projects. Vet clients and scope carefully.","https://www.upwork.com/"],
 ["OnlineJobs.ph","Philippines-based remote VA and bookkeeping roles; check employer legitimacy.","https://www.onlinejobs.ph/"],
 ["Indeed","Remote bookkeeper, accounting clerk and AP/AR searches.","https://www.indeed.com/"],
 ["FlexJobs","Curated remote and flexible roles; review subscription terms before paying.","https://www.flexjobs.com/"],
 ["Remote.co","Remote-first company listings and career resources.","https://remote.co/"],
 ["Virtual Vocations","Remote job listings; verify role details on the employer site.","https://www.virtualvocations.com/"],
 ["Company career pages","Apply directly to bookkeeping firms, accounting practices and QBO-focused service providers.",""]
];

function renderTasks(){let d=iso(new Date());$('dailyPlan').innerHTML=[['Discovery · 45–60 min','Search platforms, shortlist 3–5 well-matched openings.'],['CV & application block · 60–90 min','Tailor evidence and submit 2–3 applications.'],['Networking · 20–30 min','Send one personalized note or connect with one relevant professional.'],['Follow-up & admin · 20 min','Review due dates, update status and schedule next action.'],['Skills / interview · 20–30 min','Practice a QBO workflow, bookkeeping scenario or interview answer.']].map(x=>`<div class="listline"><strong>${x[0]}</strong><div class="muted">${x[1]}</div></div>`).join('');
$('weeklyTargets').innerHTML=WEEKLY.map(x=>`<div class="listline"><div class="row"><strong>${x[0]}</strong><span class="pill blue">${x[1]}</span></div><div class="muted">${x[2]}</div></div>`).join('');
$('weeklyChecklist').innerHTML=WEEKDAYS.map((day,di)=>{let date=weekStart();date.setDate(date.getDate()+di);let indices=di===0?[0,1,2,3,4,5]:di===1?[0,1,2,4,5]:di===2?[0,1,2,3,4,5]:di===3?[0,1,2,4,5]:[0,1,2,3,4,5];return `<div class="day"><strong>${day}<div class="sub">${iso(date)}</div></strong>${indices.map(i=>`<label class="task ${taskChecked(date,i)?'done':''}"><input type="checkbox" data-date="${iso(date)}" data-task="${i}" ${taskChecked(date,i)?'checked':''}><span class="taskname">${esc(TASKS[i][0])}</span></label>`).join('')}</div>`}).join('');
$('platforms').innerHTML=PLATFORMS.map(p=>`<div class="day"><strong>${esc(p[0])}</strong><div class="muted" style="font-size:12px;margin:5px 0 10px">${esc(p[1])}</div>${p[2]?`<a href="${p[2]}" target="_blank" rel="noopener">Visit platform ↗</a>`:'<span class="muted">Search target companies directly</span>'}</div>`).join('')}

$('calendarPrev').onclick=()=>shiftCalendar(-1);
$('calendarNext').onclick=()=>shiftCalendar(1);
$('calendarToday').onclick=()=>selectCalendarDay(iso());
$('calendarGrid').addEventListener('click',e=>{const btn=e.target.closest('[data-cal-day]');if(btn){selectCalendarDay(btn.dataset.calDay);document.querySelector('[data-cal-day="'+btn.dataset.calDay+'"]')?.focus({preventScroll:true})}});
$('clearInterview').onclick=()=>{['interviewDate','interviewTime','interviewTimeZone'].forEach(id=>$(id).value='');$('recordFeedback').textContent='Interview schedule cleared. Save application to update the calendar.'};
$('logoutBtn').onclick=async()=>{if(!allowLeave())return;await queue;try{const response=await fetch('/api/logout',{method:'POST',headers:{'X-Tracker-Request':'1'}});if(response.ok||response.status===401){location.replace('/login');return}throw Error('Sign out failed')}catch{alert('Could not sign out. Please try again.')}}; 
$('status').innerHTML=optionList('To Apply');$('appForm').addEventListener('submit',commitForm);
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.tab)));
document.querySelectorAll('[data-goto]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.goto)));
$('addTop').onclick=$('addApp').onclick=()=>navigate('record');
$('savedSearch').oninput=renderSidebar;
document.addEventListener('click',e=>{const b=e.target.closest('[data-open]');if(b){e.preventDefault();openRecord(b.dataset.open);return}const close=e.target.closest('[data-close-id]');if(close){closeRecord(close.dataset.closeId);return}const del=e.target.closest('[data-delete-id]');if(del)deleteRecord(del.dataset.deleteId)});
document.addEventListener('change',e=>{const el=e.target;if(el.matches('[data-status-id]')){styleSelect(el);inlineStatus(el.dataset.statusId,el.value)}else if(el.matches('[data-task]')){if(!ready)return;db.checks[(el.dataset.date||iso())+'_'+el.dataset.task]=el.checked;save().then(render)}});
$('status').onchange=stageChangedInForm;
$('interviewed').onchange=()=>{if($('interviewed').checked){$('replied').checked=$('sent').checked=true}refreshFormSchedule()};
$('replied').onchange=()=>{if($('replied').checked)$('sent').checked=true;else $('interviewed').checked=false;refreshFormSchedule()};
$('sent').onchange=()=>{if(!$('sent').checked){$('replied').checked=$('interviewed').checked=false}refreshFormSchedule()};
$('appForm').addEventListener('input',e=>{if(e.target.tagName==='TEXTAREA')expandText(e.target);if(['company','role','jobText','jobUrl'].includes(e.target.id)){showDuplicate();updateJobLink()}});
document.querySelectorAll('.fold').forEach(d=>d.addEventListener('toggle',()=>{if(d.open)expandVisible()}));
window.addEventListener('resize',expandVisible);
$('extractBtn').onclick=()=>{extract();refreshFormSchedule();renderTemplates('record')};
['date','followupMode','firstFollowupDate','finalFollowupDate'].forEach(id=>$(id).addEventListener('change',refreshFormSchedule));
$('logFollowup').onclick=logFollowup;
$('showFollowupTemplates').onclick=()=>{$('recordTemplates').open=true;renderTemplates('record');$('recordTemplates').scrollIntoView({block:'start',behavior:'smooth'})};
['company','role','contact'].forEach(id=>$(id).addEventListener('input',()=>{if($('recordTemplates').open)renderTemplates('record')}));
$('recordTemplates').addEventListener('toggle',()=>{if($('recordTemplates').open)renderTemplates('record')});
document.addEventListener('click',e=>{const b=e.target.closest('[data-template]');if(b)copyTemplate(b.dataset.template,b.dataset.scope)});
renderTemplates('strategy');
window.addEventListener('focus',()=>{if(ready&&!dirty())refreshDay()});
setInterval(()=>{if(ready&&!dirty())refreshDay()},60000);

$('cancelRecord').onclick=()=>navigate('applications');
$('deleteApp').onclick=()=>deleteRecord($('appId').value);
['search','statusFilter','sourceFilter'].forEach(id=>$(id).addEventListener(id==='search'?'input':'change',renderApps));$('clearFilters').onclick=()=>{$('search').value=$('statusFilter').value=$('sourceFilter').value='';renderApps()};
$('exportJson').onclick=()=>{download('job-application-tracker-'+iso()+'.json',JSON.stringify(db,null,2),'application/json');$('backupFeedback').textContent='JSON backup exported.'};
$('exportCsv').onclick=csvBackup;$('importJsonBtn').onclick=()=>$('importJson').click();$('importCsvBtn').onclick=()=>$('importCsv').click();$('importJson').onchange=e=>restore(e,'JSON');$('importCsv').onchange=e=>restore(e,'CSV');
$('logNetwork').onclick=()=>bumpMetric('network');$('logLinkedin').onclick=()=>bumpMetric('linkedin');$('logPractice').onclick=()=>bumpMetric('practice');$('resetMetrics').onclick=()=>{if(confirm('Reset this week’s activity counts?')){db.weeklyMetrics[iso(weekStart())]={week:iso(weekStart()),network:0,linkedin:0,practice:0};save().then(render)}};
$('resetTasks').onclick=()=>{if(confirm('Clear this week’s checklist only?')){let start=weekStart();for(let i=0;i<5;i++){let d=new Date(start);d.setDate(d.getDate()+i);TASKS.forEach((_,j)=>delete db.checks[iso(d)+'_'+j])}save().then(render)}};
window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue=''}});
load();

const $=s=>document.querySelector(s);
const STORE='remind-app-items-v1';
const DELETED_STORE='remind-app-deleted-v1';
const APPWRITE_ENDPOINT='https://fra.cloud.appwrite.io/v1';
const APPWRITE_PROJECT='6b32d0b600369c7329a9';
const NOTIFIER_API='https://remind-notifier.essentiamichael.workers.dev';
let reminders=[];
try{const stored=JSON.parse(localStorage.getItem(STORE)||'[]');reminders=Array.isArray(stored)?stored:[]}catch(error){console.warn('Local reminder data could not be read',error)}
let deletedIds=[];
try{const removed=JSON.parse(localStorage.getItem(DELETED_STORE)||'[]');deletedIds=Array.isArray(removed)?removed.filter(x=>typeof x==='string'):[]}catch(error){console.warn('Local deletion queue could not be read',error)}
const saveDeleted=()=>localStorage.setItem(DELETED_STORE,JSON.stringify(deletedIds));
let editingId=null;
let view='today';
let account=null,currentUser=null,cloudReady=false,cloudConnecting=false,lastCloudRefresh=0;
const fmtDate=d=>new Date(d+'T12:00:00Z').toLocaleDateString(undefined,{timeZone:'Africa/Lagos',weekday:'short',month:'short',day:'numeric'});
const localDate=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
const save=()=>localStorage.setItem(STORE,JSON.stringify(reminders));
function toast(t){const el=$('#toast');el.textContent=t;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2300)}
function setCloudStatus(t){const el=$('#cloudStatus');if(el)el.textContent=t}
function counts(){const today=localDate();$('#todayCount').textContent=reminders.filter(r=>r.status==='pending'&&r.date===today).length;$('#upcomingCount').textContent=reminders.filter(r=>r.status==='pending'&&r.date>today).length;$('#completedCount').textContent=reminders.filter(r=>r.status==='completed').length}
function render(){counts();const today=localDate();const pending=reminders.filter(r=>r.status==='pending').sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));let list=view==='today'?pending.filter(r=>r.date<=today):view==='upcoming'?pending.filter(r=>r.date>today):view==='completed'?reminders.filter(r=>r.status==='completed'):[];$('#reminderList').innerHTML=list.length?list.map(r=>{const overdue=r.date<today;return `<article class="reminder-card ${overdue?'overdue':''}"><button class="check ${r.status==='completed'?'done':''}" data-complete="${r.id}" aria-label="Complete reminder">${r.status==='completed'?'✓':''}</button><div class="reminder-main"><strong>${escapeHtml(r.title)}</strong>${r.description?'<p>'+escapeHtml(r.description)+'</p>':''}</div><span class="reminder-time">${overdue?'Overdue · ':''}${fmtDate(r.date)} · ${r.time}</span><button class="edit-btn" data-edit="${r.id}" aria-label="Edit reminder">✎</button><button class="delete-btn" data-delete="${r.id}" aria-label="Delete reminder">×</button></article>`}).join(''):`<div class="empty-state"><div class="empty-icon">✦</div><strong>${view==='today'?'A clear space for today':view==='completed'?'Nothing completed just yet':'Nothing scheduled here'}</strong><p>${view==='today'?'Add a reminder and give your day a little direction.':'Your reminders will appear here when they are ready.'}</p><button class="primary-btn" id="emptyAdd">＋ Create a reminder</button></div>`;$ ('#settingsPanel').classList.toggle('hidden',view!=='settings');$('#reminderList').classList.toggle('hidden',view==='settings');$('#listTitle').textContent=view==='today'?"Today & overdue":view==='upcoming'?'Upcoming reminders':'Completed reminders';$('#crumb').textContent=view[0].toUpperCase()+view.slice(1);$('#pageTitle').innerHTML=view==='today'?'Good day. <span>Let&#39;s stay on track.</span>':view==='settings'?'Make it yours. <span>Your preferences.</span>':view[0].toUpperCase()+view.slice(1)+'. <span>One step at a time.</span>';document.querySelectorAll('.nav-item[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));$('#emptyAdd')?.addEventListener('click',openModal)}
function importChatGPTReminderFromUrl(){
 const params=new URLSearchParams(window.location.search);
 if(params.get('addReminder')!=='1')return;
 const title=(params.get('title')||'').trim().slice(0,100);
 const date=params.get('date')||'';
 const time=params.get('time')||'';
 const description=(params.get('description')||'').trim().slice(0,2000);
 const parsedDate=new Date(date+'T00:00:00Z');
 const validDate=/^\d{4}-\d{2}-\d{2}$/.test(date)&&!Number.isNaN(parsedDate.getTime())&&parsedDate.toISOString().slice(0,10)===date;
 const validTime=/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
 window.history.replaceState({},document.title,window.location.pathname+window.location.hash);
 if(!title||!validDate||!validTime){toast('That reminder link is incomplete. Please ask ChatGPT to create it again.');return}
 const reminder={id:crypto.randomUUID(),title,description,date,time,status:'pending',source:'chatgpt',timezone:'Africa/Lagos',_dirty:true};
 reminders.push(reminder);
 save();
 view=date===localDate()?'today':'upcoming';
 toast('Reminder added from ChatGPT. Syncing to your account…');
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function openModal(reminder=null){editingId=reminder?reminder.id:null;const modal=$('#modal');const f=$('#reminderForm');modal.querySelector('.modal-head h2').textContent=editingId?'Edit reminder':'New reminder';f.querySelector('button[type="submit"]').textContent=editingId?'Save changes':'Save reminder';modal.classList.remove('hidden');f.elements.namedItem('title').value=reminder?.title||'';f.elements.namedItem('description').value=reminder?.description||'';f.elements.namedItem('date').value=reminder?.date||localDate();f.elements.namedItem('time').value=reminder?.time||'09:00';f.elements.namedItem('title').focus()}
function closeModal(){$('#modal').classList.add('hidden')}
async function notifierRequest(path,options={}){
 const token=await Promise.race([account.createJWT({duration:3600}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Cloud session timed out. Check your connection and try again.')),12000))]);
 if(!token||!token.jwt)throw new Error('Could not create a secure cloud session. Reopen the app and try again.');
 const headers={...(options.headers||{}),Authorization:'Bearer '+token.jwt,'Content-Type':'application/json'};
 const controller=new AbortController();
 const requestTimer=setTimeout(()=>controller.abort(),12000);
 let res;
 try{res=await fetch(NOTIFIER_API+path,{...options,headers,signal:controller.signal})}
 catch(error){if(error.name==='AbortError')throw new Error('Cloud request timed out. The deletion is queued and will retry.');throw error}
 finally{clearTimeout(requestTimer)}
 let data={};try{data=await res.json()}catch(error){}
 if(!res.ok)throw new Error(data.error||'Notification service request failed ('+res.status+').');
 return data;
}
function base64UrlToBytes(value){
 const normalized=value.replace(/-/g,'+').replace(/_/g,'/');
 const raw=atob(normalized+'='.repeat((4-normalized.length%4)%4));
 return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
async function syncExistingPushSubscription(){
 if(location.hostname==='localhost'||window.Capacitor?.isNativePlatform?.())return;
 if(!('Notification'in window)||Notification.permission!=='granted'||!('serviceWorker'in navigator))return;
 const registration=await navigator.serviceWorker.ready;
 const subscription=await registration.pushManager.getSubscription();
 if(!subscription)return;
 await notifierRequest('/api/push/subscribe',{method:'POST',body:JSON.stringify(subscription.toJSON())});
 const button=$('#notifyBtn');if(button)button.textContent='Notifications enabled';
}
async function enablePushNotifications(){
 if(location.hostname==='localhost'||window.Capacitor?.isNativePlatform?.())throw new Error('Use the native notification control in Remind settings.');
 if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window))throw new Error('This browser does not support background push notifications. Install the app and open it in a browser that supports Web Push.');
 let permission=Notification.permission;
 if(permission!=='granted')permission=await Notification.requestPermission();
 if(permission!=='granted')throw new Error('Notification permission was not granted.');
 const registration=await navigator.serviceWorker.ready;
 const keyResponse=await fetch(NOTIFIER_API+'/api/push/public-key',{cache:'no-store'});
 if(!keyResponse.ok)throw new Error('Could not load the notification service key.');
 const keyData=await keyResponse.json();
 if(!keyData.publicKey)throw new Error('Notification service is not configured yet.');
 let subscription=await registration.pushManager.getSubscription();
 if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64UrlToBytes(keyData.publicKey)});
 await notifierRequest('/api/push/subscribe',{method:'POST',body:JSON.stringify(subscription.toJSON())});
 const test=await notifierRequest('/api/push/test',{method:'POST',body:'{}'});
 if(!test.sent)throw new Error('The device subscription was saved, but the test notification could not be delivered.');
 return true;
}
function lagosDateTimeToIso(date,time){const [y,m,d]=date.split('-').map(Number);const [h,min]=time.split(':').map(Number);return new Date(Date.UTC(y,m-1,d,h-1,min,0)).toISOString()}
function lagosParts(iso){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(iso));const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return {date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute}}
function toCloudData(r){return {id:r.id,title:r.title,description:r.description||'',scheduled_at:lagosDateTimeToIso(r.date,r.time),timezone:'Africa/Lagos',status:r.status||'pending',source:r.source||'manual'}}
function fromCloudRow(r){const local=lagosParts(r.scheduled_at);return {id:r.id,title:r.title,description:r.description||'',date:local.date,time:local.time,status:r.status,source:r.source||'manual',timezone:r.timezone||'Africa/Lagos'}}
async function cloudCreate(r){if(!cloudReady)return;await notifierRequest('/api/reminders',{method:'POST',body:JSON.stringify(toCloudData(r))});delete r._dirty;save()}
async function cloudUpdate(r){if(!cloudReady)return;await notifierRequest('/api/reminders/'+encodeURIComponent(r.id),{method:'PATCH',body:JSON.stringify(toCloudData(r))});delete r._dirty;save()}
async function cloudDelete(id){if(!cloudReady)return;await notifierRequest('/api/reminders/'+encodeURIComponent(id),{method:'DELETE'});deletedIds=deletedIds.filter(x=>x!==id);saveDeleted()}
async function connectCloud(){
 if(cloudConnecting)return;
 cloudConnecting=true;
 cloudReady=false;
 try{
  if(!window.Appwrite)throw new Error('Appwrite SDK did not load. Check your internet connection and reload the app.');
  const client=new Appwrite.Client().setEndpoint(APPWRITE_ENDPOINT).setProject(APPWRITE_PROJECT);
  account=new Appwrite.Account(client);
  try{currentUser=await account.get()}catch(e){
   const unauthenticated=e?.code===401||e?.type==='user_unauthorized';
   if(!unauthenticated)throw e;
   await account.createAnonymousSession();
   currentUser=await account.get();
  }
  cloudReady=true;
  setCloudStatus('Connected to your private account. Loading reminders…');
  const pendingDeletes=[...new Set(deletedIds)];
  for(const id of pendingDeletes){try{await cloudDelete(id)}catch(e){console.warn('Pending deletion will retry',id,e)}}
  let result=await notifierRequest('/api/reminders',{method:'GET'});
  // A delete can happen while the first cloud refresh is in progress, after
  // the initial pending-delete snapshot. Flush again before rebuilding the list.
  for(const id of [...new Set(deletedIds)]){
   try{await cloudDelete(id)}catch(e){console.warn('Pending deletion will retry after refresh',id,e)}
  }
  result=await notifierRequest('/api/reminders',{method:'GET'});
  let cloudRows=result.reminders||[];
  const cloudMap=new Map(cloudRows.map(r=>[r.id,r]));
  const failed=[];
  for(const local of reminders){
   if(deletedIds.includes(local.id))continue;
   // Only upload locally dirty reminders. A clean reminder missing from cloud
   // was deleted on another linked device and must not be recreated.
   if(local._dirty){
    try{if(cloudMap.has(local.id))await cloudUpdate(local);else await cloudCreate(local)}
    catch(e){local._dirty=true;failed.push(local);console.warn('Reminder sync will retry',local.id,e)}
   }
  }
  result=await notifierRequest('/api/reminders',{method:'GET'});
  cloudRows=result.reminders||[];
  const pendingDeleteSet=new Set(deletedIds);
  reminders=cloudRows.filter(r=>!pendingDeleteSet.has(r.id)).map(fromCloudRow);
  for(const local of failed){
   if(deletedIds.includes(local.id))continue;
   const index=reminders.findIndex(r=>r.id===local.id);
   if(index>=0)reminders[index]=local;else reminders.push(local);
  }
  save();
  setCloudStatus('Connected. Your reminders are saved privately in the cloud.');
  lastCloudRefresh=Date.now();
  render();
  syncExistingPushSubscription().catch(error=>console.warn('Push subscription refresh is pending',error));
  syncNativePushToken().catch(error=>console.warn('Native push token refresh is pending',error));
 }catch(error){
  cloudReady=false;
  console.error('Cloud connection failed',error);
  const detail=error&&error.message?error.message:'Please check the connection and try again.';
  setCloudStatus('Not connected: '+detail+' Your reminders remain saved on this device.');
  toast('Cloud sync could not connect');
 }finally{cloudConnecting=false}
}
$('#addBtn').onclick=openModal;$('#closeModal').onclick=closeModal;$('#cancelModal').onclick=closeModal;$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeModal()});
$('#reminderForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const f=e.currentTarget;
 const existing=editingId?reminders.find(x=>x.id===editingId):null;
 const r={id:editingId||crypto.randomUUID(),title:f.elements.namedItem('title').value.trim(),description:f.elements.namedItem('description').value.trim(),date:f.elements.namedItem('date').value,time:f.elements.namedItem('time').value,status:existing?.status||'pending',source:existing?.source||'manual',timezone:'Africa/Lagos',_dirty:!cloudReady||!!existing?._dirty};
 if(existing)Object.assign(existing,r);else reminders.push(r);
 save();closeModal();f.reset();editingId=null;
 view=r.status==='completed'?'completed':r.date===localDate()?'today':'upcoming';render();
 if(cloudReady){
  try{if(existing)await cloudUpdate(r);else await cloudCreate(r);toast(existing?'Reminder updated and synced':'Reminder saved and synced')}
  catch(err){r._dirty=true;save();console.error(err);toast('Saved on this device; cloud sync will retry')}
 }else toast(existing?'Reminder updated on this device':'Reminder saved on this device');
});
document.addEventListener('click',async e=>{
 const edit=e.target.closest('[data-edit]');
 if(edit){const r=reminders.find(x=>x.id===edit.dataset.edit);if(r)openModal(r)}
 const complete=e.target.closest('[data-complete]');
 if(complete){
  const r=reminders.find(x=>x.id===complete.dataset.complete);
  if(r){
   r.status=r.status==='completed'?'pending':'completed';
   if(!cloudReady)r._dirty=true;
   save();render();
   if(cloudReady){try{await cloudUpdate(r)}catch(err){r._dirty=true;save();console.error(err);toast('Update saved here; cloud sync will retry')}}
   else toast('Reminder updated');
  }
 }
 const del=e.target.closest('[data-delete]');
 if(del){
  const id=del.dataset.delete;
  if(!deletedIds.includes(id)){deletedIds.push(id);saveDeleted()}
  reminders=reminders.filter(x=>x.id!==id);save();render();
  toast(cloudReady?'Deleting from your other devices…':'Reminder deleted');
  if(cloudReady){try{await cloudDelete(id);toast('Reminder deleted from all devices')}catch(err){console.error(err);toast('Deleted here; cloud sync will retry')}}
 }
});
document.querySelectorAll('.nav-item[data-view]').forEach(b=>b.addEventListener('click',()=>{view=b.dataset.view;render();setSidebarOpen(false)}));
$('#viewAllBtn').onclick=()=>{view='upcoming';render()};
function toggleTheme(){document.body.classList.toggle('dark');localStorage.setItem('remind-theme',document.body.classList.contains('dark')?'dark':'light')}
$('#themeBtn').onclick=toggleTheme;$('#settingsTheme').onclick=toggleTheme;if(localStorage.getItem('remind-theme')==='dark')document.body.classList.add('dark');
const isNativeApp=()=>location.hostname==='localhost'||location.protocol==='capacitor:'||!!window.Capacitor?.isNativePlatform?.();
async function syncNativePushToken(){
 if(!isNativeApp()||!cloudReady||!window.remindNative?.getToken?.())return;
 const token=window.remindNative.getToken();
 const channelId='reminders_'+(window.remindNative.getSound?.()||'default');
 await notifierRequest('/api/push/native-subscribe',{method:'POST',body:JSON.stringify({token,channelId})});
}
if(isNativeApp()){$('#linkCodeRow')?.classList.add('hidden');$('#linkDeviceRow')?.classList.remove('hidden');$('#nativeSoundRow')?.classList.remove('hidden')}
$('#generateLinkCodeBtn')?.addEventListener('click',async()=>{
 const button=$('#generateLinkCodeBtn');button.disabled=true;button.textContent='Generating…';
 try{
  const result=await notifierRequest('/api/device-link/code',{method:'POST',body:'{}'});
  const output=$('#linkCodeValue');output.textContent=result.code;output.classList.remove('hidden');
  button.textContent='Generate new code';
  if(navigator.clipboard?.writeText)navigator.clipboard.writeText(result.code).catch(()=>{});
  toast('Linking code generated. It expires in 10 minutes.');
 }catch(error){toast(error.message||'Could not generate a linking code');button.textContent='Generate linking code'}
 finally{button.disabled=false}
});
$('#linkDeviceBtn')?.addEventListener('click',async()=>{
 const button=$('#linkDeviceBtn'),code=$('#linkCodeInput').value.trim();
 if(!/^[A-Za-z0-9_-]{12}$/.test(code)){toast('Enter the complete 12-character linking code.');return}
 button.disabled=true;button.textContent='Linking…';
 try{
  await notifierRequest('/api/device-link/redeem',{method:'POST',body:JSON.stringify({code})});
  deletedIds=[];saveDeleted();
  $('#linkCodeInput').value='';
  toast('Device linked. Loading your shared reminders…');
  cloudReady=false;
  await connectCloud();
  if(isNativeApp()&&window.remindNative?.getToken?.())await notifierRequest('/api/push/native-subscribe',{method:'POST',body:JSON.stringify({token:window.remindNative.getToken(),channelId:'reminders_'+(window.remindNative.getSound?.()||'default')})});
 }catch(error){toast(error.message||'Could not link this device')}
 finally{button.disabled=false;button.textContent='Link device'}
});
window.addEventListener('remind-native-ready',()=>{
 if(!isNativeApp())return;
 $('#nativeSoundRow')?.classList.remove('hidden');
 syncNativePushToken().catch(error=>console.warn('Native push token refresh is pending',error));
 $('#linkCodeRow')?.classList.add('hidden');
 $('#linkDeviceRow')?.classList.remove('hidden');
 const picker=$('#nativeSoundSelect');
 if(picker)picker.value=window.remindNative?.getSound?.()||'default';
});
$('#nativeSoundSelect')?.addEventListener('change',async e=>{
 try{await window.remindNative.setSound(e.target.value);syncNativePushToken().catch(error=>console.warn('Sound selection sync is pending',error));toast('Notification sound updated for future reminders.')}
 catch(error){console.error(error);toast('Could not change notification sound.')}
});
$('#notifyBtn').onclick=async()=>{
 const btn=$('#notifyBtn');btn.disabled=true;btn.textContent='Setting up…';
 try{
  if(isNativeApp()){
   if(!account)throw new Error('Secure cloud session is not ready. Please try again.');
   if(!window.remindNative)throw new Error('Native notification support is still loading. Try again in a moment.');
   await window.remindNative.initialize({onToken:async(token,channelId)=>{
    await notifierRequest('/api/push/native-subscribe',{method:'POST',body:JSON.stringify({token,channelId})});
   }});
   await notifierRequest('/api/push/native-test',{method:'POST',body:'{}'});
   toast('Native notifications are enabled. A test alert was sent.');
   btn.textContent='Notifications enabled';
  }else{
   await enablePushNotifications();
   toast('Background notifications are enabled. A test alert was sent.');
   btn.textContent='Notifications enabled';
  }
 }catch(error){console.error('Push setup failed',error);toast(error.message||'Could not enable notifications');btn.textContent='Enable notifications'}
 finally{btn.disabled=false}
};
const sidebarOverlay=document.createElement('button');
sidebarOverlay.type='button';
sidebarOverlay.className='sidebar-overlay';
sidebarOverlay.setAttribute('aria-label','Close navigation menu');
document.body.append(sidebarOverlay);
function setSidebarOpen(open){
 const sidebar=$('#sidebar');
 sidebar.classList.toggle('open',open);
 sidebarOverlay.classList.toggle('show',open);
}
$('#menuBtn').onclick=()=>setSidebarOpen(!$('#sidebar').classList.contains('open'));
sidebarOverlay.addEventListener('click',()=>setSidebarOpen(false));
window.addEventListener('resize',()=>{if(window.innerWidth>650)setSidebarOpen(false)});
document.addEventListener('pointerdown',e=>{
 const sidebar=$('#sidebar');
 const menu=$('#menuBtn');
 if(sidebar.classList.contains('open')&&!sidebar.contains(e.target)&&!menu.contains(e.target))setSidebarOpen(false);
},true);$('#dateLabel').textContent=new Date().toLocaleDateString(undefined,{timeZone:'Africa/Lagos',month:'short',day:'numeric',year:'numeric'});const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',hour:'2-digit',hourCycle:'h23'}).format(new Date()));$('#greeting').textContent=hour<12?'GOOD MORNING':hour<17?'GOOD AFTERNOON':'GOOD EVENING';
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{}));
importChatGPTReminderFromUrl();render();connectCloud();window.addEventListener('online',()=>connectCloud());
window.addEventListener('focus',()=>{if(cloudReady&&Date.now()-lastCloudRefresh>15000)connectCloud()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&cloudReady&&Date.now()-lastCloudRefresh>15000)connectCloud()});
setInterval(()=>{if(document.visibilityState==='visible'&&cloudReady&&Date.now()-lastCloudRefresh>45000)connectCloud()},60000);

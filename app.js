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
function render(){
 counts();const today=localDate();
 const pending=reminders.filter(r=>r.status==='pending').sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
 let list=view==='today'?pending:view==='upcoming'?pending.filter(r=>r.date>today):view==='completed'?reminders.filter(r=>r.status==='completed').sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time)):[];
 $('#reminderList').innerHTML=list.length?list.map((r,i)=>{
  const overdue=r.status==='pending'&&r.date<today,previous=list[i-1],showDate=!previous||previous.date!==r.date;
  const dayLabel=r.date===today?'Today':r.date===voiceAddDays(today,1)?'Tomorrow':fmtDate(r.date);
  const group=showDate?'<div class="reminder-date-group">'+dayLabel+'</div>':'';
  return group+'<article class="reminder-card '+(overdue?'overdue':'')+'"><button class="check '+(r.status==='completed'?'done':'')+'" data-complete="'+r.id+'" aria-label="Complete reminder">'+(r.status==='completed'?'✓':'')+'</button><div class="reminder-main"><strong>'+escapeHtml(r.title)+'</strong>'+(r.description?'<p>'+escapeHtml(r.description)+'</p>':'')+'</div><span class="reminder-time">'+(overdue?'Overdue · ':'')+fmtDate(r.date)+' · '+r.time+(r.recurrence_rule&&r.recurrence_rule!=='none'?' · Repeats '+r.recurrence_rule:'')+'</span><button class="edit-btn" data-edit="'+r.id+'" aria-label="Edit reminder">✎</button><button class="delete-btn" data-delete="'+r.id+'" aria-label="Delete reminder">×</button></article>';
 }).join(''):'<div class="empty-state"><div class="empty-icon">✦</div><strong>'+(view==='today'?'Nothing on your schedule yet':view==='completed'?'Nothing completed just yet':'Nothing scheduled here')+'</strong><p>'+(view==='today'?'Tap the microphone and tell Remind what you need to remember.':'Your reminders will appear here when they are ready.')+'</p></div>';
 $('#settingsPanel').classList.toggle('hidden',view!=='settings');$('#reminderList').classList.toggle('hidden',view==='settings');
 $('#listTitle').textContent=view==='today'?'Your reminders':view==='upcoming'?'Upcoming reminders':'Completed reminders';
 $('#crumb').textContent=view[0].toUpperCase()+view.slice(1);
 $('#pageTitle').innerHTML=view==='today'?'Good day. <span>Let&#39;s stay on track.</span>':view==='settings'?'Make it yours. <span>Your preferences.</span>':view[0].toUpperCase()+view.slice(1)+'. <span>One step at a time.</span>';
 document.querySelectorAll('.nav-item[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
}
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
function openModal(reminder=null){editingId=reminder?reminder.id:null;const modal=$('#modal');const f=$('#reminderForm');modal.querySelector('.modal-head h2').textContent=editingId?'Edit reminder':'New reminder';f.querySelector('button[type="submit"]').textContent=editingId?'Save changes':'Save reminder';modal.classList.remove('hidden');f.elements.namedItem('title').value=reminder?.title||'';f.elements.namedItem('description').value=reminder?.description||'';f.elements.namedItem('date').value=reminder?.date||localDate();f.elements.namedItem('time').value=reminder?.time||'09:00';f.elements.namedItem('repeat').value=reminder?.recurrence_rule||'none';f.elements.namedItem('title').focus()}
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
function toCloudData(r){return {id:r.id,title:r.title,description:r.description||'',scheduled_at:lagosDateTimeToIso(r.date,r.time),timezone:'Africa/Lagos',status:r.status||'pending',source:r.source||'manual',recurrence_rule:r.recurrence_rule||'none'}}
function fromCloudRow(r){const local=lagosParts(r.scheduled_at);return {id:r.id,title:r.title,description:r.description||'',date:local.date,time:local.time,status:r.status,source:r.source||'manual',recurrence_rule:r.recurrence_rule||'none',timezone:r.timezone||'Africa/Lagos'}}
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
 const r={id:editingId||crypto.randomUUID(),title:f.elements.namedItem('title').value.trim(),description:f.elements.namedItem('description').value.trim(),date:f.elements.namedItem('date').value,time:f.elements.namedItem('time').value,status:existing?.status||'pending',source:existing?.source||'manual',recurrence_rule:f.elements.namedItem('repeat').value||'none',timezone:'Africa/Lagos',_dirty:!cloudReady||!!existing?._dirty};
 if(existing)Object.assign(existing,r);else reminders.push(r);
 save();closeModal();f.reset();editingId=null;
 view=r.status==='completed'?'completed':'today';render();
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
window.addEventListener('remind-native-back',()=>{
 const modal=$('#modal');
 if(modal&&!modal.classList.contains('hidden')){closeModal();return}
 if($('#sidebar')?.classList.contains('open')){setSidebarOpen(false);return}
 if(view!=='today'){
  view='today';
  render();
  return;
 }
 window.remindNative?.minimizeApp?.();
});
$('#menuBtn').onclick=()=>setSidebarOpen(!$('#sidebar').classList.contains('open'));
sidebarOverlay.addEventListener('click',()=>setSidebarOpen(false));
window.addEventListener('resize',()=>{if(window.innerWidth>650)setSidebarOpen(false)});
document.addEventListener('pointerdown',e=>{
 const sidebar=$('#sidebar');
 const menu=$('#menuBtn');
 if(sidebar.classList.contains('open')&&!sidebar.contains(e.target)&&!menu.contains(e.target))setSidebarOpen(false);
},true);$('#dateLabel').textContent=new Date().toLocaleDateString(undefined,{timeZone:'Africa/Lagos',month:'short',day:'numeric',year:'numeric'});const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',hour:'2-digit',hourCycle:'h23'}).format(new Date()));$('#greeting').textContent=hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{}));
importChatGPTReminderFromUrl();render();connectCloud();window.addEventListener('online',()=>connectCloud());
window.addEventListener('focus',()=>{if(cloudReady&&Date.now()-lastCloudRefresh>15000)connectCloud()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&cloudReady&&Date.now()-lastCloudRefresh>15000)connectCloud()});
setInterval(()=>{if(document.visibilityState==='visible'&&cloudReady&&Date.now()-lastCloudRefresh>45000)connectCloud()},60000);


/* Remind voice and command assistant — deterministic, no AI service. */
let voiceRecognition=null,voiceListening=false,voicePending=null,voiceFallbackPending=false,voiceLastReminderId=localStorage.getItem('remind-last-voice-id-v1')||null;
function voiceRemember(reminder){if(!reminder)return;voiceLastReminderId=reminder.id;localStorage.setItem('remind-last-voice-id-v1',reminder.id)}
function voicePanel(open){const panel=$('#voiceDialog');if(!panel)return;panel.classList.toggle('hidden',!open);if(open){if(matchMedia('(pointer:fine)').matches)$('#voiceInput')?.focus();if(!$('#voiceMessages').children.length)voiceAddMessage('assistant','Hi. I can create, find, reschedule, complete, cancel and repeat reminders. You can speak or type.')}else if(voiceListening&&voiceRecognition){try{voiceRecognition.stop()}catch(e){}}}
function voiceAddMessage(role,message){const list=$('#voiceMessages'),item=document.createElement('div');item.className='voice-message '+role;item.textContent=message;list.append(item);list.scrollTop=list.scrollHeight}
async function voiceSpeak(message){
 try{
  const clip=await voiceLibraryGet(message);
  if(clip){
   if(isNativeApp()&&window.remindNative?.playRecordedAudio){await window.remindNative.playRecordedAudio(clip);return}
   window.speechSynthesis?.cancel?.();
   const url=URL.createObjectURL(clip),audio=new Audio(url);
   audio.onended=()=>URL.revokeObjectURL(url);audio.onerror=()=>URL.revokeObjectURL(url);
   await audio.play();return;
  }
 }catch(e){console.warn('Recorded voice playback unavailable; using standard speech',e)}
 if(isNativeApp()&&window.remindNative?.speak){
  try{await window.remindNative.speak(message);return}
  catch(e){console.warn('Native Android speech unavailable; trying browser speech',e)}
 }
 if(!('speechSynthesis'in window)||!window.SpeechSynthesisUtterance)return;
 try{speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(message);utterance.lang='en-NG';utterance.rate=1;utterance.pitch=1;speechSynthesis.speak(utterance)}catch(e){console.warn('Speech output unavailable',e)}
}
const VOICE_PHRASES=[
 {id:'welcome',text:'Hi. I can create, find, reschedule, complete, cancel and repeat reminders. You can speak or type.'},
 {id:'saved',text:'Saved on this device. It will sync when the cloud connection is available.'},
 {id:'cloud-failed',text:'I added it on this device, but cloud saving failed. I will retry syncing it.'},
 {id:'ready',text:'I can help with reminders. Try “Remind me tomorrow at 8 AM to call John” or “What do I have tomorrow?”'},
 {id:'cancelled',text:'Okay. I have kept that reminder.'},
 {id:'confirm',text:'Please say yes to cancel it, or no to keep it.'},
 {id:'time',text:'What time should I remind you?'},
 {id:'date',text:'What date should I use?'}
];
let voiceDbPromise=null,voiceRecorder=null,voiceRecordStream=null,voiceRecordChunks=[],voiceNativeRecording=false;
function voiceDb(){if(voiceDbPromise)return voiceDbPromise;voiceDbPromise=new Promise((resolve,reject)=>{const req=indexedDB.open('remind-personal-voice-v1',1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('clips'))req.result.createObjectStore('clips',{keyPath:'id'})};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});return voiceDbPromise}
async function voiceLibraryGet(message){
 const normalized=String(message||'').toLowerCase().replace(/\s+/g,' ').trim();
 let phrase=VOICE_PHRASES.find(p=>p.text.toLowerCase()===normalized);
 if(!phrase){
  const id=(/\b(date|day)\b/.test(normalized)&&/\b(what|which|use|choose|should)\b/.test(normalized)?'date':null)||
   (/\btime\b/.test(normalized)&&/\b(what|which|use|choose|should|remind)\b/.test(normalized)?'time':null)||
   (/\b(cancel|keep)\b/.test(normalized)&&/\b(yes|no|confirm|want)\b/.test(normalized)?'confirm':null)||
   (/\bkept that reminder\b/.test(normalized)?'cancelled':null)||
   (/\bsaved on this device\b/.test(normalized)?'saved':null)||
   (/\bcloud saving failed\b/.test(normalized)?'cloud-failed':null)||
   (/\bhelp with reminders\b/.test(normalized)?'ready':null);
  phrase=VOICE_PHRASES.find(p=>p.id===id);
 }
 if(!phrase)return null;
 const db=await voiceDb();
 return new Promise((resolve,reject)=>{const tx=db.transaction('clips','readonly'),req=tx.objectStore('clips').get(phrase.id);req.onsuccess=()=>resolve(req.result?.blob||null);req.onerror=()=>reject(req.error)});
}
async function voiceLibrarySave(id,blob){const db=await voiceDb();return new Promise((resolve,reject)=>{const tx=db.transaction('clips','readwrite');tx.objectStore('clips').put({id,blob});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})}
async function voiceLibraryDelete(id){const db=await voiceDb();return new Promise((resolve,reject)=>{const tx=db.transaction('clips','readwrite');tx.objectStore('clips').delete(id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})}
async function voiceLibraryHas(id){const db=await voiceDb();return new Promise((resolve,reject)=>{const req=db.transaction('clips','readonly').objectStore('clips').get(id);req.onsuccess=()=>resolve(!!req.result);req.onerror=()=>reject(req.error)})}
function voiceLibraryRender(){const list=$('#voiceLibraryList');if(!list)return;list.innerHTML='';VOICE_PHRASES.forEach(p=>{const row=document.createElement('div');row.className='voice-library-item';const copy=document.createElement('div'),name=document.createElement('strong'),sample=document.createElement('p'),status=document.createElement('small');name.textContent=p.id==='welcome'?'Welcome message':p.id==='saved'?'Saved confirmation':p.id==='cloud-failed'?'Cloud sync fallback':p.id==='ready'?'Help prompt':p.id==='cancelled'?'Keep reminder confirmation':p.id==='confirm'?'Cancellation question':p.id==='time'?'Ask for a time':'Ask for a date';sample.textContent=p.text;status.className='voice-record-status';copy.append(name,sample,status);const actions=document.createElement('div');actions.className='voice-record-actions';const record=document.createElement('button');record.className='secondary-btn';record.type='button';record.dataset.voiceRecord=p.id;record.textContent='Record';const play=document.createElement('button');play.className='secondary-btn';play.type='button';play.dataset.voicePlay=p.id;play.textContent='Play';const remove=document.createElement('button');remove.className='secondary-btn';remove.type='button';remove.dataset.voiceDelete=p.id;remove.textContent='Remove';actions.append(record,play,remove);row.append(copy,actions);list.append(row);voiceLibraryHas(p.id).then(has=>{status.textContent=has?'Your recording is saved.':'Using the standard voice.';play.disabled=!has;remove.disabled=!has;record.textContent=has?'Replace recording':'Record'}).catch(()=>{status.textContent='Recording storage is unavailable.'})})}
function voiceLibraryOpen(open){const dialog=$('#voiceLibraryDialog');if(!dialog)return;dialog.classList.toggle('hidden',!open);if(open)voiceLibraryRender();else if(voiceRecorder?.state==='recording')voiceRecorder.stop()}
$('#voiceLibraryBtn')?.addEventListener('click',()=>voiceLibraryOpen(true));
$('#voiceLibraryClose')?.addEventListener('click',()=>voiceLibraryOpen(false));
$('#voiceLibraryDialog')?.addEventListener('click',e=>{if(e.target.id==='voiceLibraryDialog')voiceLibraryOpen(false)});
$('#voiceLibraryList')?.addEventListener('click',async e=>{
 const record=e.target.closest('[data-voice-record]'),play=e.target.closest('[data-voice-play]'),remove=e.target.closest('[data-voice-delete]');
 if(record){
  if(isNativeApp()){
   try{
    if(voiceNativeRecording){
     const blob=await window.remindNative.stopVoiceRecording();
     voiceNativeRecording=false;
     record.classList.remove('recording');
     if(blob?.size){await voiceLibrarySave(record.dataset.voiceRecord,blob);toast('Your voice recording has been saved.')}
     else toast('No audio was captured. Please try again.');
     voiceLibraryRender();
    }else{
     if(!window.remindNative?.requestMicrophonePermission||!window.remindNative?.startVoiceRecording)throw new Error('Native recording support is not ready in this APK.');
     await window.remindNative.requestMicrophonePermission();
     await window.remindNative.startVoiceRecording();
     voiceNativeRecording=true;
     record.textContent='Stop recording';
     record.classList.add('recording');
     toast('Recording… speak the phrase, then tap Stop recording.');
    }
   }catch(error){voiceNativeRecording=false;record.classList.remove('recording');console.error('Remind native recording failed',error);toast(error?.message||'Android microphone recording failed.')}
   return;
  }
  if(voiceRecorder?.state==='recording'){voiceRecorder.stop();toast('Saving your recording…');return}
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toast('Audio recording is not supported in this browser.');return}
  try{voiceRecordStream=await navigator.mediaDevices.getUserMedia({audio:true});voiceRecordChunks=[];const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(x=>MediaRecorder.isTypeSupported?.(x));voiceRecorder=new MediaRecorder(voiceRecordStream,mime?{mimeType:mime}:undefined);const id=record.dataset.voiceRecord;record.textContent='Stop recording';record.classList.add('recording');voiceRecorder.ondataavailable=event=>{if(event.data.size)voiceRecordChunks.push(event.data)};voiceRecorder.onstop=async()=>{voiceRecordStream?.getTracks().forEach(track=>track.stop());const blob=new Blob(voiceRecordChunks,{type:voiceRecorder.mimeType||'audio/webm'});try{if(blob.size){await voiceLibrarySave(id,blob);toast('Your voice recording has been saved.')}else toast('No audio was captured. Please try again.')}catch(error){toast('Could not save the recording on this device.')}voiceLibraryRender()};voiceRecorder.start();toast('Recording… speak the phrase, then tap Stop recording.')}catch(error){console.error('Remind voice recording failed',error);toast(error?.message||'Microphone access was not available. Enable microphone permission for Remind in Android settings.')}
 }else if(play){try{const phrase=VOICE_PHRASES.find(p=>p.id===play.dataset.voicePlay),blob=await voiceLibraryGet(phrase.text);if(blob){if(isNativeApp()&&window.remindNative?.playRecordedAudio)await window.remindNative.playRecordedAudio(blob);else{const url=URL.createObjectURL(blob),audio=new Audio(url);audio.onended=()=>URL.revokeObjectURL(url);await audio.play()}}}catch(error){toast('Could not play this recording.')}}
 else if(remove){try{await voiceLibraryDelete(remove.dataset.voiceDelete);voiceLibraryRender();toast('Recording removed. Remind will use its standard voice for that phrase.')}catch(error){toast('Could not remove this recording.')}}
});

function voiceReply(message,speak=null){voiceAddMessage('assistant',message);const needsSpokenFollowUp=speak===true||(speak===null&&(/[?]\s*$/.test(message)||/^(Please (?:say|specify|tell me)|I still need)/i.test(message)));if(needsSpokenFollowUp)voiceSpeak(message);$('#voiceStatus').textContent='Ready when you are'}
function voiceStatus(message){$('#voiceStatus').textContent=message}
function voiceAddDays(date,days){const p=date.split('-').map(Number),d=new Date(Date.UTC(p[0],p[1]-1,p[2]+days));return d.toISOString().slice(0,10)}
function voiceWeekday(date){return new Date(date+'T12:00:00Z').getUTCDay()}
function voiceParseDate(text){
 const s=String(text).toLowerCase().replace(/,/g,' ').replace(/\s+/g,' ').trim(),today=localDate();
 if(/\bday after tomorrow\b/.test(s))return voiceAddDays(today,2);
 if(/\btomorrow\b/.test(s))return voiceAddDays(today,1);
 if(/\btoday\b/.test(s))return today;
 const names=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
 for(let i=0;i<names.length;i++){const re=new RegExp('\\b(?:next\\s+)?'+names[i]+'\\b');if(re.test(s)){let delta=(i-voiceWeekday(today)+7)%7;if(delta===0)delta=7;return voiceAddDays(today,delta)}}
 const valid=(year,month,day)=>{const v=new Date(Date.UTC(year,month-1,day));return v.getUTCFullYear()===year&&v.getUTCMonth()===month-1&&v.getUTCDate()===day?v.toISOString().slice(0,10):null};
 let m=s.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
 if(m)return valid(+m[1],+m[2],+m[3]);
 m=s.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](20\d{2}))?\b/);
 if(m){let value=valid(+(m[3]||today.slice(0,4)),+m[2],+m[1]);if(value&&!m[3]&&value<today)value=valid(+today.slice(0,4)+1,+m[2],+m[1]);if(value)return value}
 const months=['january','february','march','april','may','june','july','august','september','october','november','december'],monthPattern=months.join('|'),yearNow=+today.slice(0,4);
 m=s.match(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?('+monthPattern+')(?:\\s+(20\\d{2}))?\\b'));
 let day,month,year,explicitYear;
 if(m){day=+m[1];month=months.indexOf(m[2])+1;explicitYear=!!m[3];year=+(m[3]||yearNow)}
 else{m=s.match(new RegExp('\\b('+monthPattern+')\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+(20\\d{2}))?\\b'));if(!m)return null;month=months.indexOf(m[1])+1;day=+m[2];explicitYear=!!m[3];year=+(m[3]||yearNow)}
 let value=valid(year,month,day);if(!value)return null;
 if(!explicitYear&&value<today)value=valid(year+1,month,day);
 return value;
}
function voiceParseTime(text){
 const s=String(text).toLowerCase(),relative=s.match(/\bin\s+(\d+)\s*(minute|minutes|min|hour|hours|hr|hrs|day|days)\b/);
 if(relative){const n=+relative[1],u=relative[2],mult=/^min/.test(u)?60000:/^(hour|hr)/.test(u)?3600000:86400000;return {relative:new Date(Date.now()+n*mult)}}
 let m=s.match(/\b(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/);
 if(m){let h=+m[1],min=+(m[2]||0),pm=m[3][0]==='p';if(h<1||h>12||min>59)return {invalid:true};if(h===12)h=0;if(pm)h+=12;return {time:String(h).padStart(2,'0')+':'+String(min).padStart(2,'0')}}
 m=s.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\b/);if(!m)m=s.match(/\b(\d{1,2}):(\d{2})\b/);
 if(m){const h=+m[1],min=+(m[2]||0);if(h>23||min>59)return {invalid:true};if(h>=13||h===0||m[2])return {time:String(h).padStart(2,'0')+':'+String(min).padStart(2,'0')};return {ambiguous:true,hour:h,minute:min}}
 return null;
}
function voiceRepeat(text){const s=String(text).toLowerCase();if(/\b(every day|daily)\b/.test(s))return 'daily';if(/\b(weekdays|every weekday|monday to friday)\b/.test(s))return 'weekdays';if(/\b(every week|weekly|every sunday|every monday|every tuesday|every wednesday|every thursday|every friday|every saturday)\b/.test(s))return 'weekly';if(/\b(every month|monthly)\b/.test(s))return 'monthly';if(/\b(every year|yearly|annually)\b/.test(s))return 'yearly';return 'none'}
function voiceCleanTitle(text){
 let s=String(text).toLowerCase().trim();
 s=s.replace(/^(?:please\s+)?(?:remind me to\b|remind me|set (?:a )?reminder (?:to|for)|create (?:a )?reminder (?:to|for)|add (?:a )?reminder (?:to|for)|reminder to)\s*/,'');
 s=s.replace(/(?<!every )\b(?:on\s+)?(?:next\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/g,' ').replace(/\b(?:(?:the\s+)?day after tomorrow|today|tomorrow)\b/g,' ');
 s=s.replace(/\b(?:on\s+)?(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+20\d{2})?|(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+20\d{2})?)\b/g,' ');
 s=s.replace(/\b(?:at\s*)?\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/g,' ').replace(/\bat\s+\d{1,2}(?::\d{2})?\b/g,' ').replace(/\bin\s+\d+\s*(?:minutes?|mins?|hours?|hrs?|days?)\b/g,' ');
 s=s.replace(/\b(?:every day|daily|weekdays|every weekday|monday to friday|every week|weekly|every sunday|every monday|every tuesday|every wednesday|every thursday|every friday|every saturday|every month|monthly|every year|yearly|annually)\b/g,' ');
 return s.trim().replace(/^to\s+/,'').replace(/\b(?:to|on|at)\s*$/,'').replace(/^[\s,.-]+|[\s,.-]+$/g,'').replace(/\s+/g,' ');
}
function voiceTimeFromRelative(value){return lagosParts(value.toISOString())}
function voiceFormatTime(time){const [h,m]=time.split(':').map(Number),suffix=h>=12?'PM':'AM',hour=h%12||12;return hour+':'+String(m).padStart(2,'0')+' '+suffix}
function voiceFindReminder(query){
 const q=String(query).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').trim(),words=q.split(/\s+/).filter(x=>x.length>1&&!['the','my','reminder','remind','about','please','to','for','at'].includes(x));
 if(!words.length)return null;
 const matches=reminders.filter(r=>r.status==='pending').map(r=>({r,score:words.reduce((n,w)=>n+(r.title.toLowerCase().includes(w)?1:0),0)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
 if(!matches.length||matches.length>1&&matches[0].score===matches[1].score)return null;return matches[0].r;
}
async function voicePersist(reminder){
 voiceRemember(reminder);
 reminders.push(reminder);
 // Show the newly created reminder immediately, including future-dated items.
 view='today';
 save();
 render();
 if(cloudReady){
  try{
   await cloudCreate(reminder);
   voiceReply('Done. I saved “'+reminder.title+'” for '+fmtDate(reminder.date)+' at '+voiceFormatTime(reminder.time)+'.'+(reminder.recurrence_rule!=='none'?' It will repeat '+reminder.recurrence_rule+'.':''));
  }catch(error){
   reminder._dirty=true;
   save();
   console.error('Voice reminder cloud sync failed',error);
   voiceReply('I added it on this device, but cloud saving failed. I will retry syncing it.');
  }
 }else{
  voiceReply('Saved on this device. It will sync when the cloud connection is available.');
 }
}
function voiceBeginCreate(text){
 let date=voiceParseDate(text);const timeInfo=voiceParseTime(text),repeat=voiceRepeat(text),title=voiceCleanTitle(text);
 if(!date&&repeat!=='none'&&timeInfo?.time){const now=lagosParts(new Date().toISOString());date=timeInfo.time>now.time?localDate():voiceAddDays(localDate(),1);if(repeat==='weekdays'&&(voiceWeekday(date)===0||voiceWeekday(date)===6)){do{date=voiceAddDays(date,1)}while(voiceWeekday(date)===0||voiceWeekday(date)===6)}}
 if(!title){voiceReply('What should I remind you about?');voicePending={kind:'title',date,timeInfo,repeat};return}
 if(timeInfo?.invalid){voiceReply('I could not understand that time. Please say it again, including AM or PM.');voicePending={kind:'create',title,date,repeat,needTime:true};return}
 if(timeInfo?.ambiguous){voiceReply('Do you mean '+timeInfo.hour+' AM or '+timeInfo.hour+' PM?');voicePending={kind:'create',title,date,repeat,ambiguousHour:timeInfo.hour,minute:timeInfo.minute};return}
 const relative=timeInfo?.relative?voiceTimeFromRelative(timeInfo.relative):null,task={kind:'create',title,date:relative?.date||date,time:relative?.time||timeInfo?.time||null,repeat};
 if(task.date&&task.time){voiceFinishCreate(task);return}voicePending=task;voiceReply(!task.date&&!task.time?'When should I remind you? Please tell me the date and time.':!task.date?'What date should I use?':'What time should I remind you?');
}
async function voiceFinishCreate(task){
 if(!task.date||!task.time){voicePending=task;voiceReply('I still need both a date and a time.');return}
 if(new Date(lagosDateTimeToIso(task.date,task.time)).getTime()<=Date.now()){voicePending=task;voiceReply('That date and time has already passed. Please give me a future date and time.');return}
 await voicePersist({id:crypto.randomUUID(),title:task.title,description:'',date:task.date,time:task.time,status:'pending',source:'manual',recurrence_rule:task.repeat||'none',timezone:'Africa/Lagos',_dirty:!cloudReady});voicePending=null;
}
function voiceList(text){
 const date=voiceParseDate(text),s=text.toLowerCase();let list=reminders.filter(r=>r.status==='pending');
 if(date)list=list.filter(r=>r.date===date);else if(/\b(upcoming|future|next)\b/.test(s))list=list.filter(r=>r.date>=localDate());
 list.sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));if(list[0])voiceRemember(list[0]);
 if(!list.length){voiceReply(date?'You have no reminders scheduled for '+fmtDate(date)+'.':'You have no pending reminders in that period.');return}
 voiceReply((date?'Your reminders for '+fmtDate(date):'Here are your reminders')+': '+list.slice(0,8).map(r=>r.title+' at '+voiceFormatTime(r.time)+(r.date===localDate()?' today':' on '+fmtDate(r.date))).join('; ')+(list.length>8?'; and '+(list.length-8)+' more.':'.'));
}
async function voiceProcess(rawText){
 const text=String(rawText||'').trim();if(!text)return;voiceAddMessage('user',text);$('#voiceInput').value='';voiceStatus('Processing your command…');const s=text.toLowerCase();
 if(voicePending?.kind==='delete'){
  const p=voicePending;if(/^(yes|yeah|confirm|do it|delete it|cancel it)$/i.test(text)){const id=p.reminder.id;if(!deletedIds.includes(id)){deletedIds.push(id);saveDeleted()}reminders=reminders.filter(r=>r.id!==id);save();render();if(cloudReady){try{await cloudDelete(id)}catch(e){toast('Deletion saved here; cloud sync will retry')}}voicePending=null;voiceReply('Cancelled “'+p.reminder.title+'”.')}
  else if(/^(no|nope|keep it|don.t)$/i.test(text)){voicePending=null;voiceReply('Okay. I have kept that reminder.')}else voiceReply('Please say yes to cancel it, or no to keep it.');return;
 }
 if(voicePending?.kind==='edit'){
  const p=voicePending,t=voiceParseTime(text),d=voiceParseDate(text);if(t?.ambiguous){voicePending={...p,ambiguousHour:t.hour,minute:t.minute};voiceReply('Do you mean '+t.hour+' AM or '+t.hour+' PM?');return}
  if(p.ambiguousHour){if(/\b(pm|evening|night|afternoon)\b/i.test(text))p.reminder.time=String(p.ambiguousHour%12+12).padStart(2,'0')+':'+String(p.minute||0).padStart(2,'0');else if(/\b(am|morning)\b/i.test(text))p.reminder.time=String(p.ambiguousHour%12).padStart(2,'0')+':'+String(p.minute||0).padStart(2,'0');else{voiceReply('Please specify AM or PM.');return}}
  else if(t?.time)p.reminder.time=t.time;else if(t?.relative){const v=voiceTimeFromRelative(t.relative);p.reminder.date=v.date;p.reminder.time=v.time}
  if(d)p.reminder.date=d;if(!t&&!d&&!p.ambiguousHour){voiceReply('Please tell me the new date or time.');return}
  p.reminder._dirty=true;save();render();if(cloudReady){try{await cloudUpdate(p.reminder);delete p.reminder._dirty;save()}catch(e){toast('Change saved here; cloud sync will retry')}}voicePending=null;voiceReply('Updated “'+p.reminder.title+'” to '+fmtDate(p.reminder.date)+' at '+voiceFormatTime(p.reminder.time)+'.');return;
 }
 if(voicePending?.kind==='snooze'){const p=voicePending,t=voiceParseTime(text);if(!t?.relative){voiceReply('Please say a duration, such as in 30 minutes or in 2 hours.');return}const v=voiceTimeFromRelative(t.relative);voicePending=null;await voicePersist({id:crypto.randomUUID(),title:p.reminder.title,description:'Follow-up reminder',date:v.date,time:v.time,status:'pending',source:'manual',recurrence_rule:'none',timezone:'Africa/Lagos',_dirty:!cloudReady});return}
 if(voicePending?.kind==='title'){const p=voicePending;p.title=text.replace(/^(it is|it’s|its|to)\s+/i,'').trim();p.kind='create';voicePending=p;if(!p.date){voiceReply('When should I remind you?');return}}
 if(voicePending?.kind==='create'){
  const p=voicePending;if(p.ambiguousHour){if(/\b(pm|evening|night|afternoon)\b/i.test(text))p.time=String(p.ambiguousHour%12+12).padStart(2,'0')+':'+String(p.minute||0).padStart(2,'0');else if(/\b(am|morning)\b/i.test(text))p.time=String(p.ambiguousHour%12).padStart(2,'0')+':'+String(p.minute||0).padStart(2,'0');else{voiceReply('Please specify AM or PM.');return}delete p.ambiguousHour}
  else{
   // Parse every clarification independently. A user may answer with both the date
   // and time, even when one part was already captured in the original request.
   const d=voiceParseDate(text),t=voiceParseTime(text);
   if(d)p.date=d;
   if(t?.time)p.time=t.time;
   else if(t?.relative){const v=voiceTimeFromRelative(t.relative);p.date=v.date;p.time=v.time}
   else if(t?.ambiguous){p.ambiguousHour=t.hour;p.minute=t.minute;voiceReply('Do you mean '+t.hour+' AM or '+t.hour+' PM?');return}
  }
  if(p.date&&p.time){await voiceFinishCreate(p);return}voiceReply(!p.date?'What date should I use?':'What time should I use?');return;
 }
 if(/\b(remind me again|snooze)\b/.test(s)){
  let r=null;const explicit=text.match(/snooze\s+(?:my\s+)?(?:reminder\s+)?(.+?)\s+for\s+/i);
  if(explicit)r=voiceFindReminder(explicit[1]);
  if(!r&&voiceLastReminderId)r=reminders.find(x=>x.id===voiceLastReminderId&&x.status==='pending')||null;
  if(!r)r=reminders.filter(x=>x.status==='pending').sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time))[0]||null;
  if(!r){voiceReply('I could not find a reminder to repeat. Tell me which reminder you mean.');return}
  voiceRemember(r);const t=voiceParseTime(text);if(!t?.relative){voicePending={kind:'snooze',reminder:r};voiceReply('How long from now should I remind you again?');return}
  const v=voiceTimeFromRelative(t.relative);await voicePersist({id:crypto.randomUUID(),title:r.title,description:'Follow-up reminder',date:v.date,time:v.time,status:'pending',source:'manual',recurrence_rule:'none',timezone:'Africa/Lagos',_dirty:!cloudReady});return;
 }
 if(/\b(stop repeating|stop the repeat|disable repeat|turn off repeat)\b/.test(s)){
  const target=text.replace(/^(please\s+)?(stop repeating|stop the repeat|disable repeat|turn off repeat)\s+(my\s+)?/i,'');const r=voiceFindReminder(target);
  if(!r){voiceReply('I could not identify which repeating reminder you mean.');return}
  r.recurrence_rule='none';r._dirty=true;save();render();if(cloudReady){try{await cloudUpdate(r);delete r._dirty;save()}catch(e){toast('Change saved here; cloud sync will retry')}}voiceReply('Repeating is now turned off for “'+r.title+'”.');return;
 }
 if(/\b(what do i have|show (?:me )?(?:my )?reminders|list (?:my )?reminders|what are my reminders|my schedule)\b/.test(s)){voiceList(text);return}
 if(/\b(cancel|delete|remove)\b/.test(s)){const target=text.replace(/^(please\s+)?(cancel|delete|remove)\s+(my\s+)?(reminder\s+)?/i,'');const r=voiceFindReminder(target);if(!r){voiceReply('I could not identify one reminder clearly. Please mention a distinctive word from its title.');return}voicePending={kind:'delete',reminder:r};voiceReply('Do you want me to cancel “'+r.title+'”? Say yes to confirm or no to keep it.');return}
 if(/\b(mark|complete|done|finished)\b/.test(s)){const target=text.replace(/^(please\s+)?(mark\s+)?(my\s+)?/i,'').replace(/\b(as )?(complete|completed|done|finished)\b/ig,'');const r=voiceFindReminder(target);if(!r){voiceReply('I could not identify the reminder. Tell me a distinctive part of its title.');return}r.status='completed';if(!cloudReady)r._dirty=true;save();render();if(cloudReady){try{await cloudUpdate(r)}catch(e){r._dirty=true;save()}}voiceReply('Marked “'+r.title+'” as completed.');return}
 if(/\b(move|change|reschedule|postpone|bring forward|update)\b/.test(s)){const t=voiceParseTime(text),d=voiceParseDate(text),target=text.replace(/^(please\s+)?(move|change|reschedule|postpone|bring forward|update)\s+(my\s+)?/i,'').replace(/\b(?:tomorrow|today|day after tomorrow|next\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/ig,'').replace(/\b(?:at\s*)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/ig,'').replace(/\b(?:tomorrow|today|day after tomorrow)\b/ig,'').trim();const r=voiceFindReminder(target);if(!r){voiceReply('I could not identify which reminder to change. Please mention a distinctive part of its title.');return}if(t?.ambiguous){voicePending={kind:'edit',reminder:r,ambiguousHour:t.hour,minute:t.minute};voiceReply('Do you mean '+t.hour+' AM or '+t.hour+' PM?');return}if(t?.time)r.time=t.time;if(t?.relative){const v=voiceTimeFromRelative(t.relative);r.date=v.date;r.time=v.time}if(d)r.date=d;if(!t&&!d){voicePending={kind:'edit',reminder:r};voiceReply('What new date or time should I use?');return}r._dirty=true;save();render();if(cloudReady){try{await cloudUpdate(r);delete r._dirty;save()}catch(e){toast('Change saved here; cloud sync will retry')}}voiceReply('Updated “'+r.title+'” to '+fmtDate(r.date)+' at '+voiceFormatTime(r.time)+'.');return}
 if(/\b(remind me|set (?:a )?reminder|create (?:a )?reminder|add (?:a )?reminder)\b/.test(s)){voiceBeginCreate(text);return}
 voiceReply('I can help with reminders. Try “Remind me tomorrow at 8 AM to call John” or “What do I have tomorrow?”');
}
async function voiceStartListening(language='en-NG'){
 if(voiceListening){
  if(isNativeApp()&&window.remindNative?.stopSpeechRecognition)await window.remindNative.stopSpeechRecognition();
  else if(voiceRecognition){try{voiceRecognition.stop()}catch(e){}}
  return;
 }
 if(isNativeApp()&&window.remindNative?.startSpeechRecognition){
  voiceListening=true;$('#voiceMicBtn').classList.add('listening');$('#voiceMicBtn').textContent='■';voiceStatus('Listening… speak now');
  try{
   const transcript=await window.remindNative.startSpeechRecognition(language);
   if(transcript){$('#voiceInput').value=transcript;voiceProcess(transcript)}
   else voiceStatus('I didn’t catch that. Tap the microphone and try again.');
  }catch(error){
   console.error('Native speech recognition failed',error);
   voiceStatus(error?.message||'Could not start the microphone. Check Remind’s microphone permission and try again.');
  }finally{
   voiceListening=false;$('#voiceMicBtn').classList.remove('listening');$('#voiceMicBtn').textContent='🎙';
  }
  return;
 }
 const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;if(!Speech){voiceStatus('Voice recognition is not available in this browser. Type your command below.');$('#voiceInput').focus();return}
 voiceRecognition=new Speech();voiceRecognition.lang=language;voiceRecognition.interimResults=true;voiceRecognition.continuous=false;voiceRecognition.maxAlternatives=1;
 voiceRecognition.onstart=()=>{voiceListening=true;$('#voiceMicBtn').classList.add('listening');$('#voiceMicBtn').textContent='■';voiceStatus('Listening… speak now')};
 voiceRecognition.onresult=event=>{let final='';for(let i=event.resultIndex;i<event.results.length;i++){if(event.results[i].isFinal)final+=event.results[i][0].transcript;else $('#voiceInput').value=event.results[i][0].transcript}if(final){$('#voiceInput').value=final;voiceProcess(final)}};
 voiceRecognition.onerror=event=>{if(event.error==='language-not-supported'&&language==='en-NG'){voiceFallbackPending=true;voiceStatus('Trying standard English speech recognition…');return}voiceStatus(event.error==='not-allowed'?'Microphone access was blocked. Allow microphone access in Chrome settings.':'Voice recognition stopped. You can type your command instead.')};
 voiceRecognition.onend=()=>{voiceListening=false;$('#voiceMicBtn').classList.remove('listening');$('#voiceMicBtn').textContent='🎙';if(voiceFallbackPending){voiceFallbackPending=false;voiceStartListening('en-US');return}if($('#voiceStatus').textContent==='Listening… speak now')voiceStatus('Ready when you are')};
 try{voiceRecognition.start()}catch(error){voiceStatus('Could not start the microphone. Please try again or type your command.')}
}
$('#heroVoiceBtn')?.addEventListener('click',()=>{voicePanel(true);voiceStartListening()});
$('#voiceCloseBtn')?.addEventListener('click',()=>voicePanel(false));
$('#voiceDialog')?.addEventListener('click',e=>{if(e.target.id==='voiceDialog')voicePanel(false)});
$('#voiceMicBtn')?.addEventListener('click',voiceStartListening);
$('#voiceSendBtn')?.addEventListener('click',()=>voiceProcess($('#voiceInput').value));
$('#voiceInput')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();voiceProcess(e.currentTarget.value)}});
document.querySelectorAll('[data-voice-prompt]').forEach(button=>button.addEventListener('click',()=>voiceProcess(button.dataset.voicePrompt)));


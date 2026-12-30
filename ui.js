// Presentation only. No reminder data or backend logic lives here.
(()=>{
 const $=s=>document.querySelector(s);
 // Opening screen: CSS fades it out; a tap skips it.
 const splash=$('#splash');
 if(splash){
  splash.addEventListener('click',()=>splash.remove());
  setTimeout(()=>splash.remove(),3100);
 }
 // Page entrance, only when the view changes.
 const crumb=$('#crumb');
 let shown='',timer;
 function enter(){
  if(crumb.textContent===shown)return;
  shown=crumb.textContent;
  document.body.classList.add('view-enter');
  clearTimeout(timer);
  timer=setTimeout(()=>document.body.classList.remove('view-enter'),800);
  window.scrollTo(0,0);
 }
 new MutationObserver(enter).observe(crumb,{childList:true});
 enter();
 // The invitation card opens the same assistant as the floating microphone.
 document.querySelectorAll('[data-open-voice]').forEach(b=>b.addEventListener('click',()=>$('#heroVoiceBtn').click()));
 // Escape closes whichever window is open.
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  for(const [box,close] of [['#voiceDialog','#voiceCloseBtn'],['#voiceLibraryDialog','#voiceLibraryClose'],['#modal','#closeModal']])
   if(!$(box).classList.contains('hidden'))return $(close).click();
 });
 // Keep the greeting and date current while the app stays open (West Africa Time).
 function clock(){
  const now=new Date(),timeZone='Africa/Lagos';
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',hourCycle:'h23'}).format(now));
  $('#greeting').textContent=hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';
  $('#dateLabel').textContent=now.toLocaleDateString(undefined,{timeZone,month:'short',day:'numeric',year:'numeric'});
 }
 setInterval(clock,30000);
 window.addEventListener('focus',clock);
 document.addEventListener('visibilitychange',clock);
})();

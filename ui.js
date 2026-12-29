// Presentation only: page entrance and smooth list changes. No data or backend logic.
(()=>{
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const crumb=document.getElementById('crumb');
 let shown='',timer;
 function enter(){
  if(crumb.textContent===shown)return;
  shown=crumb.textContent;
  document.body.dataset.view=shown.toLowerCase();
  document.body.classList.add('view-enter');
  clearTimeout(timer);
  timer=setTimeout(()=>document.body.classList.remove('view-enter'),800);
 }
 new MutationObserver(enter).observe(crumb,{childList:true});
 enter();
 // Cards slide into place when one is completed or deleted.
 const draw=window.render;
 const nameCards=()=>document.querySelectorAll('.reminder-card').forEach(card=>{
  const id=card.querySelector('[data-complete]').dataset.complete;
  card.style.viewTransitionName='r-'+id.replace(/[^A-Za-z0-9_-]/g,'');
 });
 window.render=()=>{
  const sameView=document.querySelector('.nav-item.active')?.dataset.view===document.body.dataset.view&&view===document.body.dataset.view;
  if(!sameView||!document.startViewTransition||reduced.matches||document.hidden)return draw();
  nameCards();
  document.startViewTransition(()=>{draw();nameCards()});
 };
})();

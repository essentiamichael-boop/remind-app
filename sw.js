const CACHE='remind-shell-v45';
const BASE=new URL('./',self.registration.scope);
const ASSETS=['','index.html','styles.css','theme.css','voice-first.css','ui.js','app.js','manifest.json','icon.svg','native-loader.js','native.js'].map(path=>new URL(path,BASE).toString());
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{if(event.request.method==='GET'&&new URL(event.request.url).origin===location.origin)event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request)))});

self.addEventListener('push',event=>{
  let payload={title:'Reminder',body:'You have a reminder.',url:BASE.toString()};
  if(event.data){try{payload={...payload,...event.data.json()}}catch(error){payload.body=event.data.text()||payload.body}}
  event.waitUntil(self.registration.showNotification(payload.title||'Reminder',{
    body:payload.body||'You have a reminder.',
    icon:new URL('icon.svg',BASE).toString(),
    badge:new URL('icon.svg',BASE).toString(),
    tag:payload.tag||'remind-'+(payload.id||'notification'),
    data:{url:payload.url||BASE.toString(),id:payload.id||null},
    renotify:false
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=event.notification.data?.url||BASE.toString();
  event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    for(const client of list){if('focus'in client)return client.navigate(target).then(c=>c&&c.focus())}
    return clients.openWindow(target);
  }));
});

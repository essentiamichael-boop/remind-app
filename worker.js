const APPWRITE_ENDPOINT = 'https://fra.cloud.appwrite.io/v1';
const APPWRITE_PROJECT = '6b32d0b600369c7329a9';
const ALLOWED_ORIGIN = 'https://essentiamichael-boop.github.io';

function response(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization',
      'Vary': 'Origin'
    }
  });
}
function base64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function decode64url(value) {
  const s = value.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(s + '='.repeat((4 - s.length % 4) % 4));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function bytes(value) { return new TextEncoder().encode(value); }
function concat() {
  const arrays = Array.from(arguments);
  const size = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const a of arrays) { out.set(a, offset); offset += a.length; }
  return out;
}
function uint32(value) {
  return new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
}
async function sha256(value) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(value)));
}

async function resolveOwner(env,identityId) {
 const row=await env.DB.prepare('SELECT owner_id FROM identity_links WHERE identity_id=?').bind(identityId).first();
 return row?.owner_id||identityId;
}
async function createDeviceLinkCode(env,ownerId) {
 const code=base64url(crypto.getRandomValues(new Uint8Array(9)));
 const hash=base64url(await sha256(code));
 const expires=new Date(Date.now()+600000).toISOString();
 await env.DB.prepare('DELETE FROM device_link_codes WHERE owner_id=? OR expires_at<? OR used_at IS NOT NULL').bind(ownerId,new Date().toISOString()).run();
 await env.DB.prepare('INSERT INTO device_link_codes (code_hash,owner_id,expires_at) VALUES (?,?,?)').bind(hash,ownerId,expires).run();
 return code;
}
async function redeemDeviceLinkCode(env,identityId,code) {
 if(typeof code!=='string'||!/^[A-Za-z0-9_-]{12}$/.test(code)) return response({error:'Invalid linking code.'},400);
 const existing=await env.DB.prepare('SELECT owner_id FROM identity_links WHERE identity_id=?').bind(identityId).first();
 if(existing) return response({error:'This device is already linked.'},409);
 const hash=base64url(await sha256(code)), now=new Date().toISOString();
 const claimed=await env.DB.prepare('UPDATE device_link_codes SET used_at=CURRENT_TIMESTAMP WHERE code_hash=? AND used_at IS NULL AND expires_at>? RETURNING owner_id').bind(hash,now).first();
 if(!claimed) return response({error:'The linking code is invalid, expired, or already used.'},400);
 await env.DB.prepare('INSERT INTO identity_links (identity_id,owner_id) VALUES (?,?)').bind(identityId,claimed.owner_id).run();
 return response({ok:true});
}
async function authenticate(request) {
  const header = request.headers.get('Authorization') || '';
  if (!header.startsWith('Bearer ')) return null;
  const jwt = header.slice(7).trim();
  if (!jwt || jwt.length > 5000) return null;
  const check = await fetch(APPWRITE_ENDPOINT + '/account', {
    headers: { 'X-Appwrite-Project': APPWRITE_PROJECT, 'X-Appwrite-JWT': jwt }
  });
  if (!check.ok) return null;
  const user = await check.json();
  return user && user.$id ? user.$id : null;
}
async function hkdf(ikm, salt, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}
async function getVapidKeys(env) {
  let row = await env.DB.prepare('SELECT public_key,private_key FROM vapid_keys WHERE id=1').first();
  if (row) return row;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKey = base64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  const privateKey = base64url(new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey)));
  await env.DB.prepare('INSERT OR IGNORE INTO vapid_keys (id,public_key,private_key) VALUES (1,?,?)').bind(publicKey,privateKey).run();
  row = await env.DB.prepare('SELECT public_key,private_key FROM vapid_keys WHERE id=1').first();
  return row;
}
async function vapidToken(audience, keys, env) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(bytes(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = base64url(bytes(JSON.stringify({ aud: audience, exp: now + 12 * 60 * 60, sub: env.VAPID_SUBJECT || 'https://essentiamichael-boop.github.io/remind-app/' })));
  const input = header + '.' + claims;
  const privateKey = await crypto.subtle.importKey('pkcs8', decode64url(keys.private_key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, bytes(input)));
  return input + '.' + base64url(signature);
}
async function sendWebPush(subscription, payload, env) {
  const endpoint = new URL(subscription.endpoint);
  const audience = endpoint.protocol + '//' + endpoint.host;
  const keys = await getVapidKeys(env);
  const token = await vapidToken(audience, keys, env);
  const userPublic = decode64url(subscription.p256dh);
  const authSecret = decode64url(subscription.auth);
  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));
  const remotePublic = await crypto.subtle.importKey('raw', userPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: remotePublic }, ephemeral.privateKey, 256));
  const ikm = await hkdf(shared, authSecret, concat(bytes('WebPush: info\0'), userPublic, serverPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, bytes('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(ikm, salt, bytes('Content-Encoding: nonce\0'), 12);
  const plaintext = concat(bytes(JSON.stringify(payload)), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, plaintext));
  const body = concat(salt, uint32(4096), new Uint8Array([serverPublic.length]), serverPublic, encrypted);
  return fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      'Authorization': 'vapid t=' + token + ', k=' + keys.public_key,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      'TTL': '86400',
      'Urgency': 'high'
    },
    body
  });
}

let fcmCache=null;
async function getFcmAccessToken(env) {
 if(fcmCache&&fcmCache.expiry>Date.now()+60000) return fcmCache.token;
 if(!env.FCM_SERVICE_ACCOUNT_JSON) throw new Error('Native push is not configured.');
 const service=JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON), now=Math.floor(Date.now()/1000);
 const enc=o=>base64url(bytes(JSON.stringify(o)));
 const unsigned=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:service.client_email,scope:'https://www.googleapis.com/auth/firebase.messaging',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
 const pem=service.private_key.replace('-----BEGIN PRIVATE KEY-----','').replace('-----END PRIVATE KEY-----','').split(String.fromCharCode(10)).join('').split(String.fromCharCode(13)).join('').replaceAll(' ','');
 const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
 const sig=new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,bytes(unsigned)));
 const form=new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:unsigned+'.'+base64url(sig)});
 const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form});
 const data=await res.json();
 if(!res.ok||!data.access_token) throw new Error('Firebase authentication failed.');
 fcmCache={token:data.access_token,expiry:Date.now()+Number(data.expires_in||3600)*1000};
 return fcmCache.token;
}
async function sendFcm(env,device,payload) {
 const service=JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON||'{}'), access=await getFcmAccessToken(env);
 return fetch('https://fcm.googleapis.com/v1/projects/'+encodeURIComponent(service.project_id)+'/messages:send',{method:'POST',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify({message:{token:device.token,notification:{title:payload.title,body:payload.body},data:{url:payload.url||'https://essentiamichael-boop.github.io/remind-app/',id:payload.id||''},android:{priority:'HIGH',notification:{channel_id:device.channel_id||'reminders_default'}}}})});
}
async function subscribeNative(request,env,ownerId) {
 const body=await request.json();
 if(typeof body.token!=='string'||body.token.length<40||body.token.length>4096) return response({error:'Invalid native token.'},400);
 const allowed=['reminders_default','reminders_chime','reminders_bell','reminders_digital','reminders_alarm'];
 const channel=allowed.includes(body.channelId)?body.channelId:'reminders_default';
 const id=base64url(await sha256(body.token));
 await env.DB.prepare('INSERT INTO native_push_tokens (id,owner_id,token,channel_id) VALUES (?,?,?,?) ON CONFLICT(token) DO UPDATE SET owner_id=excluded.owner_id,channel_id=excluded.channel_id,updated_at=CURRENT_TIMESTAMP').bind(id,ownerId,body.token,channel).run();
 return response({ok:true});
}

async function getReminders(env,ownerId) {
  const result = await env.DB.prepare(
    'SELECT id,title,description,scheduled_at,timezone,status,source,recurrence_rule FROM reminders WHERE owner_id=? ORDER BY scheduled_at'
  ).bind(ownerId).all();
  return response({ reminders: result.results || [] });
}
async function writeReminder(request,env,ownerId,idFromPath) {
  const r = await request.json();
  const id = idFromPath || r.id;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,36}$/.test(id)) return response({ error: 'Invalid reminder ID.' },400);
  if (typeof r.title !== 'string' || !r.title.trim() || r.title.length > 150) return response({ error: 'A reminder title of up to 150 characters is required.' },400);
  const scheduled = new Date(r.scheduled_at);
  if (Number.isNaN(scheduled.getTime())) return response({ error: 'A valid scheduled date and time is required.' },400);
  const status = ['pending','completed','cancelled'].includes(r.status) ? r.status : 'pending';
  const source = r.source === 'chatgpt' ? 'chatgpt' : 'manual';
  const recurrenceRule = ['none','daily','weekdays','weekly','monthly','yearly'].includes(r.recurrence_rule) ? r.recurrence_rule : 'none';
  const existing = await env.DB.prepare('SELECT scheduled_at,status,recurrence_rule FROM reminders WHERE owner_id=? AND id=?').bind(ownerId,id).first();
  if (existing && (existing.scheduled_at !== scheduled.toISOString() || existing.status !== status || (existing.recurrence_rule || 'none') !== recurrenceRule)) {
    await env.DB.prepare('DELETE FROM push_deliveries WHERE owner_id=? AND reminder_id=?').bind(ownerId,id).run();
  }
  await env.DB.prepare(
    'INSERT INTO reminders (id,owner_id,title,description,scheduled_at,timezone,status,source,recurrence_rule) VALUES (?,?,?,?,?,?,?,?,?) ' +
    'ON CONFLICT(owner_id,id) DO UPDATE SET title=excluded.title,description=excluded.description,' +
    'notified_at=CASE WHEN reminders.scheduled_at=excluded.scheduled_at AND reminders.status=excluded.status THEN reminders.notified_at ELSE NULL END,' +
    'scheduled_at=excluded.scheduled_at,timezone=excluded.timezone,status=excluded.status,source=excluded.source,recurrence_rule=excluded.recurrence_rule,updated_at=CURRENT_TIMESTAMP'
  ).bind(id,ownerId,r.title.trim(),String(r.description||'').slice(0,2000),scheduled.toISOString(),'Africa/Lagos',status,source,recurrenceRule).run();
  return response({ ok:true,id });
}
async function deleteReminder(env,ownerId,id) {
  await env.DB.prepare('DELETE FROM reminders WHERE owner_id=? AND id=?').bind(ownerId,id).run();
  await env.DB.prepare('DELETE FROM push_deliveries WHERE owner_id=? AND reminder_id=?').bind(ownerId,id).run();
  return response({ ok:true });
}

async function subscribe(request, env, ownerId) {
  const sub = await request.json();
  if (!sub || typeof sub.endpoint !== 'string' || !sub.endpoint.startsWith('https://') || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return response({ error: 'Invalid push subscription.' }, 400);
  const id = base64url(await sha256(sub.endpoint));
  await env.DB.prepare(
    'INSERT INTO push_subscriptions (id,owner_id,endpoint,p256dh,auth) VALUES (?,?,?,?,?) ' +
    'ON CONFLICT(endpoint) DO UPDATE SET owner_id=excluded.owner_id,p256dh=excluded.p256dh,auth=excluded.auth,updated_at=CURRENT_TIMESTAMP'
  ).bind(id,ownerId,sub.endpoint,sub.keys.p256dh,sub.keys.auth).run();
  return response({ ok: true });
}
function nextRecurringIso(iso,rule) {
 const d=new Date(iso), day=d.getUTCDate(), month=d.getUTCMonth();
 if(rule==='daily') d.setUTCDate(day+1);
 else if(rule==='weekly') d.setUTCDate(day+7);
 else if(rule==='weekdays') { do { d.setUTCDate(d.getUTCDate()+1); } while(d.getUTCDay()===0||d.getUTCDay()===6); }
 else if(rule==='monthly') { d.setUTCDate(1); d.setUTCMonth(month+1); const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate(); d.setUTCDate(Math.min(day,last)); }
 else if(rule==='yearly') { const year=d.getUTCFullYear()+1; const last=new Date(Date.UTC(year,month+1,0)).getUTCDate(); d.setUTCFullYear(year); d.setUTCDate(Math.min(day,last)); }
 return d.toISOString();
}
async function scheduledDispatch(env) {
 const now=new Date().toISOString(), stale=new Date(Date.now()-86400000).toISOString();
 const staleRecurring=await env.DB.prepare("SELECT id,owner_id,scheduled_at,recurrence_rule FROM reminders WHERE status='pending' AND recurrence_rule!='none' AND notified_at IS NULL AND scheduled_at<?").bind(now).all();
 for(const item of staleRecurring.results||[]){let next=item.scheduled_at;do{next=nextRecurringIso(next,item.recurrence_rule)}while(next<=now);await env.DB.prepare("UPDATE reminders SET scheduled_at=?,updated_at=CURRENT_TIMESTAMP WHERE owner_id=? AND id=?").bind(next,item.owner_id,item.id).run();}
 await env.DB.prepare("UPDATE reminders SET notified_at=? WHERE status='pending' AND recurrence_rule='none' AND notified_at IS NULL AND scheduled_at<?").bind(now,stale).run();
 const due=await env.DB.prepare("SELECT id,owner_id,title,scheduled_at,recurrence_rule FROM reminders WHERE status='pending' AND notified_at IS NULL AND scheduled_at<=? AND scheduled_at>=? ORDER BY scheduled_at LIMIT 1").bind(now,stale).all();
 for(const reminder of due.results||[]) {
  const web=await env.DB.prepare('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE owner_id=? AND id NOT IN (SELECT subscription_id FROM push_deliveries WHERE owner_id=? AND reminder_id=?) LIMIT 1').bind(reminder.owner_id,reminder.owner_id,reminder.id).first();
  const native=web?null:await env.DB.prepare("SELECT id,token,channel_id FROM native_push_tokens WHERE owner_id=? AND ('native:'||id) NOT IN (SELECT subscription_id FROM push_deliveries WHERE owner_id=? AND reminder_id=?) LIMIT 1").bind(reminder.owner_id,reminder.owner_id,reminder.id).first();
  if(!web&&!native) {
   const total=await env.DB.prepare('SELECT (SELECT COUNT(*) FROM push_subscriptions WHERE owner_id=?) + (SELECT COUNT(*) FROM native_push_tokens WHERE owner_id=?) AS count').bind(reminder.owner_id,reminder.owner_id).first();
   if(total&&total.count>0) { if(reminder.recurrence_rule&&reminder.recurrence_rule!=='none') { const next=nextRecurringIso(reminder.scheduled_at,reminder.recurrence_rule); await env.DB.prepare('UPDATE reminders SET scheduled_at=?,notified_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE owner_id=? AND id=?').bind(next,reminder.owner_id,reminder.id).run(); await env.DB.prepare('DELETE FROM push_deliveries WHERE owner_id=? AND reminder_id=?').bind(reminder.owner_id,reminder.id).run(); } else { await env.DB.prepare('UPDATE reminders SET notified_at=? WHERE owner_id=? AND id=?').bind(now,reminder.owner_id,reminder.id).run(); } }
   continue;
  }
  try {
   let sent, deliveryId;
   const payload={title:'Reminder',body:reminder.title,url:'https://essentiamichael-boop.github.io/remind-app/',id:reminder.id};
   if(web) { sent=await sendWebPush(web,{...payload,tag:'remind-'+reminder.id},env); deliveryId=web.id; if(sent.status===404||sent.status===410){await env.DB.prepare('DELETE FROM push_subscriptions WHERE id=?').bind(web.id).run();continue;} }
   else { sent=await sendFcm(env,native,payload); deliveryId="native:"+native.id; if(sent.status===404||sent.status===400){await env.DB.prepare('DELETE FROM native_push_tokens WHERE id=?').bind(native.id).run();continue;} }
   if(!sent.ok) continue;
   await env.DB.prepare('INSERT OR IGNORE INTO push_deliveries (owner_id,reminder_id,subscription_id) VALUES (?,?,?)').bind(reminder.owner_id,reminder.id,deliveryId).run();
   const left=await env.DB.prepare("SELECT (SELECT COUNT(*) FROM push_subscriptions WHERE owner_id=? AND id NOT IN (SELECT subscription_id FROM push_deliveries WHERE owner_id=? AND reminder_id=?)) + (SELECT COUNT(*) FROM native_push_tokens WHERE owner_id=? AND ('native:'||id) NOT IN (SELECT subscription_id FROM push_deliveries WHERE owner_id=? AND reminder_id=?)) AS count").bind(reminder.owner_id,reminder.owner_id,reminder.id,reminder.owner_id,reminder.owner_id,reminder.id).first();
   if(left&&left.count===0) {
    if(reminder.recurrence_rule&&reminder.recurrence_rule!=='none') {
     const next=nextRecurringIso(reminder.scheduled_at,reminder.recurrence_rule);
     await env.DB.prepare('UPDATE reminders SET scheduled_at=?,notified_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE owner_id=? AND id=?').bind(next,reminder.owner_id,reminder.id).run();
     await env.DB.prepare('DELETE FROM push_deliveries WHERE owner_id=? AND reminder_id=?').bind(reminder.owner_id,reminder.id).run();
    } else {
     await env.DB.prepare('UPDATE reminders SET notified_at=? WHERE owner_id=? AND id=?').bind(now,reminder.owner_id,reminder.id).run();
    }
   }
  } catch(error) { console.error('Push delivery failed',error); }
 }
}
export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return response({ ok: true }, 200);
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') return response({ ok: true, service: 'remind-notifier', version: 1 });
    if (request.method === 'GET' && url.pathname === '/api/push/public-key') { const keys = await getVapidKeys(env); return response({ publicKey: keys.public_key }); }

    if(request.method==='POST'&&url.pathname==='/api/device-link/code') {
      const identityId=await authenticate(request); if(!identityId)return response({error:'Session expired.'},401);
      const ownerId=await resolveOwner(env,identityId), code=await createDeviceLinkCode(env,ownerId);
      return response({ok:true,code,expiresIn:600});
    }
    if(request.method==='POST'&&url.pathname==='/api/device-link/redeem') {
      const identityId=await authenticate(request); if(!identityId)return response({error:'Session expired.'},401);
      const body=await request.json(); return redeemDeviceLinkCode(env,identityId,body.code);
    }
    if(request.method==='POST'&&url.pathname==='/api/push/native-subscribe') {
      const identityId=await authenticate(request); if(!identityId)return response({error:'Session expired.'},401);
      return subscribeNative(request,env,await resolveOwner(env,identityId));
    }
    if(request.method==='POST'&&url.pathname==='/api/push/native-test') {
      const identityId=await authenticate(request); if(!identityId)return response({error:'Session expired.'},401);
      const ownerId=await resolveOwner(env,identityId);
      const device=await env.DB.prepare('SELECT token,channel_id FROM native_push_tokens WHERE owner_id=? LIMIT 1').bind(ownerId).first();
      if(!device)return response({error:'No native device registered.'},404);
      try { const sent=await sendFcm(env,device,{title:'Remind is ready',body:'Your native notification setup is working.'}); if(!sent.ok)return response({error:'Firebase could not deliver the test notification.'},502); return response({ok:true,sent:1}); }
      catch(e) { return response({error:e.message||'Native push is not configured.'},503); }
    }

    if (request.method === 'POST' && url.pathname === '/api/push/subscribe') {
      const identityId = await authenticate(request);
      const ownerId = identityId ? await resolveOwner(env,identityId) : null;
      if (!ownerId) return response({ error: 'Your app session has expired. Reopen the app and try again.' }, 401);
      return subscribe(request,env,ownerId);
    }
    if (request.method === 'DELETE' && url.pathname === '/api/push/subscribe') {
      const identityId = await authenticate(request);
      const ownerId = identityId ? await resolveOwner(env,identityId) : null;
      if (!ownerId) return response({ error: 'Your app session has expired.' }, 401);
      const body = await request.json();
      if (typeof body.endpoint !== 'string') return response({ error: 'Subscription endpoint is required.' }, 400);
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE owner_id=? AND endpoint=?').bind(ownerId,body.endpoint).run();
      return response({ ok: true });
    }
    if (url.pathname === '/api/reminders') {
      const identityId = await authenticate(request);
      const ownerId = identityId ? await resolveOwner(env,identityId) : null;
      if (!ownerId) return response({ error: 'Your app session has expired. Reopen the app and try again.' }, 401);
      if (request.method === 'GET') return getReminders(env,ownerId);
      if (request.method === 'POST') return writeReminder(request,env,ownerId,null);
    }
    if (url.pathname.startsWith('/api/reminders/')) {
      const identityId = await authenticate(request);
      const ownerId = identityId ? await resolveOwner(env,identityId) : null;
      if (!ownerId) return response({ error: 'Your app session has expired. Reopen the app and try again.' }, 401);
      const id = decodeURIComponent(url.pathname.slice('/api/reminders/'.length));
      if (request.method === 'PATCH') return writeReminder(request,env,ownerId,id);
      if (request.method === 'DELETE') return deleteReminder(env,ownerId,id);
    }
    if (request.method === 'POST' && url.pathname === '/api/push/test') {
      const identityId = await authenticate(request);
      const ownerId = identityId ? await resolveOwner(env,identityId) : null;
      if (!ownerId) return response({ error: 'Your app session has expired.' }, 401);
      const subs = await env.DB.prepare('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE owner_id=? LIMIT 1').bind(ownerId).all();
      let sent = 0;
      for (const sub of subs.results || []) {
        const result = await sendWebPush(sub,{title:'Remind is ready',body:'Your notification setup is working on this device.',url:'https://essentiamichael-boop.github.io/remind-app/',tag:'remind-test'},env);
        if (result.status >= 200 && result.status < 300) sent++;
      }
      return response({ ok: sent > 0, sent });
    }
    return response({ error: 'Not found.' }, 404);
  },
  async scheduled(controller,env,ctx) {
    ctx.waitUntil(scheduledDispatch(env));
  }
};
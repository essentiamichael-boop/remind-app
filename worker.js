const APPWRITE_ENDPOINT = 'https://fra.cloud.appwrite.io/v1';
const APPWRITE_PROJECT = '6b32d0b600369c7329a9';
const ALLOWED_ORIGIN = 'https://essentiamichael-boop.github.io';

function response(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': origin || ALLOWED_ORIGIN,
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
async function getReminders(env,ownerId) {
  const result = await env.DB.prepare(
    'SELECT id,title,description,scheduled_at,timezone,status,source FROM reminders WHERE owner_id=? ORDER BY scheduled_at'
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
  await env.DB.prepare(
    'INSERT INTO reminders (id,owner_id,title,description,scheduled_at,timezone,status,source) VALUES (?,?,?,?,?,?,?,?) ' +
    'ON CONFLICT(owner_id,id) DO UPDATE SET title=excluded.title,description=excluded.description,' +
    'notified_at=CASE WHEN reminders.scheduled_at=excluded.scheduled_at AND reminders.status=excluded.status THEN reminders.notified_at ELSE NULL END,' +
    'scheduled_at=excluded.scheduled_at,timezone=excluded.timezone,status=excluded.status,source=excluded.source,updated_at=CURRENT_TIMESTAMP'
  ).bind(id,ownerId,r.title.trim(),String(r.description||'').slice(0,2000),scheduled.toISOString(),'Africa/Lagos',status,source).run();
  return response({ ok:true,id });
}
async function deleteReminder(env,ownerId,id) {
  await env.DB.prepare('DELETE FROM reminders WHERE owner_id=? AND id=?').bind(ownerId,id).run();
  await env.DB.prepare('DELETE FROM push_deliveries WHERE owner_id=? AND reminder_id=?').bind(ownerId,id).run();
  return response({ ok:true });
}
async function syncReminders(request, env, ownerId) {
  const body = await request.json();
  if (!Array.isArray(body.reminders) || body.reminders.length > 500) return response({ error: 'Send an array of up to 500 reminders.' }, 400);
  const rows = [];
  const seen = new Set();
  for (const r of body.reminders) {
    if (!r || typeof r.id !== 'string' || !/^[A-Za-z0-9_-]{1,36}$/.test(r.id) || seen.has(r.id)) continue;
    if (typeof r.title !== 'string' || !r.title.trim() || r.title.length > 150) continue;
    if (!['pending', 'completed', 'cancelled'].includes(r.status)) continue;
    const scheduled = new Date(r.scheduled_at);
    if (Number.isNaN(scheduled.getTime())) continue;
    seen.add(r.id);
    rows.push({
      id: r.id, owner_id: ownerId, title: r.title.trim(), description: String(r.description || '').slice(0, 2000),
      scheduled_at: scheduled.toISOString(), timezone: 'Africa/Lagos', status: r.status,
      source: r.source === 'chatgpt' ? 'chatgpt' : 'manual'
    });
  }
  const statements = rows.map(r => env.DB.prepare(
    "INSERT INTO reminders (id,owner_id,title,description,scheduled_at,timezone,status,source) VALUES (?,?,?,?,?,?,?,?) " +
    "ON CONFLICT(owner_id,id) DO UPDATE SET title=excluded.title,description=excluded.description," +
    "notified_at=CASE WHEN reminders.scheduled_at=excluded.scheduled_at AND reminders.status=excluded.status THEN reminders.notified_at ELSE NULL END," +
    "scheduled_at=excluded.scheduled_at,timezone=excluded.timezone,status=excluded.status,source=excluded.source,updated_at=CURRENT_TIMESTAMP"
  ).bind(r.id,r.owner_id,r.title,r.description,r.scheduled_at,r.timezone,r.status,r.source));
  if (statements.length) await env.DB.batch(statements);
  const existing = await env.DB.prepare('SELECT id FROM reminders WHERE owner_id=?').bind(ownerId).all();
  const stale = (existing.results || []).map(r => r.id).filter(id => !seen.has(id));
  if (stale.length) {
    const placeholders = stale.map(() => '?').join(',');
    await env.DB.prepare('DELETE FROM reminders WHERE owner_id=? AND id IN (' + placeholders + ')').bind(ownerId,...stale).run();
    await env.DB.prepare('DELETE FROM push_deliveries WHERE owner_id=? AND reminder_id IN (' + placeholders + ')').bind(ownerId,...stale).run();
  }
  return response({ ok: true, synced: rows.length, removed: stale.length });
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
async function scheduledDispatch(env) {
  const now = new Date().toISOString();
  const due = await env.DB.prepare(
    "SELECT id,owner_id,title,description,scheduled_at FROM reminders WHERE status='pending' AND notified_at IS NULL AND scheduled_at<=? ORDER BY scheduled_at LIMIT 1"
  ).bind(now).all();
  for (const reminder of due.results || []) {
    const next = await env.DB.prepare(
      'SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE owner_id=? AND id NOT IN (SELECT subscription_id FROM push_deliveries WHERE owner_id=? AND reminder_id=?) LIMIT 1'
    ).bind(reminder.owner_id,reminder.owner_id,reminder.id).first();
    if (!next) {
      const total = await env.DB.prepare('SELECT COUNT(*) AS count FROM push_subscriptions WHERE owner_id=?').bind(reminder.owner_id).first();
      if (total && total.count > 0) await env.DB.prepare('UPDATE reminders SET notified_at=? WHERE owner_id=? AND id=?').bind(now,reminder.owner_id,reminder.id).run();
      continue;
    }
    try {
      const result = await sendWebPush(next, {
        title: 'Reminder',
        body: reminder.title,
        url: 'https://essentiamichael-boop.github.io/remind-app/',
        id: reminder.id,
        tag: 'remind-' + reminder.id
      }, env);
      if (result.status === 404 || result.status === 410) {
        await env.DB.prepare('DELETE FROM push_subscriptions WHERE id=?').bind(next.id).run();
        continue;
      }
      if (result.status < 200 || result.status >= 300) continue;
      await env.DB.prepare('INSERT OR IGNORE INTO push_deliveries (owner_id,reminder_id,subscription_id) VALUES (?,?,?)').bind(reminder.owner_id,reminder.id,next.id).run();
      const remaining = await env.DB.prepare(
        'SELECT COUNT(*) AS count FROM push_subscriptions WHERE owner_id=? AND id NOT IN (SELECT subscription_id FROM push_deliveries WHERE owner_id=? AND reminder_id=?)'
      ).bind(reminder.owner_id,reminder.owner_id,reminder.id).first();
      if (remaining && remaining.count === 0) await env.DB.prepare('UPDATE reminders SET notified_at=? WHERE owner_id=? AND id=?').bind(now,reminder.owner_id,reminder.id).run();
    } catch (error) {
      console.error('Push delivery failed', error);
    }
  }
}
export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    if (origin && origin !== ALLOWED_ORIGIN) return response({ error: 'Origin not allowed.' }, 403, ALLOWED_ORIGIN);
    if (request.method === 'OPTIONS') return response({ ok: true }, 200);
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') return response({ ok: true, service: 'remind-notifier', version: 1 });
    if (request.method === 'GET' && url.pathname === '/api/push/public-key') { const keys = await getVapidKeys(env); return response({ publicKey: keys.public_key }); }
    if (request.method === 'POST' && url.pathname === '/api/push/subscribe') {
      const ownerId = await authenticate(request);
      if (!ownerId) return response({ error: 'Your app session has expired. Reopen the app and try again.' }, 401);
      return subscribe(request,env,ownerId);
    }
    if (request.method === 'DELETE' && url.pathname === '/api/push/subscribe') {
      const ownerId = await authenticate(request);
      if (!ownerId) return response({ error: 'Your app session has expired.' }, 401);
      const body = await request.json();
      if (typeof body.endpoint !== 'string') return response({ error: 'Subscription endpoint is required.' }, 400);
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE owner_id=? AND endpoint=?').bind(ownerId,body.endpoint).run();
      return response({ ok: true });
    }
    if (url.pathname === '/api/reminders') {
      const ownerId = await authenticate(request);
      if (!ownerId) return response({ error: 'Your app session has expired. Reopen the app and try again.' }, 401);
      if (request.method === 'GET') return getReminders(env,ownerId);
      if (request.method === 'POST') return writeReminder(request,env,ownerId,null);
    }
    if (url.pathname.startsWith('/api/reminders/')) {
      const ownerId = await authenticate(request);
      if (!ownerId) return response({ error: 'Your app session has expired. Reopen the app and try again.' }, 401);
      const id = decodeURIComponent(url.pathname.slice('/api/reminders/'.length));
      if (request.method === 'PATCH') return writeReminder(request,env,ownerId,id);
      if (request.method === 'DELETE') return deleteReminder(env,ownerId,id);
    }
    if (request.method === 'POST' && url.pathname === '/api/reminders/sync') {
      const ownerId = await authenticate(request);
      if (!ownerId) return response({ error: 'Your app session has expired. Reopen the app and try again.' }, 401);
      return syncReminders(request,env,ownerId);
    }
    if (request.method === 'POST' && url.pathname === '/api/push/test') {
      const ownerId = await authenticate(request);
      if (!ownerId) return response({ error: 'Your app session has expired.' }, 401);
      const subs = await env.DB.prepare('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE owner_id=? LIMIT 5').bind(ownerId).all();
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
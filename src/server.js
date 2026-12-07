// Sole Real Estate CRM server: the web app, its data API, the autopilot sender and the SMS reply webhook.
import express from 'express';
import crypto from 'node:crypto';
import { S, COLS, put, del, putMany, onChange } from './db.js';
import { status as providerStatus, sendSMS, sendEmail, normPhone } from './providers.js';
import { E, deliver, runAutopilot, runInfo, startScheduler, nowStamp, sydney, checkUnsub } from './sender.js';
import { aiReady, rewrite, capture } from './ai.js';
import { pub as opsPublic, staff as opsStaff, purgeOldDocs } from './ops.js';

const env = process.env;
const PASSWORD = env.TEAM_PASSWORD || '';
const SECRET = env.SESSION_SECRET || '';
const HOOK = env.HOOK_SECRET || '';
if (!PASSWORD || PASSWORD.length < 10 || !SECRET || SECRET.length < 24) {
  console.error('Set TEAM_PASSWORD (10+ characters) and SESSION_SECRET (24+ characters) before starting. See .env.example');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' }); next(); });

/* ---------- sign in ---------- */
const sign = v => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
const DAYS30 = 30 * 864e5;
function who(req) {
  const raw = (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith('sid='));
  if (!raw) return null;
  const [p, s] = raw.slice(4).split('.');
  if (!p || !s) return null;
  const a = Buffer.from(sign(p)), b = Buffer.from(s);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url').toString()); return o.exp > Date.now() ? o.n : null; } catch { return null; }
}
const tries = new Map();
app.post('/login', (req, res) => {
  const ip = req.ip, t = tries.get(ip) || { n: 0, at: Date.now() };
  if (Date.now() - t.at > 15 * 60000) { t.n = 0; t.at = Date.now(); }
  if (t.n >= 8) return res.status(429).send(page('Too many attempts. Try again in 15 minutes.'));
  const name = String(req.body.name || '').trim().slice(0, 40);
  const pw = Buffer.from(String(req.body.password || ''));
  const ok = Buffer.from(PASSWORD);
  if (!name || pw.length !== ok.length || !crypto.timingSafeEqual(pw, ok)) { t.n++; tries.set(ip, t); return res.status(401).send(page('That name or password did not work.')); }
  tries.delete(ip);
  const p = Buffer.from(JSON.stringify({ n: name, exp: Date.now() + DAYS30 })).toString('base64url');
  res.set('Set-Cookie', `sid=${p}.${sign(p)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${DAYS30 / 1000}${req.secure ? '; Secure' : ''}`);
  res.redirect(303, '/');
});
app.post('/logout', (req, res) => { res.set('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0'); res.redirect(303, '/'); });

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(msg = '') {
  return `<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in | Sole CRM</title>
<style>body{margin:0;font:16px/1.5 Inter,system-ui,sans-serif;background:#6a1b9a;color:#151217;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box}
form{background:#fff;border-radius:14px;padding:28px;width:min(380px,100%);display:grid;gap:12px}img{height:56px;justify-self:start}
label{font-size:13px;font-weight:600;color:#5f5866;display:grid;gap:4px}input{font:inherit;padding:10px;border:1px solid #ddd;border-radius:8px}
button{font:inherit;font-weight:600;background:#6a1b9a;color:#fff;border:0;border-radius:8px;padding:12px;cursor:pointer}p{margin:0;color:#c62f22;font-size:14px}</style></head>
<body><form method="post" action="/login"><img src="/logo.jpg" alt="Sole Real Estate">${msg ? `<p>${esc(msg)}</p>` : ''}
<label>Your name<input name="name" autocomplete="name" required></label><label>Team password<input name="password" type="password" autocomplete="current-password" required></label><button>Sign in</button></form></body></html>`;
}

/* ---------- public routes: logo, unsubscribe, SMS replies ---------- */
app.get('/logo.jpg', (req, res) => res.sendFile('logo.jpg', { root: 'public' }));
app.get('/healthz', (req, res) => res.json({ ok: true }));

app.get('/u/:tok', (req, res) => {
  const id = checkUnsub(req.params.tok);
  const c = id && S.contacts.find(x => x.id === id);
  if (!c) return res.status(404).send(page('This unsubscribe link is not valid.'));
  if (!c.emailOptOut) {
    put('contacts', { ...c, emailOptOut: true });
    put('log', { id: E.uid(), at: nowStamp(), kind: 'optout', contact: c.id, text: `${c.name} unsubscribed from marketing email` });
  }
  res.send(`<!DOCTYPE html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Unsubscribed</title><body style="font:16px/1.5 system-ui,sans-serif;padding:40px 16px;max-width:520px;margin:auto"><img src="/logo.jpg" alt="Sole Real Estate" style="height:56px"><h1 style="font-size:24px">You're unsubscribed</h1><p>You won't receive marketing emails from Sole Real Estate. We'll still contact you about any property we manage for you or that you rent through us.</p></body>`);
});

// SMS replies from ClickSend or Twilio. Point the provider's inbound webhook at /hooks/sms/<HOOK_SECRET>.
app.post('/hooks/sms/:secret', (req, res) => {
  const ok = HOOK && req.params.secret.length === HOOK.length && crypto.timingSafeEqual(Buffer.from(req.params.secret), Buffer.from(HOOK));
  if (!ok) return res.status(404).end();
  const b = req.body || {};
  const from = normPhone(b.From || b.from || b.originator || b.sender || '');
  const text = String(b.Body ?? b.body ?? b.message ?? '').trim().slice(0, 1000);
  const twiml = () => res.type('text/xml').send('<Response/>');
  if (!from || !text) return b.From ? twiml() : res.json({ ok: true });
  let c = S.contacts.find(x => normPhone(x.phone) === from);
  if (!c) c = put('contacts', { id: E.uid(), name: 'Unknown ' + from, type: 'Lead', phone: from, email: '', suburb: '', tags: ['sms reply'], lastTouch: E.today() });
  const word = text.toUpperCase().replace(/[^A-Z ]/g, '').trim();
  if (/^(STOP|STOP ALL|STOPALL|UNSUBSCRIBE|OPT OUT|OPTOUT|CANCEL|END|QUIT)$/.test(word)) {
    put('contacts', { ...c, smsOptOut: true });
    put('log', { id: E.uid(), at: nowStamp(), kind: 'optout', contact: c.id, text: `${c.name} replied ${word} and is opted out of SMS` });
  } else if (/^(START|UNSTOP|YES START)$/.test(word)) {
    put('contacts', { ...c, smsOptOut: false });
    put('log', { id: E.uid(), at: nowStamp(), kind: 'optout', contact: c.id, text: `${c.name} opted back in to SMS` });
  } else {
    put('contacts', { ...c, lastTouch: E.today() });
    put('log', { id: E.uid(), at: nowStamp(), kind: 'reply', contact: c.id, text: `SMS reply from ${c.name}: ${text}` });
    put('tasks', { id: E.uid(), title: `Reply to ${c.name}: "${text.slice(0, 140)}"`, due: E.today(), done: false, contact: c.id, auto: true });
  }
  return b.From ? twiml() : res.json({ ok: true });
});

app.use(opsPublic);

/* ---------- everything below needs a signed-in person ---------- */
app.use((req, res, next) => {
  req.who = who(req);
  if (req.who) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Signed out' });
  res.send(page());
});

app.get('/api/state', (req, res) => res.json({ ...S, me: req.who, providers: { ...providerStatus(), ai: aiReady() }, run: runInfo(), today: sydney().date }));

app.put('/api/doc/:col/:id', (req, res) => {
  const { col, id } = req.params;
  if (!COLS.includes(col)) return res.status(400).json({ error: 'Unknown collection' });
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Body must be an object' });
  try { res.json(put(col, { ...body, id })); } catch (e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/doc/:col/:id', (req, res) => {
  try { del(req.params.col, req.params.id); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
});
app.put('/api/cfg', (req, res) => {
  if (!req.body || typeof req.body !== 'object') return res.status(400).json({ error: 'Bad settings' });
  res.json(put('cfg', req.body));
});

// Bring records across from the Claude-hosted version (its "Copy data for the server" button).
app.post('/api/import-json', (req, res) => {
  const d = req.body || {};
  let n = 0;
  try {
    for (const col of COLS) {
      const arr = col === 'msgs' ? Object.values(d.msgs || {}) : d[col];
      if (Array.isArray(arr) && arr.length) { putMany(col, arr.filter(o => o && o.id)); n += arr.length; }
    }
    if (d.cfg && typeof d.cfg === 'object') put('cfg', { ...S.cfg, ...d.cfg });
  } catch (e) { return res.status(400).json({ error: e.message }); }
  put('log', { id: E.uid(), at: nowStamp(), kind: 'import', text: `${req.who} imported ${n} records from the Claude version` });
  res.json({ imported: n });
});

// Send one queue item now (a person pressed Send).
app.post('/api/send', async (req, res) => {
  const { key, body, sub } = req.body || {};
  const it = E.queue(sydney().date).find(i => i.key === key);
  if (!it) return res.status(404).json({ error: 'That item is no longer in the queue' });
  if (typeof body !== 'string' || !body.trim()) return res.status(400).json({ error: 'Message is empty' });
  try { res.json(await deliver(it, body.slice(0, 5000), typeof sub === 'string' ? sub.slice(0, 200) : it.sub, req.who)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

app.post('/api/run', async (req, res) => res.json({ ...(await runAutopilot({ force: !!req.body?.force })), run: runInfo() }));

app.post('/api/test-send', async (req, res) => {
  const { ch, to } = req.body || {};
  try {
    const r = ch === 'Email'
      ? await sendEmail(to, 'Test from Sole CRM', 'This is a test email from the Sole Real Estate CRM. If you got this, email sending works.')
      : await sendSMS(to, 'Test from the Sole Real Estate CRM. If you got this, SMS sending works.');
    res.json(r);
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.post('/api/ai/rewrite', async (req, res) => {
  try { res.json({ text: await rewrite(req.body || {}) }); } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/ai/capture', async (req, res) => {
  try { res.json(await capture(String(req.body?.note || '').slice(0, 8000), sydney().date)); } catch (e) { res.status(400).json({ error: e.message }); }
});

// Live updates to every open browser.
app.get('/api/events', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  const off = onChange(ev => res.write(`data: ${JSON.stringify(ev)}\n\n`));
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { off(); clearInterval(ping); });
});

app.use(opsStaff);

app.use(express.static('public', { index: 'index.html', maxAge: 0 }));

const port = +(env.PORT || 3000);
app.listen(port, () => {
  const p = providerStatus();
  console.log(`Sole CRM on port ${port}. SMS: ${p.sms || 'not set'}, email: ${p.email || 'not set'}${p.dry ? ', TEST MODE (nothing is delivered)' : ''}, Claude: ${aiReady() ? 'on' : 'off'}`);
  if (env.DISABLE_SCHEDULER !== 'true') { startScheduler(); purgeOldDocs(); setInterval(purgeOldDocs, 24 * 3600e3).unref(); }
});

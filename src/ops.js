// Operations: repairs, tradie work orders, owner approvals, open homes, rental applications,
// references and owner shortlists. Public pages use unguessable links; staff routes need sign in.
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { S, put } from './db.js';
import { E, notify, office, nowStamp, sydney, PUBLIC_URL } from './sender.js';
import { parseForm, signedUrl, checkSig, filePath, removeFiles } from './files.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const key = () => crypto.randomBytes(12).toString('base64url');
const C = id => S.contacts.find(c => c.id === id);
const P = id => S.props.find(p => p.id === id);
const addr = p => p ? `${p.addr}, ${p.suburb}` : '';
const agent = () => S.cfg.agent || 'The Sole team';
const first = n => E.first(n);
const url = path => (PUBLIC_URL || S.cfg.publicUrl || '') + path;
const log = (text, extra = {}) => put('log', { id: E.uid(), at: nowStamp(), text, ...extra });
const task = (title, extra = {}) => put('tasks', { id: E.uid(), title, due: E.today(), done: false, auto: true, ...extra });
const money = E.money;

// Keep the public address in settings so the browser engine can build links too.
if (PUBLIC_URL && S.cfg.publicUrl !== PUBLIC_URL) put('cfg', { ...S.cfg, publicUrl: PUBLIC_URL });

/* ---------- page shell for tenants, owners, tradies and applicants ---------- */
function page(title, body, { narrow = true } = {}) {
  return `<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} | Sole Real Estate</title>
<link href="https://fonts.googleapis.com/css2?family=Roboto+Slab:wght@700&family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light}*{box-sizing:border-box;min-width:0}
body{margin:0;background:#f4eef8;color:#151217;font:16px/1.5 Inter,system-ui,sans-serif}
header{background:#fff;border-bottom:4px solid #6a1b9a;padding:10px 16px}header img{height:46px;display:block}
main{max-width:${narrow ? 640 : 900}px;margin:0 auto;padding:22px 16px 60px}
h1{font:700 clamp(24px,5vw,32px)/1.15 "Roboto Slab",Georgia,serif;margin:0 0 6px}h2{font:700 19px/1.2 "Roboto Slab",Georgia,serif;margin:22px 0 8px}
.card{background:#fff;border-radius:12px;padding:18px;margin:14px 0}
label{display:block;font-weight:600;font-size:14px;margin:14px 0 4px}
input,select,textarea{font:inherit;font-size:16px;width:100%;padding:10px;border:1px solid #d8cfe0;border-radius:8px;background:#fff;color:inherit}
textarea{min-height:110px}.ck{display:flex;gap:10px;align-items:flex-start;font-weight:400;margin:8px 0}.ck input{width:20px;height:20px;flex:none;margin-top:2px}
button,.btn{font:inherit;font-weight:600;background:#6a1b9a;color:#fff;border:0;border-radius:8px;padding:13px 18px;cursor:pointer;display:inline-block;text-decoration:none;min-height:44px}
.btn2{background:#fff;color:#6a1b9a;border:1px solid #6a1b9a}.danger{background:#fff;color:#c62f22;border:1px solid #c62f22}
.muted{color:#5f5866;font-size:14px}.warn{background:#fde8e6;color:#8a1d14;border-radius:8px;padding:10px 12px;font-size:14px}
.ok{background:#e2f5ec;color:#145c3d;border-radius:8px;padding:12px}.chip{display:inline-block;background:#efe3f7;color:#6a1b9a;border-radius:20px;padding:1px 9px;font-size:13px;font-weight:600}
.photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px}.photos img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px}
dl{display:grid;grid-template-columns:9em minmax(0,1fr);gap:4px 12px;margin:0}dt{color:#5f5866}dd{margin:0}
.row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}@media(max-width:520px){.row{grid-template-columns:minmax(0,1fr)}dl{grid-template-columns:minmax(0,1fr)}dt{margin-top:6px}}
.acts{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
footer{text-align:center;color:#5f5866;font-size:13px;padding:20px}
</style></head><body><header><img src="/logo.jpg" alt="Sole Real Estate"></header><main>${body}</main><footer>Sole Real Estate · South West Sydney</footer></body></html>`;
}
const done = (title, msg) => page(title, `<h1>${esc(title)}</h1><div class="ok">${esc(msg)}</div>`);
const gone = res => res.status(404).send(page('Link not found', '<h1>This link is not active</h1><p>Please contact Sole Real Estate for a new link.</p>'));
const photos = names => (names || []).filter(n => !n.endsWith('.pdf')).map(n => `<a href="${signedUrl(n)}"><img src="${signedUrl(n)}" alt="Photo"></a>`).join('');

// Simple per-IP limit on public form posts.
const hits = new Map();
function limited(req, res, max = 12) {
  const k = req.ip + req.path.split('/')[1], now = Date.now(), h = (hits.get(k) || []).filter(t => now - t < 3600e3);
  h.push(now); if (hits.size > 5000) hits.clear(); hits.set(k, h);
  if (h.length > max) { res.status(429).send(page('Slow down', '<h1>Too many submissions</h1><p>Please try again later or call the office.</p>')); return true; }
  return false;
}
const nextJobNo = () => 1000 + S.jobs.reduce((m, j) => Math.max(m, (+j.no || 1000) - 1000), 0) + 1;

/* ---------- maintenance actions shared by staff routes and public pages ---------- */
export async function sendWorkOrder(job, by) {
  const tr = C(job.tradie), p = P(job.prop);
  if (!tr) throw new Error('Choose a tradie first');
  const j = put('jobs', { ...job, key: job.key || key(), status: 'Work order sent', workOrderAt: nowStamp() });
  const ten = p && C(p.tenant);
  const m = await notify({ to: tr, body: `Sole Real Estate work order #${j.no}: ${j.desc} at ${addr(p)}.${j.urgent ? ' URGENT repair, please attend today.' : ''} Tenant: ${ten?.name || j.reportedBy || ''} ${ten?.phone || j.reporterPhone || ''}. Details, photos and booking: ${url('/w/' + j.key)}`, prop: j.prop, job: j.id, kind: 'workorder', by });
  log(`Work order #${j.no} sent to ${tr.name}`, { kind: 'job', prop: j.prop, contact: tr.id });
  return { job: j, msg: m };
}

export async function askOwner(job, estimate, by) {
  const p = P(job.prop), own = p && C(p.owner);
  if (!own) throw new Error('This property has no owner on file');
  const j = put('jobs', { ...job, estimate: +estimate || job.estimate || 0, approveKey: job.approveKey || key(), status: 'Awaiting owner approval', approvalSentAt: nowStamp() });
  await notify({ to: own, body: `Hi ${first(own.name)}, ${j.desc} at ${addr(p)} needs a repair${j.estimate ? ' quoted at ' + money(j.estimate) : ''}. Please approve or decline here: ${url('/a/' + j.approveKey)} ${agent()}, Sole Real Estate`, prop: j.prop, job: j.id, kind: 'approval', by });
  log(`Owner approval requested for job #${j.no}${j.estimate ? ' (' + money(j.estimate) + ')' : ''}`, { kind: 'job', prop: j.prop, contact: own.id });
  return j;
}

/* ---------- public routes ---------- */
export const pub = express.Router();

pub.get('/f/:name', (req, res) => {
  const p = filePath(req.params.name);
  if (!p || !checkSig(req.params.name, req.query.s) || !fs.existsSync(p)) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=86400').sendFile(p);
});

// Tenant repair request: /r/<property key>
pub.get('/r/:k', (req, res) => {
  const p = S.props.find(x => x.pubKey === req.params.k);
  if (!p) return gone(res);
  const ten = C(p.tenant);
  res.send(page('Request a repair', `<h1>Request a repair</h1><p class="muted">${esc(addr(p))}</p>
<div class="warn">If anyone is in danger, call 000. For a gas leak, leave the home and call your gas supplier's emergency line.</div>
<form class="card" method="post" enctype="multipart/form-data">
<div class="row"><div><label for="n">Your name</label><input id="n" name="name" required value="${esc(ten?.name || '')}"></div><div><label for="ph">Mobile</label><input id="ph" name="phone" type="tel" required value="${esc(ten?.phone || '')}"></div></div>
<label>Is it one of these urgent repairs?</label>
${E.URGENT.map((u, i) => `<label class="ck"><input type="radio" name="urgent" value="${i}">${esc(u[0])}</label>`).join('')}<label class="ck"><input type="radio" name="urgent" value="" checked>No, it's not urgent</label>
<label for="c">What kind of problem?</label><select id="c" name="category">${E.CATS.map(c => `<option>${esc(c)}</option>`).join('')}</select>
<label for="d">What's wrong? Where in the home?</label><textarea id="d" name="desc" required maxlength="2000" placeholder="e.g. Kitchen mixer tap is dripping constantly, started last week"></textarea>
<label for="f">Photos (up to 6)</label><input id="f" name="photos" type="file" accept="image/*" multiple>
<label for="a">Access</label><select id="a" name="access"><option>Use the office key if I'm out</option><option>Call me to arrange a time</option></select>
<label class="ck"><input type="checkbox" name="pets" value="yes">There are pets at the property</label>
<div class="acts"><button>Send request</button></div></form>`));
});
pub.post('/r/:k', async (req, res) => {
  const p = S.props.find(x => x.pubKey === req.params.k);
  if (!p) return gone(res);
  if (limited(req, res)) return;
  let f;
  try { f = await parseForm(req, { maxFiles: 6 }); } catch (e) { return res.status(400).send(page('Problem', `<h1>Upload problem</h1><p>${esc(e.message)}</p>`)); }
  const v = f.fields, ui = v.urgent === '' || v.urgent === undefined ? -1 : +v.urgent;
  const urgent = ui >= 0 && E.URGENT[ui] ? E.URGENT[ui] : null;
  const category = urgent ? urgent[1] : (E.CATS.includes(v.category) ? v.category : 'Other');
  const trades = S.cfg.trades || {};
  const desc = (urgent ? urgent[0] + ': ' : '') + String(v.desc || '').trim().slice(0, 2000);
  let job = put('jobs', {
    id: E.uid(), no: nextJobNo(), prop: p.id, desc, category, urgent: !!urgent, status: 'New', opened: nowStamp(),
    reportedBy: String(v.name || '').slice(0, 80), reporterPhone: String(v.phone || '').slice(0, 30), access: String(v.access || '').slice(0, 120),
    pets: v.pets === 'yes', photos: f.files.map(x => x.name), tradie: trades[category] || '', source: 'tenant'
  });
  log(`${urgent ? 'URGENT repair' : 'Repair request'} #${job.no} from ${job.reportedBy}: ${desc.slice(0, 90)}`, { kind: 'job', prop: p.id, contact: p.tenant });
  const ten = C(p.tenant) || { name: job.reportedBy, phone: job.reporterPhone };
  await notify({ to: ten, body: `Hi ${first(ten.name)}, we've received your repair request for ${p.addr} (job #${job.no}). ${urgent ? 'It is marked urgent and we are arranging a tradie now.' : 'We will be in touch within 1 business day.'} Sole Real Estate`, prop: p.id, job: job.id, kind: 'repair-ack' });
  if (urgent) {
    await notify({ to: office(), body: `URGENT repair #${job.no} at ${addr(p)}: ${desc.slice(0, 200)}. Tenant ${job.reportedBy} ${job.reporterPhone}.`, prop: p.id, job: job.id, kind: 'urgent' });
    if (job.tradie && S.cfg.autoDispatchUrgent !== false) { try { job = (await sendWorkOrder(job, 'Automation')).job; } catch { /* no tradie: task below */ } }
    if (job.status === 'New') task(`URGENT: arrange a tradie for job #${job.no} at ${p.addr}: ${desc.slice(0, 100)}`, { prop: p.id });
  } else {
    task(`Triage repair #${job.no} at ${p.addr}: ${desc.slice(0, 100)}`, { prop: p.id, contact: p.tenant });
  }
  res.send(done('Request received', `Thanks. Your job number is #${job.no}. ${urgent ? 'Because it is urgent we are arranging a tradie now.' : 'We will be in touch within 1 business day.'}`));
});

// Tradie work order: /w/<job key>
pub.get('/w/:k', (req, res) => {
  const j = S.jobs.find(x => x.key === req.params.k);
  if (!j) return gone(res);
  const p = P(j.prop), ten = p && C(p.tenant), lim = +(p?.approvalLimit ?? S.cfg.approvalLimit ?? 500);
  const closed = ['Completed', 'Closed'].includes(j.status);
  res.send(page('Work order #' + j.no, `<h1>Work order #${esc(j.no)}</h1><p><span class="chip">${esc(j.status)}</span> ${j.urgent ? '<span class="chip" style="background:#fde8e6;color:#c62f22">Urgent</span>' : ''}</p>
<div class="card"><dl><dt>Address</dt><dd>${esc(addr(p))}</dd><dt>Job</dt><dd>${esc(j.desc)}</dd><dt>Tenant</dt><dd>${esc(ten?.name || j.reportedBy || '')} ${esc(ten?.phone || j.reporterPhone || '')}</dd><dt>Access</dt><dd>${esc(j.access || 'Call the tenant')}${j.pets ? '. Pets at the property' : ''}</dd><dt>Approved up to</dt><dd>${j.status === 'Work order sent' && j.estimate && j.approvedAt ? money(j.estimate) + ' (owner approved)' : money(lim) + ' without further approval'}</dd>${j.bookedFor ? `<dt>Booked</dt><dd>${esc(E.fmt(j.bookedFor))} ${esc(E.hm(j.bookedFor))}</dd>` : ''}</dl>
${(j.photos || []).length ? `<h2>Photos from the tenant</h2><div class="photos">${photos(j.photos)}</div>` : ''}</div>
${closed ? '<div class="ok">This job is marked complete. Thank you.</div>' : `
<form class="card" method="post"><input type="hidden" name="act" value="book"><h2>Book a time</h2><p class="muted">We'll text the tenant the time.</p><label for="w">Date and time</label><input id="w" type="datetime-local" name="when" required><div class="acts"><button>Confirm booking</button></div></form>
<form class="card" method="post"><input type="hidden" name="act" value="quote"><h2>Needs a quote over ${money(lim)}?</h2><label for="q">Quote amount (inc GST)</label><input id="q" name="amount" type="number" min="1" step="1" required><label for="qn">What's needed</label><textarea id="qn" name="notes" required></textarea><div class="acts"><button class="btn2">Send quote for approval</button></div></form>
<form class="card" method="post" enctype="multipart/form-data"><input type="hidden" name="act" value="done"><h2>Job done</h2><label for="i">Invoice amount (inc GST)</label><input id="i" name="invoice" type="number" min="0" step="0.01"><label for="dn">Work done</label><textarea id="dn" name="notes" required></textarea><label for="dp">Photos of the finished work</label><input id="dp" name="photos" type="file" accept="image/*" multiple><label for="dinv">Invoice (PDF or photo)</label><input id="dinv" name="invoiceFile" type="file" accept="image/*,application/pdf"><div class="acts"><button>Mark complete</button></div></form>`}`));
});
pub.post('/w/:k', async (req, res) => {
  let j = S.jobs.find(x => x.key === req.params.k);
  if (!j) return gone(res);
  if (limited(req, res, 30)) return;
  const p = P(j.prop), ten = (p && C(p.tenant)) || { name: j.reportedBy, phone: j.reporterPhone }, tr = C(j.tradie);
  let v = req.body || {}, files = [];
  if ((req.headers['content-type'] || '').startsWith('multipart/')) {
    try { const f = await parseForm(req, { maxFiles: 8, pdf: true }); v = f.fields; files = f.files; } catch (e) { return res.status(400).send(page('Problem', `<h1>Upload problem</h1><p>${esc(e.message)}</p>`)); }
  }
  if (['Completed', 'Closed'].includes(j.status)) return res.send(done('Already complete', 'This job is already marked complete.'));
  if (v.act === 'book' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v.when || '')) {
    j = put('jobs', { ...j, status: 'Booked', bookedFor: v.when.slice(0, 16) });
    await notify({ to: ten, body: `Hi ${first(ten.name)}, ${tr?.name || 'the tradie'} is booked for ${j.desc.slice(0, 60)} at ${p?.addr} on ${E.fmt(j.bookedFor)} at ${E.hm(j.bookedFor)}. Reply if that time doesn't work. Sole Real Estate`, prop: j.prop, job: j.id, kind: 'booked' });
    log(`Job #${j.no} booked by ${tr?.name || 'tradie'} for ${E.fmt(j.bookedFor)} ${E.hm(j.bookedFor)}`, { kind: 'job', prop: j.prop });
    return res.send(done('Booked', 'Thanks, the tenant has been told the time.'));
  }
  if (v.act === 'quote' && +v.amount > 0) {
    j = put('jobs', { ...j, quoteNotes: String(v.notes || '').slice(0, 2000) });
    await askOwner(j, +v.amount, tr?.name || 'Tradie');
    return res.send(done('Quote sent', 'Thanks. We have sent the quote to the owner and will let you know as soon as it is approved.'));
  }
  if (v.act === 'done') {
    const photosDone = files.filter(x => x.field === 'photos').map(x => x.name), inv = files.filter(x => x.field === 'invoiceFile').map(x => x.name);
    j = put('jobs', { ...j, status: 'Completed', completedAt: nowStamp(), workNotes: String(v.notes || '').slice(0, 2000), invoice: +v.invoice || 0, completionPhotos: photosDone, invoiceFiles: inv });
    const own = p && C(p.owner);
    await notify({ to: ten, body: `Hi ${first(ten.name)}, job #${j.no} at ${p?.addr} (${j.desc.slice(0, 60)}) is marked complete. If anything isn't right, just reply. Sole Real Estate`, prop: j.prop, job: j.id, kind: 'completed' });
    if (own) await notify({ to: own, ch: 'Email', sub: `Repair completed: ${p.addr}`, body: `Hi ${first(own.name)},\n\nThe repair at ${addr(p)} is complete.\n\nJob: ${j.desc}\nWork done: ${j.workNotes}\n${j.invoice ? 'Invoice: ' + money(j.invoice) + ' (will appear on your next statement)\n' : ''}\nKind regards,\n${agent()}\nSole Real Estate`, prop: j.prop, job: j.id, kind: 'completed' });
    task(`Check invoice and close job #${j.no} (${tr?.name || 'tradie'}${j.invoice ? ', ' + money(j.invoice) : ''})`, { prop: j.prop });
    log(`Job #${j.no} completed by ${tr?.name || 'tradie'}${j.invoice ? ', invoice ' + money(j.invoice) : ''}`, { kind: 'job', prop: j.prop });
    return res.send(done('Job complete', 'Thanks. The tenant and owner have been told, and we will process your invoice.'));
  }
  res.status(400).send(page('Problem', '<h1>Something was missing</h1><p>Please go back and fill in every field.</p>'));
});

// Owner approval: /a/<approval key>
pub.get('/a/:k', (req, res) => {
  const j = S.jobs.find(x => x.approveKey === req.params.k);
  if (!j) return gone(res);
  const p = P(j.prop), tr = C(j.tradie);
  const open = j.status === 'Awaiting owner approval';
  res.send(page('Approve repair', `<h1>Repair approval</h1><p class="muted">${esc(addr(p))} · job #${esc(j.no)}</p>
<div class="card"><dl><dt>Problem</dt><dd>${esc(j.desc)}</dd>${j.quoteNotes ? `<dt>Tradie's notes</dt><dd>${esc(j.quoteNotes)}</dd>` : ''}<dt>Quote</dt><dd><b>${j.estimate ? money(j.estimate) : 'To be confirmed'}</b>${tr ? ' from ' + esc(tr.name) : ''}</dd><dt>Reported</dt><dd>${esc(E.fmt(String(j.opened).slice(0, 10)))}</dd></dl>
${(j.photos || []).length ? `<h2>Photos</h2><div class="photos">${photos(j.photos)}</div>` : ''}</div>
${open ? `<form class="card" method="post"><label for="n">Anything to add? (optional)</label><textarea id="n" name="note" style="min-height:70px"></textarea>
<div class="acts"><button name="act" value="approve">Approve ${j.estimate ? money(j.estimate) : 'repair'}</button><button class="btn2" name="act" value="call">Call me first</button><button class="danger" name="act" value="decline">Decline</button></div></form>`
      : `<div class="ok">Thanks, this repair is ${j.status === 'Closed' && j.ownerDeclined ? 'declined' : 'approved and in progress'}.</div>`}`));
});
pub.post('/a/:k', async (req, res) => {
  let j = S.jobs.find(x => x.approveKey === req.params.k);
  if (!j) return gone(res);
  if (j.status !== 'Awaiting owner approval') return res.send(done('Already answered', 'This repair has already been answered. Thank you.'));
  const p = P(j.prop), own = p && C(p.owner), note = String(req.body?.note || '').slice(0, 1000), act = req.body?.act;
  if (act === 'approve') {
    j = put('jobs', { ...j, approvedAt: nowStamp(), ownerNote: note });
    log(`${own?.name || 'Owner'} approved job #${j.no}${j.estimate ? ' (' + money(j.estimate) + ')' : ''}`, { kind: 'job', prop: j.prop, contact: own?.id });
    if (j.tradie) await sendWorkOrder(j, own?.name || 'Owner'); else { put('jobs', { ...j, status: 'New' }); task(`Owner approved job #${j.no}: assign a tradie and send the work order`, { prop: j.prop }); }
    return res.send(done('Approved', 'Thank you. We have sent the work order and will let you know when it is done.'));
  }
  if (act === 'decline') {
    put('jobs', { ...j, status: 'Closed', ownerDeclined: true, ownerNote: note });
    log(`${own?.name || 'Owner'} declined job #${j.no}`, { kind: 'job', prop: j.prop, contact: own?.id });
    task(`Owner declined job #${j.no} at ${p?.addr}. Call them to agree next steps${note ? ': "' + note.slice(0, 100) + '"' : ''}`, { prop: j.prop, contact: own?.id });
    return res.send(done('Declined', 'Thanks for letting us know. We will call you to talk through the options.'));
  }
  task(`Call ${own?.name || 'the owner'} about job #${j.no} at ${p?.addr}${note ? ': "' + note.slice(0, 100) + '"' : ''}`, { prop: j.prop, contact: own?.id });
  log(`${own?.name || 'Owner'} asked for a call about job #${j.no}`, { kind: 'job', prop: j.prop, contact: own?.id });
  res.send(done('We will call you', 'Thanks. Your property manager will call you shortly.'));
});

// Open home booking: /book/<property key>
pub.get('/book/:k', (req, res) => {
  const p = S.props.find(x => x.pubKey === req.params.k);
  if (!p) return gone(res);
  const now = sydney().stamp, opens = (p.opens || []).filter(o => o > now).sort();
  res.send(page('Book an inspection', `<h1>Book an inspection</h1><p class="muted">${esc(addr(p))}${p.rent ? ' · ' + money(p.rent) + ' per week' : ''}${p.beds ? ' · ' + esc(p.beds) + ' bed' : ''}</p>
${opens.length ? `<form class="card" method="post"><label>Choose a time</label>${opens.map((o, i) => `<label class="ck"><input type="radio" name="when" value="${esc(o)}" ${i ? '' : 'checked'}>${esc(E.fmt(o.slice(0, 10)))} at ${esc(E.hm(o))}</label>`).join('')}
<div class="row"><div><label for="n">Name</label><input id="n" name="name" required></div><div><label for="ph">Mobile</label><input id="ph" name="phone" type="tel" required></div></div><label for="em">Email</label><input id="em" name="email" type="email">
<div class="acts"><button>Book</button></div></form>` : '<div class="card">There are no inspection times set yet. Please call the office and we will arrange a private viewing.</div>'}`));
});
pub.post('/book/:k', (req, res) => {
  const p = S.props.find(x => x.pubKey === req.params.k);
  if (!p) return gone(res);
  if (limited(req, res)) return;
  const v = req.body || {};
  if (!(p.opens || []).includes(v.when) || !v.name || !v.phone) return res.status(400).send(page('Problem', '<h1>Please choose a time and enter your name and mobile</h1>'));
  const c = findOrAddContact({ name: v.name, phone: v.phone, email: v.email, type: 'Applicant', tag: 'open home' });
  const b = put('bookings', { id: E.uid(), prop: p.id, when: v.when, contact: c.id, at: nowStamp() });
  notify({ to: c, body: `Hi ${first(c.name)}, you're booked to inspect ${addr(p)} on ${E.fmt(b.when.slice(0, 10))} at ${E.hm(b.when)}. We'll text a reminder the day before. Sole Real Estate`, prop: p.id, kind: 'booking' });
  if (!S.deals.some(d => d.pipe === 'lease' && d.contact === c.id && d.prop === p.id)) put('deals', { id: E.uid(), pipe: 'lease', stage: 'Enquiry', contact: c.id, title: addr(p), value: +p.rent || 0, prop: p.id, stageAt: E.today(), created: E.today() });
  log(`${c.name} booked an inspection at ${p.addr} for ${E.fmt(b.when.slice(0, 10))} ${E.hm(b.when)}`, { kind: 'lead', prop: p.id, contact: c.id });
  res.send(done("You're booked", `See you on ${E.fmt(b.when.slice(0, 10))} at ${E.hm(b.when)}. We've sent the details to your mobile.`));
});

function findOrAddContact({ name, phone, email, type, tag }) {
  const digits = String(phone || '').replace(/\D/g, '').slice(-9);
  let c = S.contacts.find(x => (digits && String(x.phone || '').replace(/\D/g, '').slice(-9) === digits) || (email && x.email && x.email.toLowerCase() === String(email).toLowerCase()));
  if (!c) c = put('contacts', { id: E.uid(), name: String(name).slice(0, 80), type, phone: String(phone || '').slice(0, 30), email: String(email || '').slice(0, 120), suburb: '', tags: [tag], lastTouch: E.today() });
  return c;
}

// Rental application: /apply/<property key>. Asks only what's needed to assess the tenancy.
pub.get('/apply/:k', (req, res) => {
  const p = S.props.find(x => x.pubKey === req.params.k);
  if (!p) return gone(res);
  const person = i => `<div class="card"><h2>${i ? 'Second applicant (optional)' : 'About you'}</h2><div class="row"><div><label>Full name</label><input name="a${i}_name" ${i ? '' : 'required'}></div><div><label>Mobile</label><input name="a${i}_phone" type="tel" ${i ? '' : 'required'}></div></div>
<label>Email</label><input name="a${i}_email" type="email" ${i ? '' : 'required'}>
<div class="row"><div><label>Employer</label><input name="a${i}_employer"></div><div><label>Working there since</label><input name="a${i}_since" type="date"></div></div>
<div class="row"><div><label>Weekly income after tax ($)</label><input name="a${i}_income" type="number" min="0" step="1"></div><div><label>Employer contact email (for a reference)</label><input name="a${i}_empemail" type="email"></div></div></div>`;
  res.send(page('Apply', `<h1>Apply for ${esc(p.addr)}</h1><p class="muted">${esc(p.suburb)}${p.rent ? ' · ' + money(p.rent) + ' per week' : ''}${p.availableFrom ? ' · available ' + esc(E.fmt(p.availableFrom)) : ''}</p>
<form method="post" enctype="multipart/form-data">${person(0)}${person(1)}
<div class="card"><h2>Where you live now</h2><label>Current address</label><input name="curAddr" required><div class="row"><div><label>Current rent per week ($)</label><input name="curRent" type="number" min="0"></div><div><label>Why are you moving?</label><input name="reason"></div></div>
<h2>Rental reference</h2><p class="muted">Your current agent or landlord. We'll email them a short reference form.</p><div class="row"><div><label>Name</label><input name="refName"></div><div><label>Email</label><input name="refEmail" type="email"></div></div><label>Phone</label><input name="refPhone" type="tel"></div>
<div class="card"><h2>The tenancy</h2><div class="row"><div><label>Preferred move in date</label><input name="moveIn" type="date" required></div><div><label>Lease length</label><select name="term"><option>12 months</option><option>6 months</option><option>24 months</option></select></div></div>
<div class="row"><div><label>Adults</label><input name="adults" type="number" min="1" value="1"></div><div><label>Children</label><input name="kids" type="number" min="0" value="0"></div></div><label>Pets (type and number, or none)</label><input name="pets" value="None">
<label>Supporting documents (ID, payslips, rental ledger). PDF or photo, up to 6.</label><input name="docs" type="file" accept="image/*,application/pdf" multiple>
<label class="ck"><input type="checkbox" name="consent" value="yes" required>I agree to Sole Real Estate contacting my referees and using this information to assess my application. It is stored securely and deleted after the application is decided.</label></div>
<button>Submit application</button></form>`, { narrow: true }));
});
pub.post('/apply/:k', async (req, res) => {
  const p = S.props.find(x => x.pubKey === req.params.k);
  if (!p) return gone(res);
  if (limited(req, res, 6)) return;
  let f;
  try { f = await parseForm(req, { maxFiles: 6, pdf: true }); } catch (e) { return res.status(400).send(page('Problem', `<h1>Upload problem</h1><p>${esc(e.message)}</p>`)); }
  const v = f.fields;
  if (v.consent !== 'yes' || !v.a0_name || !v.a0_phone) { removeFiles(f.files.map(x => x.name)); return res.status(400).send(page('Problem', '<h1>Please fill in the required fields</h1>')); }
  const s = (k, n = 200) => String(v[k] || '').trim().slice(0, n);
  const applicants = [0, 1].filter(i => s(`a${i}_name`)).map(i => ({ name: s(`a${i}_name`, 80), phone: s(`a${i}_phone`, 30), email: s(`a${i}_email`, 120), employer: s(`a${i}_employer`, 120), employedSince: /^\d{4}-\d\d-\d\d$/.test(s(`a${i}_since`)) ? s(`a${i}_since`) : '', income: Math.max(0, +s(`a${i}_income`) || 0), empEmail: s(`a${i}_empemail`, 120) }));
  const c = findOrAddContact({ name: applicants[0].name, phone: applicants[0].phone, email: applicants[0].email, type: 'Applicant', tag: 'applied' });
  const refs = {};
  if (s('refEmail')) refs.prev = { status: 'sent', key: key(), name: s('refName', 80), email: s('refEmail', 120), phone: s('refPhone', 30) };
  const emp = applicants.find(a => a.empEmail);
  if (emp) refs.emp = { status: 'sent', key: key(), name: emp.employer, email: emp.empEmail, for: emp.name };
  let app = put('apps', {
    id: E.uid(), prop: p.id, contact: c.id, status: 'New', submittedAt: nowStamp(), applicants,
    curAddr: s('curAddr'), curRent: +s('curRent') || 0, reason: s('reason'), prevAgent: { name: s('refName', 80), email: s('refEmail', 120), phone: s('refPhone', 30) },
    moveIn: /^\d{4}-\d\d-\d\d$/.test(s('moveIn')) ? s('moveIn') : '', term: s('term', 30), adults: +s('adults') || 1, kids: +s('kids') || 0, pets: s('pets', 120), docs: f.files.map(x => x.name), refs
  });
  app = put('apps', { ...app, score: E.scoreApp(app, p).total });
  let d = S.deals.find(x => x.pipe === 'lease' && x.contact === c.id && x.prop === p.id);
  d = put('deals', d ? { ...d, stage: 'Applied', stageAt: E.today() } : { id: E.uid(), pipe: 'lease', stage: 'Applied', contact: c.id, title: addr(p), value: +p.rent || 0, prop: p.id, stageAt: E.today(), created: E.today() });
  put('apps', { ...app, deal: d.id });
  for (const [kind, r] of Object.entries(refs)) await sendRefRequest(app, kind, r, p);
  await notify({ to: c, body: `Hi ${first(c.name)}, thanks for applying for ${addr(p)}. We've received your application and will be in touch within 2 business days. Sole Real Estate`, prop: p.id, kind: 'app-ack' });
  log(`New application for ${p.addr} from ${applicants.map(a => a.name).join(' and ')} (score ${app.score})`, { kind: 'lead', prop: p.id, contact: c.id });
  res.send(done('Application received', "Thanks. We've received your application and sent the reference requests. We'll be in touch within 2 business days."));
});

async function sendRefRequest(app, kind, r, p) {
  const who = app.applicants.map(a => a.name).join(' and ');
  const body = kind === 'prev'
    ? `Hello ${r.name || ''},\n\n${who} has applied to rent ${addr(p)} through Sole Real Estate and listed you as their current agent or landlord.\n\nCould you answer 4 quick questions? It takes about a minute:\n${url('/ref/' + r.key)}\n\nThank you,\n${agent()}\nSole Real Estate`
    : `Hello,\n\n${r.for} has applied to rent ${addr(p)} through Sole Real Estate and listed ${r.name || 'your business'} as their employer.\n\nCould you confirm their employment? It takes about a minute:\n${url('/ref/' + r.key)}\n\nThank you,\n${agent()}\nSole Real Estate`;
  return notify({ to: { name: r.name || 'Referee', email: r.email }, ch: 'Email', sub: `Reference request: ${kind === 'prev' ? 'rental history' : 'employment'} for ${who}`, body, prop: p.id, kind: 'ref' });
}

// Reference form: /ref/<reference key>
function findRef(k) {
  for (const a of S.apps) for (const [kind, r] of Object.entries(a.refs || {})) if (r.key === k) return { a, kind, r };
  return null;
}
pub.get('/ref/:k', (req, res) => {
  const f = findRef(req.params.k);
  if (!f) return gone(res);
  const { a, kind, r } = f, p = P(a.prop), who = kind === 'prev' ? a.applicants.map(x => x.name).join(' and ') : r.for;
  if (r.status === 'done') return res.send(done('Thank you', 'This reference has already been completed.'));
  const radio = (n, opts) => opts.map((o, i) => `<label class="ck"><input type="radio" name="${n}" value="${esc(o)}" ${i ? '' : 'required'}>${esc(o)}</label>`).join('');
  res.send(page('Reference', `<h1>${kind === 'prev' ? 'Rental reference' : 'Employment reference'}</h1><p class="muted">For ${esc(who)}, applying for ${esc(addr(p))}</p>
<form class="card" method="post">${kind === 'prev'
      ? `<label>Was rent paid on time?</label>${radio('paid', ['Always', 'Mostly', 'Rarely'])}<label>Condition the property was kept in</label>${radio('condition', ['Excellent', 'Good', 'Fair', 'Poor'])}<label>Would you rent to them again?</label>${radio('again', ['Yes', 'No'])}`
      : `<label>Do they work for you?</label>${radio('employed', ['Yes', 'No'])}<label for="role">Role</label><input id="role" name="role"><label for="since">Since</label><input id="since" name="since" type="date">`}
<label for="cm">Comments (optional)</label><textarea id="cm" name="comments" style="min-height:80px"></textarea><label for="nm">Your name</label><input id="nm" name="by" required>
<div class="acts"><button>Submit reference</button></div></form>`));
});
pub.post('/ref/:k', (req, res) => {
  const f = findRef(req.params.k);
  if (!f) return gone(res);
  if (limited(req, res)) return;
  const { a, kind, r } = f;
  if (r.status === 'done') return res.send(done('Thank you', 'This reference has already been completed.'));
  const v = req.body || {}, keep = ['paid', 'condition', 'again', 'employed', 'role', 'since', 'comments', 'by'];
  const answers = Object.fromEntries(keep.filter(k => v[k]).map(k => [k, String(v[k]).slice(0, 1000)]));
  let app = put('apps', { ...a, refs: { ...a.refs, [kind]: { ...r, status: 'done', answers, at: nowStamp() } } });
  app = put('apps', { ...app, score: E.scoreApp(app, P(a.prop)).total });
  log(`${kind === 'prev' ? 'Rental' : 'Employment'} reference received for ${a.applicants[0]?.name} (score now ${app.score})`, { kind: 'lead', prop: a.prop, contact: a.contact });
  res.send(done('Thank you', 'Thanks for your help. Your reference has been sent to Sole Real Estate.'));
});

// Owner shortlist: /s/<shortlist key>
pub.get('/s/:k', (req, res) => {
  const p = S.props.find(x => x.shortlist?.key === req.params.k);
  if (!p) return gone(res);
  const apps = p.shortlist.apps.map(id => S.apps.find(a => a.id === id)).filter(Boolean);
  const decided = apps.find(a => a.status === 'Approved');
  const card = a => {
    const sc = E.scoreApp(a, p), pr = a.refs?.prev, er = a.refs?.emp;
    return `<div class="card"><h2>${esc(a.applicants.map(x => x.name).join(' and '))} <span class="chip">${sc.total}/100</span></h2>
<dl><dt>Household</dt><dd>${a.adults} adult${a.adults > 1 ? 's' : ''}${a.kids ? ', ' + a.kids + (a.kids > 1 ? ' children' : ' child') : ''}${a.pets && !/^none$/i.test(a.pets) ? ', pets: ' + esc(a.pets) : ', no pets'}</dd>
<dt>Income</dt><dd>${sc.inc ? money(sc.inc) + ' a week, rent is ' + Math.round(sc.ratio * 100) + '% of it' : 'Not given'}</dd>
<dt>Work</dt><dd>${esc(a.applicants.map(x => x.employer ? x.employer + (x.employedSince ? ' since ' + E.fmtY(x.employedSince) : '') : '').filter(Boolean).join('; ') || 'Not given')}${er?.status === 'done' ? ' · employer confirmed: ' + esc(er.answers.employed) : ''}</dd>
<dt>Rental history</dt><dd>${pr?.status === 'done' ? `Rent paid: ${esc(pr.answers.paid)}, condition: ${esc(pr.answers.condition)}, would rent again: ${esc(pr.answers.again)}` : pr ? 'Reference requested' : 'No reference given'}</dd>
<dt>Move in</dt><dd>${esc(a.moveIn ? E.fmt(a.moveIn) : '')}, ${esc(a.term)}</dd></dl>
${decided ? '' : `<form method="post" class="acts"><input type="hidden" name="app" value="${esc(a.id)}"><button>Approve this applicant</button></form>`}</div>`;
  };
  res.send(page('Applicants', `<h1>Applicants for ${esc(p.addr)}</h1><p class="muted">Our top ${apps.length}, best first. ID documents are checked by us and not shown here.</p>
${decided ? `<div class="ok">You approved ${esc(decided.applicants[0].name)}. We'll prepare the lease.</div>` : ''}${apps.map(card).join('')}
${decided ? '' : '<form method="post"><input type="hidden" name="app" value="call"><button class="btn2">I\'d like a call first</button></form>'}`, { narrow: false }));
});
pub.post('/s/:k', async (req, res) => {
  const p = S.props.find(x => x.shortlist?.key === req.params.k);
  if (!p) return gone(res);
  const own = C(p.owner), id = req.body?.app;
  if (S.apps.some(a => a.prop === p.id && a.status === 'Approved')) return res.send(done('Already approved', 'An applicant has already been approved. Thank you.'));
  if (id === 'call') { task(`Call ${own?.name || 'the owner'} about the applicants for ${p.addr}`, { prop: p.id, contact: own?.id }); return res.send(done('We will call you', 'Thanks. Your property manager will call you shortly.')); }
  const a = S.apps.find(x => x.id === id && p.shortlist.apps.includes(x.id));
  if (!a) return gone(res);
  put('apps', { ...a, status: 'Approved', approvedAt: nowStamp() });
  const d = S.deals.find(x => x.id === a.deal);
  if (d) put('deals', { ...d, stage: 'Approved', stageAt: E.today() });
  const c = C(a.contact);
  await notify({ to: c, body: `Great news ${first(c?.name)}! Your application for ${addr(p)} has been approved. We'll send the lease and payment details shortly. Sole Real Estate`, prop: p.id, kind: 'approved' });
  task(`Send lease, bond and first rent details to ${c?.name} for ${p.addr}, then notify the unsuccessful applicants (Leasing page)`, { prop: p.id, contact: a.contact });
  log(`${own?.name || 'Owner'} approved ${c?.name} for ${p.addr}`, { kind: 'deal', prop: p.id, contact: a.contact });
  res.send(done('Approved', `Thank you. We've told ${first(c?.name)} and will prepare the lease.`));
});

/* ---------- staff routes (mounted after sign in) ---------- */
export const staff = express.Router();

staff.get('/files/:name', (req, res) => {
  const p = filePath(req.params.name);
  if (!p || !fs.existsSync(p)) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=86400').sendFile(p);
});

staff.post('/api/props/:id/pubkey', (req, res) => {
  const p = P(req.params.id);
  if (!p) return res.status(404).json({ error: 'No such property' });
  res.json(put('props', { ...p, pubKey: key() }));
});
staff.post('/api/jobs/:id/workorder', async (req, res) => {
  const j = S.jobs.find(x => x.id === req.params.id);
  if (!j) return res.status(404).json({ error: 'No such job' });
  try { res.json(await sendWorkOrder(j, req.who)); } catch (e) { res.status(400).json({ error: e.message }); }
});
staff.post('/api/jobs/:id/approval', async (req, res) => {
  const j = S.jobs.find(x => x.id === req.params.id);
  if (!j) return res.status(404).json({ error: 'No such job' });
  try { res.json(await askOwner(j, req.body?.estimate, req.who)); } catch (e) { res.status(400).json({ error: e.message }); }
});
staff.post('/api/props/:id/shortlist', async (req, res) => {
  const p = P(req.params.id), own = p && C(p.owner);
  const ids = (req.body?.apps || []).filter(id => S.apps.some(a => a.id === id && a.prop === p?.id)).slice(0, 5);
  if (!p || !own || !ids.length) return res.status(400).json({ error: 'Pick applicants, and make sure the property has an owner' });
  const sp = put('props', { ...p, shortlist: { key: key(), apps: ids, sentAt: nowStamp() } });
  for (const id of ids) { const a = S.apps.find(x => x.id === id); if (a.status === 'New') put('apps', { ...a, status: 'Shortlisted' }); }
  await notify({ to: own, body: `Hi ${first(own.name)}, we have ${ids.length} strong applicant${ids.length > 1 ? 's' : ''} for ${p.addr}. Review and approve here: ${url('/s/' + sp.shortlist.key)} ${agent()}, Sole Real Estate`, prop: p.id, kind: 'shortlist', by: req.who });
  log(`Shortlist of ${ids.length} sent to ${own.name} for ${p.addr}`, { kind: 'deal', prop: p.id, contact: own.id });
  res.json(sp);
});
staff.post('/api/props/:id/notify-unsuccessful', async (req, res) => {
  const p = P(req.params.id);
  if (!p) return res.status(404).json({ error: 'No such property' });
  const rest = S.apps.filter(a => a.prop === p.id && !['Approved', 'Declined'].includes(a.status));
  for (const a of rest) {
    const c = C(a.contact);
    await notify({ to: c, body: `Hi ${first(c?.name)}, thank you for applying for ${addr(p)}. The owner has chosen another applicant this time. We'd love to help you find a home, so we'll let you know about similar properties. Sole Real Estate`, prop: p.id, kind: 'declined', by: req.who });
    put('apps', { ...a, status: 'Declined', decidedAt: nowStamp() });
    const d = S.deals.find(x => x.id === a.deal);
    if (d) put('deals', { ...d, stage: 'Declined', stageAt: E.today() });
  }
  log(`${rest.length} unsuccessful applicants notified for ${p.addr}`, { kind: 'deal', prop: p.id });
  res.json({ notified: rest.length });
});
staff.post('/api/apps/:id/refs', async (req, res) => {
  const a = S.apps.find(x => x.id === req.params.id);
  if (!a) return res.status(404).json({ error: 'No such application' });
  let n = 0;
  for (const [kind, r] of Object.entries(a.refs || {})) if (r.status === 'sent') { await sendRefRequest(a, kind, r, P(a.prop)); n++; }
  res.json({ resent: n });
});

// Application documents are personal information: remove them 90 days after a decision.
export function purgeOldDocs() {
  const cutoff = E.add(E.today(), -90);
  for (const a of S.apps) {
    if ((a.docs || []).length && a.decidedAt && a.decidedAt.slice(0, 10) < cutoff) { removeFiles(a.docs); put('apps', { ...a, docs: [], docsPurged: E.today() }); }
    if ((a.docs || []).length && a.status === 'Approved' && a.approvedAt && a.approvedAt.slice(0, 10) < cutoff) { removeFiles(a.docs); put('apps', { ...a, docs: [], docsPurged: E.today() }); }
  }
}

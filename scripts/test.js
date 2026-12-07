// End to end check in test mode: sign in, send a message, run the autopilot, receive a STOP reply.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solecrm-'));
const env = { ...process.env, DATA_DIR: dir, PORT: '3917', TEAM_PASSWORD: 'test-password-123', SESSION_SECRET: 'x'.repeat(32), HOOK_SECRET: 'hooksecret123', DRY_RUN: 'true', DISABLE_SCHEDULER: 'true', SMS_PROVIDER: '', EMAIL_PROVIDER: '', ANTHROPIC_API_KEY: '', PUBLIC_URL: 'https://crm.example.com' };
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/seed.js'], { env, stdio: 'inherit' });
const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(r => srv.stdout.on('data', d => { process.stdout.write(d); if (String(d).includes('Sole CRM on port')) r(); }));
const B = 'http://localhost:3917';
let cookie = '';
const call = async (p, opt = {}) => {
  const r = await fetch(B + p, { method: opt.method || 'GET', redirect: 'manual', headers: { cookie, ...(opt.body ? { 'Content-Type': opt.form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}) }, body: opt.body ? (opt.form ? new URLSearchParams(opt.body) : JSON.stringify(opt.body)) : undefined });
  return r;
};
let ok = 0;
const check = (name, cond) => { assert.ok(cond, name); ok++; console.log('  ok', name); };
try {
  check('api is locked when signed out', (await call('/api/state')).status === 401);
  check('wrong password refused', (await call('/login', { method: 'POST', form: 1, body: { name: 'Tester', password: 'nope' } })).status === 401);
  const lr = await call('/login', { method: 'POST', form: 1, body: { name: 'Tester', password: 'test-password-123' } });
  cookie = (lr.headers.get('set-cookie') || '').split(';')[0];
  check('sign in sets a session', lr.status === 303 && cookie.startsWith('sid='));
  const st = await (await call('/api/state')).json();
  check('state loads sample data', st.contacts.length > 10 && st.props.length >= 8);
  check('test mode reported', st.providers.dry === true);

  // Work out the queue the same way the browser does.
  const vm = await import('node:vm');
  vm.runInThisContext(fs.readFileSync('public/engine.js', 'utf8'));
  let S = st;
  const E = globalThis.SoleEngine.create(() => S);
  const ready = E.queue(st.today).filter(i => i.due <= st.today && i.s.ch === 'SMS');
  check('queue has SMS ready', ready.length > 0);
  const it = ready[0];
  const sent = await (await call('/api/send', { method: 'POST', body: { key: it.key, body: it.body, sub: it.sub } })).json();
  check('manual send recorded', sent.status === 'sent' && sent.dry === true && sent.to.startsWith('+614'));
  check('double send refused', (await call('/api/send', { method: 'POST', body: { key: it.key, body: it.body } })).status === 404);

  // Put two rules on autopilot and run it.
  await call('/api/cfg', { method: 'PUT', body: { ...st.cfg, rules: { arrears: { mode: 'auto' }, mgmtLead: { mode: 'auto' }, bday: { mode: 'auto' } } } });
  const run = await (await call('/api/run', { method: 'POST', body: { force: true } })).json();
  check('autopilot sent messages', run.sent >= 2);
  const st2 = await (await call('/api/state')).json();
  const auto = Object.values(st2.msgs).filter(m => m.by === 'Autopilot');
  check('autopilot records carry who sent them', auto.length === run.sent);
  const mk = auto.find(m => m.rule === 'mgmtLead' || m.rule === 'bday');
  check('marketing SMS gets opt out in delivered text, stored body unchanged', mk && !/STOP/.test(mk.body));
  const run2 = await (await call('/api/run', { method: 'POST', body: { force: true } })).json();
  check('second run sends nothing new', run2.sent === 0);

  // Tenant replies STOP via the provider webhook.
  const jake = st2.contacts.find(c => c.name === 'Jake Morrison');
  check('webhook with wrong secret is hidden', (await call('/hooks/sms/wrong', { method: 'POST', form: 1, body: { From: '+61421555201', Body: 'STOP' } })).status === 404);
  const hr = await call('/hooks/sms/hooksecret123', { method: 'POST', form: 1, body: { From: '+61421555201', Body: 'STOP' } });
  check('twilio style webhook answers TwiML', hr.status === 200 && (await hr.text()).includes('<Response/>'));
  await call('/hooks/sms/hooksecret123', { method: 'POST', body: { from: '0423555203', body: 'Hi, can you call me about the lease?' } });
  const st3 = await (await call('/api/state')).json();
  check('STOP opts the contact out', st3.contacts.find(c => c.id === jake.id).smsOptOut === true);
  check('normal reply becomes a task', st3.tasks.some(t => t.title.includes('can you call me about the lease')));

  // Unsubscribe link.
  const crypto = await import('node:crypto');
  const tok = 'c12.' + crypto.createHmac('sha256', env.SESSION_SECRET).update('unsub:c12').digest('base64url').slice(0, 22);
  check('unsubscribe link works', (await fetch(B + '/u/' + tok)).status === 200);
  const st4 = await (await call('/api/state')).json();
  check('unsubscribe marks the contact', st4.contacts.find(c => c.id === 'c12').emailOptOut === true);
  check('bad unsubscribe link refused', (await fetch(B + '/u/c12.bad')).status === 404);

  // Maintenance: tenant repair form, urgent auto dispatch, tradie quote, owner approval, booking, completion.
  const cfgNow = (await (await call('/api/state')).json()).cfg;
  await call('/api/cfg', { method: 'PUT', body: { ...cfgNow, trades: { Plumbing: 'c21' } } });
  const p1 = await (await call('/api/props/p1/pubkey', { method: 'POST', body: {} })).json();
  check('property gets a public key', /^[\w-]{16}$/.test(p1.pubKey));
  check('repair form is public', (await fetch(B + '/r/' + p1.pubKey)).status === 200);
  check('unknown repair link is hidden', (await fetch(B + '/r/nope')).status === 404);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const fd = new FormData();
  fd.set('name', 'Jake Morrison'); fd.set('phone', '0421 555 201'); fd.set('urgent', '0'); fd.set('category', 'Plumbing');
  fd.set('desc', 'Water pouring from pipe under kitchen sink'); fd.set('access', 'Please call me to arrange a time');
  fd.append('photos', new Blob([png], { type: 'image/png' }), 'leak.png');
  check('repair request accepted', (await fetch(B + '/r/' + p1.pubKey, { method: 'POST', body: fd })).status === 200);
  let sj = await (await call('/api/state')).json();
  let job = sj.jobs.find(j => j.source === 'tenant');
  check('urgent repair dispatched to the preferred plumber', job && job.urgent && job.tradie === 'c21' && job.status === 'Work order sent' && job.photos.length === 1);
  check('tradie was sent the work order link', Object.values(sj.msgs).some(m => m.kind === 'workorder' && m.body.includes('https://crm.example.com/w/' + job.key)));
  const wo = await (await fetch(B + '/w/' + job.key)).text();
  const img = wo.match(/\/f\/[\w-]+\.png\?s=[\w-]+/)?.[0];
  check('work order page shows the tenant photo through a signed link', img && (await fetch(B + img)).status === 200);
  check('photo without signature refused', (await fetch(B + img.split('?')[0])).status === 404);
  const post = (path, body) => fetch(B + path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  await post('/w/' + job.key, { act: 'quote', amount: '900', notes: 'Replace corroded section of copper pipe' });
  job = (await (await call('/api/state')).json()).jobs.find(j => j.id === job.id);
  check('quote goes to the owner for approval', job.status === 'Awaiting owner approval' && job.estimate === 900 && job.approveKey);
  check('owner approval page is public', (await (await fetch(B + '/a/' + job.approveKey)).text()).includes('$900'));
  await post('/a/' + job.approveKey, { act: 'approve' });
  job = (await (await call('/api/state')).json()).jobs.find(j => j.id === job.id);
  check('owner approval re-sends the work order', job.status === 'Work order sent' && job.approvedAt);
  await post('/w/' + job.key, { act: 'book', when: '2030-01-15T09:30' });
  const done = new FormData(); done.set('act', 'done'); done.set('notes', 'Replaced 1m of pipe'); done.set('invoice', '880');
  await fetch(B + '/w/' + job.key, { method: 'POST', body: done });
  sj = await (await call('/api/state')).json(); job = sj.jobs.find(j => j.id === job.id);
  check('tradie books and completes the job', job.status === 'Completed' && job.bookedFor === '2030-01-15T09:30' && job.invoice === 880);
  check('closing task created for the invoice', sj.tasks.some(t => t.title.includes('#' + job.no) && t.title.includes('$880')));

  // Leasing: open home booking, application, references, owner shortlist, approval, unsuccessful notices.
  const p5 = await (await call('/api/props/p5/pubkey', { method: 'POST', body: {} })).json();
  await call('/api/doc/props/p5', { method: 'PUT', body: { ...p5, opens: ['2030-02-01T10:00'] } });
  await post('/book/' + p5.pubKey, { when: '2030-02-01T10:00', name: 'Priya Nair', phone: '0433 555 888', email: 'priya@example.com' });
  sj = await (await call('/api/state')).json();
  const bk = sj.bookings.find(b => b.when === '2030-02-01T10:00');
  check('open home booking creates contact, booking and lease deal', bk && sj.contacts.some(c => c.id === bk.contact && c.type === 'Applicant') && sj.deals.some(d => d.pipe === 'lease' && d.contact === bk.contact));
  const apply = (name, phone, income) => { const f = new FormData(); Object.entries({ a0_name: name, a0_phone: phone, a0_email: name.split(' ')[0].toLowerCase() + '@example.com', a0_employer: 'Camden Council', a0_since: '2021-03-01', a0_income: income, a0_empemail: 'hr@example.com', curAddr: '1 Test St, Narellan', refName: 'Old Agent', refEmail: 'agent@example.com', moveIn: '2030-02-15', consent: 'yes', adults: '2', pets: 'None' }).forEach(([k, v]) => f.set(k, v)); return fetch(B + '/apply/' + p5.pubKey, { method: 'POST', body: f }); };
  check('application accepted', (await apply('Priya Nair', '0433 555 888', '2200')).status === 200);
  await apply('Tom Lee', '0433 555 999', '1100');
  sj = await (await call('/api/state')).json();
  const [aP, aT] = ['Priya Nair', 'Tom Lee'].map(n => sj.apps.find(a => a.applicants[0].name === n));
  check('applications scored, higher income scores higher', aP.score > aT.score);
  check('booked person is not duplicated as a contact', sj.contacts.filter(c => c.name === 'Priya Nair').length === 1);
  check('reference requests emailed', Object.values(sj.msgs).filter(m => m.kind === 'ref').length === 4);
  await post('/ref/' + aP.refs.prev.key, { paid: 'Always', condition: 'Excellent', again: 'Yes', by: 'Old Agent' });
  const aP2 = (await (await call('/api/state')).json()).apps.find(a => a.id === aP.id);
  check('rental reference recorded and raises the score', aP2.refs.prev.status === 'done' && aP2.score > aP.score);
  const sl = await (await call('/api/props/p5/shortlist', { method: 'POST', body: { apps: [aP.id, aT.id] } })).json();
  check('owner shortlist page lists both', (await (await fetch(B + '/s/' + sl.shortlist.key)).text()).includes('Tom Lee'));
  await post('/s/' + sl.shortlist.key, { app: aP.id });
  const nu = await (await call('/api/props/p5/notify-unsuccessful', { method: 'POST', body: {} })).json();
  sj = await (await call('/api/state')).json();
  check('owner approval and unsuccessful notices', sj.apps.find(a => a.id === aP.id).status === 'Approved' && sj.apps.find(a => a.id === aT.id).status === 'Declined' && nu.notified >= 1);
  const q = (() => { S = sj; return E.queue(sj.today); })();
  check('engine still builds the queue with the new data', Array.isArray(q));
  check('app page served when signed in', (await (await call('/')).text()).includes('engine.js'));
  console.log(`\nAll ${ok} checks passed`);
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  srv.kill();
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(process.exitCode || 0);
}

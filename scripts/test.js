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

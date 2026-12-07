// Turns a queue item into a delivered message, and runs the autopilot on a timer.
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { S, put } from './db.js';
import { sendSMS, sendEmail, normPhone } from './providers.js';

vm.runInThisContext(fs.readFileSync(new URL('../public/engine.js', import.meta.url), 'utf8'));
export const E = globalThis.SoleEngine.create(() => S);

const env = process.env;
const SECRET = env.SESSION_SECRET || 'change-me';
export const PUBLIC_URL = (env.PUBLIC_URL || '').replace(/\/$/, '');

// Sydney wall clock, whatever timezone the host runs in.
export function sydney() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, min: +p.minute, dow: p.weekday, stamp: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` };
}
export const nowStamp = () => sydney().stamp;

export function windowCfg() {
  const c = S.cfg || {};
  return {
    start: +(c.sendStart ?? env.SEND_START ?? 8),
    end: +(c.sendEnd ?? env.SEND_END ?? 19),
    sunday: c.sendSunday ?? String(env.SEND_SUNDAY || '').toLowerCase() === 'true',
    autopilot: c.autopilotPaused ? false : true
  };
}
export function inWindow() {
  const w = windowCfg(), t = sydney();
  if (t.dow === 'Sun' && !w.sunday) return false;
  return t.hour >= w.start && t.hour < w.end;
}

export const unsubToken = id => id + '.' + crypto.createHmac('sha256', SECRET).update('unsub:' + id).digest('base64url').slice(0, 22);
export function checkUnsub(tok) {
  const i = String(tok || '').lastIndexOf('.');
  if (i < 1) return null;
  const id = tok.slice(0, i);
  const a = Buffer.from(unsubToken(id)), b = Buffer.from(tok);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? id : null;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function emailHtml(text, unsubUrl) {
  const paras = esc(text).split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`).join('');
  return `<div style="font:15px/1.5 Arial,sans-serif;color:#151217;max-width:600px">${paras}${unsubUrl ? `<p style="margin-top:24px;font-size:12px;color:#777">Sole Real Estate. Don't want these emails? <a href="${esc(unsubUrl)}">Unsubscribe</a>.</p>` : ''}</div>`;
}

// A one-off, event driven message (repair acknowledged, work order, approval request...).
// `to` is a contact record or { name, phone, email }. Prefers SMS; uses email when SMS is not possible.
// Returns the stored record, or null when there was no way to reach them.
export async function notify({ to, ch = 'SMS', body, sub = '', prop = '', job = '', kind = 'event', by = 'Automation' }) {
  if (!to) return null;
  const canSms = to.phone && !to.smsOptOut && normPhone(to.phone);
  const canEmail = to.email && !to.emailOptOut;
  let use = ch === 'Email' ? (canEmail ? 'Email' : canSms ? 'SMS' : null) : (canSms ? 'SMS' : canEmail ? 'Email' : null);
  if (!use) return null;
  const id = 'evt-' + E.uid();
  const base = { id, ch: use, contact: to.id || '', prop, job, kind, body, sub: sub || '', by };
  try {
    const res = use === 'SMS'
      ? await sendSMS(to.phone, body)
      : await sendEmail(to.email, sub || 'Sole Real Estate', body, emailHtml(body, ''));
    const m = put('msgs', { ...base, status: 'sent', at: nowStamp(), provider: res.provider, providerId: res.id, to: res.to, dry: !!res.dry });
    if (to.id) put('log', { id: E.uid(), at: nowStamp(), kind: 'msg', contact: to.id, prop, text: `${res.dry ? 'Test mode, not delivered: ' : ''}${use} to ${to.name}: ${sub || body.slice(0, 70)}` });
    return m;
  } catch (e) {
    put('log', { id: E.uid(), at: nowStamp(), kind: 'error', contact: to.id || '', prop, text: `${use} to ${to.name || 'office'} failed: ${String(e.message || e).slice(0, 200)}` });
    return put('msgs', { ...base, status: 'failed', at: nowStamp(), error: String(e.message || e).slice(0, 300) });
  }
}
export const office = () => ({ name: 'Office', phone: S.cfg.officeMobile || process.env.OFFICE_MOBILE || '', email: S.cfg.officeEmail || process.env.OFFICE_EMAIL || '' });

const inflight = new Set();

// Send one queue item now. `by` is the person (or 'Autopilot'). Returns the stored message record.
export async function deliver(item, body, sub, by) {
  const key = item.key;
  if (inflight.has(key)) throw new Error('Already sending');
  const prev = S.msgs[key];
  if (prev && prev.status !== 'failed') throw new Error('Already ' + prev.status);
  const ch = item.s.ch;
  if (ch !== 'SMS' && ch !== 'Email') throw new Error('Tasks are not sent');
  const c = S.contacts.find(x => x.id === item.contact);
  if (!c) throw new Error('No contact for this message');
  if (ch === 'SMS' && c.smsOptOut) throw new Error(c.name + ' has opted out of SMS');
  if (ch === 'Email' && c.emailOptOut) throw new Error(c.name + ' has unsubscribed from email');
  inflight.add(key);
  const base = { id: key, ch, contact: c.id, prop: item.prop || '', rule: item.r.id, body, sub: sub || '', by, attempts: (prev?.attempts || 0) + 1 };
  try {
    let res;
    if (ch === 'SMS') {
      const text = item.marketing && !/\bSTOP\b/.test(body) ? body + ' Reply STOP to opt out' : body;
      res = await sendSMS(c.phone, text);
    } else {
      const unsub = item.marketing && PUBLIC_URL ? `${PUBLIC_URL}/u/${unsubToken(c.id)}` : '';
      const text = unsub ? body + `\n\n--\nUnsubscribe: ${unsub}` : body;
      res = await sendEmail(c.email, sub || item.r.name, text, emailHtml(body, unsub));
    }
    const m = put('msgs', { ...base, status: 'sent', at: nowStamp(), provider: res.provider, providerId: res.id, to: res.to, dry: !!res.dry, error: '' });
    if (c.lastTouch !== E.today()) put('contacts', { ...c, lastTouch: E.today() });
    put('log', { id: E.uid(), at: nowStamp(), kind: 'msg', contact: c.id, prop: item.prop || '', text: `${res.dry ? 'Test mode, not delivered: ' : ''}${ch} to ${c.name}: ${sub || item.r.name}${by === 'Autopilot' ? ' (autopilot)' : ''}` });
    return m;
  } catch (e) {
    const m = put('msgs', { ...base, status: 'failed', at: nowStamp(), error: String(e.message || e).slice(0, 300) });
    put('log', { id: E.uid(), at: nowStamp(), kind: 'error', contact: c.id, text: `${ch} to ${c.name} failed: ${m.error}` });
    return m;
  } finally {
    inflight.delete(key);
  }
}

const MAX_PER_RUN = +(env.MAX_PER_RUN || 60);
let running = false, lastRun = null;
export const runInfo = () => ({ lastRun, running, inWindow: inWindow(), ...windowCfg() });

// The autopilot: sends every due message from rules set to Autopilot, inside sending hours.
export async function runAutopilot({ force = false } = {}) {
  if (running) return { sent: 0, skipped: 'already running' };
  if (!windowCfg().autopilot) return { sent: 0, skipped: 'autopilot paused' };
  if (!force && !inWindow()) return { sent: 0, skipped: 'outside sending hours' };
  running = true;
  let sent = 0, failed = 0, deferred = 0;
  try {
    const T = sydney().date;
    const q = E.queue(T).filter(i => i.due <= T && i.mode === 'auto' && (i.s.ch === 'SMS' || i.s.ch === 'Email'));
    // One automatic message per contact per day, so a tenant never gets three in one go.
    const touched = new Set(Object.values(S.msgs).filter(m => m.by === 'Autopilot' && m.status === 'sent' && String(m.at).startsWith(T)).map(m => m.contact));
    for (const it of q) {
      if (sent + failed >= MAX_PER_RUN) break;
      if (it.failed) {
        if ((it.failed.attempts || 0) >= 3) continue;
        if (it.failed.at && it.failed.at > sydneyMinus(30)) continue; // wait 30 min between retries
      }
      if (touched.has(it.contact)) { deferred++; continue; }
      const c = S.contacts.find(x => x.id === it.contact);
      if (!c || (it.s.ch === 'SMS' && (c.smsOptOut || !normPhone(c.phone))) || (it.s.ch === 'Email' && (c.emailOptOut || !c.email))) continue;
      const m = await deliver(it, it.body, it.sub, 'Autopilot');
      if (m.status === 'sent') { sent++; touched.add(it.contact); } else failed++;
    }
  } finally {
    running = false;
    lastRun = nowStamp();
  }
  return { sent, failed, deferred };
}
function sydneyMinus(mins) {
  const d = new Date(Date.now() - mins * 60000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function startScheduler() {
  const every = Math.max(1, +(env.RUN_EVERY_MINUTES || 5)) * 60000;
  const tick = () => runAutopilot().then(r => { if (r.sent || r.failed) console.log(new Date().toISOString(), 'autopilot', JSON.stringify(r)); }).catch(e => console.error('autopilot error', e));
  setTimeout(tick, 5000);
  return setInterval(tick, every);
}

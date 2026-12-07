// SMS and email delivery. Every provider is optional; with none set, or DRY_RUN=true, nothing leaves the server.
import nodemailer from 'nodemailer';

const env = process.env;
export const DRY = String(env.DRY_RUN || '').toLowerCase() === 'true';

// Australian numbers to E.164: 0412 345 678 -> +61412345678
export function normPhone(p) {
  let d = String(p || '').replace(/[^\d+]/g, '');
  if (!d) return null;
  if (d.startsWith('+')) return /^\+\d{8,15}$/.test(d) ? d : null;
  if (d.startsWith('61')) d = '+' + d;
  else if (d.startsWith('0')) d = '+61' + d.slice(1);
  else if (d.length === 9 && d.startsWith('4')) d = '+61' + d;
  else return null;
  return /^\+\d{8,15}$/.test(d) ? d : null;
}

const smsProvider = (env.SMS_PROVIDER || '').toLowerCase();
const emailProvider = (env.EMAIL_PROVIDER || '').toLowerCase();
const smsReady = (smsProvider === 'clicksend' && env.CLICKSEND_USERNAME && env.CLICKSEND_API_KEY)
  || (smsProvider === 'twilio' && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && (env.TWILIO_FROM || env.TWILIO_MESSAGING_SERVICE_SID));
const emailReady = env.EMAIL_FROM && ((emailProvider === 'smtp' && env.SMTP_HOST) || (emailProvider === 'resend' && env.RESEND_API_KEY));

export function status() {
  return {
    dry: DRY,
    sms: smsReady ? smsProvider : null,
    email: emailReady ? emailProvider : null,
    smsFrom: env.SMS_FROM || env.TWILIO_FROM || '',
    emailFrom: env.EMAIL_FROM || ''
  };
}

let mailer = null;
function smtp() {
  if (!mailer) {
    const port = +(env.SMTP_PORT || 587);
    mailer = nodemailer.createTransport({
      host: env.SMTP_HOST, port, secure: port === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined
    });
  }
  return mailer;
}

async function readJson(r) { const t = await r.text(); try { return JSON.parse(t); } catch { return { raw: t.slice(0, 300) }; } }

export async function sendSMS(to, body) {
  const num = normPhone(to);
  if (!num) throw new Error('No valid mobile number');
  if (DRY || !smsReady) return { provider: 'test mode', id: 'dry-' + Date.now(), dry: true, to: num };
  if (smsProvider === 'clicksend') {
    const r = await fetch('https://rest.clicksend.com/v3/sms/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(env.CLICKSEND_USERNAME + ':' + env.CLICKSEND_API_KEY).toString('base64') },
      body: JSON.stringify({ messages: [{ source: 'sole-crm', body, to: num, ...(env.SMS_FROM ? { from: env.SMS_FROM } : {}) }] })
    });
    const j = await readJson(r);
    const m = j?.data?.messages?.[0];
    if (!r.ok || !m || m.status !== 'SUCCESS') throw new Error('ClickSend: ' + (m?.status || j?.response_msg || r.status));
    return { provider: 'clicksend', id: m.message_id, to: num };
  }
  const form = new URLSearchParams({ To: num, Body: body });
  if (env.TWILIO_MESSAGING_SERVICE_SID) form.set('MessagingServiceSid', env.TWILIO_MESSAGING_SERVICE_SID); else form.set('From', env.TWILIO_FROM);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(env.TWILIO_ACCOUNT_SID + ':' + env.TWILIO_AUTH_TOKEN).toString('base64') },
    body: form
  });
  const j = await readJson(r);
  if (!r.ok) throw new Error('Twilio: ' + (j?.message || r.status));
  return { provider: 'twilio', id: j.sid, to: num };
}

export async function sendEmail(to, subject, text, html) {
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(to || ''))) throw new Error('No valid email address');
  if (DRY || !emailReady) return { provider: 'test mode', id: 'dry-' + Date.now(), dry: true, to };
  const msg = { from: env.EMAIL_FROM, to, subject, text, html, ...(env.EMAIL_REPLY_TO ? { replyTo: env.EMAIL_REPLY_TO } : {}) };
  if (emailProvider === 'smtp') {
    const info = await smtp().sendMail(msg);
    return { provider: 'smtp', id: info.messageId, to };
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.RESEND_API_KEY },
    body: JSON.stringify({ from: msg.from, to: [to], subject, text, html, ...(msg.replyTo ? { reply_to: msg.replyTo } : {}) })
  });
  const j = await readJson(r);
  if (!r.ok) throw new Error('Resend: ' + (j?.message || r.status));
  return { provider: 'resend', id: j.id, to };
}

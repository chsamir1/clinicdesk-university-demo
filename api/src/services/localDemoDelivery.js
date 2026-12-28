// Local university demo only. No real delivery in normal demo mode unless explicitly configured.
import { env } from '../config/env.js';

const armedAt = Date.parse(process.env.CLINICDESK_DEMO_CONFIRM_AFTER || '');
const email = process.env.CLINICDESK_DEMO_CONFIRM_EMAIL || '';
const phones = (process.env.CLINICDESK_DEMO_CONFIRM_PHONE || '').split(',').map(s => s.trim()).filter(s => /^\+[1-9]\d{7,14}$/.test(s));
const wahaKey = process.env.WAHA_API_KEY || '';

export function isLocalDemoConfirmation(channel, type, recipient, createdAt) {
  if (!env.demoMode || env.isProduction || !env.devOutbox || env.dbName !== 'clinicdesk_local_demo'
      || env.mongoUri !== 'mongodb://local-mongo:27017/clinicdesk_local_demo'
      || !Number.isFinite(armedAt) || !createdAt || !(new Date(createdAt).getTime() >= armedAt)
      || type !== 'booking_confirmation') return false;
  if (channel === 'email') return !!(env.brevoApiKey && env.mailFrom && email && recipient === email && env.mailAllowList.includes(email));
  return channel === 'whatsapp' && !!(wahaKey && phones.includes(recipient));
}

async function post(url, headers, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('Demo provider returned HTTP ' + response.status);
  return response.json();
}

export async function sendLocalDemoEmail(message, html) {
  if (!isLocalDemoConfirmation('email', 'booking_confirmation', message.to, new Date())) throw new Error('Recipient is not approved for demo delivery');
  const data = await post('https://api.brevo.com/v3/smtp/email', {'api-key': env.brevoApiKey, accept:'application/json'}, {
    sender: {email: env.mailFrom, name: env.mailFromName},
    to: [{email: message.to}], subject: message.subject, textContent: message.text,
    htmlContent: html, attachment: message.attachments?.length ? message.attachments : undefined,
    tags: ['clinicdesk-local-demo-confirmation']
  });
  if (!data.messageId) throw new Error('Brevo acceptance not confirmed');
  return String(data.messageId);
}

export async function sendLocalDemoWhatsapp(message) {
  if (!isLocalDemoConfirmation('whatsapp', 'booking_confirmation', message.to, new Date())) throw new Error('Recipient is not approved for demo delivery');
  const data = await post('http://waha:3000/api/sendText', {'X-Api-Key': wahaKey}, {
    session: 'default', chatId: message.to.slice(1) + '@c.us', text: message.text
  });
  if (!data.id) throw new Error('WAHA acceptance not confirmed');
  return typeof data.id === 'string' ? data.id : String(data.id._serialized || '');
}

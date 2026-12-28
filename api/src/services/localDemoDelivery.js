// Local university demo only. No real delivery in normal demo mode unless explicitly configured.
import { env } from '../config/env.js';
import { Appointment } from '../models/index.js';

const armedAt = Date.parse(process.env.CLINICDESK_DEMO_CONFIRM_AFTER || '');
const email = process.env.CLINICDESK_DEMO_CONFIRM_EMAIL || '';
const phones = (process.env.CLINICDESK_DEMO_CONFIRM_PHONE || '').split(',').map(s => s.trim()).filter(s => /^\+[1-9]\d{7,14}$/.test(s));
const wahaKey = process.env.WAHA_API_KEY || '';

// Maximum bounded local demo window (one calendar month, at most 31 days).
const MAX_DEMO_WINDOW_MS = 31 * 24 * 60 * 60 * 1000;
const windowStart=Date.parse(process.env.CLINICDESK_WA_DEMO_WINDOW_START || '');
const windowEnd=Date.parse(process.env.CLINICDESK_WA_DEMO_WINDOW_END || '');
export function temporaryWindowActive(now=Date.now()) {
  return env.demoMode && !env.isProduction && env.devOutbox && env.dbName==='clinicdesk_local_demo'
    && env.mongoUri==='mongodb://local-mongo:27017/clinicdesk_local_demo'
    && Number.isFinite(windowStart) && Number.isFinite(windowEnd)
    && windowEnd>windowStart && windowEnd-windowStart<=MAX_DEMO_WINDOW_MS
    && Number(now)>=windowStart && Number(now)<windowEnd;
}
export function temporaryBookingEligible(recipient, createdAt, consent, now=Date.now()){
  const t=new Date(createdAt).getTime();
  return temporaryWindowActive(now) && consent===true && (/^\+[1-9]\d{7,14}$/.test(recipient)||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))
    && Number.isFinite(t) && t>=windowStart && t<windowEnd;
}
export async function eligibleDemoPhones(){
  if(!temporaryWindowActive())return phones;
  const fresh=await Appointment.distinct('contactPhone',{demoWhatsappConsent:true,status:'booked',createdAt:{$gte:new Date(windowStart),$lt:new Date(windowEnd)}});
  return [...new Set([...phones,...fresh.filter(p=>/^\+[1-9]\d{7,14}$/.test(p))])];
}
export async function eligibleDemoPhoneSince(phone){
  if(phones.includes(phone))return 0;
  if(!temporaryWindowActive())return Infinity;
  const a=await Appointment.findOne({contactPhone:phone,demoWhatsappConsent:true,status:'booked',createdAt:{$gte:new Date(windowStart),$lt:new Date(windowEnd)}}).sort({createdAt:1}).select('createdAt').lean();
  return a?new Date(a.createdAt).getTime():Infinity;
}
const mailStart=Date.parse(process.env.CLINICDESK_EMAIL_WINDOW_START || '');
const mailEnd=Date.parse(process.env.CLINICDESK_EMAIL_WINDOW_END || '');
export function temporaryEmailWindowActive(now=Date.now()){
  return env.demoMode && !env.isProduction && env.devOutbox && env.dbName==='clinicdesk_local_demo'
    && env.mongoUri==='mongodb://local-mongo:27017/clinicdesk_local_demo'
    && Number.isFinite(mailStart)&&Number.isFinite(mailEnd)&&mailEnd>mailStart&&mailEnd-mailStart<=MAX_DEMO_WINDOW_MS
    && Number(now)>=mailStart&&Number(now)<mailEnd;
}
// The booking form explicitly asks for an email for transactional confirmation.
// Do not make Brevo confirmation depend on the separate WhatsApp preference.
export function exactBookingEmailEligible(recipient,createdAt,now=Date.now()){
  const at=new Date(createdAt).getTime();
  return temporaryEmailWindowActive(now)&&typeof recipient==='string'&&recipient.length<=254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)&&Number.isFinite(at)&&at>=mailStart&&at<mailEnd;
}
const cancelStart=Date.parse(process.env.CLINICDESK_CANCEL_WINDOW_START || '');
const cancelEnd=Date.parse(process.env.CLINICDESK_CANCEL_WINDOW_END || '');
export function cancellationWindowActive(now=Date.now()){
  return env.demoMode && !env.isProduction && env.devOutbox && env.dbName==='clinicdesk_local_demo'
    && env.mongoUri==='mongodb://local-mongo:27017/clinicdesk_local_demo'
    && Number.isFinite(cancelStart)&&Number.isFinite(cancelEnd)&&cancelEnd>cancelStart&&cancelEnd-cancelStart<=MAX_DEMO_WINDOW_MS
    && Number(now)>=cancelStart&&Number(now)<cancelEnd;
}
export function cancellationEmailEligible(recipient, createdAt, consent, now=Date.now(),bookingCreatedAt=createdAt){
  const t=new Date(createdAt).getTime();
  return cancellationWindowActive(now)&&Number.isFinite(t)&&t>=cancelStart&&t<cancelEnd
    && !!env.brevoApiKey&&!!env.mailFrom&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)
    && (consent===true || exactBookingEmailEligible(recipient,bookingCreatedAt,now) || (email&&recipient===email&&env.mailAllowList.includes(email)));
}
const otpStart=Date.parse(process.env.CLINICDESK_OTP_WINDOW_START || '');
const otpEnd=Date.parse(process.env.CLINICDESK_OTP_WINDOW_END || '');
export function temporaryOtpWindowActive(now=Date.now()){
  return env.demoMode&&!env.isProduction&&env.devOutbox&&env.dbName==='clinicdesk_local_demo'
    && env.mongoUri==='mongodb://local-mongo:27017/clinicdesk_local_demo'
    && Number.isFinite(otpStart)&&Number.isFinite(otpEnd)&&otpEnd>otpStart&&otpEnd-otpStart<=MAX_DEMO_WINDOW_MS
    && Number(now)>=otpStart&&Number(now)<otpEnd&&!!env.brevoApiKey&&!!env.mailFrom;
}
export function temporaryManualEmailEligible(recipient,createdAt,now=Date.now()){
  const at=new Date(createdAt).getTime();
  return temporaryOtpWindowActive(now)&&typeof recipient==='string'&&recipient.length<=254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)&&Number.isFinite(at)&&at>=otpStart&&at<otpEnd;
}
export function isLocalDemoConfirmation(channel, type, recipient, createdAt, consent=false, bookingCreatedAt=createdAt) {
  if(channel==='email'&&['booking_cancelled','booking_moved'].includes(type)&&temporaryManualEmailEligible(recipient,createdAt))return true;
  if(channel==='email'&&type==='booking_cancelled')return cancellationEmailEligible(recipient,createdAt,consent,Date.now(),bookingCreatedAt);
  if (!env.demoMode || env.isProduction || !env.devOutbox || env.dbName !== 'clinicdesk_local_demo'
      || env.mongoUri !== 'mongodb://local-mongo:27017/clinicdesk_local_demo'
      || !Number.isFinite(armedAt) || !createdAt || !(new Date(createdAt).getTime() >= armedAt)
      || type !== 'booking_confirmation') return false;
  if (channel === 'email') return !!(env.brevoApiKey && env.mailFrom && ((email && recipient === email && env.mailAllowList.includes(email)) || exactBookingEmailEligible(recipient,bookingCreatedAt)));
  return channel === 'whatsapp' && !!(wahaKey && (phones.includes(recipient) || (/^\+[1-9]\d{7,14}$/.test(recipient) && temporaryBookingEligible(recipient,bookingCreatedAt,consent))));
}

async function post(url, headers, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('Demo provider returned HTTP ' + response.status);
  return response.json();
}

export async function sendLocalDemoEmail(message, html) {
  if (!isLocalDemoConfirmation('email', message.deliveryType || 'booking_confirmation', message.to, message.notificationCreatedAt || new Date(), message.demoWhatsappConsent,message.bookingCreatedAt)) throw new Error('Recipient is not approved for demo delivery');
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
  if (!isLocalDemoConfirmation('whatsapp', 'booking_confirmation', message.to, new Date(), message.demoWhatsappConsent, message.bookingCreatedAt)) throw new Error('Recipient is not approved for demo delivery');
  const data = await post('http://waha:3000/api/sendText', {'X-Api-Key': wahaKey}, {
    session: 'default', chatId: message.to.slice(1) + '@c.us', text: message.text
  });
  if (!data.id) throw new Error('WAHA acceptance not confirmed');
  return typeof data.id === 'string' ? data.id : String(data.id._serialized || '');
}

/** Patient route only: OTP requested by a user, exact registered booking email, never in dev outbox. */
export async function sendLocalDemoOtp(message){
  if(!temporaryOtpWindowActive()||typeof message.to!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(message.to))throw new Error('OTP demo delivery not enabled');
  if(!await Appointment.exists({contactEmail:message.to})||!temporaryOtpWindowActive())throw new Error('No eligible booking');
  const result=await post('https://api.brevo.com/v3/smtp/email',{'api-key':env.brevoApiKey,accept:'application/json'},{
    sender:{email:env.mailFrom,name:env.mailFromName},
    to:[{email:message.to}],subject:'Your ClinicDesk verification code',textContent:message.text,htmlContent:message.html,tags:['clinicdesk-demo-otp']
  });
  if(!result.messageId)throw new Error('Brevo acceptance not confirmed');
  return String(result.messageId);
}

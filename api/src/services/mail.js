// Email over the Brevo HTTP API (L-R01). No SMTP and no Gmail.
import { env } from '../config/env.js';
import { Counter } from '../models/index.js';
import { addDays, pktDateString, pktToUtc } from '../utils/time.js';

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

/** Development outbox (MAIL_DEV_OUTBOX=true, never in production). */
export const devOutbox = [];

let transport = brevoTransport;

/** Tests replace the transport to capture messages. */
export function setMailTransport(fn) {
  transport = fn || brevoTransport;
}

export function mailConfigured() {
  return Boolean(env.brevoApiKey && env.mailFrom) || transport !== brevoTransport || devMode();
}

function devMode() {
  return env.devOutbox && !env.isProduction;
}

async function brevoTransport(message) {
  // The local demo never sends real mail, even when a provider key is configured.
  if (devMode()) {
    devOutbox.unshift({ ...message, at: new Date().toISOString() });
    devOutbox.length = Math.min(devOutbox.length, 50);
    return { messageId: `dev-${Date.now()}` };
  }
  if (!env.brevoApiKey || !env.mailFrom) {
    throw new Error('Email is not set up (BREVO_API_KEY or MAIL_FROM is empty).');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(BREVO_URL, {
      method: 'POST',
      headers: { 'api-key': env.brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: env.mailFrom, name: env.mailFromName },
        to: [{ email: message.to }],
        subject: message.subject,
        textContent: message.text,
        htmlContent: message.html,
        attachment: message.attachments?.length ? message.attachments : undefined,
        headers: message.headers,
        tags: message.tags,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Brevo answered ${res.status}: ${body.slice(0, 200)}`);
    }
    const data = await res.json().catch(() => ({}));
    return { messageId: data.messageId || null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Send one email. During tests mail goes only to team-owned addresses
 * (L-R10): when MAIL_ALLOW_LIST is set, other recipients are refused.
 */
export async function sendMail(message) {
  if (env.mailAllowList.length && !(transport === brevoTransport && devMode())) {
    const ok = env.mailAllowList.some((entry) =>
      entry.startsWith('@') ? message.to.endsWith(entry) : message.to === entry,
    );
    if (!ok) throw new Error('Recipient is not on MAIL_ALLOW_LIST.');
  }
  const result = await transport(message);
  await countEmail();
  return result;
}

// ---------- daily email counter (L-R05) ----------

function counterId(now = new Date()) {
  return `email:${pktDateString(now)}`;
}

export async function emailsSentToday(now = new Date()) {
  const doc = await Counter.findById(counterId(now)).lean();
  return doc?.count || 0;
}

async function countEmail(now = new Date()) {
  const day = pktDateString(now);
  await Counter.updateOne(
    { _id: counterId(now) },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: pktToUtc(addDays(day, 3)) } },
    { upsert: true },
  );
}

/** Next day 08:00 PKT: when emails over the daily limit are sent. */
export function nextDayRelease(now = new Date()) {
  return pktToUtc(addDays(pktDateString(now), 1), '08:00');
}

// ---------- simple HTML wrapper for plain-English templates (L-R04) ----------

export function htmlFromText(text, settings) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const linkify = (s) => s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#0E5A57">$1</a>');
  const paras = text
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${linkify(esc(p)).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const footer = [settings?.clinicName, settings?.address, settings?.phone].filter(Boolean).map(esc).join(' &middot; ');
  return `<!doctype html><html><body style="margin:0;background:#F6F5F0">
<div style="max-width:560px;margin:0 auto;padding:20px 16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#172B2B">
<p style="margin:0 0 16px;font-family:Georgia,serif;font-size:20px">${esc(settings?.clinicName || 'ClinicDesk')}</p>
${paras}
<hr style="border:0;border-top:1px solid #CFCDC3;margin:20px 0">
<p style="margin:0;font-size:13px;color:#425654">${footer}</p>
</div></body></html>`;
}

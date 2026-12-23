// Public status page data (Q-R04). Each service is checked with a 3 second
// timeout and the result is cached for 30 seconds. No addresses, keys or error
// details are returned. A tool whose value is still empty shows 'Not installed yet'.
import { env } from '../config/env.js';
import { pingDb } from '../config/db.js';
import { cloudinaryConfigured, files } from './integrations.js';

// Docker services share the university laptop and may start slowly.
const TIMEOUT = env.isProduction ? 3000 : 10000;
const SLOW_MS = 1500;
let cached = null;
let cachedAt = 0;

async function timed(fn) {
  const started = Date.now();
  try {
    const ok = await Promise.race([
      fn(),
      new Promise((resolve) => setTimeout(() => resolve(false), TIMEOUT)),
    ]);
    if (!ok) return 'Down';
    return Date.now() - started > SLOW_MS ? 'Slow' : 'Working';
  } catch {
    return 'Down';
  }
}

async function httpOk(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT) });
  return res.ok;
}

let checkers = null;
/** Tests may replace the checks. */
export function setStatusCheckers(c) {
  checkers = c;
  cached = null;
}

function defaultCheckers() {
  return {
    api: async () => true,
    database: () => pingDb(TIMEOUT),
    email: env.brevoApiKey
      ? () => httpOk('https://api.brevo.com/v3/smtp/templates?limit=1', { 'api-key': env.brevoApiKey, accept: 'application/json' })
      : null,
    files: cloudinaryConfigured() ? () => files().ping() : null,
    chat: env.chatwoot.url ? () => httpOk(`${env.chatwoot.url}/api`) : null,
    automation: env.n8nHealthUrl ? () => httpOk(env.n8nHealthUrl) : null,
    whatsapp: env.whatsappStatusUrl
      ? () => httpOk(env.whatsappStatusUrl, { 'x-api-key': env.n8nWebhookKey })
      : null,
  };
}

const LABELS = {
  api: 'API',
  database: 'Database',
  email: 'Email (Brevo)',
  files: 'Files (Cloudinary)',
  chat: 'Chat inbox (Chatwoot)',
  automation: 'Automation (n8n)',
  whatsapp: 'WhatsApp',
};

export async function serviceStatus() {
  if (cached && Date.now() - cachedAt < 30000) return cached;
  const c = checkers || defaultCheckers();
  const keys = Object.keys(LABELS);
  const states = await Promise.all(keys.map((k) => (c[k] ? timed(c[k]) : Promise.resolve('Not installed yet'))));
  cached = {
    checkedAt: new Date().toISOString(),
    services: keys.map((k, i) => ({ key: k, name: LABELS[k], state: states[i] })),
  };
  cachedAt = Date.now();
  return cached;
}

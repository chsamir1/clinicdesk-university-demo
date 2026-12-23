// All settings come from environment variables (Section 4.4, rule 1 of Section 6.6).
// No address or key is written in code. Empty optional values switch a tool off
// without errors (M-R19).
import dotenv from 'dotenv';

// Local .env files are for development only; tests set their own values.
if (process.env.NODE_ENV !== 'test') dotenv.config({ quiet: true });

const list = (v) =>
  (v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const bool = (v, fallback = false) => {
  if (v === undefined || v === '') return fallback;
  return String(v).toLowerCase() === 'true';
};

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4000),
  appVersion: process.env.APP_VERSION || (process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || '1.0.0',

  mongoUri: process.env.MONGODB_URI || '',
  dbName: process.env.DB_NAME || 'clinicdesk_test',

  jwtSecret: process.env.JWT_SECRET || '',
  cookieSecure: bool(process.env.COOKIE_SECURE, true),
  trustProxy: process.env.TRUST_PROXY || '1',

  corsOrigin: list(process.env.CORS_ORIGIN),
  publicSiteUrl: (process.env.PUBLIC_SITE_URL || '').replace(/\/$/, ''),

  botApiKey: process.env.BOT_API_KEY || '',
  internalApiKey: process.env.INTERNAL_API_KEY || '',
  brevoWebhookSecret: process.env.BREVO_WEBHOOK_SECRET || '',
  linkSigningSecret: process.env.LINK_SIGNING_SECRET || '',

  n8nWhatsappWebhookUrl: process.env.N8N_WHATSAPP_WEBHOOK_URL || '',
  n8nWebhookKey: process.env.N8N_WEBHOOK_KEY || '',
  n8nHealthUrl: process.env.N8N_HEALTH_URL || '',
  whatsappStatusUrl: process.env.WHATSAPP_STATUS_URL || '',

  brevoApiKey: process.env.BREVO_API_KEY || '',
  mailFrom: process.env.MAIL_FROM || '',
  mailFromName: process.env.MAIL_FROM_NAME || 'ClinicDesk',
  mailAllowList: list(process.env.MAIL_ALLOW_LIST),
  devOutbox: bool(process.env.MAIL_DEV_OUTBOX, false),

  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },

  chatwoot: {
    url: (process.env.CHATWOOT_URL || '').replace(/\/$/, ''),
    apiToken: process.env.CHATWOOT_API_TOKEN || '',
    accountId: process.env.CHATWOOT_ACCOUNT_ID || '',
  },

  demoMode: bool(process.env.DEMO_MODE, false),
  otpTtlMinutes: Number(process.env.OTP_TTL_MINUTES || 10),
};

export function assertRequiredEnv() {
  const missing = [];
  if (!env.mongoUri) missing.push('MONGODB_URI');
  if (!env.jwtSecret || env.jwtSecret.length < 32) missing.push('JWT_SECRET (32+ characters)');
  if (!env.linkSigningSecret || env.linkSigningSecret.length < 32)
    missing.push('LINK_SIGNING_SECRET (32+ characters)');
  if (missing.length) {
    throw new Error(`Missing environment values: ${missing.join(', ')}. See .env.example.`);
  }
}

// WhatsApp (through n8n), Cloudinary and Chatwoot. Each one is switched off
// while its environment value is empty (reserved places, Section 6.5).
import crypto from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';

// ---------- WhatsApp through a protected n8n webhook (H-R07) ----------

export function whatsappConfigured() {
  return Boolean(env.n8nWhatsappWebhookUrl && env.n8nWebhookKey);
}

let whatsappTransport = defaultWhatsapp;
export function setWhatsappTransport(fn) {
  whatsappTransport = fn || defaultWhatsapp;
}

async function defaultWhatsapp({ notificationId, phoneE164, text }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(env.n8nWhatsappWebhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': env.n8nWebhookKey },
      body: JSON.stringify({
        notificationId,
        chatId: `${phoneE164.replace('+', '')}@c.us`,
        text,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`n8n answered ${res.status}`);
    return true;
  } finally {
    clearTimeout(timer);
  }
}

export function sendWhatsapp(payload) {
  return whatsappTransport(payload);
}

// ---------- Cloudinary (Module I) ----------

export function cloudinaryConfigured() {
  const c = env.cloudinary;
  return Boolean(c.cloudName && c.apiKey && c.apiSecret);
}

function configure() {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });
}

let fileService = null; // tests may replace it
export function setFileService(svc) {
  fileService = svc;
}

function realFileService() {
  configure();
  return {
    upload(buffer, { folder, resourceType, deliveryType, format }) {
      // Random public IDs: no patient names in file names or URLs (I-R10).
      const publicId = crypto.randomBytes(12).toString('hex');
      return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder,
            public_id: publicId,
            resource_type: resourceType,
            type: deliveryType,
            format,
            overwrite: false,
          },
          (err, result) => (err ? reject(err) : resolve(result)),
        );
        stream.end(buffer);
      });
    },
    destroy(publicId, { resourceType, deliveryType }) {
      return cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
        type: deliveryType,
        invalidate: true,
      });
    },
    signedUrl(publicId, { format, resourceType, deliveryType, expiresAt }) {
      return cloudinary.utils.private_download_url(publicId, format, {
        resource_type: resourceType,
        type: deliveryType,
        expires_at: Math.floor(expiresAt.getTime() / 1000),
        attachment: false,
      });
    },
    photoUrl(publicId, width = 480) {
      return cloudinary.url(publicId, {
        secure: true,
        fetch_format: 'auto',
        quality: 'auto',
        width,
        crop: 'fill',
        gravity: 'face',
      });
    },
    async ping() {
      await cloudinary.api.ping();
      return true;
    },
  };
}

export function files() {
  if (fileService) return fileService;
  if (!cloudinaryConfigured()) return null;
  return realFileService();
}

// ---------- Chatwoot (handoff label and note; optional) ----------

export function chatwootConfigured() {
  const c = env.chatwoot;
  return Boolean(c.url && c.apiToken && c.accountId);
}

export async function chatwootHandoff(conversationId, note) {
  if (!chatwootConfigured() || !conversationId) return false;
  const base = `${env.chatwoot.url}/api/v1/accounts/${env.chatwoot.accountId}/conversations/${encodeURIComponent(conversationId)}`;
  const headers = { 'content-type': 'application/json', api_access_token: env.chatwoot.apiToken };
  const signal = AbortSignal.timeout(6000);
  await fetch(`${base}/labels`, { method: 'POST', headers, body: JSON.stringify({ labels: ['human'] }), signal });
  if (note) {
    await fetch(`${base}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ content: note, message_type: 'outgoing', private: true }),
      signal: AbortSignal.timeout(6000),
    });
  }
  return true;
}

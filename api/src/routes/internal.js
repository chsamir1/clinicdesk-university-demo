// Internal routes called by n8n (Section 10.8), protected by INTERNAL_API_KEY.
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireApiKey } from '../middleware/auth.js';
import { validate, objectId } from '../middleware/validate.js';
import { FileAsset, Notification, Patient } from '../models/index.js';
import { audit } from '../services/core.js';
import { runDue } from '../services/notifications.js';
import { unauthorized } from '../utils/errors.js';
import { safeEqual } from '../utils/misc.js';

export const router = Router();

const internalKey = requireApiKey(() => env.internalApiKey);

export const schemas = {
  result: z.object({ status: z.enum(['sent', 'failed']), reason: z.string().max(200).optional() }).strict(),
  chatMedia: z
    .object({
      conversationId: z.union([z.string().max(40), z.number().int()]),
      publicId: z.string().min(3).max(200),
      url: z.string().url().max(600),
      bytes: z.number().int().min(0).optional(),
      mime: z.string().max(80).optional(),
      resourceType: z.enum(['image', 'video', 'raw']).optional(),
    })
    .strict(),
  brevo: z
    .object({
      event: z.string().max(40),
      email: z.string().max(200).optional(),
      'message-id': z.string().max(200).optional(),
      messageId: z.string().max(200).optional(),
      date: z.string().max(60).optional(),
      reason: z.string().max(300).optional(),
      ts: z.number().optional(),
      tag: z.string().max(80).optional(),
      tags: z.array(z.string().max(80)).optional(),
      id: z.number().optional(),
      subject: z.string().max(300).optional(),
      ts_event: z.number().optional(),
      ts_epoch: z.number().optional(),
      sending_ip: z.string().max(60).optional(),
    })
    .strict(),
};

/** n8n calls this every 30 minutes (H-R04). The API finds what is due. */
router.post('/internal/run-due', internalKey, async (_req, res) => {
  const counts = await runDue(new Date());
  res.json({ ok: true, ...counts });
});

/** Local reminder schedule: only the dedicated fictional database and memory outbox. */
router.post('/internal/run-due-demo', internalKey, async (_req, res) => {
  let localMongo = false;
  try {
    const host = new URL(env.mongoUri).hostname;
    localMongo = ['local-mongo', 'mongo'].includes(host);
  } catch { /* Refuse invalid or remote database addresses. */ }
  if (env.isProduction || !env.demoMode || !env.devOutbox || !localMongo
    || env.dbName !== 'clinicdesk_local_demo' || env.n8nWhatsappWebhookUrl) {
    return res.status(403).json({ error: 'Local demo scheduler is disabled.' });
  }
  const counts = await runDue(new Date());
  return res.json({ ok: true, mode: 'local-outbox-only', ...counts });
});

/** WhatsApp result reported back by n8n after it called WAHA. */
router.post(
  '/internal/notifications/:id/result',
  internalKey,
  validate({ params: z.object({ id: objectId }).strict(), body: schemas.result }),
  async (req, res) => {
    const { status, reason } = req.valid.body;
    const n = await Notification.findByIdAndUpdate(
      req.valid.params.id,
      { $set: { status, reason: reason || '', ...(status === 'sent' ? { sentAt: new Date() } : {}) } },
      { new: true },
    ).lean();
    res.json({ ok: Boolean(n) });
  },
);

/** Record a chat media copy made by n8n (I-R09). */
router.post('/internal/chat-media', internalKey, validate({ body: schemas.chatMedia }), async (req, res) => {
  const b = req.valid.body;
  const doc = await FileAsset.findOneAndUpdate(
    { publicId: b.publicId },
    {
      $setOnInsert: {
        kind: 'chatmedia',
        publicId: b.publicId,
        resourceType: b.resourceType || 'image',
        deliveryType: 'upload',
        url: b.url,
        bytes: b.bytes,
        mime: b.mime,
        chatwootConversationId: String(b.conversationId),
      },
    },
    { upsert: true, new: true },
  ).lean();
  res.status(201).json({ id: String(doc._id) });
});

/**
 * Brevo events (bounce, blocked, spam, unsubscribe) forwarded by n8n (L-R08).
 * Accepts INTERNAL_API_KEY or ?secret=BREVO_WEBHOOK_SECRET.
 */
router.post(
  '/internal/events/brevo',
  (req, res, next) => {
    const secret = req.query?.secret;
    if (env.brevoWebhookSecret && secret && safeEqual(secret, env.brevoWebhookSecret)) return next();
    if (req.get('x-api-key')) return internalKey(req, res, next);
    return next(unauthorized('Missing or wrong webhook secret.', 'BAD_API_KEY'));
  },
  validate({ body: schemas.brevo }),
  async (req, res) => {
    const b = req.valid.body;
    const event = b.event.toLowerCase();
    const email = (b.email || '').toLowerCase();
    const messageId = b['message-id'] || b.messageId || null;
    let patientId = null;
    if (email) {
      const p = await Patient.findOne({ email }).lean();
      patientId = p ? String(p._id) : null;
    }
    if (event === 'unsubscribed' || event === 'unsubscribe') {
      await Patient.updateMany({ email }, { $set: { emailOptIn: false } });
    }
    if (['hard_bounce', 'soft_bounce', 'bounce', 'blocked', 'spam', 'invalid_email', 'complaint'].includes(event) && messageId) {
      await Notification.updateOne(
        { providerMessageId: messageId },
        { $set: { status: 'failed', reason: event === 'hard_bounce' || event === 'soft_bounce' ? 'bounce' : event } },
      );
    }
    await audit(null, `email.${event}`, patientId || '', { messageId });
    res.json({ ok: true, event, patientId });
  },
);

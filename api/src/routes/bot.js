// Bot routes used by the n8n MCP tools (Module J, Section 10.7).
// x-api-key (BOT_API_KEY) on every route; x-session-token where a patient is involved.
// Responses return only allow-listed fields (J-R08): never notes, reports or other patients' data.
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireApiKey } from '../middleware/auth.js';
import { validate, dateStr, emailStr, isoInstant, nameStr, objectId, reasonStr } from '../middleware/validate.js';
import { Appointment, ChatSession, Doctor, Schedule } from '../models/index.js';
import { cancelBooking, createBooking, moveBooking } from '../services/bookings.js';
import { audit, getSettings } from '../services/core.js';
import { chatwootHandoff } from '../services/integrations.js';
import { clinicOpenStatus, describeSchedule, getDay } from '../services/slots.js';
import { AppError, badRequest, forbidden, notFound, serviceDown, unauthorized } from '../utils/errors.js';
import { formatFee, normalizePkMobile, randomToken, REFERENCE_RE, sha256 } from '../utils/misc.js';
import { MINUTE, formatPktDate, formatPktTime, todayPkt } from '../utils/time.js';

export const router = Router();
router.use('/bot', requireApiKey(() => env.botApiKey));

const SESSION_MINUTES = 30;

export const schemas = {
  session: z
    .object({
      channel: z.enum(['web', 'whatsapp']),
      phone: z.string().trim().max(30).optional(),
      chatwootConversationId: z.union([z.string().max(40), z.number().int()]).optional(),
    })
    .strict(),
  availability: z.object({ doctorId: objectId, date: dateStr.optional() }).strict(),
  booking: z
    .object({
      doctorId: objectId,
      start: isoInstant,
      name: nameStr,
      email: emailStr.optional(),
      reason: reasonStr.optional(),
    })
    .strict(),
  move: z.object({ start: isoInstant }).strict(),
  handoff: z.object({ summary: z.string().trim().max(600).optional() }).strict(),
};

// Data routes answer 503 when the bot is switched off (F-T11).
async function requireBotOn(_req, _res, next) {
  const s = await getSettings();
  if (!s.botEnabled) return next(serviceDown('The assistant is switched off.', 'BOT_DISABLED'));
  return next();
}

async function requireSession(req, _res, next) {
  const token = req.get('x-session-token');
  if (!token || token.length > 200) return next(unauthorized('Missing or wrong session token.', 'BAD_SESSION'));
  const session = await ChatSession.findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } }).lean();
  if (!session) return next(unauthorized('Missing or wrong session token.', 'BAD_SESSION'));
  req.chat = session;
  return next();
}

/** Existing bookings can be read or changed only on WhatsApp, where the sender number is known (J-R07). */
function whatsappOnly(req, _res, next) {
  if (req.chat.channel !== 'whatsapp' || !req.chat.phoneE164) {
    return next(
      forbidden(
        'On website chat I cannot read or change bookings. Please use My bookings on the website, or message us on WhatsApp.',
        'WEB_CHAT_READONLY',
      ),
    );
  }
  return next();
}

const bookingOut = (a, doctorName) => ({
  reference: a.reference,
  doctor: doctorName,
  date: formatPktDate(a.startUtc),
  time: formatPktTime(a.startUtc),
  start: new Date(a.startUtc).toISOString(),
  status: a.status,
});

router.get('/bot/status', async (_req, res) => {
  const s = await getSettings();
  res.json({ enabled: Boolean(s.botEnabled) });
});

/** n8n calls this before each agent run with the phone number from Chatwoot data (J-R05). */
router.post('/bot/sessions', validate({ body: schemas.session }), async (req, res) => {
  const b = req.valid.body;
  let phoneE164 = null;
  if (b.phone) {
    phoneE164 = normalizePkMobile(b.phone);
    if (!phoneE164 && b.channel === 'whatsapp') throw badRequest('Please check: phone.', { fields: ['phone'] });
  }
  if (b.channel === 'whatsapp' && !phoneE164) throw badRequest('Please check: phone.', { fields: ['phone'] });
  const token = randomToken(24);
  const expiresAt = new Date(Date.now() + SESSION_MINUTES * MINUTE);
  await ChatSession.create({
    tokenHash: sha256(token),
    channel: b.channel,
    phoneE164,
    chatwootConversationId: b.chatwootConversationId ? String(b.chatwootConversationId) : null,
    expiresAt,
  });
  res.status(201).json({ token, expiresAt, channel: b.channel });
});

router.get('/bot/clinic', requireBotOn, async (_req, res) => {
  const s = await getSettings();
  const status = await clinicOpenStatus();
  res.json({
    name: s.clinicName,
    address: s.address,
    phone: s.phone,
    hours: s.hoursText,
    openNow: status.text,
    bookingRules: `Book at least ${s.leadHours} hours ahead and up to ${s.horizonDays} days ahead. Changes are possible until ${s.cutoffHours} hours before the visit.`,
    faq: (s.faq || []).map((f) => ({ q: f.q, a: f.a })),
  });
});

router.get('/bot/doctors', requireBotOn, async (_req, res) => {
  const doctors = await Doctor.find({ active: true }).sort({ name: 1 }).lean();
  const schedules = await Schedule.find({ doctorId: { $in: doctors.map((d) => d._id) } }).lean();
  res.json({
    doctors: doctors.map((d) => ({
      id: String(d._id),
      name: d.name,
      specialty: d.specialty,
      fee: formatFee(d.feePkr),
      hours: describeSchedule(schedules.filter((s) => String(s.doctorId) === String(d._id))).map((r) => `${r.days} ${r.hours} PKT`),
    })),
  });
});

router.get('/bot/availability', requireBotOn, validate({ query: schemas.availability }), async (req, res) => {
  const doctor = await Doctor.findOne({ _id: req.valid.query.doctorId, active: true }).lean();
  if (!doctor) throw notFound('Doctor not found.');
  const settings = await getSettings();
  const date = req.valid.query.date || todayPkt();
  const day = await getDay(doctor, date, { settings });
  res.json({
    doctor: doctor.name,
    date,
    dayState: day.dayState,
    slots: day.slots
      .filter((s) => s.state === 'free')
      .map((s) => ({ start: s.startUtc.toISOString(), label: formatPktTime(s.startUtc) })),
  });
});

router.post('/bot/bookings', requireBotOn, requireSession, validate({ body: schemas.booking }), async (req, res) => {
  const b = req.valid.body;
  if (!req.chat.phoneE164) {
    throw new AppError(422, 'PHONE_NEEDED', 'I need your mobile number in the chat form before I can book. Please fill it in, or book on the website.');
  }
  if (req.chat.channel === 'web' && !b.email) {
    throw badRequest('Please check: email. An email is needed for website bookings.', { fields: ['email'] });
  }
  const { appt, doctor } = await createBooking(
    { doctorId: b.doctorId, startUtc: b.start, name: b.name, phone: req.chat.phoneE164, email: b.email, reason: b.reason },
    { source: req.chat.channel === 'whatsapp' ? 'whatsapp' : 'web' },
  );
  res.status(201).json(bookingOut(appt, doctor.name));
});

router.get('/bot/my-bookings', requireBotOn, requireSession, whatsappOnly, async (req, res) => {
  const appts = await Appointment.find({ contactPhone: req.chat.phoneE164, status: 'booked', startUtc: { $gt: new Date() } })
    .sort({ startUtc: 1 })
    .limit(10)
    .lean();
  const doctors = new Map((await Doctor.find({ _id: { $in: appts.map((a) => a.doctorId) } }).lean()).map((d) => [String(d._id), d.name]));
  res.json({ bookings: appts.map((a) => bookingOut(a, doctors.get(String(a.doctorId)))) });
});

async function ownByReference(req) {
  const ref = String(req.params.id || '').toUpperCase();
  if (!REFERENCE_RE.test(ref)) throw badRequest('Please check: reference.', { fields: ['reference'] });
  const appt = await Appointment.findOne({ reference: ref, contactPhone: req.chat.phoneE164 }).lean();
  if (!appt) throw notFound('No booking with this reference was found for your number.');
  return appt;
}

router.post('/bot/bookings/:id/cancel', requireBotOn, requireSession, whatsappOnly, async (req, res) => {
  const appt = await ownByReference(req);
  const updated = await cancelBooking(appt, { by: 'patient' });
  const doctor = await Doctor.findById(updated.doctorId).lean();
  res.json(bookingOut(updated, doctor?.name));
});

router.post('/bot/bookings/:id/move', requireBotOn, requireSession, whatsappOnly, validate({ body: schemas.move }), async (req, res) => {
  const appt = await ownByReference(req);
  const updated = await moveBooking(appt, req.valid.body.start, { by: 'patient' });
  const doctor = await Doctor.findById(updated.doctorId).lean();
  res.json(bookingOut(updated, doctor?.name));
});

/** Handoff (J-R10, R-R05): label 'human' and a private note with the patient's own words only. */
router.post('/bot/handoff', requireSession, validate({ body: schemas.handoff }), async (req, res) => {
  const summary = (req.valid.body.summary || '').split(/\s+/).filter(Boolean).slice(0, 60).join(' ');
  await ChatSession.updateOne({ _id: req.chat._id }, { $set: { handedOff: true } });
  let labelled;
  try {
    labelled = await chatwootHandoff(req.chat.chatwootConversationId, summary ? `Handoff summary: ${summary}` : 'Handoff: patient asked for a person.');
  } catch {
    labelled = false;
  }
  await audit(null, 'bot.handoff', req.chat.chatwootConversationId || '', { channel: req.chat.channel });
  res.json({ ok: true, labelled, message: 'A member of staff will reply here soon.' });
});

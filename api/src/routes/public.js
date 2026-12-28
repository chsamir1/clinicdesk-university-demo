// Public routes (Section 10.1 and 10.9): health, clinic, doctors, slots, bookings,
// calendar file, waitlist, unsubscribe and the status page data.
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { pingDb } from '../config/db.js';
import { Appointment, Doctor, Patient, Schedule, Waitlist } from '../models/index.js';
import { validate, dateStr, emailStr, nameStr, objectId, phoneStr, reasonStr, isoInstant } from '../middleware/validate.js';
import { bookingView, createBooking } from '../services/bookings.js';
import { getSettings } from '../services/core.js';
import { buildIcs, calendarLink, checkinToken, readUnsubscribe, verifyCalendar, verifyWaitlistSig } from '../services/links.js';
import { clinicOpenStatus, describeSchedule, getDay, nextFreeSlot } from '../services/slots.js';
import { serviceStatus } from '../services/status.js';
import { files } from '../services/integrations.js';
import { badRequest, notFound, unprocessable } from '../utils/errors.js';
import { formatFee, normalizePkMobile, REFERENCE_RE } from '../utils/misc.js';
import { daysBetween, pktDayEnd, todayPkt } from '../utils/time.js';

export const router = Router();

// ---------- schemas (also used by the OpenAPI file) ----------
export const schemas = {
  doctorsQuery: z.object({ specialty: z.string().trim().max(60).optional() }).strict(),
  slotsQuery: z.object({ date: dateStr, view: z.enum(['free', 'all']).optional() }).strict(),
  bookingBody: z
    .object({
      doctorId: objectId,
      start: isoInstant,
      name: nameStr,
      phone: phoneStr,
      email: emailStr.optional(),
      reason: reasonStr.optional(),
      emailOptIn: z.boolean().optional(),
      whatsappConsent: z.boolean().optional(),
      aiConsent: z.boolean().optional(),
    })
    .strict(),
  waitlistBody: z
    .object({
      doctorId: objectId,
      name: nameStr,
      phone: phoneStr,
      email: emailStr,
      fromDate: dateStr,
      toDate: dateStr,
    })
    .strict(),
};

export function publicDoctor(d, extra = {}) {
  const fileSvc = files();
  const photoUrl = d.photo?.publicId && fileSvc ? fileSvc.photoUrl(d.photo.publicId, 480) : d.photo?.url || null;
  return {
    id: String(d._id),
    name: d.name,
    specialty: d.specialty,
    qualifications: d.qualifications,
    bio: d.bio,
    feePkr: d.feePkr,
    feeText: formatFee(d.feePkr),
    slotMinutes: d.slotMinutes,
    photoUrl,
    photoSrcSet:
      d.photo?.publicId && fileSvc
        ? [240, 480, 720].map((w) => `${fileSvc.photoUrl(d.photo.publicId, w)} ${w}w`).join(', ')
        : null,
    ...extra,
  };
}

function slotOut(s) {
  return { start: s.startUtc.toISOString(), end: s.endUtc.toISOString(), state: s.state };
}

// ---------- health (M-R04) ----------
router.get('/health', async (_req, res) => {
  const ok = await pingDb();
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    db: ok ? 'ok' : 'down',
    time: new Date().toISOString(),
    version: env.appVersion,
  });
});

// ---------- status page data (Q-R04) ----------
router.get('/status', async (_req, res) => {
  res.set('cache-control', 'public, max-age=30');
  res.json(await serviceStatus());
});

// ---------- clinic and home ----------
router.get('/clinic', async (_req, res) => {
  const s = await getSettings();
  res.json({
    name: s.clinicName,
    address: s.address,
    phone: s.phone,
    whatsappNumber: s.whatsappNumber || null,
    hoursText: s.hoursText,
    mapUrl: s.mapUrl || null,
    faq: s.faq || [],
    leadHours: s.leadHours,
    horizonDays: s.horizonDays,
    cutoffHours: s.cutoffHours,
    demoMode: env.demoMode,
  });
});

/** Home page data: open status and each doctor's next free slot with its day ribbon (A-R13). */
router.get('/home', async (_req, res) => {
  const now = new Date();
  const settings = await getSettings();
  const [status, doctors] = await Promise.all([
    clinicOpenStatus(now),
    Doctor.find({ active: true }).sort({ name: 1 }).lean(),
  ]);
  const rows = await Promise.all(
    doctors.map(async (d) => {
      const next = await nextFreeSlot(d, { now, settings });
      let ribbon = null;
      if (next) {
        const day = await getDay(d, next.date, { now, settings });
        ribbon = { date: day.date, slots: day.slots.map(slotOut) };
      }
      return publicDoctor(d, {
        nextFree: next ? { start: next.startUtc.toISOString(), date: next.date } : null,
        ribbon,
      });
    }),
  );
  res.json({
    clinic: { name: settings.clinicName, address: settings.address, phone: settings.phone },
    status: { open: status.open, text: status.text },
    today: todayPkt(now),
    doctors: rows,
  });
});

// ---------- doctors (A-R02, A-R03) ----------
router.get('/doctors', validate({ query: schemas.doctorsQuery }), async (req, res) => {
  const filter = { active: true };
  if (req.valid.query.specialty) filter.specialty = req.valid.query.specialty;
  const [doctors, specialties] = await Promise.all([
    Doctor.find(filter).sort({ name: 1 }).lean(),
    Doctor.distinct('specialty', { active: true }),
  ]);
  res.json({ doctors: doctors.map((d) => publicDoctor(d)), specialties: specialties.sort() });
});

router.get('/doctors/:id', validate({ params: z.object({ id: objectId }).strict() }), async (req, res) => {
  const d = await Doctor.findOne({ _id: req.valid.params.id, active: true }).lean();
  if (!d) throw notFound('Doctor not found.');
  const settings = await getSettings();
  const schedules = await Schedule.find({ doctorId: d._id }).lean();
  const next = await nextFreeSlot(d, { settings });
  res.json(
    publicDoctor(d, {
      hours: describeSchedule(schedules),
      workingWeekdays: [...new Set(schedules.map((s) => s.weekday))].sort(),
      nextFree: next ? { start: next.startUtc.toISOString(), date: next.date } : null,
    }),
  );
});

router.get(
  '/doctors/:id/slots',
  validate({ params: z.object({ id: objectId }).strict(), query: schemas.slotsQuery }),
  async (req, res) => {
    const d = await Doctor.findOne({ _id: req.valid.params.id, active: true }).lean();
    if (!d) throw notFound('Doctor not found.');
    const settings = await getSettings();
    const day = await getDay(d, req.valid.query.date, { settings });
    const all = req.valid.query.view === 'all';
    const slots = all ? day.slots : day.slots.filter((s) => s.state === 'free');
    res.json({ date: day.date, dayState: day.dayState, slots: slots.map(slotOut) });
  },
);

// ---------- bookings (B-R03 to B-R13) ----------
router.post('/bookings', validate({ body: schemas.bookingBody }), async (req, res) => {
  const b = req.valid.body;
  // Email is required on the website (B-R03).
  if (!b.email) throw badRequest('Please check: email.', { fields: ['email'] });
  if (!normalizePkMobile(b.phone)) {
    throw badRequest('Please check: phone. Use a Pakistani mobile number such as 0300 1234567.', { fields: ['phone'] });
  }
  const { appt, doctor } = await createBooking(
    { doctorId: b.doctorId, startUtc: b.start, name: b.name, phone: b.phone, email: b.email, reason: b.reason, whatsappConsent:b.whatsappConsent, aiConsent:b.aiConsent },
    { source: 'web' },
  );
  if (b.emailOptIn) await Patient.updateOne({ _id: appt.patientId }, { $set: { emailOptIn: true } });
  res.status(201).json({
    ...bookingView(appt, doctor),
    calendarUrl: calendarLink(appt.reference),
    qrToken: checkinToken(appt),
  });
});

// ---------- calendar file (P-R01) ----------
router.get(
  '/bookings/:reference/calendar.ics',
  validate({
    params: z.object({ reference: z.string().regex(REFERENCE_RE) }).strict(),
    query: z.object({ exp: z.string().regex(/^\d+$/), sig: z.string().max(100) }).strict(),
  }),
  async (req, res) => {
    const { reference } = req.valid.params;
    if (!verifyCalendar(reference, req.valid.query.exp, req.valid.query.sig)) throw notFound('Link is not valid.');
    const appt = await Appointment.findOne({ reference, status: 'booked' }).lean();
    if (!appt) throw notFound('Booking not found.');
    const [doctor, settings] = await Promise.all([Doctor.findById(appt.doctorId).lean(), getSettings()]);
    res.set('content-type', 'text/calendar; charset=utf-8');
    res.set('content-disposition', `attachment; filename="appointment-${reference}.ics"`);
    res.send(
      buildIcs({
        reference,
        doctorName: doctor?.name,
        startUtc: appt.startUtc,
        endUtc: appt.endUtc,
        clinicName: settings.clinicName,
        address: settings.address,
      }),
    );
  },
);

// ---------- waitlist (P-R02) ----------
router.post('/waitlist', validate({ body: schemas.waitlistBody }), async (req, res) => {
  const b = req.valid.body;
  const phoneE164 = normalizePkMobile(b.phone);
  if (!phoneE164) throw badRequest('Please check: phone.', { fields: ['phone'] });
  const today = todayPkt();
  if (b.fromDate < today) throw badRequest('Please check: fromDate. It cannot be in the past.', { fields: ['fromDate'] });
  const span = daysBetween(b.fromDate, b.toDate);
  if (span < 0 || span > 6) {
    throw badRequest('Please check: toDate. The range is 1 to 7 days.', { fields: ['toDate'] });
  }
  const doctor = await Doctor.findOne({ _id: b.doctorId, active: true }).lean();
  if (!doctor) throw notFound('Doctor not found.');
  const active = await Waitlist.countDocuments({
    phoneE164,
    status: { $in: ['active', 'notified'] },
    toDate: { $gte: today },
  });
  if (active >= 2) {
    throw unprocessable('WAITLIST_LIMIT', 'This phone number already has 2 active waitlist entries.');
  }
  const entry = await Waitlist.create({
    doctorId: doctor._id,
    name: b.name,
    phoneE164,
    email: b.email,
    fromDate: b.fromDate,
    toDate: b.toDate,
    expiresAt: pktDayEnd(b.toDate),
  });
  res.status(201).json({
    id: String(entry._id),
    status: 'active',
    message: `You are on the waitlist for ${doctor.name} from ${b.fromDate} to ${b.toDate}. We will tell you if a slot opens.`,
  });
});

router.delete(
  '/waitlist/:id',
  validate({ params: z.object({ id: objectId }).strict(), query: z.object({ sig: z.string().max(100) }).strict() }),
  async (req, res) => {
    const { id } = req.valid.params;
    if (!verifyWaitlistSig(id, req.valid.query.sig)) throw notFound('Link is not valid.');
    const entry = await Waitlist.findByIdAndUpdate(id, { $set: { status: 'left' } }, { new: true }).lean();
    if (!entry) throw notFound('Waitlist entry not found.');
    res.json({ status: 'left', message: 'You have left the waitlist. You will get no more notices.' });
  },
);

// ---------- unsubscribe (L-R07): honoured at once ----------
router.get(
  '/unsubscribe',
  validate({ query: z.object({ e: z.string().max(400), sig: z.string().max(100) }).strict() }),
  async (req, res) => {
    const email = readUnsubscribe(req.valid.query.e, req.valid.query.sig);
    if (!email) throw notFound('Link is not valid.');
    await Patient.updateMany({ email }, { $set: { emailOptIn: false } });
    res.set('content-type', 'text/html; charset=utf-8');
    res.send(
      '<!doctype html><meta name="viewport" content="width=device-width"><title>Unsubscribed</title>' +
        '<body style="font-family:Arial,sans-serif;background:#F6F5F0;color:#172B2B;padding:32px">' +
        '<h1 style="font-family:Georgia,serif;font-weight:normal">You are unsubscribed</h1>' +
        '<p>You will get no more clinic news emails. Booking emails still arrive.</p></body>',
    );
  },
);

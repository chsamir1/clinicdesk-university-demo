// Admin Panel API (Module F, Section 10.4 and 10.9). Visit notes are never read here (E-R09).
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { adminOnly } from '../middleware/auth.js';
import { validate, dateStr, emailStr, isoInstant, nameStr, objectId, phoneStr, reasonStr, timeStr } from '../middleware/validate.js';
import {
  Appointment,
  AuditLog,
  Campaign,
  DataRequest,
  Doctor,
  FileAsset,
  Notification,
  Patient,
  Schedule,
  Settings,
  TimeOff,
  User,
} from '../models/index.js';
import { bookingView, cancelBooking, createBooking, moveBooking, setStatus } from '../services/bookings.js';
import { audit, clearSettingsCache, getSettings, publishBookingEvent } from '../services/core.js';
import { CHECKIN_EARLY, CHECKIN_LATE, readCheckinToken } from '../services/links.js';
import { queueCampaign, retryNotification } from '../services/notifications.js';
import { buildReport } from '../services/reports.js';
import { whatsappInbox, sendWhatsAppInboxReply } from '../services/whatsappInbox.js';
import { sseStream } from '../services/sse.js';
import { resetDemoData } from '../services/seedData.js';
import { hashPassword, passwordStr } from './auth.js';
import { AppError, badRequest, conflict, forbidden, notFound, unprocessable } from '../utils/errors.js';
import { escapeRegex, formatFee, maskPhone, normalizePkMobile, REFERENCE_RE, toCsv } from '../utils/misc.js';
import {
  addDays,
  formatPktDate,
  formatPktTime,
  pktDayEnd,
  pktDayStart,
  pktTimeString,
  pktToUtc,
  pktWeekStart,
  todayPkt,
} from '../utils/time.js';

export const router = Router();
router.use('/admin', ...adminOnly);
router.get('/admin/whatsapp-inbox', async (_req,res)=>{res.set('Cache-Control','no-store');res.json(await whatsappInbox());});
router.post('/admin/whatsapp-inbox/:conversationId/reply', async (req,res)=>{const input=z.object({text:z.string().trim().min(1).max(500),requestId:z.string().uuid()}).strict().safeParse(req.body);if(!input.success)throw badRequest('Enter a valid reply of up to 500 characters.');res.json(await sendWhatsAppInboxReply(Number(req.params.conversationId),input.data.text,input.data.requestId));});

const idParams = z.object({ id: objectId }).strict();
const slotMinutes = z.union([z.literal(10), z.literal(15), z.literal(20), z.literal(30)], {
  errorMap: () => ({ message: 'must be 10, 15, 20 or 30' }),
});
const fee = z.number({ invalid_type_error: 'must be a whole number' }).int('must be a whole number').min(0, 'cannot be negative').max(1000000);
const page = z.coerce.number().int().min(1).max(10000).optional();

export const schemas = {
  doctor: z
    .object({
      name: nameStr,
      specialty: z.string().trim().min(2).max(60),
      qualifications: z.string().trim().max(300).optional(),
      bio: z.string().trim().max(1000).optional(),
      feePkr: fee,
      slotMinutes,
      active: z.boolean().optional(),
    })
    .strict(),
  schedule: z
    .object({
      rows: z
        .array(z.object({ weekday: z.number().int().min(0).max(6), start: timeStr, end: timeStr }).strict())
        .max(21),
    })
    .strict(),
  timeOff: z
    .object({
      scope: z.enum(['clinic', 'doctor']),
      doctorId: objectId.optional(),
      date: dateStr,
      toDate: dateStr.optional(),
      from: timeStr.optional(),
      to: timeStr.optional(),
      reason: z.string().trim().max(200).optional(),
    })
    .strict(),
  bookingsQuery: z
    .object({
      from: dateStr.optional(),
      to: dateStr.optional(),
      doctorId: objectId.optional(),
      status: z.enum(['booked', 'completed', 'cancelled_by_patient', 'cancelled_by_clinic', 'no_show', 'cancelled']).optional(),
      q: z.string().trim().max(80).optional(),
      sort: z.enum(['start_asc', 'start_desc', 'created_desc']).optional(),
      page,
      attention: z.enum(['true']).optional(),
    })
    .strict(),
  bookingCreate: z
    .object({
      doctorId: objectId,
      start: isoInstant,
      name: nameStr,
      phone: phoneStr,
      email: emailStr.optional(),
      reason: reasonStr.optional(),
    })
    .strict(),
  bookingPatch: z
    .object({
      start: isoInstant.optional(),
      status: z.enum(['completed', 'no_show', 'cancelled_by_clinic', 'cancelled_by_patient', 'booked']).optional(),
      clearAttention: z.literal(true).optional(),
    })
    .strict(),
  settings: z
    .object({
      clinicName: z.string().trim().min(2).max(80),
      address: z.string().trim().max(200),
      phone: z.string().trim().max(30),
      whatsappNumber: z.string().trim().max(20).optional(),
      hoursText: z.string().trim().max(200),
      mapUrl: z.union([z.literal(''), z.string().url().max(500)]).optional(),
      faq: z.array(z.object({ q: z.string().trim().min(2).max(160), a: z.string().trim().min(1).max(600) }).strict()).max(12).optional(),
      leadHours: z.number().int().min(0).max(72),
      horizonDays: z.number().int().min(1).max(180),
      cutoffHours: z.number().int().min(0).max(72),
      reminderHours: z.array(z.number().int().min(1).max(72)).min(1).max(3),
      followUpSendTime: timeStr,
      quietStart: timeStr,
      quietEnd: timeStr,
      emailDailyLimit: z.number().int().min(1).max(100000),
      botEnabled: z.boolean(),
    })
    .strict(),
  userCreate: z
    .object({
      name: nameStr,
      email: emailStr,
      role: z.enum(['admin', 'doctor']),
      doctorId: objectId.optional(),
      password: passwordStr,
    })
    .strict(),
  userPatch: z
    .object({
      name: nameStr.optional(),
      active: z.boolean().optional(),
      password: passwordStr.optional(),
      doctorId: objectId.nullable().optional(),
    })
    .strict(),
  notificationsQuery: z
    .object({
      status: z.enum(['queued', 'sending', 'sent', 'failed', 'skipped']).optional(),
      channel: z.enum(['email', 'whatsapp']).optional(),
      type: z.string().max(40).optional(),
      page,
    })
    .strict(),
  reportQuery: z.object({ from: dateStr, to: dateStr, doctorId: objectId.optional(), table: z.enum(['bookings', 'doctors']).optional() }).strict(),
  campaign: z
    .object({
      subject: z.string().trim().min(3).max(120),
      bodyText: z.string().trim().min(10).max(5000),
      send: z.literal(true),
    })
    .strict(),
  checkin: z
    .object({ token: z.string().max(200).optional(), reference: z.string().trim().toUpperCase().max(20).optional() })
    .strict()
    .refine((v) => v.token || v.reference, 'token or reference is needed'),
  dataRequestPatch: z.object({ status: z.literal('done') }).strict(),
  demoReset: z.object({ confirm: z.literal('RESET') }).strict(),
};

function doctorOut(d) {
  return {
    id: String(d._id),
    name: d.name,
    specialty: d.specialty,
    qualifications: d.qualifications,
    bio: d.bio,
    feePkr: d.feePkr,
    feeText: formatFee(d.feePkr),
    slotMinutes: d.slotMinutes,
    active: d.active,
    photo: d.photo?.url ? { url: d.photo.url } : null,
  };
}

function bookingOut(a, doctor) {
  return {
    ...bookingView(a, doctor),
    patientId: String(a.patientId),
    patientName: a.contactName,
    phone: a.contactPhone,
    email: a.contactEmail,
    reason: a.reason,
    feePkr: a.feePkr,
    needsAttention: a.needsAttention || null,
    createdAt: a.createdAt,
  };
}

async function doctorMap(ids) {
  const list = await Doctor.find({ _id: { $in: [...new Set(ids.map(String))] } }).lean();
  return new Map(list.map((d) => [String(d._id), d]));
}

// ---------- dashboard (F-R01) ----------
router.get('/admin/dashboard', async (_req, res) => {
  const today = todayPkt();
  const tomorrow = addDays(today, 1);
  const weekStart = pktWeekStart(today);
  const notCancelled = { status: { $nin: ['cancelled_by_patient', 'cancelled_by_clinic'] } };
  const [todayList, next7, noShows, failedToday, attention, deletions] = await Promise.all([
    Appointment.find({ ...notCancelled, startUtc: { $gte: pktDayStart(today), $lt: pktDayEnd(today) } }).sort({ startUtc: 1 }).lean(),
    Appointment.countDocuments({ ...notCancelled, startUtc: { $gte: pktDayStart(tomorrow), $lt: pktDayStart(addDays(tomorrow, 7)) } }),
    Appointment.countDocuments({ status: 'no_show', startUtc: { $gte: pktDayStart(weekStart), $lt: pktDayStart(addDays(weekStart, 7)) } }),
    Notification.find({ status: 'failed', lastAttemptAt: { $gte: pktDayStart(today) } }).sort({ lastAttemptAt: -1 }).limit(20).lean(),
    Appointment.find({ status: 'booked', needsAttention: { $ne: null } }).sort({ startUtc: 1 }).limit(50).lean(),
    DataRequest.find({ status: 'open' }).sort({ createdAt: 1 }).lean(),
  ]);
  const doctors = await doctorMap([...todayList, ...attention].map((a) => a.doctorId));
  const needsAttention = [
    ...attention.map((a) => ({
      kind: 'booking',
      id: String(a._id),
      reference: a.reference,
      text: `${a.needsAttention}: ${a.reference}, ${doctors.get(String(a.doctorId))?.name}, ${formatPktDate(a.startUtc)} ${formatPktTime(a.startUtc)}`,
    })),
    ...deletions.map((d) => ({ kind: 'deletion', id: String(d._id), patientId: String(d.patientId), text: 'Patient asked for data deletion' })),
    ...failedToday.map((n) => ({ kind: 'notification', id: String(n._id), text: `Failed ${n.channel} ${n.type.replace(/_/g, ' ')}: ${n.reason || 'no reason given'}` })),
  ];
  res.json({
    date: today,
    figures: {
      today: todayList.length,
      next7Days: next7,
      noShowsThisWeek: noShows,
      failedNotificationsToday: failedToday.length,
      needsAttention: needsAttention.length,
    },
    needsAttention,
    todayBookings: todayList.map((a) => bookingOut(a, doctors.get(String(a.doctorId)))),
  });
});

// ---------- doctors (F-R02, F-R15) ----------
router.get('/admin/doctors', async (_req, res) => {
  const doctors = await Doctor.find().sort({ active: -1, name: 1 }).lean();
  res.json({ doctors: doctors.map(doctorOut) });
});

router.get('/admin/doctors/:id', validate({ params: idParams }), async (req, res) => {
  const d = await Doctor.findById(req.valid.params.id).lean();
  if (!d) throw notFound('Doctor not found.');
  const schedule = await Schedule.find({ doctorId: d._id }).sort({ weekday: 1, start: 1 }).lean();
  res.json({ ...doctorOut(d), schedule: schedule.map((s) => ({ weekday: s.weekday, start: s.start, end: s.end })) });
});

router.post('/admin/doctors', validate({ body: schemas.doctor }), async (req, res) => {
  const d = await Doctor.create({ ...req.valid.body, active: req.valid.body.active ?? true });
  await audit(req.user, 'doctor.created', String(d._id), { name: d.name });
  res.status(201).json(doctorOut(d));
});

router.patch('/admin/doctors/:id', validate({ params: idParams, body: schemas.doctor.partial() }), async (req, res) => {
  const d = await Doctor.findByIdAndUpdate(req.valid.params.id, { $set: req.valid.body }, { new: true, runValidators: true }).lean();
  if (!d) throw notFound('Doctor not found.');
  await audit(req.user, 'doctor.updated', String(d._id), { fields: Object.keys(req.valid.body) });
  res.json(doctorOut(d));
});

router.delete('/admin/doctors/:id', validate({ params: idParams }), async (req, res) => {
  const d = await Doctor.findById(req.valid.params.id).lean();
  if (!d) throw notFound('Doctor not found.');
  if (await Appointment.exists({ doctorId: d._id })) {
    throw conflict('DOCTOR_HAS_BOOKINGS', 'This doctor has bookings and cannot be deleted. Deactivate the doctor instead.');
  }
  await Promise.all([Doctor.deleteOne({ _id: d._id }), Schedule.deleteMany({ doctorId: d._id }), TimeOff.deleteMany({ doctorId: d._id })]);
  await audit(req.user, 'doctor.deleted', String(d._id), { name: d.name });
  res.json({ ok: true });
});

// ---------- schedules (B-R01, F-R03) ----------
router.put('/admin/doctors/:id/schedule', validate({ params: idParams, body: schemas.schedule }), async (req, res) => {
  const d = await Doctor.findById(req.valid.params.id).lean();
  if (!d) throw notFound('Doctor not found.');
  const rows = req.valid.body.rows;
  for (const r of rows) {
    if (r.end <= r.start) throw badRequest('Please check: rows. Each end time must be after its start time.', { fields: ['rows'] });
  }
  for (const wd of [0, 1, 2, 3, 4, 5, 6]) {
    const day = rows.filter((r) => r.weekday === wd).sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < day.length; i += 1) {
      if (day[i].start < day[i - 1].end) throw badRequest('Please check: rows. Times on one day overlap.', { fields: ['rows'] });
    }
  }
  await Schedule.deleteMany({ doctorId: d._id });
  if (rows.length) await Schedule.insertMany(rows.map((r) => ({ ...r, doctorId: d._id })));
  await audit(req.user, 'schedule.changed', String(d._id), { rows: rows.length });
  res.json({ rows });
});

// ---------- holidays and leave (F-R03) ----------
router.get('/admin/time-off', async (_req, res) => {
  const list = await TimeOff.find({ endUtc: { $gt: new Date(Date.now() - 7 * 86400000) } }).sort({ startUtc: 1 }).lean();
  const doctors = await doctorMap(list.filter((t) => t.doctorId).map((t) => t.doctorId));
  res.json({
    timeOff: list.map((t) => ({
      id: String(t._id),
      scope: t.scope,
      doctorId: t.doctorId ? String(t.doctorId) : null,
      doctorName: t.doctorId ? doctors.get(String(t.doctorId))?.name : null,
      startUtc: t.startUtc,
      endUtc: t.endUtc,
      reason: t.reason,
    })),
  });
});

router.post('/admin/time-off', validate({ body: schemas.timeOff }), async (req, res) => {
  const b = req.valid.body;
  if (b.scope === 'doctor' && !b.doctorId) throw badRequest('Please check: doctorId.', { fields: ['doctorId'] });
  const toDate = b.toDate || b.date;
  if (toDate < b.date) throw badRequest('Please check: toDate.', { fields: ['toDate'] });
  const startUtc = pktToUtc(b.date, b.from || '00:00');
  const endUtc = b.to ? pktToUtc(toDate, b.to) : pktToUtc(addDays(toDate, 1), '00:00');
  if (endUtc <= startUtc) throw badRequest('Please check: to.', { fields: ['to'] });
  const t = await TimeOff.create({
    scope: b.scope,
    doctorId: b.scope === 'doctor' ? b.doctorId : null,
    startUtc,
    endUtc,
    reason: b.reason || (b.scope === 'clinic' ? 'Clinic holiday' : 'Doctor leave'),
    createdBy: req.user._id,
  });
  const filter = { status: 'booked', startUtc: { $lt: endUtc }, endUtc: { $gt: startUtc } };
  if (b.scope === 'doctor') filter.doctorId = b.doctorId;
  const affected = await Appointment.updateMany(filter, {
    $set: { needsAttention: b.scope === 'clinic' ? 'Clinic holiday added' : 'Doctor leave added' },
  });
  await audit(req.user, 'schedule.time_off_added', String(t._id), { scope: b.scope, startUtc, endUtc });
  res.status(201).json({ id: String(t._id), startUtc, endUtc, bookingsNeedAttention: affected.modifiedCount });
});

router.delete('/admin/time-off/:id', validate({ params: idParams }), async (req, res) => {
  const t = await TimeOff.findByIdAndDelete(req.valid.params.id).lean();
  if (!t) throw notFound('Time off not found.');
  await audit(req.user, 'schedule.time_off_removed', String(t._id));
  res.json({ ok: true });
});

// ---------- bookings (F-R04, F-R05) ----------
router.get('/admin/bookings', validate({ query: schemas.bookingsQuery }), async (req, res) => {
  const q = req.valid.query;
  const filter = {};
  if (q.from || q.to) {
    filter.startUtc = {};
    if (q.from) filter.startUtc.$gte = pktDayStart(q.from);
    if (q.to) filter.startUtc.$lt = pktDayEnd(q.to);
  }
  if (q.doctorId) filter.doctorId = q.doctorId;
  if (q.status === 'cancelled') filter.status = { $in: ['cancelled_by_patient', 'cancelled_by_clinic'] };
  else if (q.status) filter.status = q.status;
  if (q.attention) filter.needsAttention = { $ne: null };
  if (q.q) {
    const text = q.q.trim();
    const digits = text.replace(/\D/g, '');
    const or = [{ contactName: { $regex: escapeRegex(text), $options: 'i' } }];
    if (/^CD-?/i.test(text) || REFERENCE_RE.test(text.toUpperCase())) {
      or.push({ reference: { $regex: `^${escapeRegex(text.toUpperCase())}` } });
    }
    if (digits.length >= 3) {
      const tail = digits.startsWith('0') ? digits.slice(1) : digits.replace(/^92/, '');
      or.push({ contactPhone: { $regex: escapeRegex(tail) } });
    }
    filter.$or = or;
  }
  const sort = q.sort === 'start_desc' ? { startUtc: -1 } : q.sort === 'created_desc' ? { createdAt: -1 } : { startUtc: 1 };
  const pageNo = q.page || 1;
  const [total, list] = await Promise.all([
    Appointment.countDocuments(filter),
    Appointment.find(filter).sort({ ...sort, _id: 1 }).skip((pageNo - 1) * 20).limit(20).lean(),
  ]);
  const doctors = await doctorMap(list.map((a) => a.doctorId));
  res.json({ total, page: pageNo, pageSize: 20, pages: Math.max(1, Math.ceil(total / 20)), bookings: list.map((a) => bookingOut(a, doctors.get(String(a.doctorId)))) });
});

router.get('/admin/bookings/:id', validate({ params: idParams }), async (req, res) => {
  const a = await Appointment.findById(req.valid.params.id).lean();
  if (!a) throw notFound('Booking not found.');
  const [doctor, files] = await Promise.all([
    Doctor.findById(a.doctorId).lean(),
    FileAsset.find({ kind: 'report', appointmentId: a._id }).sort({ createdAt: -1 }).lean(),
  ]);
  res.json({
    ...bookingOut(a, doctor),
    history: (a.history || []).map((h) => ({ at: h.at, action: h.action, by: h.by, from: h.from, to: h.to })),
    reports: files.map((f) => ({ id: String(f._id), title: f.title || 'Report', bytes: f.bytes, uploadedAt: f.createdAt })),
  });
});

router.post('/admin/bookings', validate({ body: schemas.bookingCreate }), async (req, res) => {
  const b = req.valid.body;
  if (!normalizePkMobile(b.phone)) throw badRequest('Please check: phone.', { fields: ['phone'] });
  const { appt, doctor } = await createBooking(
    { doctorId: b.doctorId, startUtc: b.start, name: b.name, phone: b.phone, email: b.email, reason: b.reason },
    { source: 'admin', actor: req.user },
  );
  await audit(req.user, 'booking.created', appt.reference);
  res.status(201).json(bookingOut(appt, doctor));
});

router.patch('/admin/bookings/:id', validate({ params: idParams, body: schemas.bookingPatch }), async (req, res) => {
  const a = await Appointment.findById(req.valid.params.id).lean();
  if (!a) throw notFound('Booking not found.');
  const b = req.valid.body;
  if (b.start && b.status) throw badRequest('Change either the time or the status, not both.');
  let updated = a;
  if (b.start) {
    updated = await moveBooking(a, b.start, { by: 'clinic', actor: req.user });
    await audit(req.user, 'booking.moved', a.reference, { to: b.start });
  } else if (b.status) {
    if (b.status === 'booked') throw unprocessable('FINAL_STATUS', `This booking is ${a.status.replace(/_/g, ' ')} and cannot change.`);
    updated = b.status === 'cancelled_by_clinic' ? await cancelBooking(a, { by: 'clinic', actor: req.user }) : await setStatus(a, b.status, { actor: req.user });
    await audit(req.user, 'booking.status', a.reference, { status: b.status });
  } else if (b.clearAttention) {
    updated = await Appointment.findByIdAndUpdate(a._id, { $set: { needsAttention: null } }, { new: true }).lean();
  }
  res.json(bookingOut(updated, await Doctor.findById(updated.doctorId).lean()));
});

// ---------- QR check-in (P-R03) ----------
router.post('/admin/checkin', validate({ body: schemas.checkin }), async (req, res) => {
  const now = new Date();
  let appt;
  if (req.valid.body.token) {
    const parsed = readCheckinToken(req.valid.body.token);
    if (!parsed) throw new AppError(400, 'INVALID_QR', 'Invalid QR');
    appt = await Appointment.findById(parsed.appointmentId).lean();
    if (!appt || Math.floor(new Date(appt.startUtc).getTime() / 1000) !== parsed.startSec) {
      throw new AppError(400, 'INVALID_QR', 'Invalid QR');
    }
  } else {
    appt = await Appointment.findOne({ reference: req.valid.body.reference }).lean();
    if (!appt) throw notFound('No booking has this reference.');
  }
  if (appt.status !== 'booked') throw unprocessable('NOT_BOOKED', `This booking is ${appt.status.replace(/_/g, ' ')}.`);
  if (appt.arrivedAt) {
    return res.json({ message: `Already checked in at ${pktTimeString(appt.arrivedAt)}`, arrivedAt: appt.arrivedAt, reference: appt.reference, already: true });
  }
  const start = new Date(appt.startUtc).getTime();
  if (now.getTime() < start - CHECKIN_EARLY) throw unprocessable('TOO_EARLY', 'Too early');
  if (now.getTime() > start + CHECKIN_LATE) throw unprocessable('TOO_LATE', 'Too late');
  const updated = await Appointment.findOneAndUpdate(
    { _id: appt._id, arrivedAt: null },
    { $set: { arrivedAt: now }, $push: { history: { at: now, action: 'checked_in', by: `admin:${req.user._id}` } } },
    { new: true },
  ).lean();
  const final = updated || (await Appointment.findById(appt._id).lean());
  publishBookingEvent('checked_in', final);
  const doctor = await Doctor.findById(final.doctorId, { name: 1 }).lean();
  res.json({
    message: `Checked in at ${pktTimeString(final.arrivedAt)} PKT`,
    arrivedAt: final.arrivedAt,
    reference: final.reference,
    patientName: final.contactName,
    doctorName: doctor?.name,
    start: final.startUtc,
  });
});

// ---------- patients (F-R06, N-R09) ----------
router.get('/admin/patients', validate({ query: z.object({ q: z.string().trim().max(80).optional(), page }).strict() }), async (req, res) => {
  const filter = {};
  if (req.valid.query.q) {
    const t = req.valid.query.q;
    const digits = t.replace(/\D/g, '');
    filter.$or = [{ name: { $regex: escapeRegex(t), $options: 'i' } }, { email: { $regex: escapeRegex(t.toLowerCase()) } }];
    if (digits.length >= 3) filter.$or.push({ phoneE164: { $regex: escapeRegex(digits.replace(/^0/, '')) } });
  }
  const pageNo = req.valid.query.page || 1;
  const [total, list] = await Promise.all([
    Patient.countDocuments(filter),
    Patient.find(filter).sort({ createdAt: -1 }).skip((pageNo - 1) * 20).limit(20).lean(),
  ]);
  const counts = await Appointment.aggregate([
    { $match: { patientId: { $in: list.map((p) => p._id) } } },
    { $group: { _id: '$patientId', n: { $sum: 1 } } },
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({
    total,
    page: pageNo,
    pages: Math.max(1, Math.ceil(total / 20)),
    patients: list.map((p) => ({
      id: String(p._id),
      name: p.name,
      phone: p.anonymised ? null : p.phoneE164,
      email: p.email,
      anonymised: p.anonymised,
      bookings: byId.get(String(p._id)) || 0,
      createdAt: p.createdAt,
    })),
  });
});

router.get('/admin/patients/:id', validate({ params: idParams }), async (req, res) => {
  const p = await Patient.findById(req.valid.params.id).lean();
  if (!p) throw notFound('Patient not found.');
  const appts = await Appointment.find({ patientId: p._id }).sort({ startUtc: -1 }).lean();
  const doctors = await doctorMap(appts.map((a) => a.doctorId));
  const openRequest = await DataRequest.findOne({ patientId: p._id, status: 'open' }).lean();
  res.json({
    id: String(p._id),
    name: p.name,
    phone: p.anonymised ? null : p.phoneE164,
    email: p.email,
    whatsappOptIn: p.whatsappOptIn,
    emailOptIn: p.emailOptIn,
    anonymised: p.anonymised,
    deletionRequest: openRequest ? { id: String(openRequest._id), createdAt: openRequest.createdAt } : null,
    bookings: appts.map((a) => bookingOut(a, doctors.get(String(a.doctorId)))),
  });
});

router.post('/admin/patients/:id/anonymise', validate({ params: idParams }), async (req, res) => {
  const p = await Patient.findById(req.valid.params.id).lean();
  if (!p) throw notFound('Patient not found.');
  const placeholder = `anon-${p._id}`;
  await Patient.updateOne(
    { _id: p._id },
    { $set: { name: 'Anonymised patient', phoneE164: placeholder, email: null, emailOptIn: false, whatsappOptIn: false, anonymised: true } },
  );
  await Appointment.updateMany(
    { patientId: p._id },
    { $set: { contactName: 'Anonymised patient', contactPhone: placeholder, contactEmail: null, reason: '' } },
  );
  await Notification.updateMany({ patientId: p._id, status: { $in: ['queued', 'failed'] } }, { $set: { status: 'skipped', reason: 'patient anonymised' } });
  await audit(req.user, 'patient.anonymised', String(p._id));
  res.json({ ok: true });
});

// ---------- deletion requests (P-R08) ----------
router.get('/admin/data-requests', async (_req, res) => {
  const list = await DataRequest.find().sort({ status: -1, createdAt: 1 }).limit(100).lean();
  const patients = new Map((await Patient.find({ _id: { $in: list.map((d) => d.patientId) } }).lean()).map((p) => [String(p._id), p]));
  res.json({
    requests: list.map((d) => ({
      id: String(d._id),
      patientId: String(d.patientId),
      patientName: patients.get(String(d.patientId))?.name,
      anonymised: Boolean(patients.get(String(d.patientId))?.anonymised),
      type: d.type,
      status: d.status,
      createdAt: d.createdAt,
      closedAt: d.closedAt,
    })),
  });
});

router.patch('/admin/data-requests/:id', validate({ params: idParams, body: schemas.dataRequestPatch }), async (req, res) => {
  const d = await DataRequest.findByIdAndUpdate(
    req.valid.params.id,
    { $set: { status: 'done', closedBy: req.user._id, closedAt: new Date() } },
    { new: true },
  ).lean();
  if (!d) throw notFound('Request not found.');
  await audit(req.user, 'patient.deletion_request_closed', String(d._id), { patientId: String(d.patientId) });
  res.json({ id: String(d._id), status: d.status });
});

// ---------- settings (F-R08) ----------
const SETTINGS_FIELDS = Object.keys(schemas.settings.shape);
function settingsOut(s) {
  const out = {};
  for (const k of SETTINGS_FIELDS) out[k] = s[k];
  out.updatedAt = s.updatedAt;
  return out;
}

router.get('/admin/settings', async (_req, res) => {
  const s = await getSettings({ fresh: true });
  res.json(settingsOut(s));
});

router.put('/admin/settings', validate({ body: schemas.settings }), async (req, res) => {
  const body = { ...req.valid.body };
  if (body.whatsappNumber) {
    const n = normalizePkMobile(body.whatsappNumber);
    if (!n) throw badRequest('Please check: whatsappNumber.', { fields: ['whatsappNumber'] });
    body.whatsappNumber = n;
  }
  const before = await getSettings({ fresh: true });
  const doc = await Settings.findByIdAndUpdate('clinic', { $set: body }, { new: true, upsert: true }).lean();
  clearSettingsCache();
  const changed = Object.keys(body).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(body[k]));
  await audit(req.user, 'settings.changed', 'clinic', { fields: changed });
  res.json(settingsOut(doc));
});

// ---------- users (F-R11, D-R07) ----------
function userOut(u) {
  return { id: String(u._id), name: u.name, email: u.email, role: u.role, doctorId: u.doctorId ? String(u.doctorId) : null, active: u.active, mustChangePassword: u.mustChangePassword, lastLoginAt: u.lastLoginAt };
}

router.get('/admin/users', async (_req, res) => {
  const users = await User.find().sort({ role: 1, name: 1 }).lean();
  res.json({ users: users.map(userOut) });
});

router.post('/admin/users', validate({ body: schemas.userCreate }), async (req, res) => {
  const b = req.valid.body;
  if (b.role === 'doctor') {
    if (!b.doctorId) throw badRequest('Please check: doctorId. A doctor account needs a doctor profile.', { fields: ['doctorId'] });
    if (!(await Doctor.exists({ _id: b.doctorId }))) throw notFound('Doctor not found.');
  }
  if (await User.exists({ email: b.email })) throw conflict('EMAIL_TAKEN', 'An account with this email already exists.');
  const u = await User.create({
    name: b.name,
    email: b.email,
    role: b.role,
    doctorId: b.role === 'doctor' ? b.doctorId : null,
    passwordHash: await hashPassword(b.password),
    mustChangePassword: true,
  });
  await audit(req.user, 'user.created', String(u._id), { email: u.email, role: u.role });
  res.status(201).json(userOut(u));
});

router.patch('/admin/users/:id', validate({ params: idParams, body: schemas.userPatch }), async (req, res) => {
  const u = await User.findById(req.valid.params.id);
  if (!u) throw notFound('User not found.');
  const b = req.valid.body;
  if (String(u._id) === String(req.user._id) && b.active === false) throw forbidden('You cannot deactivate your own account.');
  const changes = [];
  if (b.name !== undefined) { u.name = b.name; changes.push('name'); }
  if (b.doctorId !== undefined) { u.doctorId = b.doctorId; changes.push('doctorId'); }
  if (b.active !== undefined && b.active !== u.active) {
    u.active = b.active;
    u.tokenVersion += 1; // existing sessions stop at the next request (D-R11)
    changes.push(b.active ? 'activated' : 'deactivated');
  }
  if (b.password) {
    u.passwordHash = await hashPassword(b.password);
    u.mustChangePassword = true;
    u.failedLogins = 0;
    u.lockedUntil = null;
    u.tokenVersion += 1;
    changes.push('password_reset');
  }
  await u.save();
  await audit(req.user, 'user.updated', String(u._id), { changes });
  res.json(userOut(u));
});

// ---------- notification log (F-R09) ----------
router.get('/admin/notifications', validate({ query: schemas.notificationsQuery }), async (req, res) => {
  const q = req.valid.query;
  const filter = {};
  if (q.status) filter.status = q.status;
  if (q.channel) filter.channel = q.channel;
  if (q.type) filter.type = q.type;
  const pageNo = q.page || 1;
  const [total, list] = await Promise.all([
    Notification.countDocuments(filter),
    Notification.find(filter).sort({ updatedAt: -1 }).skip((pageNo - 1) * 20).limit(20).lean(),
  ]);
  const appts = new Map((await Appointment.find({ _id: { $in: list.map((n) => n.appointmentId).filter(Boolean) } }, { reference: 1, contactPhone: 1 }).lean()).map((a) => [String(a._id), a]));
  res.json({
    total,
    page: pageNo,
    pages: Math.max(1, Math.ceil(total / 20)),
    notifications: list.map((n) => ({
      id: String(n._id),
      type: n.type,
      channel: n.channel,
      status: n.status,
      reason: n.reason,
      tries: n.tries,
      dueAt: n.dueAt,
      lastAttemptAt: n.lastAttemptAt,
      sentAt: n.sentAt,
      reference: n.appointmentId ? appts.get(String(n.appointmentId))?.reference : null,
      to: n.appointmentId && n.channel === 'whatsapp' ? maskPhone(appts.get(String(n.appointmentId))?.contactPhone) : null,
    })),
  });
});

router.post('/admin/notifications/:id/retry', validate({ params: idParams }), async (req, res) => {
  const n = await retryNotification(req.valid.params.id);
  if (!n) throw unprocessable('NOT_RETRYABLE', 'Only failed or skipped notices can be retried.');
  await audit(req.user, 'notification.retry', String(n._id));
  res.json({ id: String(n._id), status: n.status });
});

// ---------- audit log (F-R10) ----------
router.get('/admin/audit', validate({ query: z.object({ page, action: z.string().max(60).optional() }).strict() }), async (req, res) => {
  const pageNo = req.valid.query.page || 1;
  const filter = req.valid.query.action ? { action: { $regex: `^${escapeRegex(req.valid.query.action)}` } } : {};
  const [total, list] = await Promise.all([
    AuditLog.countDocuments(filter),
    AuditLog.find(filter).sort({ at: -1 }).skip((pageNo - 1) * 30).limit(30).lean(),
  ]);
  res.json({ total, page: pageNo, pages: Math.max(1, Math.ceil(total / 30)), entries: list.map((e) => ({ id: String(e._id), at: e.at, actor: e.actorLabel, action: e.action, target: e.target, meta: e.meta })) });
});

// ---------- reports and CSV (Module G) ----------
router.get('/admin/reports', validate({ query: schemas.reportQuery }), async (req, res) => {
  const { from, to, doctorId } = req.valid.query;
  res.json(await buildReport({ from, to, doctorId }));
});

router.get('/admin/reports.csv', validate({ query: schemas.reportQuery }), async (req, res) => {
  const { from, to, doctorId, table = 'bookings' } = req.valid.query;
  const report = await buildReport({ from, to, doctorId, includeNotifications: false });
  let rows;
  if (table === 'doctors') {
    rows = [['Doctor', 'Booked', 'Completed', 'No-show', 'Cancelled', 'Total']];
    for (const d of report.perDoctor) rows.push([d.name, d.booked, d.completed, d.no_show, d.cancelled, d.total]);
  } else {
    const filter = { startUtc: { $gte: pktDayStart(from), $lt: pktDayEnd(to) } };
    if (doctorId) filter.doctorId = new mongoose.Types.ObjectId(doctorId);
    const list = await Appointment.find(filter).sort({ startUtc: 1 }).lean();
    const doctors = await doctorMap(list.map((a) => a.doctorId));
    // No visit notes column (G-R08).
    rows = [['Reference', 'Date', 'Time (PKT)', 'Doctor', 'Patient', 'Phone', 'Status', 'Source', 'Fee (PKR, recorded)']];
    for (const a of list) {
      rows.push([a.reference, formatPktDate(a.startUtc), formatPktTime(a.startUtc, false), doctors.get(String(a.doctorId))?.name, a.contactName, a.contactPhone, a.status, a.source, a.feePkr]);
    }
  }
  await audit(req.user, 'report.csv_export', `${from}..${to}`, { table, rows: rows.length - 1 });
  res.set('content-type', 'text/csv; charset=utf-8');
  res.set('content-disposition', `attachment; filename="clinicdesk-${table}-${from}-to-${to}.csv"`);
  res.send(toCsv(rows));
});

// ---------- campaigns (L-R06) ----------
router.get('/admin/campaigns', async (_req, res) => {
  const [list, audience] = await Promise.all([
    Campaign.find().sort({ createdAt: -1 }).limit(50).lean(),
    Patient.countDocuments({ emailOptIn: true, anonymised: false, email: { $ne: null } }),
  ]);
  res.json({ audience, campaigns: list.map((c) => ({ id: String(c._id), subject: c.subject, audienceCount: c.audienceCount, status: c.status, createdAt: c.createdAt })) });
});

router.post('/admin/campaigns', validate({ body: schemas.campaign }), async (req, res) => {
  const patients = await Patient.find({ emailOptIn: true, anonymised: false, email: { $ne: null } }).lean();
  const campaign = await Campaign.create({ subject: req.valid.body.subject, bodyText: req.valid.body.bodyText, audienceCount: patients.length, createdBy: req.user._id, status: 'sending' });
  const queued = await queueCampaign(campaign, patients);
  await Campaign.updateOne({ _id: campaign._id }, { $set: { status: 'sent' } });
  await audit(req.user, 'campaign.sent', String(campaign._id), { audience: patients.length });
  res.status(201).json({ id: String(campaign._id), audienceCount: patients.length, queued });
});

// ---------- command palette search (P-R06) ----------
router.get('/admin/search', validate({ query: z.object({ q: z.string().trim().min(2).max(60) }).strict() }), async (req, res) => {
  const t = req.valid.query.q;
  const digits = t.replace(/\D/g, '');
  const or = [{ contactName: { $regex: escapeRegex(t), $options: 'i' } }, { reference: { $regex: `^${escapeRegex(t.toUpperCase())}` } }];
  if (digits.length >= 3) or.push({ contactPhone: { $regex: escapeRegex(digits.replace(/^0/, '')) } });
  const list = await Appointment.find({ $or: or }).sort({ startUtc: -1 }).limit(8).lean();
  const doctors = await doctorMap(list.map((a) => a.doctorId));
  res.json({ results: list.map((a) => bookingOut(a, doctors.get(String(a.doctorId)))) });
});

// ---------- live updates (P-R04) ----------
router.get('/admin/events', (req, res) => {
  sseStream(req, res, () => true);
});

// ---------- demo reset (P-R09) ----------
// When DEMO_MODE is not 'true' the route answers exactly like a route that does
// not exist (404). It refuses any database except clinicdesk_demo.
router.post('/admin/demo/reset', async (req, res, next) => {
  if (!env.demoMode) return next(notFound('Not found.'));
  if (env.dbName !== 'clinicdesk_demo') {
    return next(forbidden('Demo reset works only on the clinicdesk_demo database.', 'WRONG_DATABASE'));
  }
  const parsed = schemas.demoReset.safeParse(req.body || {});
  if (!parsed.success) return next(badRequest('Please type RESET to confirm.', { fields: ['confirm'] }));
  const result = await resetDemoData();
  await audit(req.user, 'demo.reset', env.dbName, result);
  return res.json({ ok: true, ...result });
});

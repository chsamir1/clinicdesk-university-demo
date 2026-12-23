// Doctor Panel API (Module E, Section 10.5). Every query is filtered by the
// doctor ID from the session, never by a value sent in the request (D-R05).
import { Router } from 'express';
import { z } from 'zod';
import { doctorOnly } from '../middleware/auth.js';
import { validate, dateStr, objectId, timeStr } from '../middleware/validate.js';
import { Appointment, Doctor, FileAsset, Patient, TimeOff, Visit } from '../models/index.js';
import { setStatus } from '../services/bookings.js';
import { audit, getSettings } from '../services/core.js';
import { getDay } from '../services/slots.js';
import { buildReport } from '../services/reports.js';
import { sseStream } from '../services/sse.js';
import { badRequest, notFound } from '../utils/errors.js';
import {
  addDays,
  daysBetween,
  pktDayEnd,
  pktDayStart,
  pktToUtc,
  pktWeekStart,
  todayPkt,
} from '../utils/time.js';

export const router = Router();
router.use('/doctor', ...doctorOnly);

const ignoredDoctorId = { doctorId: z.string().optional() }; // accepted and ignored (D-T06, G-T10)

export const schemas = {
  dayQuery: z.object({ date: dateStr.optional(), ...ignoredDoctorId }).strict(),
  outcome: z.object({ status: z.enum(['completed', 'no_show']) }).strict(),
  visit: z
    .object({
      notes: z.string().max(2000, 'must be 2000 characters or fewer').optional(),
      followUpDate: dateStr.nullable().optional(),
      followUpMessage: z.string().trim().max(160, 'must be 160 characters or fewer').optional(),
    })
    .strict(),
  timeOff: z
    .object({
      date: dateStr,
      toDate: dateStr.optional(),
      from: timeStr.optional(),
      to: timeStr.optional(),
      reason: z.string().trim().max(200).optional(),
    })
    .strict(),
  reportQuery: z.object({ from: dateStr, to: dateStr, ...ignoredDoctorId }).strict(),
};

const myDoctorId = (req) => req.user.doctorId;

async function ownAppointment(req) {
  const appt = await Appointment.findOne({ _id: req.valid.params.id, doctorId: myDoctorId(req) }).lean();
  if (!appt) throw notFound('Appointment not found.');
  return appt;
}

function row(a) {
  return {
    id: String(a._id),
    reference: a.reference,
    start: a.startUtc,
    end: a.endUtc,
    status: a.status,
    patientName: a.contactName,
    reason: a.reason,
    arrivedAt: a.arrivedAt,
    source: a.source,
  };
}

// ---------- day view (E-R01, E-R02) ----------
router.get('/doctor/day', validate({ query: schemas.dayQuery }), async (req, res) => {
  const date = req.valid.query.date || todayPkt();
  const doctor = await Doctor.findById(myDoctorId(req)).lean();
  const settings = await getSettings();
  const appts = await Appointment.find({
    doctorId: myDoctorId(req),
    startUtc: { $gte: pktDayStart(date), $lt: pktDayEnd(date) },
  })
    .sort({ startUtc: 1 })
    .lean();
  const day = await getDay(doctor, date, { settings, ignoreLead: true });
  const waiting = appts
    .filter((a) => a.arrivedAt && a.status === 'booked')
    .sort((a, b) => new Date(a.arrivedAt) - new Date(b.arrivedAt));
  res.json({
    date,
    doctor: { id: String(doctor._id), name: doctor.name },
    appointments: appts.map(row),
    waiting: waiting.map(row),
    ribbon: day.slots.map((s) => {
      const a = appts.find((x) => new Date(x.startUtc).getTime() === s.startUtc.getTime() && x.status === 'booked');
      return { start: s.startUtc, end: s.endUtc, state: s.state, patientName: a ? a.contactName : null };
    }),
  });
});

// ---------- appointment detail with own earlier visits (E-R03) ----------
router.get('/doctor/appointments/:id', validate({ params: z.object({ id: objectId }).strict() }), async (req, res) => {
  const appt = await ownAppointment(req);
  const [patient, visit, earlier, reports] = await Promise.all([
    Patient.findById(appt.patientId).lean(),
    Visit.findOne({ appointmentId: appt._id, doctorId: myDoctorId(req) }).lean(),
    Appointment.find({
      doctorId: myDoctorId(req),
      patientId: appt.patientId,
      startUtc: { $lt: appt.startUtc },
      status: { $in: ['completed', 'no_show'] },
    })
      .sort({ startUtc: -1 })
      .limit(20)
      .lean(),
    FileAsset.find({ kind: 'report', appointmentId: appt._id }).lean(),
  ]);
  const earlierVisits = await Visit.find({
    appointmentId: { $in: earlier.map((a) => a._id) },
    doctorId: myDoctorId(req),
  }).lean();
  const notesByAppt = new Map(earlierVisits.map((v) => [String(v.appointmentId), v]));
  res.json({
    ...row(appt),
    patient: { name: patient?.name || appt.contactName, phone: appt.contactPhone },
    visit: visit
      ? {
          notes: visit.notes,
          followUpDate: visit.followUpDate,
          followUpMessage: visit.followUpMessage,
          followUpStatus: visit.followUpStatus,
          updatedAt: visit.updatedAt,
        }
      : null,
    earlierVisits: earlier.map((a) => ({
      ...row(a),
      notes: notesByAppt.get(String(a._id))?.notes || '',
    })),
    reports: reports.map((f) => ({ id: String(f._id), title: f.title || 'Report', linkUrl: `/api/files/${f._id}/link` })),
  });
});

// ---------- outcome (E-R04) ----------
router.patch(
  '/doctor/appointments/:id/outcome',
  validate({ params: z.object({ id: objectId }).strict(), body: schemas.outcome }),
  async (req, res) => {
    const appt = await ownAppointment(req);
    const updated = await setStatus(appt, req.valid.body.status, { actor: req.user });
    res.json(row(updated));
  },
);

// ---------- notes and follow-up (E-R05, E-R06) ----------
router.put(
  '/doctor/appointments/:id/visit',
  validate({ params: z.object({ id: objectId }).strict(), body: schemas.visit }),
  async (req, res) => {
    const appt = await ownAppointment(req);
    const body = req.valid.body;
    const set = {};
    if (body.notes !== undefined) set.notes = body.notes;
    if (body.followUpDate !== undefined) {
      if (body.followUpDate === null) {
        set.followUpDate = null;
        set.followUpMessage = '';
        set.followUpStatus = 'cancelled';
      } else {
        const today = todayPkt();
        const ahead = daysBetween(today, body.followUpDate);
        if (ahead < 1 || ahead > 365) {
          throw badRequest('Please check: followUpDate. It must be 1 to 365 days in the future.', {
            fields: ['followUpDate'],
          });
        }
        set.followUpDate = body.followUpDate;
        set.followUpStatus = 'pending';
      }
    }
    if (body.followUpMessage !== undefined && body.followUpDate !== null) set.followUpMessage = body.followUpMessage;
    const visit = await Visit.findOneAndUpdate(
      { appointmentId: appt._id },
      { $set: set, $setOnInsert: { doctorId: appt.doctorId, patientId: appt.patientId } },
      { upsert: true, new: true, runValidators: true },
    ).lean();
    // The audit entry records that notes changed, never their text.
    await audit(req.user, 'visit.saved', appt.reference, {
      followUpDate: visit.followUpDate || null,
      notesLength: (visit.notes || '').length,
    });
    res.json({
      notes: visit.notes,
      followUpDate: visit.followUpDate,
      followUpMessage: visit.followUpMessage,
      followUpStatus: visit.followUpStatus,
      updatedAt: visit.updatedAt,
    });
  },
);

// ---------- block time (E-R07) ----------
router.post('/doctor/time-off', validate({ body: schemas.timeOff }), async (req, res) => {
  const b = req.valid.body;
  const toDate = b.toDate || b.date;
  if (toDate < b.date) throw badRequest('Please check: toDate.', { fields: ['toDate'] });
  if (daysBetween(b.date, toDate) > 60) throw badRequest('Please check: toDate. At most 60 days.', { fields: ['toDate'] });
  const startUtc = pktToUtc(b.date, b.from || '00:00');
  const endUtc = b.to ? pktToUtc(toDate, b.to) : pktToUtc(addDays(toDate, 1), '00:00');
  if (endUtc <= startUtc) throw badRequest('Please check: to. The end must be after the start.', { fields: ['to'] });
  const block = await TimeOff.create({
    scope: 'doctor',
    doctorId: myDoctorId(req),
    startUtc,
    endUtc,
    reason: b.reason || 'Blocked by doctor',
    createdBy: req.user._id,
  });
  // Existing bookings are listed for the admin, not cancelled (E-R07).
  const affected = await Appointment.updateMany(
    { doctorId: myDoctorId(req), status: 'booked', startUtc: { $lt: endUtc }, endUtc: { $gt: startUtc } },
    { $set: { needsAttention: 'Doctor blocked this time' } },
  );
  await audit(req.user, 'schedule.time_off_added', String(block._id), { startUtc, endUtc });
  res.status(201).json({ id: String(block._id), startUtc, endUtc, bookingsNeedAttention: affected.modifiedCount });
});

router.get('/doctor/time-off', async (req, res) => {
  const blocks = await TimeOff.find({ scope: 'doctor', doctorId: myDoctorId(req), endUtc: { $gt: new Date() } })
    .sort({ startUtc: 1 })
    .lean();
  res.json({ timeOff: blocks.map((t) => ({ id: String(t._id), startUtc: t.startUtc, endUtc: t.endUtc, reason: t.reason })) });
});

// ---------- summary counts (E-R11) ----------
router.get('/doctor/summary', async (req, res) => {
  const today = todayPkt();
  const weekStart = pktWeekStart(today);
  const base = { doctorId: myDoctorId(req), status: { $nin: ['cancelled_by_patient', 'cancelled_by_clinic'] } };
  const [todayCount, weekCount, waitingCount] = await Promise.all([
    Appointment.countDocuments({ ...base, startUtc: { $gte: pktDayStart(today), $lt: pktDayEnd(today) } }),
    Appointment.countDocuments({ ...base, startUtc: { $gte: pktDayStart(weekStart), $lt: pktDayStart(addDays(weekStart, 7)) } }),
    Appointment.countDocuments({
      doctorId: myDoctorId(req),
      status: 'booked',
      arrivedAt: { $ne: null },
      startUtc: { $gte: pktDayStart(today), $lt: pktDayEnd(today) },
    }),
  ]);
  res.json({ today: todayCount, thisWeek: weekCount, waitingNow: waitingCount, weekStart });
});

// ---------- own reports (G-R09) ----------
router.get('/doctor/reports', validate({ query: schemas.reportQuery }), async (req, res) => {
  res.json(await buildReport({ ...req.valid.query, doctorId: myDoctorId(req), includeNotifications: false }));
});

// ---------- command palette search: own patients only (P-R06) ----------
router.get('/doctor/search', validate({ query: z.object({ q: z.string().trim().min(2).max(60) }).strict() }), async (req, res) => {
  const q = req.valid.query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const appts = await Appointment.find({
    doctorId: myDoctorId(req),
    $or: [{ contactName: { $regex: q, $options: 'i' } }, { reference: { $regex: `^${q}`, $options: 'i' } }],
  })
    .sort({ startUtc: -1 })
    .limit(10)
    .lean();
  res.json({ results: appts.map(row) });
});

// ---------- live updates, own appointments only (P-R04) ----------
router.get('/doctor/events', (req, res) => {
  sseStream(req, res, (event) => event.doctorId === String(myDoctorId(req)));
});

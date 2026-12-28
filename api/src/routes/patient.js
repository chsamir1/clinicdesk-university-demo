// Patient self-service with a one-time code (Module C, Section 10.2) and
// own-data download and deletion requests (P-R08).
import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { clearPatientSession, requirePatient, setPatientSession } from '../middleware/auth.js';
import { validate, emailStr, isoInstant, objectId } from '../middleware/validate.js';
import { Appointment, DataRequest, Doctor, FileAsset, OtpCode, Patient } from '../models/index.js';
import { bookingView, cancelBooking, moveBooking } from '../services/bookings.js';
import { audit, getSettings } from '../services/core.js';
import { calendarLink, checkinToken } from '../services/links.js';
import { htmlFromText, sendMail } from '../services/mail.js';
import { temporaryOtpWindowActive, sendLocalDemoOtp } from '../services/localDemoDelivery.js';
import { notFound, tooMany, unauthorized } from '../utils/errors.js';
import { hmac } from '../utils/misc.js';
import { HOUR, MINUTE } from '../utils/time.js';

export const router = Router();

export const CODE_SENT_MESSAGE = 'If this email has bookings, a code was sent.';
const WRONG_CODE = 'Code is wrong or has expired.';
const MAX_REQUESTS_PER_HOUR = 3;
const MAX_TRIES = 5;

export const schemas = {
  requestCode: z.object({ email: emailStr }).strict(),
  verifyCode: z.object({ email: emailStr, code: z.string().regex(/^\d{6}$/, 'must be 6 digits') }).strict(),
  move: z.object({ start: isoInstant }).strict(),
  preferences: z.object({ whatsappOptIn: z.boolean().optional(), emailOptIn: z.boolean().optional() }).strict(),
  dataRequest: z.object({ type: z.literal('deletion') }).strict(),
};

/** Codes are stored only as a keyed hash (C-R02). */
const codeHash = (email, code) => hmac(env.jwtSecret, `${email}:${code}`);

router.post('/patient/request-code', validate({ body: schemas.requestCode }), async (req, res) => {
  const { email } = req.valid.body;
  const now = new Date();
  const recent = await OtpCode.countDocuments({ email, createdAt: { $gt: new Date(now.getTime() - HOUR) } });
  if (recent >= MAX_REQUESTS_PER_HOUR) {
    throw tooMany('Too many code requests. Please wait an hour and try again.');
  }
  // 6 digits from a secure random generator (C-R02).
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const otpRecord=await OtpCode.create({
    email,
    codeHash: codeHash(email, code),
    expiresAt: new Date(now.getTime() + env.otpTtlMinutes * MINUTE),
  });
  const hasBookings = await Appointment.exists({ contactEmail: email });
  if (hasBookings) {
    const settings = await getSettings();
    const text = `Your ${settings.clinicName} code is ${code}.\n\nIt works once and stops working in ${env.otpTtlMinutes} minutes. If you did not ask for it, you can ignore this email.`;
    try {
      if(temporaryOtpWindowActive()){
        const messageId=await sendLocalDemoOtp({to:email,text,html:htmlFromText(text,settings)});
        await OtpCode.updateOne({_id:otpRecord._id},{$set:{deliveryStatus:"sent",providerMessageId:messageId}});
      } else await sendMail({
        to: email,
        subject: `Your code: ${code}`,
        text,
        html: htmlFromText(text, settings),
        tags: ['otp'],
      });
    } catch {
      // The answer must be identical either way (C-R03); never log OTP or address.
      if(temporaryOtpWindowActive())await OtpCode.updateOne({_id:otpRecord._id},{$set:{deliveryStatus:"failed"}}).catch(()=>{});
    }
  }
  res.json({ message: CODE_SENT_MESSAGE });
});

router.post('/patient/verify-code', validate({ body: schemas.verifyCode }), async (req, res) => {
  const { email, code } = req.valid.body;
  const now = new Date();
  const otp = await OtpCode.findOne({ email, usedAt: null }).sort({ createdAt: -1 });
  if (!otp || otp.expiresAt <= now) throw unauthorized(WRONG_CODE, 'BAD_CODE');
  if (otp.attempts >= MAX_TRIES) {
    throw tooMany('Too many wrong tries. Please wait and ask for a new code.');
  }
  if (otp.codeHash !== codeHash(email, code)) {
    await OtpCode.updateOne({ _id: otp._id }, { $inc: { attempts: 1 } });
    throw unauthorized(WRONG_CODE, 'BAD_CODE');
  }
  const used = await OtpCode.findOneAndUpdate({ _id: otp._id, usedAt: null }, { $set: { usedAt: now } });
  if (!used) throw unauthorized(WRONG_CODE, 'BAD_CODE');
  setPatientSession(res, email);
  res.json({ ok: true, email, sessionMinutes: 30 });
});

router.post('/patient/logout', (_req, res) => {
  clearPatientSession(res);
  res.json({ ok: true });
});

// ---------- own bookings (C-R06, C-R09) ----------

async function ownBooking(req) {
  const appt = await Appointment.findOne({ _id: req.valid.params.id, contactEmail: req.patient.email }).lean();
  if (!appt) throw notFound('Booking not found.');
  return appt;
}

router.get('/me/bookings', requirePatient, async (req, res) => {
  const now = new Date();
  const appts = await Appointment.find({ contactEmail: req.patient.email }).sort({ startUtc: 1 }).lean();
  const doctors = new Map(
    (await Doctor.find({ _id: { $in: appts.map((a) => a.doctorId) } }).lean()).map((d) => [String(d._id), d]),
  );
  const settings = await getSettings();
  const out = appts.map((a) => {
    const v = bookingView(a, doctors.get(String(a.doctorId)));
    const changeable = a.status === 'booked' && new Date(a.startUtc).getTime() - settings.cutoffHours * HOUR > now.getTime();
    return {
      ...v,
      reason: a.reason,
      changeable,
      calendarUrl: a.status === 'booked' ? calendarLink(a.reference) : null,
      qrToken: a.status === 'booked' ? checkinToken(a) : null,
    };
  });
  const upcoming = out.filter((b) => b.status === 'booked' && new Date(b.end) > now);
  const past = out.filter((b) => !(b.status === 'booked' && new Date(b.end) > now)).reverse();
  const patient = await Patient.findOne({ email: req.patient.email }).sort({ updatedAt: -1 }).lean();
  res.json({
    email: req.patient.email,
    cutoffHours: settings.cutoffHours,
    clinicPhone: settings.phone,
    preferences: patient
      ? { whatsappOptIn: patient.whatsappOptIn, emailOptIn: patient.emailOptIn }
      : { whatsappOptIn: true, emailOptIn: false },
    upcoming,
    past,
  });
});

router.get('/me/bookings/:id', requirePatient, validate({ params: z.object({ id: objectId }).strict() }), async (req, res) => {
  const appt = await ownBooking(req);
  const doctor = await Doctor.findById(appt.doctorId).lean();
  res.json(bookingView(appt, doctor));
});

router.post(
  '/me/bookings/:id/cancel',
  requirePatient,
  validate({ params: z.object({ id: objectId }).strict() }),
  async (req, res) => {
    const appt = await ownBooking(req);
    const updated = await cancelBooking(appt, { by: 'patient' });
    res.json(bookingView(updated, await Doctor.findById(updated.doctorId).lean()));
  },
);

router.post(
  '/me/bookings/:id/move',
  requirePatient,
  validate({ params: z.object({ id: objectId }).strict(), body: schemas.move }),
  async (req, res) => {
    const appt = await ownBooking(req);
    const updated = await moveBooking(appt, req.valid.body.start, { by: 'patient' });
    res.json(bookingView(updated, await Doctor.findById(updated.doctorId).lean()));
  },
);

// ---------- preferences (C-R08) ----------
router.patch('/me/preferences', requirePatient, validate({ body: schemas.preferences }), async (req, res) => {
  const appts = await Appointment.find({ contactEmail: req.patient.email }, { patientId: 1 }).lean();
  const ids = [...new Set(appts.map((a) => String(a.patientId)))];
  const set = {};
  if (req.valid.body.whatsappOptIn !== undefined) set.whatsappOptIn = req.valid.body.whatsappOptIn;
  if (req.valid.body.emailOptIn !== undefined) set.emailOptIn = req.valid.body.emailOptIn;
  if (ids.length && Object.keys(set).length) await Patient.updateMany({ _id: { $in: ids } }, { $set: set });
  res.json({ ok: true, ...set });
});

// ---------- reports of own bookings (C-R07) ----------
router.get('/me/reports', requirePatient, async (req, res) => {
  const appts = await Appointment.find({ contactEmail: req.patient.email }).lean();
  const byId = new Map(appts.map((a) => [String(a._id), a]));
  const reports = await FileAsset.find({ kind: 'report', appointmentId: { $in: appts.map((a) => a._id) } })
    .sort({ createdAt: -1 })
    .lean();
  res.json({
    reports: reports.map((f) => {
      const a = byId.get(String(f.appointmentId));
      return {
        id: String(f._id),
        title: f.title || 'Visit report',
        reference: a?.reference,
        visitDate: a ? new Date(a.startUtc).toISOString() : null,
        uploadedAt: f.createdAt,
        linkUrl: `/api/files/${f._id}/link`,
      };
    }),
  });
});

// ---------- own data download and deletion request (P-R08) ----------
router.get('/me/data', requirePatient, async (req, res) => {
  const appts = await Appointment.find({ contactEmail: req.patient.email }).sort({ startUtc: 1 }).lean();
  const patients = await Patient.find({ _id: { $in: appts.map((a) => a.patientId) } }).lean();
  const doctors = new Map(
    (await Doctor.find({ _id: { $in: appts.map((a) => a.doctorId) } }).lean()).map((d) => [String(d._id), d.name]),
  );
  await audit({ role: 'patient', email: req.patient.email }, 'patient.data_download', req.patient.email);
  res.set('content-disposition', 'attachment; filename="my-clinic-data.json"');
  res.json({
    exportedAt: new Date().toISOString(),
    email: req.patient.email,
    patients: patients.map((p) => ({
      name: p.name,
      phone: p.phoneE164,
      email: p.email,
      preferences: { whatsappOptIn: p.whatsappOptIn, emailOptIn: p.emailOptIn },
      createdAt: p.createdAt,
    })),
    bookings: appts.map((a) => ({
      reference: a.reference,
      doctor: doctors.get(String(a.doctorId)) || null,
      start: a.startUtc,
      end: a.endUtc,
      status: a.status,
      source: a.source,
      reason: a.reason,
      createdAt: a.createdAt,
    })),
  });
});

router.post('/me/data-requests', requirePatient, validate({ body: schemas.dataRequest }), async (req, res) => {
  const appt = await Appointment.findOne({ contactEmail: req.patient.email }).sort({ createdAt: -1 }).lean();
  if (!appt) throw notFound('No records were found for this email.');
  const existing = await DataRequest.findOne({ patientId: appt.patientId, status: 'open' }).lean();
  const request = existing || (await DataRequest.create({ patientId: appt.patientId, type: 'deletion' }));
  await audit({ role: 'patient', email: req.patient.email }, 'patient.deletion_request', String(request._id));
  res.status(existing ? 200 : 201).json({ id: String(request._id), status: 'open', message: 'Request received' });
});

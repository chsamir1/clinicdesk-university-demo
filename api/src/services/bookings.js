// Booking engine (Module B): create, move, cancel and status changes.
import { Appointment, Doctor, Patient } from '../models/index.js';
import {
  AppError,
  isDuplicateKey,
  notFound,
  slotTaken,
  unprocessable,
} from '../utils/errors.js';
import { makeReference, normalizePkMobile } from '../utils/misc.js';
import { DAY, HOUR, MINUTE } from '../utils/time.js';
import { getSettings, publishBookingEvent } from './core.js';
import { notifyAppointment, notifyWaitlist } from './notifications.js';
import { slotKey, slotOnGrid } from './slots.js';

const FINAL = new Set(['completed', 'cancelled_by_patient', 'cancelled_by_clinic', 'no_show']);
export const MAX_ACTIVE_PER_PHONE = 3;

/** Lead time and horizon (B-R06). Admin bookings may skip the lead time for walk-ins. */
function checkWindow(startUtc, settings, now, { skipLead = false } = {}) {
  const start = new Date(startUtc).getTime();
  if (start <= now.getTime()) {
    throw unprocessable('SLOT_IN_PAST', 'This time has already passed. Please choose another.');
  }
  if (!skipLead && start < now.getTime() + settings.leadHours * HOUR) {
    throw unprocessable(
      'TOO_SOON',
      `Online bookings must be made at least ${settings.leadHours} hours ahead. Please choose a later time or phone the clinic.`,
    );
  }
  if (start > now.getTime() + settings.horizonDays * DAY) {
    throw unprocessable('TOO_FAR', `Bookings can be made up to ${settings.horizonDays} days ahead.`);
  }
}

async function activeDoctor(doctorId) {
  const doctor = await Doctor.findById(doctorId).lean();
  if (!doctor || !doctor.active) throw notFound('Doctor not found.');
  return doctor;
}

/** The same phone number reuses one patient record (B-R15). */
async function upsertPatient({ name, phoneE164, email }) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const patient = await Patient.findOneAndUpdate(
        { phoneE164 },
        { $setOnInsert: { name, phoneE164, email: email || null } },
        { upsert: true, new: true },
      ).lean();
      if (email && !patient.email) {
        await Patient.updateOne({ _id: patient._id }, { $set: { email } });
        patient.email = email;
      }
      return patient;
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
    }
  }
  throw new AppError(500, 'PATIENT_SAVE_FAILED', 'Could not save the patient. Please try again.');
}

/**
 * Create a booking. Only one active booking can exist per doctor and slot:
 * the unique activeSlotKey index decides races (B-R04).
 */
export async function createBooking(input, { now = new Date(), source = 'web', actor = null } = {}) {
  const settings = await getSettings();
  const doctor = await activeDoctor(input.doctorId);
  const startUtc = new Date(input.startUtc);
  checkWindow(startUtc, settings, now, { skipLead: source === 'admin' });

  const slot = await slotOnGrid(doctor, startUtc);
  if (!slot) throw unprocessable('SLOT_UNAVAILABLE', 'This time is not available. Please choose another.');

  const phoneE164 = normalizePkMobile(input.phone);
  if (!phoneE164) throw new AppError(400, 'INVALID_INPUT', 'Please check: phone.', { fields: ['phone'] });

  const active = await Appointment.countDocuments({
    contactPhone: phoneE164,
    status: 'booked',
    startUtc: { $gt: now },
  });
  if (active >= MAX_ACTIVE_PER_PHONE) {
    throw unprocessable(
      'BOOKING_LIMIT',
      `This phone number already has ${MAX_ACTIVE_PER_PHONE} upcoming bookings. Please cancel one first or phone the clinic.`,
    );
  }

  const patient = await upsertPatient({ name: input.name, phoneE164, email: input.email });
  let appt;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      appt = await Appointment.create({
        reference: makeReference(),
        doctorId: doctor._id,
        patientId: patient._id,
        startUtc,
        endUtc: new Date(startUtc.getTime() + doctor.slotMinutes * MINUTE),
        activeSlotKey: slotKey(doctor._id, startUtc),
        status: 'booked',
        source,
        reason: input.reason || '',
        contactName: input.name,
        contactPhone: phoneE164,
        contactEmail: input.email || null,
        ...(typeof input.whatsappConsent === 'boolean' ? { demoWhatsappConsent: input.whatsappConsent } : {}),
        demoAiConsent: input.aiConsent === true,
        feePkr: doctor.feePkr,
        history: [{ at: now, action: 'created', by: actor ? `${actor.role}:${actor._id}` : source }],
      });
      break;
    } catch (err) {
      if (isDuplicateKey(err, 'activeSlotKey')) throw slotTaken();
      if (isDuplicateKey(err, 'reference')) continue;
      throw err;
    }
  }
  if (!appt) throw new AppError(500, 'REFERENCE_FAILED', 'Could not create a reference. Please try again.');

  publishBookingEvent('created', appt);
  await notifyAppointment('booking_confirmation', appt.toObject(), { stamp: 'created' }).catch(() => {});
  return { appt: appt.toObject(), doctor };
}

/** Patients may change a booking only until the cutoff (B-R08). */
function checkCutoff(appt, settings, now) {
  const cutoff = new Date(appt.startUtc).getTime() - settings.cutoffHours * HOUR;
  if (now.getTime() > cutoff) {
    const phone = settings.phone ? ` on ${settings.phone}` : '';
    throw unprocessable(
      'PAST_CUTOFF',
      `It is too late to change this booking online. Please phone the clinic${phone}.`,
    );
  }
}

export async function cancelBooking(appt, { by = 'patient', actor = null, now = new Date() } = {}) {
  const settings = await getSettings();
  if (appt.status !== 'booked') {
    throw unprocessable('BAD_STATUS', 'Only a booked appointment can be cancelled.');
  }
  if (by === 'patient') checkCutoff(appt, settings, now);
  const status = by === 'clinic' ? 'cancelled_by_clinic' : 'cancelled_by_patient';
  const updated = await Appointment.findOneAndUpdate(
    { _id: appt._id, status: 'booked', startUtc: appt.startUtc, doctorId: appt.doctorId },
    {
      $set: { status, needsAttention: null },
      $unset: { activeSlotKey: 1 }, // the slot is free again at once (B-R10)
      $push: { history: { at: now, action: 'cancelled', by: actor ? `${actor.role}:${actor._id}` : by } },
    },
    { new: true },
  ).lean();
  if (!updated) throw unprocessable('BAD_STATUS', 'Only a booked appointment can be cancelled.');
  publishBookingEvent('cancelled', updated);
  await notifyAppointment('booking_cancelled', updated, { stamp: 'cancelled' }).catch(() => {});
  await notifyWaitlist(updated.doctorId, updated.startUtc, { now }).catch(() => {});
  return updated;
}

export async function moveBooking(appt, newStartInput, { by = 'patient', actor = null, now = new Date(), newDoctorId = appt.doctorId } = {}) {
  const settings = await getSettings();
  if (appt.status !== 'booked') throw unprocessable('BAD_STATUS', 'Only a booked appointment can be moved.');
  if (by === 'patient') checkCutoff(appt, settings, now);
  const doctor = await activeDoctor(newDoctorId);
  const newStart = new Date(newStartInput);
  if (String(doctor._id) === String(appt.doctorId) && newStart.getTime() === new Date(appt.startUtc).getTime()) {
    throw unprocessable('SAME_TIME', 'The booking is already at this time.');
  }
  checkWindow(newStart, settings, now, { skipLead: by === 'clinic' });
  const slot = await slotOnGrid(doctor, newStart);
  if (!slot) throw unprocessable('SLOT_UNAVAILABLE', 'This time is not available. Please choose another.');

  const oldStart = appt.startUtc;
  let updated;
  try {
    updated = await Appointment.findOneAndUpdate(
      { _id: appt._id, status: 'booked', startUtc: appt.startUtc, doctorId: appt.doctorId },
      {
        $set: {
          doctorId: doctor._id,
          feePkr: String(doctor._id) === String(appt.doctorId) ? appt.feePkr : doctor.feePkr,
          startUtc: newStart,
          endUtc: new Date(newStart.getTime() + doctor.slotMinutes * MINUTE),
          activeSlotKey: slotKey(doctor._id, newStart),
          needsAttention: null,
          arrivedAt: null,
        },
        $push: {
          history: { at: now, action: String(doctor._id) === String(appt.doctorId) ? 'moved' : 'doctor_changed', by: actor ? `${actor.role}:${actor._id}` : by, from: oldStart, to: newStart, fromDoctorId: appt.doctorId, toDoctorId: doctor._id },
        },
      },
      { new: true },
    ).lean();
  } catch (err) {
    if (isDuplicateKey(err, 'activeSlotKey')) throw slotTaken();
    throw err;
  }
  if (!updated) throw unprocessable('BAD_STATUS', 'Only a booked appointment can be moved.');
  publishBookingEvent('moved', updated);
  await notifyAppointment('booking_moved', updated, { stamp: newStart.toISOString() }).catch(() => {});
  await notifyWaitlist(appt.doctorId, oldStart, { now }).catch(() => {});
  return updated;
}

/**
 * Status changes (B-R09): booked to any other status; nothing leaves a final
 * status. completed and no_show only after the start time (E-R04).
 */
export async function setStatus(appt, status, { actor = null, now = new Date() } = {}) {
  if (FINAL.has(appt.status)) {
    throw unprocessable('FINAL_STATUS', `This booking is ${appt.status.replace(/_/g, ' ')} and cannot change.`);
  }
  if (status === appt.status) throw unprocessable('SAME_STATUS', 'The booking already has this status.');
  if (status === 'cancelled_by_clinic') return cancelBooking(appt, { by: 'clinic', actor, now });
  if (status === 'cancelled_by_patient') return cancelBooking(appt, { by: 'patient-via-staff', actor, now });
  if (status === 'completed' || status === 'no_show') {
    if (new Date(appt.startUtc).getTime() > now.getTime()) {
      throw unprocessable('NOT_STARTED', 'Visit has not started yet.');
    }
    const updated = await Appointment.findOneAndUpdate(
      { _id: appt._id, status: 'booked', startUtc: appt.startUtc },
      {
        $set: { status, needsAttention: null },
        $push: { history: { at: now, action: status, by: actor ? `${actor.role}:${actor._id}` : 'system' } },
      },
      { new: true },
    ).lean();
    if (!updated) throw unprocessable('BAD_STATUS', 'This booking changed. Please reload.');
    publishBookingEvent('status', updated);
    return updated;
  }
  throw unprocessable('BAD_STATUS', 'This status change is not allowed.');
}

/** Public view of a booking (no notes, no internal fields). */
export function bookingView(appt, doctor) {
  return {
    id: String(appt._id),
    reference: appt.reference,
    doctor: doctor ? { id: String(doctor._id), name: doctor.name, specialty: doctor.specialty } : undefined,
    start: new Date(appt.startUtc).toISOString(),
    end: new Date(appt.endUtc).toISOString(),
    status: appt.status,
    source: appt.source,
    arrivedAt: appt.arrivedAt ? new Date(appt.arrivedAt).toISOString() : null,
  };
}

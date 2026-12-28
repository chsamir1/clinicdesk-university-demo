// Notifications, reminders and follow-ups (Module H). Every attempt is logged
// without the message body (H-R06). A unique dedupeKey stops duplicates (H-R05).
import QRCode from 'qrcode';
import { env } from '../config/env.js';
import {
  Appointment,
  Campaign,
  Doctor,
  FileAsset,
  Notification,
  Patient,
  Visit,
  Waitlist,
} from '../models/index.js';
import { isDuplicateKey } from '../utils/errors.js';
import { maskPhonesInText } from '../utils/misc.js';
import {
  HOUR,
  MINUTE,
  addDays,
  applyQuietHours,
  formatDateStr,
  formatPktDate,
  formatPktTime,
  pktDateString,
  pktToUtc,
} from '../utils/time.js';
import { getSettings } from './core.js';
import { calendarLink, checkinToken, unsubscribeLink, waitlistLeaveLink } from './links.js';
import { emailsSentToday, htmlFromText, nextDayRelease, sendMail } from './mail.js';
import { sendWhatsapp, whatsappConfigured } from './integrations.js';
import { isLocalDemoConfirmation, sendLocalDemoEmail, sendLocalDemoWhatsapp, temporaryWindowActive } from './localDemoDelivery.js';

export const MAX_TRIES = 3;
export const RETRY_GAP = 30 * MINUTE;

/** Types that are held during quiet hours on every channel (H-R13). */
const SCHEDULED_TYPES = new Set(['reminder', 'follow_up', 'waitlist_open', 'campaign']);

const site = () => env.publicSiteUrl || '';

// ---------- time rules (unit tested: H-T06, H-T07) ----------

/** Reminder times for a booking: dueAt = start - h, sendAt = dueAt held by quiet hours. */
export function reminderSchedule(startUtc, settings) {
  const start = new Date(startUtc).getTime();
  return (settings.reminderHours || [24, 2]).map((h) => {
    const dueAt = new Date(start - h * HOUR);
    const sendAt = applyQuietHours(dueAt, settings.quietStart, settings.quietEnd);
    return { hours: h, dueAt, sendAt };
  });
}

/** Follow-up message time: followUpSendTime PKT on the day before the follow-up date (H-R03). */
export function followUpSendAt(followUpDate, settings) {
  const at = pktToUtc(addDays(followUpDate, -1), settings.followUpSendTime || '09:00');
  return applyQuietHours(at, settings.quietStart, settings.quietEnd);
}

function sendTimeFor(type, channel, now, settings) {
  if (SCHEDULED_TYPES.has(type) || channel === 'whatsapp') {
    return applyQuietHours(now, settings.quietStart, settings.quietEnd);
  }
  return now;
}

// ---------- creating records ----------

async function insertOne(doc) {
  try {
    return await Notification.create(doc);
  } catch (err) {
    if (isDuplicateKey(err, 'dedupeKey')) return null;
    throw err;
  }
}

/**
 * Create one record per channel. WhatsApp is 'skipped' when the patient opted
 * out (H-R11) or n8n is not installed yet (H-R09).
 */
async function createForChannels({ type, keyBase, base, email, phone, whatsappOptIn, dueAt, settings, demoWhatsappConsent=false, bookingCreatedAt }) {
  const created = [];
  if (email) {
    const doc = await insertOne({
      ...base,
      type,
      channel: 'email',
      dedupeKey: `${type}:email:${keyBase}`,
      dueAt: dueAt || sendTimeFor(type, 'email', new Date(), settings),
    });
    if (doc) created.push(doc);
  }
  if (phone) {
    let status = 'queued';
    let reason = '';
    if (whatsappOptIn === false) {
      status = 'skipped';
      reason = 'opt-out';
    } else if (!whatsappConfigured() && !isLocalDemoConfirmation('whatsapp', type, phone, new Date(), demoWhatsappConsent, bookingCreatedAt)) {
      status = 'skipped';
      reason = 'n8n not installed';
    }
    const doc = await insertOne({
      ...base,
      type,
      channel: 'whatsapp',
      dedupeKey: `${type}:whatsapp:${keyBase}`,
      dueAt: dueAt || sendTimeFor(type, 'whatsapp', new Date(), settings),
      status,
      reason,
    });
    if (doc) created.push(doc);
  }
  return created;
}

/** Event notices for one booking: confirmation, cancelled, moved, report ready. */
export async function notifyAppointment(type, appt, { stamp, fileId = null, dispatchNow = true } = {}) {
  const settings = await getSettings();
  const patient = await Patient.findById(appt.patientId).lean();
  if (patient?.anonymised) return [];
  const created = await createForChannels({
    type,
    keyBase: `${appt._id}:${stamp || 'once'}`,
    base: { appointmentId: appt._id, patientId: appt.patientId, fileId },
    email: appt.contactEmail,
    phone: appt.contactPhone,
    whatsappOptIn: appt.demoWhatsappConsent !== false && (patient ? patient.whatsappOptIn : true),
    demoWhatsappConsent: appt.demoWhatsappConsent === true,
    bookingCreatedAt: appt.createdAt,
    settings,
  });
  if (dispatchNow) await dispatchMany(created.filter((n) => n.status === 'queued'));
  return created;
}

/** Waitlist notice to the 3 oldest matching entries when a slot opens (P-R02). */
export async function notifyWaitlist(doctorId, freedStartUtc, { now = new Date() } = {}) {
  if (new Date(freedStartUtc).getTime() <= now.getTime()) return [];
  const settings = await getSettings();
  const date = pktDateString(freedStartUtc);
  const today = pktDateString(now);
  const entries = await Waitlist.find({
    doctorId,
    status: { $in: ['active', 'notified'] },
    fromDate: { $lte: date },
    toDate: { $gte: date < today ? today : date },
  })
    .sort({ createdAt: 1 })
    .limit(3)
    .lean();
  const all = [];
  for (const entry of entries) {
    const created = await createForChannels({
      type: 'waitlist_open',
      keyBase: `${entry._id}:${new Date(freedStartUtc).toISOString()}`,
      base: { waitlistId: entry._id, meta: { slotStart: new Date(freedStartUtc) } },
      email: entry.email,
      phone: entry.phoneE164,
      whatsappOptIn: true,
      settings,
    });
    if (created.length) {
      await Waitlist.updateOne({ _id: entry._id }, { $set: { status: 'notified', notifiedAt: now } });
    }
    all.push(...created);
  }
  await dispatchMany(all.filter((n) => n.status === 'queued' && n.dueAt <= new Date()));
  return all;
}

// ---------- the due job (H-R04) ----------

export async function runDue(now = new Date()) {
  const settings = await getSettings({ fresh: true });
  const counts = { created: 0, sent: 0, failed: 0, skipped: 0, held: 0 };

  // 1. Reminders for active bookings (H-R02, H-R10).
  const maxH = Math.max(0, ...(settings.reminderHours || [24, 2]));
  const appts = await Appointment.find({
    status: 'booked',
    startUtc: { $gt: now, $lte: new Date(now.getTime() + (maxH + 1) * HOUR) },
  }).lean();
  const patients = new Map(
    (await Patient.find({ _id: { $in: appts.map((a) => a.patientId) } }).lean()).map((p) => [String(p._id), p]),
  );
  for (const appt of appts) {
    const patient = patients.get(String(appt.patientId));
    if (patient?.anonymised) continue;
    for (const r of reminderSchedule(appt.startUtc, settings)) {
      // A reminder whose time passed before the booking existed is not sent.
      if (r.dueAt.getTime() < new Date(appt.createdAt).getTime() - MINUTE) continue;
      if (r.sendAt.getTime() > now.getTime() || r.sendAt.getTime() >= new Date(appt.startUtc).getTime()) continue;
      const created = await createForChannels({
        type: 'reminder',
        keyBase: `${r.hours}h:${appt._id}:${new Date(appt.startUtc).toISOString()}`,
        base: { appointmentId: appt._id, patientId: appt.patientId, meta: { hours: r.hours } },
        email: appt.contactEmail,
        phone: appt.contactPhone,
        whatsappOptIn: patient ? patient.whatsappOptIn : true,
        dueAt: r.sendAt,
        settings,
      });
      counts.created += created.length;
      counts.skipped += created.filter((c) => c.status === 'skipped').length;
    }
  }

  // 2. Follow-ups (H-R03).
  const today = pktDateString(now);
  const visits = await Visit.find({
    followUpStatus: 'pending',
    followUpDate: { $gte: today, $lte: addDays(today, 2) },
  }).lean();
  for (const visit of visits) {
    const sendAt = followUpSendAt(visit.followUpDate, settings);
    if (sendAt.getTime() > now.getTime()) continue;
    const appt = await Appointment.findById(visit.appointmentId).lean();
    const patient = await Patient.findById(visit.patientId).lean();
    if (!appt || !patient || patient.anonymised) continue;
    const created = await createForChannels({
      type: 'follow_up',
      keyBase: `${visit._id}:${visit.followUpDate}`,
      base: { appointmentId: appt._id, patientId: patient._id, visitId: visit._id },
      email: patient.email || appt.contactEmail,
      phone: patient.phoneE164,
      whatsappOptIn: patient.whatsappOptIn,
      dueAt: sendAt,
      settings,
    });
    counts.created += created.length;
    counts.skipped += created.filter((c) => c.status === 'skipped').length;
    await Visit.updateOne({ _id: visit._id }, { $set: { followUpStatus: 'queued' } });
  }

  // 3. Send what is due, and retry failures (H-R08): up to 3 tries, 30 minutes apart.
  const due = await Notification.find(dispatchableAt(now))
    .sort({ dueAt: 1 })
    .limit(300)
    .lean();
  for (const n of due) {
    const result = await dispatch(n, now);
    if (result) counts[result] = (counts[result] || 0) + 1;
  }
  return counts;
}

async function dispatchMany(list) {
  for (const n of list) await dispatch(n, new Date());
}

function dispatchableAt(now) {
  return {
    tries: { $lt: MAX_TRIES },
    dueAt: { $lte: now },
    $or: [
      { status: 'queued' },
      { status: 'failed', lastAttemptAt: { $lte: new Date(now.getTime() - RETRY_GAP) } },
    ],
  };
}

/** Send one record. Returns 'sent' | 'failed' | 'skipped' | 'held' | null. */
export async function dispatch(n, now = new Date()) {
  const claimed = await Notification.findOneAndUpdate(
    { _id: n._id, ...dispatchableAt(now) },
    { $set: { status: 'sending', lastAttemptAt: now }, $inc: { tries: 1 } },
    { new: true },
  ).lean();
  if (!claimed) return null;

  const finish = (status, extra = {}) =>
    Notification.updateOne({ _id: claimed._id }, { $set: { status, ...extra } }).then(() => status);

  try {
    const settings = await getSettings();
    const msg = await buildMessage(claimed, settings);
    if (msg.skip) return finish('skipped', { reason: msg.skip });

    if (claimed.channel === 'email') {
      const limit = settings.emailDailyLimit ?? 300;
      if ((await emailsSentToday(now)) >= limit) {
        // Over the daily limit: hold to the next day (L-R05).
        await Notification.updateOne(
          { _id: claimed._id },
          {
            $set: { status: 'queued', dueAt: nextDayRelease(now), reason: 'daily email limit reached' },
            $inc: { tries: -1 },
          },
        );
        return 'held';
      }
      const result = await sendMail({
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: htmlFromText(msg.text, settings),
        attachments: msg.attachments,
        tags: [claimed.type],
      });
      // Keep a local copy, but also deliver new, expressly approved self demo bookings.
      if (isLocalDemoConfirmation('email', claimed.type, msg.to, claimed.createdAt,msg.demoWhatsappConsent,msg.bookingCreatedAt)) {
        if (claimed.tries !== 1) return finish('skipped', { reason: 'Manual review required before repeating an external delivery' });
        const sent = await sendLocalDemoEmail({...msg,deliveryType:claimed.type,notificationCreatedAt:claimed.createdAt}, htmlFromText(msg.text, settings));
        return finish('sent', { sentAt: new Date(), reason: '', providerMessageId: sent });
      }
      return finish('sent', { sentAt: new Date(), reason: '', providerMessageId: result?.messageId || null });
    }

    // Local demo sends only new confirmations to the explicitly approved owner.
    if (isLocalDemoConfirmation('whatsapp', claimed.type, msg.to, claimed.createdAt,msg.demoWhatsappConsent,msg.bookingCreatedAt)) {
      if (claimed.tries !== 1) return finish('skipped', { reason: 'Manual review required before repeating an external delivery' });
      const sent = await sendLocalDemoWhatsapp(msg);
      return finish('sent', { sentAt: new Date(), reason: '', providerMessageId: sent });
    }

    // WhatsApp through n8n (H-R07).
    if (!whatsappConfigured()) return finish('skipped', { reason: 'n8n not installed' });
    await sendWhatsapp({ notificationId: String(claimed._id), phoneE164: msg.to, text: msg.text });
    return finish('sent', { sentAt: new Date(), reason: '' });
  } catch (err) {
    return finish('failed', { reason: maskPhonesInText(String(err.message || err)).slice(0, 200) });
  }
}

// ---------- message texts (H-R12: no diagnoses, no visit notes) ----------

async function buildMessage(n, settings) {
  const clinic = settings.clinicName || 'The clinic';
  const contact = settings.phone ? ` Phone ${settings.phone}.` : '';

  if (n.type === 'campaign') {
    const [campaign, patient] = await Promise.all([
      Campaign.findById(n.campaignId).lean(),
      Patient.findById(n.patientId).lean(),
    ]);
    if (!campaign || !patient?.email) return { skip: 'no address' };
    if (!patient.emailOptIn || patient.anonymised) return { skip: 'opt-out' };
    return {
      to: patient.email,
      subject: campaign.subject,
      text: `${campaign.bodyText}\n\nTo stop these emails, unsubscribe here: ${unsubscribeLink(patient.email)}`,
    };
  }

  if (n.type === 'waitlist_open') {
    const entry = await Waitlist.findById(n.waitlistId).lean();
    if (!entry || entry.status === 'left' || entry.status === 'expired') return { skip: 'entry ended' };
    const doctor = await Doctor.findById(entry.doctorId).lean();
    const start = new Date(n.meta?.slotStart);
    const date = pktDateString(start);
    const text = `${clinic}: a slot opened with ${doctor?.name} on ${formatPktDate(start)} at ${formatPktTime(start)}. Nobody holds it for you: the first booking wins. Book here: ${site()}/book?doctor=${entry.doctorId}&date=${date}\n\nTo leave the waitlist: ${waitlistLeaveLink(entry._id)}`;
    return {
      to: n.channel === 'email' ? entry.email : entry.phoneE164,
      subject: `A slot opened with ${doctor?.name}`,
      text,
    };
  }

  const appt = await Appointment.findById(n.appointmentId).lean();
  if (!appt) return { skip: 'booking not found' };
  const patient = await Patient.findById(appt.patientId).lean();
  if (patient?.anonymised) return { skip: 'patient anonymised' };
  if (n.channel === 'whatsapp' && (appt.demoWhatsappConsent === false || (patient && patient.whatsappOptIn === false))) return { skip: 'opt-out' };
  const doctor = await Doctor.findById(appt.doctorId).lean();
  const when = `${formatPktDate(appt.startUtc)} at ${formatPktTime(appt.startUtc)}`;
  const to = n.channel === 'email' ? (['booking_confirmation','booking_cancelled','booking_moved'].includes(n.type) ? appt.contactEmail : patient?.email || appt.contactEmail) : appt.contactPhone;
  if (!to) return { skip: 'no address' };
  const manage = `${site()}/my-bookings`;

  switch (n.type) {
    case 'booking_confirmation': {
      const bold = (label) => (n.channel === 'whatsapp' ? `*${label}*` : label);
      const details = [
        `${bold('Reference:')} ${appt.reference}`,
        `${bold('Doctor:')} ${doctor?.name || 'Clinic staff'}`,
        `${bold('Date:')} ${formatPktDate(appt.startUtc)}`,
        `${bold('Time:')} ${formatPktTime(appt.startUtc)}`,
      ].join('\n');
      const text = [
        bold(`${clinic} | Appointment Confirmed`),
        env.demoMode ? 'University demo only. This is not a medical appointment.' : `Your appointment at ${clinic} is booked.`,
        details,
        n.channel === 'email' ? `Show the attached QR code at reception when you arrive.\n\nAdd to calendar:\n${calendarLink(appt.reference)}` : '',
        n.channel === 'whatsapp' && temporaryWindowActive() && appt.demoWhatsappConsent === true
          ? `${bold('Need help?')}\nJust reply here! I can help you book, check, reschedule or cancel appointments, find available slots and answer clinic questions.`
          : `${bold('Manage your booking')}\nMove or cancel up to ${settings.cutoffHours} hours before the visit:\n${manage}`,
        settings.phone ? `Clinic contact: ${settings.phone}` : '',
        `Thank you for using ${clinic}.`,
      ].filter(Boolean).join('\n\n');
      const attachments =
        n.channel === 'email'
          ? [
              {
                name: `checkin-${appt.reference}.png`,
                content: (await QRCode.toBuffer(checkinToken(appt), { width: 320, margin: 2 })).toString('base64'),
              },
            ]
          : undefined;
      return { to, subject: `Booking confirmed: ${appt.reference}`, text, attachments, demoWhatsappConsent: appt.demoWhatsappConsent === true, bookingCreatedAt: appt.createdAt };
    }
    case 'reminder':
      if (appt.status !== 'booked') return { skip: 'booking not active' };
      return {
        to,
        subject: `Reminder: ${appt.reference} on ${formatPktDate(appt.startUtc)}`,
        text: `${clinic} reminder: your appointment with ${doctor?.name} is on ${when}. Reference ${appt.reference}. To move or cancel: ${manage}.${contact}`,
      };
    case 'follow_up': {
      const visit = await Visit.findById(n.visitId).lean();
      if (!visit?.followUpDate) return { skip: 'follow-up removed' };
      const extra = visit.followUpMessage ? ` Message from the doctor: ${visit.followUpMessage}` : '';
      return {
        to,
        subject: `Follow-up visit with ${doctor?.name}`,
        text: `${clinic}: ${doctor?.name} asked you to come back for a follow-up on ${formatDateStr(visit.followUpDate)}.${extra} Book a time here: ${site()}/book?doctor=${appt.doctorId}&date=${visit.followUpDate}. Last visit reference ${appt.reference}.${contact}`,
      };
    }
    case 'report_ready': {
      const file = n.fileId ? await FileAsset.findById(n.fileId).lean() : null;
      if (n.fileId && !file) return { skip: 'report removed' };
      return {
        to,
        subject: `Your report is ready: ${appt.reference}`,
        text: `${clinic}: a report for your visit with ${doctor?.name} on ${formatPktDate(appt.startUtc)} (reference ${appt.reference}) is ready. Open My bookings to view it: ${manage}.${contact}`,
      };
    }
    case 'booking_cancelled': {
      const byClinic = appt.status === 'cancelled_by_clinic';
      return {
        to,
        subject: `Booking cancelled: ${appt.reference}`,
        demoWhatsappConsent: appt.demoWhatsappConsent === true,
        bookingCreatedAt: appt.createdAt,
        text: `${clinic}: your appointment ${appt.reference} with ${doctor?.name} on ${when} has been cancelled${byClinic ? ' by the clinic. We are sorry for the trouble' : ''}. To book again: ${site()}/doctors.${contact}`,
      };
    }
    case 'booking_moved':
      if (appt.status !== 'booked') return { skip: 'booking not active' };
      return {
        to,
        subject: `Booking moved: ${appt.reference}`,
        text: `${clinic}: your appointment ${appt.reference} with ${doctor?.name} is now on ${when}. To change it again: ${manage}.${contact}`,
      };
    default:
      return { skip: 'unknown type' };
  }
}

// ---------- campaign queue (L-R06) ----------

export async function queueCampaign(campaign, patients) {
  const settings = await getSettings();
  const dueAt = applyQuietHours(new Date(), settings.quietStart, settings.quietEnd);
  let n = 0;
  for (const p of patients) {
    const doc = await insertOne({
      type: 'campaign',
      channel: 'email',
      campaignId: campaign._id,
      patientId: p._id,
      dedupeKey: `campaign:email:${campaign._id}:${p._id}`,
      dueAt,
    });
    if (doc) {
      n += 1;
      if (dueAt <= new Date()) await dispatch(doc, new Date());
    }
  }
  return n;
}

/** Retry a failed record from the Admin Panel (F-R09). */
export async function retryNotification(id) {
  const n = await Notification.findOneAndUpdate(
    { _id: id, status: { $in: ['failed', 'skipped'] } },
    { $set: { status: 'queued', dueAt: new Date(), reason: 'retry requested' }, $min: { tries: MAX_TRIES - 1 } },
    { new: true },
  ).lean();
  return n;
}

export const _test = { buildMessage, insertOne };

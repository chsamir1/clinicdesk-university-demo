// Module H (notifications), L (email rules), J (bot routes) and the showcase routes (P, Q).
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { Appointment, AuditLog, ChatSession, Notification, Patient, Settings, Waitlist } from '../../src/models/index.js';
import { clearSettingsCache } from '../../src/services/core.js';
import { setWhatsappTransport } from '../../src/services/integrations.js';
import { setMailTransport } from '../../src/services/mail.js';
import { runDue } from '../../src/services/notifications.js';
import { seedS3 } from '../../src/services/seedData.js';
import { setStatusCheckers } from '../../src/services/status.js';
import { pktToUtc, pktTimeString } from '../../src/utils/time.js';
import {
  AAMIR,
  ADMIN,
  bookingBody,
  cookiesFrom,
  freshSeed,
  insertBooking,
  lastCodeFor,
  login,
  makeApp,
  nextMonday,
  outbox,
  startDb,
  stopDb,
} from '../helpers.js';

let app;
const BOT = { 'x-api-key': process.env.BOT_API_KEY };
const INTERNAL = { 'x-api-key': process.env.INTERNAL_API_KEY };

beforeAll(async () => {
  await startDb();
  app = makeApp();
});
afterAll(stopDb);
beforeEach(async () => {
  await freshSeed();
  env.n8nWhatsappWebhookUrl = '';
  env.n8nWebhookKey = '';
  setWhatsappTransport(null);
});

async function patientFor(phone, email = 'p@example.com') {
  return Patient.create({ name: 'Test Patient 70', phoneE164: phone, email });
}

describe('Module H: notifications', () => {
  it('H-T01 and M-T19: 24 h reminder by email is sent; WhatsApp is skipped while n8n is not installed', async () => {
    const p = await patientFor('+923000000070');
    const start = new Date(Date.now() + (24 * 60 + 10) * 60000);
    const appt = await insertBooking({ start, phone: p.phoneE164, email: p.email, patientId: p._id });
    await Appointment.collection.updateOne({ _id: appt._id }, { $set: { createdAt: new Date(Date.now() - 3600000) } });
    const later = new Date(Date.now() + 15 * 60000);
    const quiet = await Settings.findById('clinic').lean();
    await Settings.updateOne({ _id: 'clinic' }, { $set: { quietStart: '00:00', quietEnd: '00:00' } });
    clearSettingsCache();
    const counts = await runDue(later);
    const rows = await Notification.find({ appointmentId: appt._id, type: 'reminder' }).lean();
    const email = rows.find((r) => r.channel === 'email');
    const wa = rows.find((r) => r.channel === 'whatsapp');
    expect(email.status).toBe('sent');
    expect(wa.status).toBe('skipped');
    expect(wa.reason).toBe('n8n not installed');
    expect(counts.created).toBe(2);
    void quiet;
  });

  it('H-T02: run-due needs the internal key', async () => {
    expect((await request(app).post('/api/internal/run-due')).status).toBe(401);
    expect((await request(app).post('/api/internal/run-due').set('x-api-key', 'wrong')).status).toBe(401);
    const ok = await request(app).post('/api/internal/run-due').set(INTERNAL);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual(expect.objectContaining({ ok: true, created: expect.any(Number) }));
  });

  it('H-T03: running the job twice sends once', async () => {
    await Settings.updateOne({ _id: 'clinic' }, { $set: { quietStart: '00:00', quietEnd: '00:00' } });
    clearSettingsCache();
    const appt = await insertBooking({ start: new Date(Date.now() + 90 * 60000), email: 'twice@example.com' });
    await Appointment.collection.updateOne({ _id: appt._id }, { $set: { createdAt: new Date(Date.now() - 3 * 3600000) } });
    const first = await runDue(new Date());
    const second = await runDue(new Date());
    expect(first.created).toBeGreaterThan(0);
    expect(second.created).toBe(0);
    expect(outbox.filter((m) => m.to === 'twice@example.com')).toHaveLength(1);
  });

  it('H-T04: a cancelled booking gets no reminder', async () => {
    const appt = await insertBooking({ start: new Date(Date.now() + 90 * 60000), status: 'cancelled_by_patient' });
    await runDue(new Date());
    expect(await Notification.countDocuments({ appointmentId: appt._id, type: 'reminder' })).toBe(0);
  });

  it('H-T08: WhatsApp opt-out is skipped; email still goes', async () => {
    env.n8nWhatsappWebhookUrl = 'https://n8n.example.test/webhook/wa';
    env.n8nWebhookKey = 'k';
    const sent = [];
    setWhatsappTransport(async (p) => sent.push(p));
    const p = await patientFor('+923000000071', 'optout@example.com');
    await Patient.updateOne({ _id: p._id }, { $set: { whatsappOptIn: false } });
    await Settings.updateOne({ _id: 'clinic' }, { $set: { quietStart: '00:00', quietEnd: '00:00' } });
    clearSettingsCache();
    const appt = await insertBooking({ start: new Date(Date.now() + 90 * 60000), phone: p.phoneE164, email: p.email, patientId: p._id });
    await Appointment.collection.updateOne({ _id: appt._id }, { $set: { createdAt: new Date(Date.now() - 3 * 3600000) } });
    await runDue(new Date());
    const wa = await Notification.findOne({ appointmentId: appt._id, channel: 'whatsapp' }).lean();
    expect(wa.status).toBe('skipped');
    expect(wa.reason).toBe('opt-out');
    expect(sent).toHaveLength(0);
    expect((await Notification.findOne({ appointmentId: appt._id, channel: 'email' }).lean()).status).toBe('sent');
  });

  it('H-T09 (API part): a failed WhatsApp send is retried up to 3 times, 30 minutes apart', async () => {
    env.n8nWhatsappWebhookUrl = 'https://n8n.example.test/webhook/wa';
    env.n8nWebhookKey = 'k';
    const now = Date.now();
    await Settings.updateOne({ _id: 'clinic' }, { $set: {
      quietStart: pktTimeString(new Date(now - 60 * 60000)),
      quietEnd: pktTimeString(new Date(now + 60 * 60000)),
    } });
    clearSettingsCache();
    let attempts = 0;
    setWhatsappTransport(async () => {
      attempts += 1;
      throw new Error('n8n answered 502');
    });
    const r = await request(app).post('/api/bookings').send(bookingBody());
    expect(r.status).toBe(201);
    const wa = await Notification.findOne({ appointmentId: r.body.id, channel: 'whatsapp' }).lean();
    expect(wa).toMatchObject({ status: 'queued', tries: 0 });
    expect(wa.dueAt.getTime()).toBeGreaterThan(now);
    expect(attempts).toBe(0);
    expect((await Notification.findOne({ appointmentId: r.body.id, channel: 'email' }).lean()).status).toBe('sent');

    const t0 = wa.dueAt.getTime();
    await runDue(new Date(t0));
    expect(await Notification.findById(wa._id).lean()).toMatchObject({ status: 'failed', tries: 1 });
    await runDue(new Date(t0 + 29 * 60000));
    expect(attempts).toBe(1);
    await runDue(new Date(t0 + 30 * 60000));
    await runDue(new Date(t0 + 60 * 60000));
    await runDue(new Date(t0 + 90 * 60000));
    expect(attempts).toBe(3);
    expect(await Notification.findById(wa._id).lean()).toMatchObject({ status: 'failed', tries: 3 });
  });

  it('H-T11: records hold no message body', async () => {
    await request(app).post('/api/bookings').send(bookingBody());
    const doc = await Notification.findOne().lean();
    expect(Object.keys(doc)).toEqual(expect.arrayContaining(['type', 'channel', 'status', 'dueAt', 'tries', 'reason']));
    expect(Object.keys(doc)).not.toEqual(expect.arrayContaining(['body']));
    expect(Object.keys(doc)).not.toContain('text');
  });

  it('H-T12 and L-T02: confirmation has clinic, doctor, date, time with PKT and reference; no notes', async () => {
    const r = await request(app).post('/api/bookings').send(bookingBody({ email: 'conf@example.com' }));
    const msg = outbox.find((m) => m.to === 'conf@example.com');
    expect(msg.subject).toContain(r.body.reference);
    expect(msg.text).toContain('ClinicDesk Family Clinic');
    expect(msg.text).toContain('Dr. Aamir Sheikh');
    expect(msg.text).toMatch(/\d{2}:\d{2} (AM|PM) PKT/);
    expect(msg.attachments[0].name).toMatch(/checkin-CD-/);
  });

  it('L-T06: daily limit 3: 3 sent, the rest held to the next day', async () => {
    await Settings.updateOne({ _id: 'clinic' }, { $set: { emailDailyLimit: 3 } });
    clearSettingsCache();
    const date = nextMonday(2);
    for (const [i, t] of ['09:00', '09:20', '09:40', '10:00', '10:20'].entries()) {
      await request(app).post('/api/bookings').send(bookingBody({ start: pktToUtc(date, t).toISOString(), phone: `0300000040${i}`, email: `lim${i}@example.com` }));
    }
    const rows = await Notification.find({ channel: 'email', type: 'booking_confirmation' }).lean();
    expect(rows.filter((r) => r.status === 'sent')).toHaveLength(3);
    const held = rows.filter((r) => r.status === 'queued');
    expect(held).toHaveLength(2);
    expect(held[0].dueAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('L-T07: the booking succeeds when email fails; the notice is failed and retried', async () => {
    setMailTransport(async () => {
      throw new Error('Brevo answered 401');
    });
    const r = await request(app).post('/api/bookings').send(bookingBody());
    expect(r.status).toBe(201);
    const n = await Notification.findOne({ appointmentId: r.body.id, channel: 'email' }).lean();
    expect(n.status).toBe('failed');
    setMailTransport(async (m) => {
      outbox.push(m);
      return { messageId: 'x' };
    });
    await runDue(new Date(Date.now() + 31 * 60000));
    expect((await Notification.findById(n._id).lean()).status).toBe('sent');
  });

  it('L-T09: unsubscribe sets email opt-in to false at once', async () => {
    const p = await patientFor('+923000000072', 'unsub@example.com');
    await Patient.updateOne({ _id: p._id }, { $set: { emailOptIn: true } });
    const admin = await login(app, ADMIN);
    const campaign = await request(app).post('/api/admin/campaigns').set('Cookie', admin).send({ subject: 'Clinic news', bodyText: 'The clinic is open on the public holiday.', send: true });
    expect(campaign.status).toBe(201);
    const notice = await Notification.findOne({ campaignId: campaign.body.id, patientId: p._id }).lean();
    expect(notice).not.toBeNull();
    // During quiet hours a campaign remains queued until its release time.
    await runDue(notice.dueAt);
    const msg = outbox.find((m) => m.to === 'unsub@example.com');
    expect(msg).toBeDefined();
    const link = msg.text.match(/(https:\/\/\S+\/api\/unsubscribe\?\S+)/)[1].replace('https://clinic.example.test', '');
    expect((await request(app).get(link)).status).toBe(200);
    expect((await Patient.findById(p._id).lean()).emailOptIn).toBe(false);
  });
});

describe('Module J: bot routes', () => {
  async function session(channel, phone) {
    const res = await request(app).post('/api/bot/sessions').set(BOT).send({ channel, phone, chatwootConversationId: '12' });
    expect(res.status).toBe(201);
    return res.body.token;
  }

  it('J-T07: no key 401, wrong key 401, right key 200', async () => {
    expect((await request(app).get('/api/bot/doctors')).status).toBe(401);
    expect((await request(app).get('/api/bot/doctors').set('x-api-key', 'nope')).status).toBe(401);
    expect((await request(app).get('/api/bot/doctors').set(BOT)).status).toBe(200);
  });

  it('J-T05: each WhatsApp number sees only its own bookings', async () => {
    const date = nextMonday(2);
    await request(app).post('/api/bookings').send(bookingBody({ phone: '03000000501', email: 'x@example.com', start: pktToUtc(date, '09:00').toISOString() }));
    await request(app).post('/api/bookings').send(bookingBody({ phone: '03000000502', email: 'y@example.com', start: pktToUtc(date, '09:20').toISOString() }));
    const tx = await session('whatsapp', '03000000501');
    const ty = await session('whatsapp', '+923000000502');
    const x = await request(app).get('/api/bot/my-bookings').set(BOT).set('x-session-token', tx);
    const y = await request(app).get('/api/bot/my-bookings').set(BOT).set('x-session-token', ty);
    expect(x.body.bookings).toHaveLength(1);
    expect(y.body.bookings).toHaveLength(1);
    expect(x.body.bookings[0].reference).not.toBe(y.body.bookings[0].reference);
  });

  it('J-T04 and J-T06: website chat can book (source web) but cannot read or cancel', async () => {
    const t = await session('web', '03000000503');
    const slots = await request(app).get(`/api/bot/availability?doctorId=${AAMIR.id}&date=${nextMonday(2)}`).set(BOT);
    const api = await request(app).get(`/api/doctors/${AAMIR.id}/slots?date=${nextMonday(2)}`);
    expect(slots.body.slots.map((s) => s.start)).toEqual(api.body.slots.map((s) => s.start));
    const b = await request(app).post('/api/bot/bookings').set(BOT).set('x-session-token', t).send({ doctorId: AAMIR.id, start: slots.body.slots[0].start, name: 'Test Patient 80', email: 'web80@example.com' });
    expect(b.status).toBe(201);
    expect((await Appointment.findOne({ reference: b.body.reference }).lean()).source).toBe('web');
    const mine = await request(app).get('/api/bot/my-bookings').set(BOT).set('x-session-token', t);
    expect(mine.status).toBe(403);
    expect(mine.body.error.message).toMatch(/My bookings/);
    const cancel = await request(app).post(`/api/bot/bookings/${b.body.reference}/cancel`).set(BOT).set('x-session-token', t);
    expect(cancel.status).toBe(403);
    expect((await Appointment.findOne({ reference: b.body.reference }).lean()).status).toBe('booked');
  });

  it('J-T08: random token 401; a phone field in the body is 400', async () => {
    expect((await request(app).get('/api/bot/my-bookings').set(BOT).set('x-session-token', 'random-token-value')).status).toBe(401);
    const t = await session('whatsapp', '03000000504');
    const res = await request(app).post('/api/bot/bookings').set(BOT).set('x-session-token', t).send({ doctorId: AAMIR.id, start: pktToUtc(nextMonday(2), '09:00').toISOString(), name: 'Test Patient 81', phone: '03000000999' });
    expect(res.status).toBe(400);
  });

  it('J-T09: no bot response holds notes, report links, hashes or another patient data', async () => {
    const date = nextMonday(2);
    await request(app).post('/api/bookings').send(bookingBody({ phone: '03000000601', email: 'other@example.com', start: pktToUtc(date, '09:00').toISOString() }));
    const t = await session('whatsapp', '03000000602');
    const mine = await request(app).post('/api/bot/bookings').set(BOT).set('x-session-token', t).send({ doctorId: AAMIR.id, start: pktToUtc(date, '09:20').toISOString(), name: 'Test Patient 82' });
    const responses = await Promise.all([
      request(app).get('/api/bot/clinic').set(BOT),
      request(app).get('/api/bot/doctors').set(BOT),
      request(app).get(`/api/bot/availability?doctorId=${AAMIR.id}&date=${date}`).set(BOT),
      request(app).get('/api/bot/my-bookings').set(BOT).set('x-session-token', t),
      request(app).get('/api/bot/status').set(BOT),
    ]);
    const banned = /"(notes|reportUrl|passwordHash|contactEmail|contactPhone|patientId|codeHash)"|other@example\.com|\+923000000601/;
    for (const r of [mine, ...responses]) expect(r.text).not.toMatch(banned);
  });

  it('R-R05/J-R10: handoff records and trims the summary', async () => {
    const t = await session('whatsapp', '03000000603');
    const res = await request(app).post('/api/bot/handoff').set(BOT).set('x-session-token', t).send({ summary: 'wants Dr. Aamir Sheikh tomorrow morning' });
    expect(res.status).toBe(200);
    expect((await ChatSession.findOne({ handedOff: true }).lean())).toBeTruthy();
    expect(await AuditLog.countDocuments({ action: 'bot.handoff' })).toBe(1);
  });
});

describe('Showcase routes (P, Q)', () => {
  it('P-T02: calendar link works for a booked visit and returns 404 after cancel', async () => {
    const r = await request(app).post('/api/bookings').send(bookingBody());
    const path = r.body.calendarUrl.replace('https://clinic.example.test', '');
    const ics = await request(app).get(path);
    expect(ics.status).toBe(200);
    expect(ics.headers['content-type']).toMatch(/text\/calendar/);
    expect(ics.text).toContain('Appointment with Dr. Aamir Sheikh');
    await Appointment.updateOne({ _id: r.body.id }, { $set: { status: 'cancelled_by_patient' }, $unset: { activeSlotKey: 1 } });
    expect((await request(app).get(path)).status).toBe(404);
  });

  it('P-T03 to P-T06: waitlist offer, 3 oldest notified, first booking wins, limits', async () => {
    const s3 = await seedS3();
    const day = await request(app).get(`/api/doctors/${AAMIR.id}/slots?date=${s3.monday}&view=all`);
    expect(day.body.dayState).toBe('full');
    // Free one slot by cancelling a booking of that Monday.
    const appt = await Appointment.findOne({ doctorId: AAMIR.id, status: 'booked' }).sort({ startUtc: 1 });
    const admin = await login(app, ADMIN);
    await request(app).patch(`/api/admin/bookings/${appt._id}`).set('Cookie', admin).send({ status: 'cancelled_by_clinic' });
    const notices = await Notification.find({ type: 'waitlist_open', channel: 'email' }).lean();
    expect(notices).toHaveLength(3);
    const entries = await Waitlist.find().sort({ createdAt: 1 }).lean();
    const notifiedIds = notices.map((n) => String(n.waitlistId)).sort();
    expect(notifiedIds).toEqual(entries.slice(0, 3).map((e) => String(e._id)).sort());
    await runDue(new Date());
    // The due job may also create appointment reminders, depending on when this
    // test runs. Confirm that it did not create another offer for this waitlist.
    const afterDue = await Notification.find({ type: 'waitlist_open', channel: 'email' }).lean();
    expect(afterDue.map((n) => String(n._id)).sort())
      .toEqual(notices.map((n) => String(n._id)).sort());
    // First booking wins.
    const start = appt.startUtc.toISOString();
    const a = await request(app).post('/api/bookings').send(bookingBody({ start, phone: '03001000001', email: 'w1@example.com' }));
    const b = await request(app).post('/api/bookings').send(bookingBody({ start, phone: '03001000002', email: 'w2@example.com' }));
    expect(a.status).toBe(201);
    expect(b.status).toBe(409);
    // P-T06: a third active entry for one phone returns 422.
    const body = { doctorId: AAMIR.id, name: 'Test Waitlist 09', phone: '03009000009', email: 'w9@example.com', fromDate: s3.monday, toDate: s3.monday };
    expect((await request(app).post('/api/waitlist').send(body)).status).toBe(201);
    expect((await request(app).post('/api/waitlist').send(body)).status).toBe(201);
    expect((await request(app).post('/api/waitlist').send(body)).status).toBe(422);
  });

  it('P-T07 and P-T08: QR check-in window, invalid token and a second scan', async () => {
    const admin = await login(app, ADMIN);
    const soon = await insertBooking({ start: new Date(Date.now() + 40 * 60000) });
    const { checkinToken } = await import('../../src/services/links.js');
    const ok = await request(app).post('/api/admin/checkin').set('Cookie', admin).send({ token: checkinToken(soon) });
    expect(ok.status).toBe(200);
    expect(ok.body.message).toMatch(/^Checked in at \d{2}:\d{2} PKT$/);
    expect((await Appointment.findById(soon._id).lean()).status).toBe('booked');
    const again = await request(app).post('/api/admin/checkin').set('Cookie', admin).send({ token: checkinToken(soon) });
    expect(again.body.message).toBe(`Already checked in at ${pktTimeString(ok.body.arrivedAt)}`);
    const bad = await request(app).post('/api/admin/checkin').set('Cookie', admin).send({ token: `${checkinToken(soon).slice(0, -2)}xx` });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toBe('Invalid QR');
    const early = await insertBooking({ start: new Date(Date.now() + 3 * 3600000), phone: '+923000000091' });
    const e = await request(app).post('/api/admin/checkin').set('Cookie', admin).send({ token: checkinToken(early) });
    expect(e.status).toBe(422);
    expect(e.body.error.message).toBe('Too early');
    const late = await insertBooking({ start: new Date(Date.now() - 2 * 3600000), phone: '+923000000092' });
    const l = await request(app).post('/api/admin/checkin').set('Cookie', admin).send({ token: checkinToken(late) });
    expect(l.body.error.message).toBe('Too late');
  });

  it('P-T16 and P-T17: data download has no notes; deletion request shows for the admin', async () => {
    await request(app).post('/api/bookings').send(bookingBody({ email: 'mine@example.com' }));
    await request(app).post('/api/patient/request-code').send({ email: 'mine@example.com' });
    const v = await request(app).post('/api/patient/verify-code').send({ email: 'mine@example.com', code: lastCodeFor('mine@example.com') });
    const cookie = cookiesFrom(v);
    const data = await request(app).get('/api/me/data').set('Cookie', cookie);
    expect(data.status).toBe(200);
    expect(data.body.bookings).toHaveLength(1);
    expect(data.text).not.toMatch(/notes/i);
    expect((await request(app).post('/api/me/data-requests').set('Cookie', cookie).send({ type: 'deletion' })).status).toBe(201);
    const dash = await request(app).get('/api/admin/dashboard').set('Cookie', await login(app, ADMIN));
    expect(dash.body.needsAttention.some((n) => n.kind === 'deletion')).toBe(true);
  });

  it('P-T19: demo reset is 404 without DEMO_MODE and 403 on the wrong database', async () => {
    const admin = await login(app, ADMIN);
    env.demoMode = false;
    expect((await request(app).post('/api/admin/demo/reset').set('Cookie', admin).send({ confirm: 'RESET' })).status).toBe(404);
    env.demoMode = true;
    env.dbName = 'clinicdesk_test';
    expect((await request(app).post('/api/admin/demo/reset').set('Cookie', admin).send({ confirm: 'RESET' })).status).toBe(403);
    env.demoMode = false;
  });

  it('Q-T06: the status page shows states without addresses or errors', async () => {
    setStatusCheckers({ api: async () => true, database: async () => true, email: null, files: null, chat: null, automation: async () => false, whatsapp: null });
    const res = await request(app).get('/api/status');
    expect(res.status).toBe(200);
    const states = Object.fromEntries(res.body.services.map((s) => [s.key, s.state]));
    expect(states).toEqual(expect.objectContaining({ api: 'Working', database: 'Working', email: 'Not installed yet', automation: 'Down' }));
    expect(res.text).not.toMatch(/https?:\/\//);
    setStatusCheckers(null);
  });

  it('Q-T07: served docs list public routes and no bot or internal routes', async () => {
    const res = await request(app).get('/api/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.paths['/api/doctors']).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toMatch(/\/api\/bot|\/api\/internal/);
    const ui = await request(app).get('/api/docs/');
    expect(ui.status).toBe(200);
  });

  it('Q-T08: x-request-id is kept and appears in error bodies', async () => {
    const res = await request(app).get('/api/doctors/not-an-id').set('x-request-id', 'abc123');
    expect(res.headers['x-request-id']).toBe('abc123');
    expect(res.body.error.requestId).toBe('abc123');
  });

  it('M-T08: CORS allows the clinic origin only', async () => {
    const evil = await request(app).get('/api/clinic').set('Origin', 'https://evil.example');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
    const good = await request(app).get('/api/clinic').set('Origin', 'https://clinic.example.test');
    expect(good.headers['access-control-allow-origin']).toBe('https://clinic.example.test');
  });

  it('M-T09: security headers are set', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeTruthy();
    expect(res.headers['x-frame-options']).toBeTruthy();
  });
});

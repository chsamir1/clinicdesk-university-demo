
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { ChatSession, Settings } from '../../src/models/index.js';
import { clearSettingsCache } from '../../src/services/core.js';
import { setWhatsappTransport } from '../../src/services/integrations.js';
import { AAMIR, freshSeed, makeApp, nextMonday, startDb, stopDb } from '../helpers.js';

let app;
const key = () => ({ 'x-api-key': process.env.BOT_API_KEY });
const bot = (token) => ({ ...key(), 'x-session-token': token });
const date = () => nextMonday(2);
let whatsappAttempts = 0;

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) throw new Error('Requires isolated MongoMemoryServer, not a shared database.');
  await startDb();
  app = makeApp();
});

afterAll(stopDb);

beforeEach(async () => {
  await freshSeed();
  env.n8nWhatsappWebhookUrl = '';
  env.n8nWebhookKey = '';
  env.chatwoot.url = '';
  env.chatwoot.apiToken = '';
  env.chatwoot.accountId = '';
  whatsappAttempts = 0;
  setWhatsappTransport(async () => {
    whatsappAttempts += 1;
    throw new Error('External WhatsApp disabled in synthetic tests.');
  });
});

async function session(channel, phone) {
  const response = await request(app).post('/api/bot/sessions').set(key()).send({ channel, ...(phone ? { phone } : {}) });
  expect(response.status).toBe(201);
  return response.body.token;
}

async function slots() {
  const response = await request(app).get('/api/bot/availability').set(key()).query({ doctorId: AAMIR.id, date: date() });
  expect(response.status).toBe(200);
  expect(response.body.slots.length).toBeGreaterThan(2);
  return response.body.slots;
}

async function book(token, start, name) {
  return request(app).post('/api/bot/bookings').set(bot(token)).send({
    doctorId: AAMIR.id, start, name, email: 'synthetic@example.com',
  });
}

describe('Synthetic bot appointment lifecycle (isolated database and transports)', () => {
  it('J-R06: WhatsApp session creates, lists, moves and cancels its own appointment, freeing slots', async () => {
    const token = await session('whatsapp', '03000000771');
    const free = await slots();
    const created = await book(token, free[0].start, 'Synthetic Person 71');
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('booked');
    expect(created.body.reference).toMatch(/^CD-[A-Z2-9]{6}$/);
    expect((await slots()).some((s) => s.start === free[0].start)).toBe(false);
    let own = await request(app).get('/api/bot/my-bookings').set(bot(token));
    expect(own.body.bookings).toHaveLength(1);
    expect(own.body.bookings[0].reference).toBe(created.body.reference);
    const moved = await request(app).post('/api/bot/bookings/' + created.body.reference + '/move').set(bot(token)).send({ start: free[1].start });
    expect(moved.status).toBe(200);
    expect(moved.body.start).toBe(free[1].start);
    expect((await slots()).some((s) => s.start === free[0].start)).toBe(true);
    const cancelled = await request(app).post('/api/bot/bookings/' + created.body.reference + '/cancel').set(bot(token));
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('cancelled_by_patient');
    expect((await slots()).some((s) => s.start === free[1].start)).toBe(true);
    own = await request(app).get('/api/bot/my-bookings').set(bot(token));
    expect(own.body.bookings).toEqual([]);
    expect(whatsappAttempts).toBe(0);
  });

  it('J-R05/J-R07: foreign WhatsApp references and website reads/changes are denied', async () => {
    const own = await session('whatsapp', '03000000772');
    const foreign = await session('whatsapp', '03000000773');
    const web = await session('web', '03000000774');
    const free = await slots();
    const created = await book(own, free[0].start, 'Synthetic Person 72');
    expect(created.status).toBe(201);
    const ref = created.body.reference;
    expect((await request(app).get('/api/bot/my-bookings').set(bot(foreign))).body.bookings).toEqual([]);
    for (const action of ['cancel', 'move']) {
      const body = action === 'move' ? { start: free[1].start } : {};
      const remote = await request(app).post('/api/bot/bookings/' + ref + '/' + action).set(bot(foreign)).send(body);
      expect(remote.status).toBe(404);
      const site = await request(app).post('/api/bot/bookings/' + ref + '/' + action).set(bot(web)).send(body);
      expect(site.status).toBe(403);
    }
    expect((await request(app).get('/api/bot/my-bookings').set(bot(web))).status).toBe(403);
    expect((await request(app).get('/api/bot/my-bookings').set(bot(own))).body.bookings[0].start).toBe(free[0].start);
    const noPhone = await session('web');
    const invalid = await book(noPhone, free[1].start, 'Synthetic Person 73');
    expect(invalid.status).toBe(422);
    expect(whatsappAttempts).toBe(0);
  });

  it('J-R05/J-R10/J-R12: expired session, handoff, and bot switch have correct boundaries', async () => {
    const token = await session('whatsapp', '03000000775');
    const handoff = await request(app).post('/api/bot/handoff').set(bot(token)).send({ summary: 'Synthetic patient requests a human.' });
    expect(handoff.status).toBe(200);
    expect(handoff.body.ok).toBe(true);
    expect(handoff.body.labelled).toBe(false);
    expect(await ChatSession.countDocuments({ handedOff: true })).toBe(1);
    await ChatSession.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
    expect((await request(app).get('/api/bot/my-bookings').set(bot(token))).status).toBe(401);
    await Settings.updateOne({ _id: 'clinic' }, { $set: { botEnabled: false } });
    clearSettingsCache();
    expect((await request(app).get('/api/bot/status').set(key())).body.enabled).toBe(false);
    expect((await request(app).get('/api/bot/doctors').set(key())).status).toBe(503);
    expect(whatsappAttempts).toBe(0);
  });
});

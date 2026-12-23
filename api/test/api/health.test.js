// M-T04: /api/health returns 200 with status, db and time; 503 when the database is down.
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeApp, startDb } from '../helpers.js';

let app;
beforeAll(async () => {
  await startDb();
  app = makeApp();
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) await mongoose.disconnect();
});

it('M-T04: 200 with {status, db, time}, then 503 without a database; no secrets', async () => {
  const ok = await request(app).get('/api/health');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual(expect.objectContaining({ status: 'ok', db: 'ok', time: expect.any(String) }));
  expect(ok.text).not.toMatch(/mongodb|secret|key/i);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  const down = await request(app).get('/api/health');
  expect(down.status).toBe(503);
  expect(down.body.db).toBe('down');
});

// Small shared services: clinic settings, audit log and the live-update bus.
import { EventEmitter } from 'node:events';
import { AuditLog, Settings } from '../models/index.js';

// ---------- settings (single document) ----------

let cache = null;
let cacheAt = 0;

export async function getSettings({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cacheAt < 5000) return cache;
  let doc = await Settings.findById('clinic').lean();
  if (!doc) {
    try {
      await Settings.create({ _id: 'clinic' });
    } catch {
      /* created by a parallel request */
    }
    doc = await Settings.findById('clinic').lean();
  }
  cache = doc;
  cacheAt = Date.now();
  return doc;
}

export function clearSettingsCache() {
  cache = null;
}

// ---------- audit log (D-R10). Never stores secrets. ----------

const SECRET_KEYS = /pass|token|secret|code|key|notes/i;

export async function audit(actor, action, target = '', meta = {}) {
  const clean = {};
  for (const [k, v] of Object.entries(meta || {})) {
    if (SECRET_KEYS.test(k)) continue;
    clean[k] = v;
  }
  try {
    await AuditLog.create({
      actorId: actor?._id || null,
      actorLabel: actor ? `${actor.role || 'system'}:${actor.email || actor.name || ''}` : 'system',
      action,
      target: String(target || ''),
      meta: clean,
      at: new Date(),
    });
  } catch {
    /* auditing must never break the main action */
  }
}

// ---------- live updates bus (P-R04) ----------

export const bus = new EventEmitter();
bus.setMaxListeners(500);

/** Publish a booking event. Payload holds ids only, no patient data. */
export function publishBookingEvent(kind, appt) {
  bus.emit('booking', {
    kind,
    appointmentId: String(appt._id),
    doctorId: String(appt.doctorId),
    startUtc: appt.startUtc,
    at: new Date().toISOString(),
  });
}

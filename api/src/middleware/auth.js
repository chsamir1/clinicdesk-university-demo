import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/index.js';
import { AppError, forbidden, unauthorized } from '../utils/errors.js';
import { safeEqual } from '../utils/misc.js';

export const STAFF_COOKIE = 'cd_session';
export const PATIENT_COOKIE = 'cd_patient';
const STAFF_HOURS = 8;
const PATIENT_MINUTES = 30;

function cookieOptions(maxAgeMs) {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
}

// ---------- staff (admin and doctor) sessions: D-R03 ----------

export function setStaffSession(res, user) {
  const token = jwt.sign({ sub: String(user._id), role: user.role, v: user.tokenVersion }, env.jwtSecret, {
    expiresIn: `${STAFF_HOURS}h`,
  });
  res.cookie(STAFF_COOKIE, token, cookieOptions(STAFF_HOURS * 3600 * 1000));
}

export function clearStaffSession(res) {
  res.clearCookie(STAFF_COOKIE, { ...cookieOptions(0), maxAge: undefined });
}

/** Loads the staff user from the session cookie, or fails with 401. */
export async function requireStaff(req, _res, next) {
  const token = req.cookies?.[STAFF_COOKIE];
  if (!token) return next(unauthorized());
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    return next(unauthorized('Your session ended. Please log in again.', 'SESSION_ENDED'));
  }
  const user = await User.findById(payload.sub).lean();
  // A deactivated user or a logged-out token stops working at the next request (D-R11, D-T07).
  if (!user || !user.active || user.tokenVersion !== payload.v) {
    return next(unauthorized('Your session ended. Please log in again.', 'SESSION_ENDED'));
  }
  req.user = user;
  return next();
}

/** Role check; the default is deny (D-R04). */
export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    if (req.user.mustChangePassword) {
      return next(new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Please change your password first.'));
    }
    if (req.user.role === 'doctor' && !req.user.doctorId) {
      return next(forbidden('This doctor account is not linked to a doctor profile.'));
    }
    return next();
  };
}

export const adminOnly = [requireStaff, requireRole('admin')];
export const doctorOnly = [requireStaff, requireRole('doctor')];

// ---------- patient one-time-code sessions: C-R05 ----------

export function setPatientSession(res, email) {
  const token = jwt.sign({ kind: 'patient', email }, env.jwtSecret, { expiresIn: `${PATIENT_MINUTES}m` });
  res.cookie(PATIENT_COOKIE, token, cookieOptions(PATIENT_MINUTES * 60 * 1000));
}

export function clearPatientSession(res) {
  res.clearCookie(PATIENT_COOKIE, { ...cookieOptions(0), maxAge: undefined });
}

export function requirePatient(req, _res, next) {
  const token = req.cookies?.[PATIENT_COOKIE];
  if (!token) return next(unauthorized('Your session ended. Please ask for a new code.', 'SESSION_ENDED'));
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    if (payload.kind !== 'patient' || !payload.email) throw new Error('bad token');
    req.patient = { email: payload.email };
    return next();
  } catch {
    return next(unauthorized('Your session ended. Please ask for a new code.', 'SESSION_ENDED'));
  }
}

/** Optional patient session: sets req.patient when a valid cookie exists. */
export function readPatient(req) {
  const token = req.cookies?.[PATIENT_COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    return payload.kind === 'patient' ? { email: payload.email } : null;
  } catch {
    return null;
  }
}

/** Optional staff user (used by routes open to several roles). */
export async function readStaff(req) {
  const token = req.cookies?.[STAFF_COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    const user = await User.findById(payload.sub).lean();
    if (!user || !user.active || user.tokenVersion !== payload.v || user.mustChangePassword) return null;
    return user;
  } catch {
    return null;
  }
}

// ---------- API keys for n8n (bot and internal routes) ----------

export function requireApiKey(getKey) {
  return (req, _res, next) => {
    const expected = getKey();
    const given = req.get('x-api-key');
    if (!expected || !safeEqual(given, expected)) {
      return next(unauthorized('Missing or wrong API key.', 'BAD_API_KEY'));
    }
    return next();
  };
}

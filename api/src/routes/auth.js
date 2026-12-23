// Staff authentication (Module D, Section 10.3).
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { clearStaffSession, requireStaff, setStaffSession } from '../middleware/auth.js';
import { validate, emailStr } from '../middleware/validate.js';
import { Doctor, User } from '../models/index.js';
import { audit, getSettings } from '../services/core.js';
import { htmlFromText, sendMail } from '../services/mail.js';
import { AppError, badRequest, tooMany, unauthorized } from '../utils/errors.js';
import { randomToken, sha256 } from '../utils/misc.js';
import { MINUTE } from '../utils/time.js';

export const router = Router();

export const BCRYPT_COST = 12;
const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;
const WRONG = 'Wrong email or password.';
// Used when the email is unknown, so both paths take about the same time.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-for-timing', 10);

export const passwordStr = z.string().min(10, 'must be at least 10 characters').max(200);

export const schemas = {
  login: z.object({ email: emailStr, password: z.string().min(1).max(200) }).strict(),
  changePassword: z.object({ currentPassword: z.string().min(1).max(200), newPassword: passwordStr }).strict(),
  forgot: z.object({ email: emailStr }).strict(),
  reset: z.object({ token: z.string().min(20).max(200), newPassword: passwordStr }).strict(),
};

export const hashPassword = (pw) => bcrypt.hash(pw, BCRYPT_COST);

async function meView(user) {
  const doctor = user.doctorId ? await Doctor.findById(user.doctorId, { name: 1, specialty: 1 }).lean() : null;
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    doctor: doctor ? { id: String(doctor._id), name: doctor.name, specialty: doctor.specialty } : null,
    mustChangePassword: Boolean(user.mustChangePassword),
  };
}

router.post('/auth/login', validate({ body: schemas.login }), async (req, res) => {
  const { email, password } = req.valid.body;
  const now = new Date();
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    await audit(null, 'auth.login_failed', email, { reason: 'unknown email' });
    throw unauthorized(WRONG, 'BAD_LOGIN');
  }
  if (user.lockedUntil && user.lockedUntil > now) {
    await audit(user, 'auth.login_locked', email);
    throw tooMany(`Too many failed logins. Please try again in ${LOCK_MINUTES} minutes.`, 'ACCOUNT_LOCKED');
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok || !user.active) {
    const failed = (user.failedLogins || 0) + 1;
    const update = { failedLogins: failed };
    if (failed >= LOCK_AFTER) {
      update.lockedUntil = new Date(now.getTime() + LOCK_MINUTES * MINUTE);
      update.failedLogins = 0;
    }
    await User.updateOne({ _id: user._id }, { $set: update });
    await audit(user, 'auth.login_failed', email, { locked: failed >= LOCK_AFTER, inactive: !user.active });
    throw unauthorized(WRONG, 'BAD_LOGIN');
  }
  await User.updateOne({ _id: user._id }, { $set: { failedLogins: 0, lockedUntil: null, lastLoginAt: now } });
  setStaffSession(res, user);
  await audit(user, 'auth.login', email);
  res.json(await meView(user));
});

router.post('/auth/logout', requireStaff, async (req, res) => {
  // Ending the session invalidates the old cookie (D-T07).
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  clearStaffSession(res);
  await audit(req.user, 'auth.logout', req.user.email);
  res.json({ ok: true });
});

router.get('/auth/me', requireStaff, async (req, res) => {
  res.json(await meView(req.user));
});

router.post('/auth/change-password', requireStaff, validate({ body: schemas.changePassword }), async (req, res) => {
  const user = await User.findById(req.user._id).select('+passwordHash');
  const ok = await bcrypt.compare(req.valid.body.currentPassword, user.passwordHash);
  if (!ok) throw badRequest('Please check: currentPassword. It is not correct.', { fields: ['currentPassword'] });
  if (req.valid.body.currentPassword === req.valid.body.newPassword) {
    throw badRequest('Please check: newPassword. Choose a different password.', { fields: ['newPassword'] });
  }
  user.passwordHash = await hashPassword(req.valid.body.newPassword);
  user.mustChangePassword = false;
  user.tokenVersion += 1;
  await user.save();
  setStaffSession(res, user);
  await audit(req.user, 'auth.password_changed', req.user.email);
  res.json(await meView(user));
});

// ---------- password reset (D-R08): link valid 30 minutes, works once ----------
router.post('/auth/forgot-password', validate({ body: schemas.forgot }), async (req, res) => {
  const { email } = req.valid.body;
  const user = await User.findOne({ email, active: true });
  if (user) {
    const token = randomToken(32);
    user.resetTokenHash = sha256(token);
    user.resetTokenExpires = new Date(Date.now() + 30 * MINUTE);
    await user.save();
    const settings = await getSettings();
    const link = `${env.publicSiteUrl}/staff/reset-password?token=${token}`;
    const text = `A password reset was asked for your ${settings.clinicName} staff account.\n\nOpen this link within 30 minutes to choose a new password: ${link}\n\nThe link works once. If you did not ask for it, ignore this email.`;
    try {
      await sendMail({ to: email, subject: 'Reset your password', text, html: htmlFromText(text, settings), tags: ['reset'] });
    } catch {
      /* same answer either way */
    }
    await audit(user, 'auth.reset_requested', email);
  }
  res.json({ message: 'If this email has a staff account, a reset link was sent.' });
});

router.post('/auth/reset-password', validate({ body: schemas.reset }), async (req, res) => {
  const { token, newPassword } = req.valid.body;
  const user = await User.findOne({
    resetTokenHash: sha256(token),
    resetTokenExpires: { $gt: new Date() },
    active: true,
  }).select('+resetTokenHash +resetTokenExpires');
  if (!user) throw new AppError(400, 'BAD_RESET_LINK', 'This reset link is not valid or has expired.');
  user.passwordHash = await hashPassword(newPassword);
  user.resetTokenHash = null;
  user.resetTokenExpires = null;
  user.mustChangePassword = false;
  user.failedLogins = 0;
  user.lockedUntil = null;
  user.tokenVersion += 1;
  await user.save();
  await audit(user, 'auth.password_reset', user.email);
  res.json({ ok: true, message: 'Your password was changed. Please log in.' });
});

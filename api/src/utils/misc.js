import crypto from 'node:crypto';
import { env } from '../config/env.js';

// ---------- Phone numbers (Section 1.6: saved as +923XXXXXXXXX) ----------

/** Normalise a Pakistani mobile number to +923XXXXXXXXX, or return null. */
export function normalizePkMobile(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (/^03\d{9}$/.test(s)) return `+92${s.slice(1)}`;
  if (/^923\d{9}$/.test(s)) return `+${s}`;
  if (/^\+923\d{9}$/.test(s)) return s;
  return null;
}

/** +923001234567 -> +92300***4567 (N-R08). */
export function maskPhone(phone) {
  if (typeof phone !== 'string' || phone.length < 10) return '***';
  return `${phone.slice(0, 6)}***${phone.slice(-4)}`;
}

/** Mask anything that looks like a Pakistani mobile number inside free text. */
export function maskPhonesInText(text) {
  return String(text).replace(/(\+?92|0)3\d{2}[\s-]?\d{7}/g, (m) => {
    const n = normalizePkMobile(m);
    return n ? maskPhone(n) : '***';
  });
}

// ---------- Booking reference (B-R05) ----------

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0, O, 1, I
export const REFERENCE_RE = /^CD-[A-HJ-NP-Z2-9]{6}$/;

export function makeReference() {
  let out = 'CD-';
  for (let i = 0; i < 6; i += 1) out += REF_ALPHABET[crypto.randomInt(REF_ALPHABET.length)];
  return out;
}

// ---------- Hashing and signing ----------

export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

export function hmac(secret, value) {
  return crypto.createHmac('sha256', secret).update(String(value)).digest('base64url');
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  if (x.length === 0 || x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

/** Sign a value with LINK_SIGNING_SECRET (calendar, QR, waitlist, unsubscribe links). */
export function signLink(value) {
  return hmac(env.linkSigningSecret || 'unset-link-secret', value);
}

export function verifyLink(value, sig) {
  return safeEqual(signLink(value), sig);
}

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

// ---------- Formatting ----------

/** 1500 -> 'Rs 1,500' (Section 11.9). */
export function formatFee(pkr) {
  return `Rs ${Number(pkr || 0).toLocaleString('en-US')}`;
}

export function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** CSV cell with formula-injection guard (G-R08). */
export function csvCell(value) {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows) {
  return `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

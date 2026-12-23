import { z } from 'zod';
import { badRequest } from '../utils/errors.js';

/**
 * Validate body, query and params with strict Zod schemas (N-R01).
 * Unknown fields are rejected with 400 and named in the message.
 * Parsed values are put on req.valid.
 */
export function validate(schemas = {}) {
  return (req, _res, next) => {
    req.valid = req.valid || {};
    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;
      const input = req[part] ?? {};
      const result = schema.safeParse(input);
      if (!result.success) return next(zodToError(result.error));
      req.valid[part] = result.data;
    }
    return next();
  };
}

export function zodToError(error) {
  const fields = new Set();
  const unknown = [];
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') unknown.push(...issue.keys);
    else if (issue.path.length) fields.add(String(issue.path[0]));
  }
  if (unknown.length) {
    return badRequest(`Unknown field: ${unknown.join(', ')}.`, { fields: unknown });
  }
  const list = [...fields];
  const first = error.issues.find((i) => i.code !== 'unrecognized_keys');
  const detail = first?.message && !/^(Required|Expected)/.test(first.message) ? ` ${first.message}` : '';
  return badRequest(
    list.length ? `Please check: ${list.join(', ')}.${detail}` : 'Invalid input.',
    { fields: list },
  );
}

/**
 * Reject objects and operators such as {"$ne": ""} anywhere in body or query (N-R02).
 */
export function rejectOperators(req, _res, next) {
  const bad = findOperatorKey(req.body) || findOperatorKey(req.query);
  if (bad) return next(badRequest(`Field names may not start with "$" or contain ".": ${bad}.`));
  return next();
}

function findOperatorKey(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return null;
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.') || /\[\$/.test(key)) return key;
    const inner = findOperatorKey(value[key], depth + 1);
    if (inner) return inner;
  }
  return null;
}

// ---------- shared field schemas ----------
export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'must be an id');
export const dateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD')
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), 'must be a real date');
export const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be HH:MM');
export const isoInstant = z
  .string()
  .refine((s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(s), 'must be an ISO time')
  .transform((s) => new Date(s));
export const nameStr = z.string().trim().min(2, 'must be 2 to 80 characters').max(80, 'must be 2 to 80 characters');
export const emailStr = z.string().trim().toLowerCase().email('must be a valid email').max(160);
export const phoneStr = z.string().trim().min(10).max(20);
export const reasonStr = z.string().trim().max(200, 'must be 200 characters or fewer');

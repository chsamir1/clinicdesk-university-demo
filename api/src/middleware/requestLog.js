import crypto from 'node:crypto';
import { maskPhonesInText } from '../utils/misc.js';

/**
 * Request IDs and JSON log lines (Q-R06). Each request gets x-request-id (kept
 * from the caller when it is safe, made otherwise). Log lines hold id, method,
 * route pattern, status and duration. No bodies, cookies or query values are logged.
 */
export function requestId(req, res, next) {
  const given = req.get('x-request-id');
  req.id = given && /^[A-Za-z0-9._-]{1,64}$/.test(given) ? given : crypto.randomUUID();
  res.setHeader('x-request-id', req.id);
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    if (process.env.LOG_REQUESTS === 'false') return;
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const route = req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : 'unmatched';
    log('info', {
      id: req.id,
      method: req.method,
      route,
      status: res.statusCode,
      ms: Math.round(ms),
    });
  });
  next();
}

export function log(level, fields) {
  const line = JSON.stringify({ t: new Date().toISOString(), level, ...fields });
  // Phone numbers stay masked even if one slipped into a message (N-R08).
  const safe = maskPhonesInText(line);
  if (level === 'error') console.error(safe);
  else console.log(safe);
}

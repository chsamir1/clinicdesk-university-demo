import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import { rejectOperators } from './middleware/validate.js';
import { log, requestId } from './middleware/requestLog.js';
import { docsRouter } from './docs/openapi.js';
import { router as publicRouter } from './routes/public.js';
import { router as patientRouter } from './routes/patient.js';
import { router as authRouter } from './routes/auth.js';
import { router as adminRouter } from './routes/admin.js';
import { router as doctorRouter } from './routes/doctor.js';
import { router as filesRouter } from './routes/files.js';
import { router as botRouter } from './routes/bot.js';
import { router as internalRouter } from './routes/internal.js';
import { devOutbox } from './services/mail.js';
import { AppError } from './utils/errors.js';
import { maskPhonesInText } from './utils/misc.js';

/**
 * Build the Express app. Options let tests switch rate limits off.
 */
export function createApp({ rateLimits = true } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', /^\d+$/.test(env.trustProxy) ? Number(env.trustProxy) : env.trustProxy);

  app.use(requestId);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          frameAncestors: ["'none'"],
        },
      },
      strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true },
    }),
  );
  // CORS accepts only the clinic origins in CORS_ORIGIN (M-R08, M-R20).
  app.use(
    cors({
      origin: (origin, cb) => cb(null, Boolean(origin) && env.corsOrigin.includes(origin)),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));
  app.use(cookieParser());
  app.use(rejectOperators);

  // Application rate limits on public write routes, in addition to Cloudflare (N-R04, M-R07).
  if (rateLimits) {
    const limiter = (max, windowMs = 60000) =>
      rateLimit({
        windowMs,
        limit: max,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        handler: (req, res) => {
          res.status(429).json({
            error: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Please wait a minute and try again.', requestId: req.id },
          });
        },
      });
    app.post('/api/bookings', limiter(30));
    app.post('/api/patient/request-code', limiter(10));
    app.post('/api/patient/verify-code', limiter(20));
    app.post('/api/auth/login', limiter(20));
    app.post('/api/auth/forgot-password', limiter(5));
    app.post('/api/waitlist', limiter(10));
  }

  app.use('/api', docsRouter);
  app.use('/api', publicRouter);
  app.use('/api', patientRouter);
  app.use('/api', authRouter);
  app.use('/api', filesRouter);
  app.use('/api', adminRouter);
  app.use('/api', doctorRouter);
  app.use('/api', botRouter);
  app.use('/api', internalRouter);

  // Development outbox for one-time codes while no email key is set. Never in production.
  if (env.devOutbox && !env.isProduction) {
    app.get('/api/dev/outbox', (_req, res) => res.json({ messages: devOutbox }));
  }

  app.use('/api', (req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Not found.')));

  app.use((err, req, res, _next) => {
    let status = err.status || err.statusCode || 500;
    let code = err.code && typeof err.code === 'string' ? err.code : 'SERVER_ERROR';
    let message = err.message || 'Something went wrong.';
    if (err.type === 'entity.parse.failed') {
      status = 400;
      code = 'INVALID_JSON';
      message = 'The request body is not valid JSON.';
    } else if (err.type === 'entity.too.large') {
      status = 413;
      code = 'TOO_LARGE';
      message = 'The request is too large.';
    } else if (err.name === 'CastError' || err.name === 'ValidationError') {
      status = 400;
      code = 'INVALID_INPUT';
      message = 'Invalid input.';
    } else if (!(err instanceof AppError) && status >= 500) {
      code = 'SERVER_ERROR';
      message = 'Something went wrong. Please try again.';
    }
    if (status >= 500) {
      log('error', { id: req.id, error: maskPhonesInText(String(err.stack || err.message)).slice(0, 2000) });
    }
    const body = { error: { code, message, requestId: req.id } };
    if (err.extra?.fields) body.error.fields = err.extra.fields;
    res.status(status).json(body);
  });

  return app;
}

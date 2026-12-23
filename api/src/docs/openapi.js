// OpenAPI 3 file made from the route schemas (Q-R05). The served documentation
// lists public, patient, auth, admin and doctor routes with fake-data examples.
// Bot and internal routes are documented in the repository only (docs/bot-and-internal-api.md).
import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { schemas as pub } from '../routes/public.js';
import { schemas as pat } from '../routes/patient.js';
import { schemas as auth } from '../routes/auth.js';
import { schemas as adm } from '../routes/admin.js';
import { schemas as doc } from '../routes/doctor.js';

const js = (schema) => {
  const out = z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input' });
  delete out.$schema;
  return out;
};

const queryParams = (schema) =>
  Object.entries(js(schema).properties || {}).map(([name, s]) => ({
    name,
    in: 'query',
    required: (js(schema).required || []).includes(name),
    schema: s,
  }));

const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '665f00000000000000000a01' } };

const EXAMPLES = {
  booking: {
    doctorId: '665f00000000000000000a01',
    start: '2026-12-14T05:00:00.000Z',
    name: 'Fatima Chaudhry',
    phone: '0300 0000001',
    email: 'patient01@example.com',
    reason: 'Check-up',
  },
};

/** [method, path, tag, summary, {body, query, params, security, example}] */
const ROUTES = [
  ['get', '/api/health', 'Public', 'Status and database check'],
  ['get', '/api/status', 'Public', 'Service states for the status page'],
  ['get', '/api/clinic', 'Public', 'Clinic name, address, phone and hours'],
  ['get', '/api/home', 'Public', 'Open status and next free slot of each doctor'],
  ['get', '/api/doctors', 'Public', 'Active doctors; filter by specialty', { query: pub.doctorsQuery }],
  ['get', '/api/doctors/{id}', 'Public', 'Doctor profile', { params: [idParam] }],
  ['get', '/api/doctors/{id}/slots', 'Public', 'Free slots of one PKT date (UTC times)', { params: [idParam], query: pub.slotsQuery }],
  ['post', '/api/bookings', 'Public', 'Create a booking', { body: pub.bookingBody, example: EXAMPLES.booking }],
  ['post', '/api/waitlist', 'Public', 'Join the waitlist', { body: pub.waitlistBody }],
  ['post', '/api/patient/request-code', 'Patient', 'Send a one-time code', { body: pat.requestCode, example: { email: 'patient01@example.com' } }],
  ['post', '/api/patient/verify-code', 'Patient', 'Check the code and start a 30-minute session', { body: pat.verifyCode, example: { email: 'patient01@example.com', code: '123456' } }],
  ['post', '/api/patient/logout', 'Patient', 'End the session'],
  ['get', '/api/me/bookings', 'Patient', 'Own bookings', { security: 'patient' }],
  ['post', '/api/me/bookings/{id}/cancel', 'Patient', 'Cancel own booking', { params: [idParam], security: 'patient' }],
  ['post', '/api/me/bookings/{id}/move', 'Patient', 'Move own booking', { params: [idParam], body: pat.move, security: 'patient' }],
  ['patch', '/api/me/preferences', 'Patient', 'WhatsApp and email opt-in', { body: pat.preferences, security: 'patient' }],
  ['get', '/api/me/reports', 'Patient', 'Own reports list', { security: 'patient' }],
  ['get', '/api/me/data', 'Patient', 'Download own data (JSON)', { security: 'patient' }],
  ['post', '/api/me/data-requests', 'Patient', 'Ask for deletion', { body: pat.dataRequest, security: 'patient' }],
  ['post', '/api/auth/login', 'Auth', 'Admin or doctor login', { body: auth.login, example: { email: 'admin@example.com', password: 'correct-horse-battery' } }],
  ['post', '/api/auth/logout', 'Auth', 'End the session', { security: 'staff' }],
  ['get', '/api/auth/me', 'Auth', 'Current user and role', { security: 'staff' }],
  ['post', '/api/auth/change-password', 'Auth', 'Change password', { body: auth.changePassword, security: 'staff' }],
  ['post', '/api/auth/forgot-password', 'Auth', 'Send reset link', { body: auth.forgot }],
  ['post', '/api/auth/reset-password', 'Auth', 'Set a new password', { body: auth.reset }],
  ['get', '/api/admin/dashboard', 'Admin', 'Dashboard figures and items that need attention', { security: 'staff' }],
  ['get', '/api/admin/doctors', 'Admin', 'List doctors', { security: 'staff' }],
  ['post', '/api/admin/doctors', 'Admin', 'Create a doctor', { body: adm.doctor, security: 'staff' }],
  ['patch', '/api/admin/doctors/{id}', 'Admin', 'Edit or deactivate a doctor', { params: [idParam], body: adm.doctor.partial(), security: 'staff' }],
  ['delete', '/api/admin/doctors/{id}', 'Admin', 'Delete a doctor with no bookings', { params: [idParam], security: 'staff' }],
  ['put', '/api/admin/doctors/{id}/schedule', 'Admin', 'Weekly schedule', { params: [idParam], body: adm.schedule, security: 'staff' }],
  ['get', '/api/admin/time-off', 'Admin', 'Holidays and leave', { security: 'staff' }],
  ['post', '/api/admin/time-off', 'Admin', 'Add a holiday or leave', { body: adm.timeOff, security: 'staff' }],
  ['delete', '/api/admin/time-off/{id}', 'Admin', 'Remove a holiday or leave', { params: [idParam], security: 'staff' }],
  ['get', '/api/admin/bookings', 'Admin', 'List and search bookings (20 per page)', { query: adm.bookingsQuery, security: 'staff' }],
  ['post', '/api/admin/bookings', 'Admin', 'Create a booking for a patient', { body: adm.bookingCreate, security: 'staff' }],
  ['patch', '/api/admin/bookings/{id}', 'Admin', 'Move or change status', { params: [idParam], body: adm.bookingPatch, security: 'staff' }],
  ['post', '/api/admin/checkin', 'Admin', 'Check in by QR token or reference', { body: adm.checkin, security: 'staff' }],
  ['get', '/api/admin/patients', 'Admin', 'Patients', { security: 'staff' }],
  ['post', '/api/admin/patients/{id}/anonymise', 'Admin', 'Anonymise a patient', { params: [idParam], security: 'staff' }],
  ['get', '/api/admin/settings', 'Admin', 'Clinic settings', { security: 'staff' }],
  ['put', '/api/admin/settings', 'Admin', 'Change clinic settings', { body: adm.settings, security: 'staff' }],
  ['get', '/api/admin/users', 'Admin', 'Accounts', { security: 'staff' }],
  ['post', '/api/admin/users', 'Admin', 'Create an account', { body: adm.userCreate, security: 'staff' }],
  ['patch', '/api/admin/users/{id}', 'Admin', 'Deactivate or reset an account', { params: [idParam], body: adm.userPatch, security: 'staff' }],
  ['get', '/api/admin/notifications', 'Admin', 'Notification log', { query: adm.notificationsQuery, security: 'staff' }],
  ['post', '/api/admin/notifications/{id}/retry', 'Admin', 'Retry a failed notice', { params: [idParam], security: 'staff' }],
  ['get', '/api/admin/audit', 'Admin', 'Audit log', { security: 'staff' }],
  ['get', '/api/admin/reports', 'Admin', 'Reports', { query: adm.reportQuery, security: 'staff' }],
  ['get', '/api/admin/reports.csv', 'Admin', 'Reports as CSV', { query: adm.reportQuery, security: 'staff' }],
  ['post', '/api/admin/campaigns', 'Admin', 'Send a campaign to opted-in patients', { body: adm.campaign, security: 'staff' }],
  ['get', '/api/admin/data-requests', 'Admin', 'Deletion requests', { security: 'staff' }],
  ['post', '/api/admin/files', 'Admin', 'Upload a photo or report (multipart)', { security: 'staff' }],
  ['get', '/api/files/{id}/link', 'Files', 'Signed link (15 minutes)', { params: [idParam] }],
  ['get', '/api/doctor/day', 'Doctor', 'Own day list', { query: doc.dayQuery, security: 'staff' }],
  ['get', '/api/doctor/appointments/{id}', 'Doctor', 'Own appointment and own earlier visits', { params: [idParam], security: 'staff' }],
  ['patch', '/api/doctor/appointments/{id}/outcome', 'Doctor', 'completed or no_show', { params: [idParam], body: doc.outcome, security: 'staff' }],
  ['put', '/api/doctor/appointments/{id}/visit', 'Doctor', 'Notes and follow-up', { params: [idParam], body: doc.visit, security: 'staff' }],
  ['post', '/api/doctor/time-off', 'Doctor', 'Block time', { body: doc.timeOff, security: 'staff' }],
  ['get', '/api/doctor/summary', 'Doctor', 'Counts for today and this week', { security: 'staff' }],
  ['get', '/api/doctor/reports', 'Doctor', 'Own report', { query: doc.reportQuery, security: 'staff' }],
];

export function buildOpenApi() {
  const paths = {};
  for (const [method, path, tag, summary, opts = {}] of ROUTES) {
    const op = { tags: [tag], summary, responses: { 200: { description: 'OK' }, 400: { $ref: '#/components/responses/Error' } } };
    const params = [...(opts.params || []), ...(opts.query ? queryParams(opts.query) : [])];
    if (params.length) op.parameters = params;
    if (opts.body) {
      op.requestBody = { required: true, content: { 'application/json': { schema: js(opts.body), ...(opts.example ? { example: opts.example } : {}) } } };
    }
    if (opts.security === 'staff') op.security = [{ staffCookie: [] }];
    if (opts.security === 'patient') op.security = [{ patientCookie: [] }];
    paths[path] = paths[path] || {};
    paths[path][method] = op;
  }
  return {
    openapi: '3.0.3',
    info: {
      title: 'ClinicDesk API',
      version: env.appVersion,
      description: 'Appointments, reminders and a shared chat inbox for small clinics. All times are stored in UTC and shown in PKT (UTC+5). Examples use fake data only.',
    },
    servers: [{ url: '/' }],
    tags: ['Public', 'Patient', 'Auth', 'Admin', 'Doctor', 'Files'].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        staffCookie: { type: 'apiKey', in: 'cookie', name: 'cd_session' },
        patientCookie: { type: 'apiKey', in: 'cookie', name: 'cd_patient' },
      },
      responses: {
        Error: {
          description: 'Error',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  error: {
                    type: 'object',
                    properties: { code: { type: 'string', example: 'SLOT_TAKEN' }, message: { type: 'string' }, requestId: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}

export const docsRouter = Router();
let spec = null;
const getSpec = () => {
  spec = spec || buildOpenApi();
  return spec;
};
docsRouter.get('/openapi.json', (_req, res) => res.json(getSpec()));
docsRouter.use(
  '/docs',
  swaggerUi.serve,
  swaggerUi.setup(null, { swaggerOptions: { url: '/api/openapi.json' }, customSiteTitle: 'ClinicDesk API docs' }),
);

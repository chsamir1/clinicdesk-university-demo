// Files and media in Cloudinary (Module I, Section 10.6). No upload is written
// to the server disk (I-R01): multer keeps the file in memory only.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { adminOnly, readPatient, readStaff } from '../middleware/auth.js';
import { validate, objectId } from '../middleware/validate.js';
import { Appointment, Doctor, FileAsset } from '../models/index.js';
import { audit } from '../services/core.js';
import { files } from '../services/integrations.js';
import { notifyAppointment } from '../services/notifications.js';
import { AppError, badRequest, notFound, unauthorized } from '../utils/errors.js';
import { MINUTE } from '../utils/time.js';

export const router = Router();

const MB = 1024 * 1024;
export const LIMITS = { photo: 5 * MB, report: 10 * MB }; // to verify against the Cloudinary plan (I-R02)

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITS.report, files: 1 } });

/** File type by content, not by name (I-R02). */
export function sniffType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (buf.slice(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

function fileService() {
  const svc = files();
  if (!svc) throw new AppError(502, 'FILE_SERVICE_DOWN', 'File service unavailable.');
  return svc;
}

const uploadFields = z
  .object({
    kind: z.enum(['photo', 'report']),
    doctorId: objectId.optional(),
    appointmentId: objectId.optional(),
    title: z.string().trim().max(120).optional(),
  })
  .strict();

// Drain a bounded, rejected upload before returning 401/403. We do not parse,
// save or forward its content. Otherwise clients still sending a file can
// receive a connection reset instead of the proper authorization error.
function rejectUpload(err, req, res, next) {
  const length = Number(req.get('content-length'));
  if (![401, 403].includes(err.status) || !req.is('multipart/form-data') || req.readableEnded ||
      !Number.isSafeInteger(length) || length <= 0 || length > LIMITS.report + 64 * 1024) {
    return next(err);
  }
  let timer;
  function finish() {
    clearTimeout(timer);
    req.off('end', finish);
    req.off('aborted', finish);
    req.off('error', finish);
    if (!res.destroyed) next(err);
  }
  timer = setTimeout(finish, 3000);
  req.once('end', finish);
  req.once('aborted', finish);
  req.once('error', finish);
  req.resume();
}

router.post('/admin/files', ...adminOnly, rejectUpload, (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'FILE_TOO_LARGE', 'The file is too large.'));
    if (err) return next(badRequest('Upload failed. Send one file in the field "file".'));
    return next();
  });
}, async (req, res) => {
  const parsed = uploadFields.safeParse(req.body || {});
  if (!parsed.success) throw badRequest('Please check: kind, doctorId or appointmentId.');
  const { kind, doctorId, appointmentId, title } = parsed.data;
  if (!req.file) throw badRequest('Please check: file.', { fields: ['file'] });
  const type = sniffType(req.file.buffer);
  if (kind === 'photo') {
    if (!type || !['image/jpeg', 'image/png', 'image/webp'].includes(type.mime)) {
      throw new AppError(415, 'WRONG_FILE_TYPE', 'A photo must be a JPG, PNG or WebP image.');
    }
    if (req.file.size > LIMITS.photo) throw new AppError(413, 'FILE_TOO_LARGE', 'A photo can be up to 5 MB.');
    if (!doctorId) throw badRequest('Please check: doctorId.', { fields: ['doctorId'] });
    const doctor = await Doctor.findById(doctorId);
    if (!doctor) throw notFound('Doctor not found.');
    const svc = fileService();
    let result;
    try {
      result = await svc.upload(req.file.buffer, { folder: 'clinicdesk/photos', resourceType: 'image', deliveryType: 'upload' });
    } catch {
      throw new AppError(502, 'FILE_SERVICE_DOWN', 'File service unavailable.');
    }
    // The database record is written only after Cloudinary confirms (I-R08).
    const asset = await FileAsset.create({
      kind: 'photo',
      publicId: result.public_id,
      resourceType: 'image',
      deliveryType: 'upload',
      format: result.format,
      url: svc.photoUrl(result.public_id, 480),
      bytes: req.file.size,
      mime: type.mime,
      doctorId: doctor._id,
      uploadedBy: req.user._id,
    });
    const old = doctor.photo?.publicId;
    doctor.photo = { publicId: result.public_id, url: asset.url };
    await doctor.save();
    if (old) {
      await svc.destroy(old, { resourceType: 'image', deliveryType: 'upload' }).catch(() => {});
      await FileAsset.deleteOne({ publicId: old });
    }
    await audit(req.user, 'file.photo_uploaded', String(doctor._id));
    return res.status(201).json({ id: String(asset._id), kind: 'photo', url: asset.url });
  }

  // Report PDF (private asset).
  if (!type || type.mime !== 'application/pdf') throw new AppError(415, 'WRONG_FILE_TYPE', 'A report must be a PDF file.');
  if (!appointmentId) throw badRequest('Please check: appointmentId.', { fields: ['appointmentId'] });
  const appt = await Appointment.findById(appointmentId).lean();
  if (!appt) throw notFound('Booking not found.');
  const svc = fileService();
  let result;
  try {
    result = await svc.upload(req.file.buffer, { folder: 'clinicdesk/reports', resourceType: 'image', deliveryType: 'authenticated', format: 'pdf' });
  } catch {
    throw new AppError(502, 'FILE_SERVICE_DOWN', 'File service unavailable.');
  }
  const asset = await FileAsset.create({
    kind: 'report',
    publicId: result.public_id,
    resourceType: 'image',
    deliveryType: 'authenticated',
    format: 'pdf',
    bytes: req.file.size,
    mime: 'application/pdf',
    appointmentId: appt._id,
    patientId: appt.patientId,
    doctorId: appt.doctorId,
    title: title || 'Visit report',
    uploadedBy: req.user._id,
  });
  await audit(req.user, 'file.report_attached', appt.reference, { fileId: String(asset._id) });
  await notifyAppointment('report_ready', appt, { stamp: String(asset._id), fileId: asset._id }).catch(() => {});
  return res.status(201).json({ id: String(asset._id), kind: 'report', title: asset.title, bytes: asset.bytes });
});

router.get('/admin/files', ...adminOnly, validate({ query: z.object({ appointmentId: objectId }).strict() }), async (req, res) => {
  const list = await FileAsset.find({ kind: 'report', appointmentId: req.valid.query.appointmentId }).sort({ createdAt: -1 }).lean();
  res.json({ files: list.map((f) => ({ id: String(f._id), title: f.title, bytes: f.bytes, uploadedAt: f.createdAt })) });
});

router.delete('/admin/files/:id', ...adminOnly, validate({ params: z.object({ id: objectId }).strict() }), async (req, res) => {
  const f = await FileAsset.findById(req.valid.params.id).lean();
  if (!f) throw notFound('File not found.');
  const svc = fileService();
  await svc.destroy(f.publicId, { resourceType: f.resourceType, deliveryType: f.deliveryType });
  await FileAsset.deleteOne({ _id: f._id });
  await audit(req.user, 'file.deleted', String(f._id), { kind: f.kind });
  res.json({ ok: true });
});

/**
 * Signed link, made per request after a permission check, valid 15 minutes
 * (I-R04, I-R05): admin, the treating doctor, or the owning patient.
 */
router.get('/files/:id/link', validate({ params: z.object({ id: objectId }).strict() }), async (req, res) => {
  const f = await FileAsset.findById(req.valid.params.id).lean();
  const staff = await readStaff(req);
  const patient = staff ? null : readPatient(req);
  if (!staff && !patient) throw unauthorized();
  if (!f || f.kind === 'photo') throw notFound('File not found.');
  let allowed = false;
  if (staff?.role === 'admin') allowed = true;
  else if (staff?.role === 'doctor') allowed = Boolean(f.doctorId && String(f.doctorId) === String(staff.doctorId));
  else if (patient && f.appointmentId) {
    allowed = Boolean(await Appointment.exists({ _id: f.appointmentId, contactEmail: patient.email }));
  }
  if (!allowed) throw notFound('File not found.');
  const svc = fileService();
  const expiresAt = new Date(Date.now() + 15 * MINUTE);
  const url = svc.signedUrl(f.publicId, { format: f.format || 'pdf', resourceType: f.resourceType, deliveryType: f.deliveryType, expiresAt });
  res.json({ url, expiresAt });
});

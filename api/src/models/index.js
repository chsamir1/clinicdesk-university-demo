// Collections and indexes of Section 9. Dates are stored as UTC.
// Only the API connects to the database. The AI never does (CR-14).
import mongoose from 'mongoose';

const { Schema } = mongoose;
const ObjectId = Schema.Types.ObjectId;

// ---------- users ----------
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['admin', 'doctor'], required: true },
    doctorId: { type: ObjectId, ref: 'Doctor', default: null },
    active: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: true },
    failedLogins: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
    resetTokenHash: { type: String, default: null, select: false },
    resetTokenExpires: { type: Date, default: null, select: false },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true },
);
userSchema.index({ email: 1 }, { unique: true });

// ---------- doctors ----------
const doctorSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    specialty: { type: String, required: true, trim: true },
    qualifications: { type: String, default: '' },
    bio: { type: String, default: '' },
    photo: {
      publicId: { type: String, default: null },
      url: { type: String, default: null },
    },
    feePkr: { type: Number, required: true, min: 0 },
    slotMinutes: { type: Number, enum: [10, 15, 20, 30], required: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
doctorSchema.index({ active: 1, specialty: 1 });

// ---------- schedules ----------
const scheduleSchema = new Schema(
  {
    doctorId: { type: ObjectId, ref: 'Doctor', required: true },
    weekday: { type: Number, min: 0, max: 6, required: true },
    start: { type: String, required: true }, // HH:MM PKT
    end: { type: String, required: true }, // HH:MM PKT
  },
  { timestamps: true },
);
scheduleSchema.index({ doctorId: 1, weekday: 1, start: 1 }, { unique: true });

// ---------- timeOff ----------
const timeOffSchema = new Schema(
  {
    scope: { type: String, enum: ['clinic', 'doctor'], required: true },
    doctorId: { type: ObjectId, ref: 'Doctor', default: null },
    startUtc: { type: Date, required: true },
    endUtc: { type: Date, required: true },
    reason: { type: String, default: '' },
    createdBy: { type: ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'timeOff' },
);
timeOffSchema.index({ doctorId: 1, startUtc: 1 });

// ---------- patients ----------
const patientSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    phoneE164: { type: String, required: true },
    email: { type: String, default: null, lowercase: true, trim: true },
    emailOptIn: { type: Boolean, default: false }, // campaigns (C-R08, L-R06)
    whatsappOptIn: { type: Boolean, default: true }, // WhatsApp notices (C-R08, H-R11)
    anonymised: { type: Boolean, default: false },
  },
  { timestamps: true },
);
patientSchema.index({ phoneE164: 1 }, { unique: true });
patientSchema.index({ email: 1 });

// ---------- appointments ----------
const historySchema = new Schema(
  {
    at: { type: Date, default: Date.now },
    action: String,
    by: String,
    from: Schema.Types.Mixed,
    to: Schema.Types.Mixed,
    fromDoctorId: ObjectId,
    toDoctorId: ObjectId,
  },
  { _id: false },
);

export const APPOINTMENT_STATUSES = [
  'booked',
  'completed',
  'cancelled_by_patient',
  'cancelled_by_clinic',
  'no_show',
];

const appointmentSchema = new Schema(
  {
    reference: { type: String, required: true },
    doctorId: { type: ObjectId, ref: 'Doctor', required: true },
    patientId: { type: ObjectId, ref: 'Patient', required: true },
    startUtc: { type: Date, required: true },
    endUtc: { type: Date, required: true },
    activeSlotKey: { type: String },
    status: { type: String, enum: APPOINTMENT_STATUSES, default: 'booked' },
    source: { type: String, enum: ['web', 'whatsapp', 'admin'], required: true },
    reason: { type: String, default: '' },
    contactName: { type: String, required: true },
    contactPhone: { type: String, required: true },
    demoWhatsappConsent: { type: Boolean, default: undefined },
    demoAiConsent: { type: Boolean, default: false },
    contactEmail: { type: String, default: null, lowercase: true },
    feePkr: { type: Number, default: 0 },
    arrivedAt: { type: Date, default: null },
    needsAttention: { type: String, default: null },
    history: [historySchema],
  },
  { timestamps: true },
);
appointmentSchema.index({ reference: 1 }, { unique: true });
appointmentSchema.index({ activeSlotKey: 1 }, { unique: true, sparse: true });
appointmentSchema.index({ doctorId: 1, startUtc: 1 });
appointmentSchema.index({ contactEmail: 1, startUtc: 1 });
appointmentSchema.index({ contactPhone: 1, startUtc: 1 });

// ---------- visits ----------
const visitSchema = new Schema(
  {
    appointmentId: { type: ObjectId, ref: 'Appointment', required: true },
    doctorId: { type: ObjectId, ref: 'Doctor', required: true },
    patientId: { type: ObjectId, ref: 'Patient', required: true },
    notes: { type: String, default: '', maxlength: 2000 },
    followUpDate: { type: String, default: null }, // YYYY-MM-DD (PKT)
    followUpMessage: { type: String, default: '', maxlength: 160 },
    followUpStatus: { type: String, enum: [null, 'pending', 'queued', 'cancelled'], default: null },
  },
  { timestamps: true },
);
visitSchema.index({ appointmentId: 1 }, { unique: true });
visitSchema.index({ followUpDate: 1, followUpStatus: 1 });

// ---------- otpCodes ----------
const otpSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true },
    codeHash: { type: String, required: true },
    deliveryStatus: { type: String, enum: ["sent","failed"], default: undefined },
    providerMessageId: { type: String, default: undefined },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'otpCodes' },
);
// Codes stop working at expiresAt (10 minutes). The documents are removed one
// hour later so the 3-per-hour request limit (C-R04) can still be counted.
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
otpSchema.index({ email: 1 });

// ---------- files ----------
const fileSchema = new Schema(
  {
    kind: { type: String, enum: ['photo', 'report', 'chatmedia'], required: true },
    publicId: { type: String, required: true },
    resourceType: { type: String, default: 'image' },
    deliveryType: { type: String, default: 'upload' },
    format: { type: String, default: null },
    url: { type: String, default: null },
    bytes: Number,
    mime: String,
    appointmentId: { type: ObjectId, ref: 'Appointment', default: null },
    patientId: { type: ObjectId, ref: 'Patient', default: null },
    doctorId: { type: ObjectId, ref: 'Doctor', default: null },
    chatwootConversationId: { type: String, default: null },
    title: { type: String, default: '' },
    uploadedBy: { type: ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);
fileSchema.index({ publicId: 1 }, { unique: true });
fileSchema.index({ appointmentId: 1 });

// ---------- notifications (no message body is stored, H-R06) ----------
export const NOTIFICATION_TYPES = [
  'booking_confirmation',
  'booking_cancelled',
  'booking_moved',
  'reminder',
  'follow_up',
  'report_ready',
  'waitlist_open',
  'campaign',
];
const notificationSchema = new Schema(
  {
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    channel: { type: String, enum: ['email', 'whatsapp'], required: true },
    appointmentId: { type: ObjectId, ref: 'Appointment', default: null },
    patientId: { type: ObjectId, ref: 'Patient', default: null },
    visitId: { type: ObjectId, ref: 'Visit', default: null },
    waitlistId: { type: ObjectId, ref: 'Waitlist', default: null },
    campaignId: { type: ObjectId, ref: 'Campaign', default: null },
    fileId: { type: ObjectId, ref: 'File', default: null },
    dedupeKey: { type: String, required: true },
    dueAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['queued', 'sending', 'sent', 'failed', 'skipped'],
      default: 'queued',
    },
    reason: { type: String, default: '' },
    tries: { type: Number, default: 0 },
    lastAttemptAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    providerMessageId: { type: String, default: null },
    meta: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);
notificationSchema.index({ dedupeKey: 1 }, { unique: true });
notificationSchema.index({ status: 1, dueAt: 1 });
notificationSchema.index({ providerMessageId: 1 }, { sparse: true });

// ---------- campaigns ----------
const campaignSchema = new Schema(
  {
    subject: { type: String, required: true },
    bodyText: { type: String, required: true },
    audienceCount: { type: Number, default: 0 },
    brevoCampaignId: { type: String, default: null },
    status: { type: String, enum: ['draft', 'sending', 'sent'], default: 'sending' },
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
campaignSchema.index({ createdAt: 1 });

// ---------- chatSessions ----------
const chatSessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true },
    channel: { type: String, enum: ['web', 'whatsapp'], required: true },
    phoneE164: { type: String, default: null },
    chatwootConversationId: { type: String, default: null },
    handedOff: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'chatSessions' },
);
chatSessionSchema.index({ tokenHash: 1 }, { unique: true });
chatSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// ---------- auditLogs ----------
const auditSchema = new Schema(
  {
    actorId: { type: ObjectId, default: null },
    actorLabel: { type: String, default: '' },
    action: { type: String, required: true },
    target: { type: String, default: '' },
    meta: { type: Schema.Types.Mixed, default: {} },
    at: { type: Date, default: Date.now },
  },
  { collection: 'auditLogs' },
);
auditSchema.index({ at: -1 });

// ---------- settings (single document) ----------
const settingsSchema = new Schema(
  {
    _id: { type: String, default: 'clinic' },
    clinicName: { type: String, default: 'ClinicDesk Family Clinic' },
    address: { type: String, default: '' },
    phone: { type: String, default: '' },
    whatsappNumber: { type: String, default: '' },
    hoursText: { type: String, default: '' },
    mapUrl: { type: String, default: '' },
    faq: [{ _id: false, q: String, a: String }],
    leadHours: { type: Number, default: 2 },
    horizonDays: { type: Number, default: 30 },
    cutoffHours: { type: Number, default: 2 },
    reminderHours: { type: [Number], default: [24, 2] },
    followUpSendTime: { type: String, default: '09:00' },
    quietStart: { type: String, default: '21:00' },
    quietEnd: { type: String, default: '08:00' },
    emailDailyLimit: { type: Number, default: 300 },
    botEnabled: { type: Boolean, default: true },
  },
  { timestamps: true },
);

// ---------- waitlist ----------
const waitlistSchema = new Schema(
  {
    doctorId: { type: ObjectId, ref: 'Doctor', required: true },
    name: { type: String, required: true },
    phoneE164: { type: String, required: true },
    email: { type: String, required: true, lowercase: true },
    fromDate: { type: String, required: true },
    toDate: { type: String, required: true },
    status: { type: String, enum: ['active', 'notified', 'left', 'expired'], default: 'active' },
    notifiedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'waitlist' },
);
waitlistSchema.index({ doctorId: 1, fromDate: 1, toDate: 1 });
// Entries are removed 30 days after their range ends.
waitlistSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });
waitlistSchema.index({ phoneE164: 1, status: 1 });

// ---------- dataRequests ----------
const dataRequestSchema = new Schema(
  {
    patientId: { type: ObjectId, ref: 'Patient', required: true },
    type: { type: String, enum: ['deletion'], default: 'deletion' },
    status: { type: String, enum: ['open', 'done'], default: 'open' },
    closedBy: { type: ObjectId, ref: 'User', default: null },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'dataRequests' },
);
dataRequestSchema.index({ status: 1, createdAt: 1 });

// ---------- counters (email per day, L-R05) ----------
const counterSchema = new Schema(
  { _id: String, count: { type: Number, default: 0 }, expiresAt: Date },
  { collection: 'counters' },
);
counterSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const User = mongoose.model('User', userSchema);
export const Doctor = mongoose.model('Doctor', doctorSchema);
export const Schedule = mongoose.model('Schedule', scheduleSchema);
export const TimeOff = mongoose.model('TimeOff', timeOffSchema);
export const Patient = mongoose.model('Patient', patientSchema);
export const Appointment = mongoose.model('Appointment', appointmentSchema);
export const Visit = mongoose.model('Visit', visitSchema);
export const OtpCode = mongoose.model('OtpCode', otpSchema);
export const FileAsset = mongoose.model('File', fileSchema);
export const Notification = mongoose.model('Notification', notificationSchema);
export const Campaign = mongoose.model('Campaign', campaignSchema);
export const ChatSession = mongoose.model('ChatSession', chatSessionSchema);
export const AuditLog = mongoose.model('AuditLog', auditSchema);
export const Settings = mongoose.model('Settings', settingsSchema);
export const Waitlist = mongoose.model('Waitlist', waitlistSchema);
export const DataRequest = mongoose.model('DataRequest', dataRequestSchema);
export const Counter = mongoose.model('Counter', counterSchema);

export const ALL_MODELS = {
  User,
  Doctor,
  Schedule,
  TimeOff,
  Patient,
  Appointment,
  Visit,
  OtpCode,
  FileAsset,
  Notification,
  Campaign,
  ChatSession,
  AuditLog,
  Settings,
  Waitlist,
  DataRequest,
  Counter,
};

/** Unique indexes that Section 9 requires; the index script checks each exists. */
export const REQUIRED_UNIQUE_INDEXES = [
  ['users', { email: 1 }],
  ['schedules', { doctorId: 1, weekday: 1, start: 1 }],
  ['patients', { phoneE164: 1 }],
  ['appointments', { reference: 1 }],
  ['appointments', { activeSlotKey: 1 }],
  ['visits', { appointmentId: 1 }],
  ['files', { publicId: 1 }],
  ['notifications', { dedupeKey: 1 }],
  ['chatSessions', { tokenHash: 1 }],
];

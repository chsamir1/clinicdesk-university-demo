// Reports (Module G). Fee figures are records, not income: there are no online payments.
import mongoose from 'mongoose';
import { Appointment, Doctor, Notification } from '../models/index.js';
import { badRequest } from '../utils/errors.js';
import { addDays, daysBetween, formatDateStr, pktDayEnd, pktDayStart } from '../utils/time.js';

const CANCELLED = ['cancelled_by_patient', 'cancelled_by_clinic'];

export function checkRange(from, to) {
  if (to < from) throw badRequest('Please check: to. The end date is before the start date.', { fields: ['to'] });
  if (daysBetween(from, to) + 1 > 366) throw badRequest('Please check: to. The range is at most 366 days.', { fields: ['to'] });
}

/** No-show rate = no_show / (completed + no_show) (G-R04). */
export function noShowRate(noShow, completed) {
  const denominator = noShow + completed;
  if (denominator === 0) return { rate: null, noShow, denominator, text: 'n/a' };
  const rate = (noShow / denominator) * 100;
  return { rate: Math.round(rate * 10) / 10, noShow, denominator, text: `${rate.toFixed(1)}% (${noShow} of ${denominator})` };
}

export async function buildReport({ from, to, doctorId = null, includeNotifications = true }) {
  checkRange(from, to);
  const match = { startUtc: { $gte: pktDayStart(from), $lt: pktDayEnd(to) } };
  if (doctorId) match.doctorId = new mongoose.Types.ObjectId(String(doctorId));

  const appts = await Appointment.find(match, {
    doctorId: 1,
    startUtc: 1,
    status: 1,
    source: 1,
    feePkr: 1,
  }).lean();
  const doctors = await Doctor.find({ _id: { $in: [...new Set(appts.map((a) => String(a.doctorId)))] } }, { name: 1 }).lean();
  const names = new Map(doctors.map((d) => [String(d._id), d.name]));

  const totals = { booked: 0, completed: 0, no_show: 0, cancelled: 0, total: appts.length };
  const sources = { web: 0, whatsapp: 0, admin: 0 };
  const perDoctor = new Map();
  let fees = 0;

  // Per day when the range is 31 days or less, per week otherwise (G-R02).
  const days = daysBetween(from, to) + 1;
  const weekly = days > 31;
  const buckets = new Map();
  for (let d = from, i = 0; d <= to; d = addDays(d, weekly ? 7 : 1), i += 1) {
    buckets.set(d, { label: weekly ? `Week of ${formatDateStr(d)}` : formatDateStr(d), start: d, count: 0 });
  }
  const bucketKeys = [...buckets.keys()];

  for (const a of appts) {
    const key = CANCELLED.includes(a.status) ? 'cancelled' : a.status;
    totals[key] += 1;
    sources[a.source] = (sources[a.source] || 0) + 1;
    if (a.status === 'completed') fees += a.feePkr || 0;
    const id = String(a.doctorId);
    if (!perDoctor.has(id)) {
      perDoctor.set(id, { doctorId: id, name: names.get(id) || 'Unknown', booked: 0, completed: 0, no_show: 0, cancelled: 0, total: 0 });
    }
    const pd = perDoctor.get(id);
    pd[key] += 1;
    pd.total += 1;
    const t = new Date(a.startUtc).getTime();
    let bucket = bucketKeys[0];
    for (const k of bucketKeys) {
      if (pktDayStart(k).getTime() <= t) bucket = k;
      else break;
    }
    if (bucket) buckets.get(bucket).count += 1;
  }

  const report = {
    range: { from, to, days, title: `${formatDateStr(from)} to ${formatDateStr(to)}` },
    granularity: weekly ? 'week' : 'day',
    totals,
    series: [...buckets.values()],
    perDoctor: [...perDoctor.values()].sort((a, b) => a.name.localeCompare(b.name)),
    noShow: noShowRate(totals.no_show, totals.completed),
    sources,
    fees: {
      totalPkr: fees,
      text: `PKR ${fees.toLocaleString('en-US')}`,
      label: 'PKR, fees recorded, not payments received',
    },
  };

  if (includeNotifications) {
    const rows = await Notification.aggregate([
      { $match: { dueAt: { $gte: pktDayStart(from), $lt: pktDayEnd(to) } } },
      { $group: { _id: { channel: '$channel', status: '$status' }, count: { $sum: 1 } } },
    ]);
    const summary = {};
    for (const ch of ['email', 'whatsapp']) summary[ch] = { sent: 0, failed: 0, skipped: 0, queued: 0 };
    for (const r of rows) {
      const ch = summary[r._id.channel];
      if (!ch) continue;
      const st = r._id.status === 'sending' ? 'queued' : r._id.status;
      ch[st] = (ch[st] || 0) + r.count;
    }
    report.notifications = summary;
  }
  return report;
}

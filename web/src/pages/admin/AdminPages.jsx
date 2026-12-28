import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BellOff, CalendarDays, CalendarRange, Camera, CircleAlert, Printer, UserRoundX } from 'lucide-react';
import { Card, CardContent, CardHeader } from '../../components/shadcn/card.jsx';
import { lazy, useEffect, useRef, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { del, get, patch, post, upload } from '../../api/client.js';
import { Ribbon } from '../../components/Ribbon.jsx';
import { ArrivedMark, Confirm, Empty, ErrorState, Field, PageTitle, Pager, QueryState, Stamp } from '../../components/ui.jsx';
import { LiveIndicator, useLive } from '../../hooks/useLive.jsx';
import { useTitle } from '../../hooks/useTitle.js';
import { fmtDate, fmtDateTime, fmtTime, pktDateOf, todayPkt } from '../../lib/format.js';
import { AuditPage, CampaignsPage, NotificationsPage, PatientDetail, PatientsPage, RequestsPage } from './AdminData.jsx';
import { DoctorEdit, DoctorsPage, SettingsPage, TimeOffPage, UsersPage } from './AdminSetup.jsx';

const WhatsAppInbox = lazy(() => import('./WhatsAppInbox.jsx'));
const ReportsPage = lazy(() => import('../reports/ReportView.jsx'));

export function useDoctorsList() {
  return useQuery({ queryKey: ['admin-doctors'], queryFn: () => get('/admin/doctors') });
}

// ---------- dashboard (F-R01) ----------
function Dashboard() {
  const qc = useQueryClient();
  const [allAttention, setAllAttention] = useState(false);
  useTitle('Admin dashboard');
  const q = useQuery({ queryKey: ['admin-dashboard'], queryFn: () => get('/admin/dashboard') });
  const live = useLive('/api/admin/events', () => qc.invalidateQueries({ queryKey: ['admin-dashboard'] }));
  // Poll every 15 seconds while the event stream is down (P-R04).
  useEffect(() => {
    if (live === 'live') return undefined;
    const t = setInterval(() => qc.invalidateQueries({ queryKey: ['admin-dashboard'] }), 15000);
    return () => clearInterval(t);
  }, [live, qc]);
  return (
    <div className="cd-admin-demo space-y-6">
      <section className="clinic-admin-intro" aria-labelledby="operations-title">
        <div>
          <p className="clinic-kicker">Staff workspace</p>
          <h1 id="operations-title">Clinic operations</h1>
          <p className="mt-2 text-sm text-muted">{fmtDate(new Date())} · Pakistan time</p>
          <div className="mt-3"><LiveIndicator state={live} /></div>
        </div>
        <nav aria-label="Front desk shortcuts" className="clinic-admin-quick">
          <Link to="/admin/bookings" className="btn btn-primary btn-sm">Bookings <ArrowRight size={16} aria-hidden="true" /></Link>
          <Link to="/admin/checkin" className="btn btn-quiet btn-sm">Patient check-in</Link>
          <Link to="/admin/whatsapp" className="btn btn-quiet btn-sm">WhatsApp inbox</Link>
          <Link to="/admin/doctors" className="btn btn-quiet btn-sm">Doctor schedules</Link>
        </nav>
      </section>
      <QueryState query={q}>
        {(d) => (
          <>
            <div className="cd-admin-section-heading">
              <div>
                <p className="cd-admin-eyebrow">Appointments</p>
                <h2 className="section-title">Booking overview</h2>
              </div>
              <Link to="/admin/bookings" className="btn btn-quiet btn-sm">View bookings <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            <dl className="cd-admin-kpis">
              {[
                ['Bookings today', d.figures.today, CalendarDays, 'teal'],
                ['Next 7 days', d.figures.next7Days, CalendarRange, 'blue'],
                ['No-shows this week', d.figures.noShowsThisWeek, UserRoundX, 'sand'],
                ['Failed notices today', d.figures.failedNotificationsToday, BellOff, 'sand'],
                ['Needs attention', d.figures.needsAttention, CircleAlert, 'teal'],
              ].map(([label, value, _Icon, tone]) => (
                <Card key={label} className="cd-admin-kpi" data-tone={tone}>
                  <CardHeader className="cd-admin-kpi-head">
                    <span className="cd-admin-kpi-icon" aria-hidden="true"><_Icon size={19} /></span>
                    <dt>{label}</dt>
                  </CardHeader>
                  <CardContent className="cd-admin-kpi-content">
                    <dd>{value}</dd>
                  </CardContent>
                </Card>
              ))}
            </dl>
            <section className="card card-pad" aria-labelledby="att">
              <h2 id="att" className="dot-title mb-2">Needs attention</h2>
              {d.needsAttention.length === 0 ? (
                <p className="py-2 text-muted">Nothing needs attention.</p>
              ) : (
                <>
                <ul className="ruled">
                  {(allAttention ? d.needsAttention : d.needsAttention.slice(0, 6)).map((n) => (
                    <li key={`${n.kind}-${n.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <span>{n.text}</span>
                      {n.kind === 'booking' && <Link to={`/admin/bookings/${n.id}`} className="btn btn-quiet btn-sm">Open</Link>}
                      {n.kind === 'deletion' && <Link to={`/admin/patients/${n.patientId}`} className="btn btn-quiet btn-sm">Open patient</Link>}
                      {n.kind === 'notification' && <Link to="/admin/notifications?status=failed" className="btn btn-quiet btn-sm">Notification log</Link>}
                    </li>
                  ))}
                </ul>
                {d.needsAttention.length > 6 && (
                  <button type="button" className="btn-link mt-1" aria-expanded={allAttention} onClick={() => setAllAttention((v) => !v)}>
                    {allAttention ? 'Show fewer' : `Show all ${d.needsAttention.length}`}
                  </button>
                )}
                </>
              )}
            </section>
            <section aria-labelledby="todays">
              <h2 id="todays" className="section-title mb-3">Today&apos;s bookings</h2>
              {d.todayBookings.length === 0 ? <Empty>No bookings today.</Empty> : <BookingsTable rows={d.todayBookings} showDate={false} />}
            </section>
          </>
        )}
      </QueryState>
    </div>
  );
}

export function BookingsTable({ rows, showDate = true }) {
  return (
    <div tabIndex={0} role="region" aria-label="Bookings" className="table-scroll">
      <table role="table" className="data-table stack tabular">
        <thead role="rowgroup">
          <tr role="row">
            {showDate && <th role="columnheader" scope="col">Date</th>}
            <th role="columnheader" scope="col">Time</th>
            <th role="columnheader" scope="col">Patient</th>
            <th role="columnheader" scope="col">Doctor</th>
            <th role="columnheader" scope="col">Status</th>
            <th role="columnheader" scope="col">Reference</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((b) => (
            <tr role="row" key={b.id}>
              {showDate && <td role="cell" data-label="Date">{fmtDate(b.start)}</td>}
              <td role="cell" data-label="Time">{fmtTime(b.start, false)}</td>
              <td role="cell" data-label="Patient">
                <Link to={`/admin/bookings/${b.id}`}>{b.patientName}</Link>
                <span className="block text-xs text-muted">{b.phone}</span>
              </td>
              <td role="cell" data-label="Doctor">{b.doctor?.name}</td>
              <td role="cell" data-label="Status" className="space-x-1 whitespace-nowrap"><Stamp status={b.status} />{b.arrivedAt && <ArrivedMark />}{b.needsAttention && <span className="stamp stamp-noshow">Check</span>}</td>
              <td role="cell" data-label="Reference">{b.reference}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- bookings list (F-R04) ----------
function Bookings() {
  const [params, setParams] = useSearchParams();
  const doctors = useDoctorsList();
  useTitle('Bookings');
  const filters = Object.fromEntries(params.entries());
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const q = useQuery({ queryKey: ['admin-bookings', qs], queryFn: () => get(`/admin/bookings${qs ? `?${qs}` : ''}`), placeholderData: (p) => p });
  const set = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next);
  };
  return (
    <div>
      <PageTitle actions={<><Link to="/admin/bookings/new" className="btn btn-primary">New booking</Link><button type="button" className="btn btn-quiet" onClick={() => window.print()}><Printer size={18} aria-hidden="true" /> Print</button></>}>Bookings</PageTitle>
      <form className="no-print mb-4 grid gap-3 md:grid-cols-6" onSubmit={(e) => e.preventDefault()} role="search">
        <label className="md:col-span-2"><span className="field-label">Search</span><input className="input" placeholder="Name, phone or reference" defaultValue={filters.q || ''} onChange={(e) => set('q', e.target.value.trim())} /></label>
        <label><span className="field-label">From</span><input type="date" className="input" value={filters.from || ''} onChange={(e) => set('from', e.target.value)} /></label>
        <label><span className="field-label">To</span><input type="date" className="input" value={filters.to || ''} onChange={(e) => set('to', e.target.value)} /></label>
        <label><span className="field-label">Doctor</span>
          <select className="input" value={filters.doctorId || ''} onChange={(e) => set('doctorId', e.target.value)}>
            <option value="">All</option>
            {doctors.data?.doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label><span className="field-label">Status</span>
          <select className="input" value={filters.status || ''} onChange={(e) => set('status', e.target.value)}>
            <option value="">All</option>
            <option value="booked">Booked</option>
            <option value="completed">Done</option>
            <option value="no_show">No-show</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
      </form>
      <QueryState query={q} isEmpty={(d) => d.total === 0} empty="No bookings match these filters.">
        {(d) => (
          <>
            <p className="mb-2 text-sm text-muted">{d.total} bookings</p>
            <BookingsTable rows={d.bookings} />
            <Pager page={d.page} pages={d.pages} onPage={(p) => set('page', String(p))} />
          </>
        )}
      </QueryState>
    </div>
  );
}

function SlotPicker({ doctorId, value, onChange, initialDate }) {
  const [date, setDate] = useState(initialDate || todayPkt());
  const slots = useQuery({ queryKey: ['slots', doctorId, date, 'all'], queryFn: () => get(`/doctors/${doctorId}/slots?date=${date}&view=all`), enabled: Boolean(doctorId) });
  if (!doctorId) return <p className="text-sm text-muted">Choose a doctor first.</p>;
  return (
    <div>
      <label className="field-label" htmlFor="slot-date">Date</label>
      <input id="slot-date" type="date" className="input mb-3 max-w-[14rem]" value={date} min={todayPkt()} onChange={(e) => { setDate(e.target.value); onChange(''); }} />
      {slots.isPending ? <div className="skeleton h-touch" /> : slots.isError ? <ErrorState error={slots.error} onRetry={() => slots.refetch()} /> : slots.data.slots.length ? (
        <Ribbon slots={slots.data.slots.map((s) => (s.state === 'unavailable' && new Date(s.start) > new Date() ? { ...s, state: 'free' } : s))} selected={value} onSelect={onChange} label="Time" wrap />
      ) : <p className="text-sm">No slots on this date ({slots.data.dayState}).</p>}
    </div>
  );
}

// ---------- new booking for phone calls and walk-ins (F-R05) ----------
function NewBooking() {
  const doctors = useDoctorsList();
  const navigate = useNavigate();
  const [form, setForm] = useState({ doctorId: '', start: '', name: '', phone: '', email: '', reason: '' });
  const [error, setError] = useState(null);
  const [fields, setFields] = useState([]);
  useTitle('New booking');
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      const body = { doctorId: form.doctorId, start: form.start, name: form.name.trim(), phone: form.phone.trim() };
      if (form.email.trim()) body.email = form.email.trim();
      if (form.reason.trim()) body.reason = form.reason.trim();
      const b = await post('/admin/bookings', body);
      toast.success(`Booked ${b.reference}`);
      navigate(`/admin/bookings/${b.id}`);
    } catch (err) {
      setError(err.message);
      setFields(err.fields || []);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="max-w-sheet">
      <PageTitle sub="For phone calls and walk-ins. The slot rules still apply.">New booking</PageTitle>
      <Field label="Doctor">{(p) => (
        <select {...p} className="input" value={form.doctorId} onChange={(e) => setForm({ ...form, doctorId: e.target.value, start: '' })}>
          <option value="">Choose…</option>
          {doctors.data?.doctors.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}, {d.specialty}</option>)}
        </select>
      )}</Field>
      <div className="mb-4"><SlotPicker doctorId={form.doctorId} value={form.start} onChange={(start) => setForm((f) => ({ ...f, start }))} /></div>
      <Field label="Patient name" error={fields.includes('name') ? 'Please enter 2 to 80 characters.' : null}>{(p) => <input {...p} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
      <Field label="Mobile number" error={fields.includes('phone') ? 'Please enter a Pakistani mobile number.' : null}>{(p) => <input {...p} className="input" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}</Field>
      <Field label="Email (optional)" error={fields.includes('email') ? 'Please enter a valid email.' : null}>{(p) => <input {...p} className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
      <Field label="Reason (optional)">{(p) => <input {...p} className="input" maxLength={200} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />}</Field>
      {error && <p className="mb-3 font-bold text-brick" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary" disabled={!form.doctorId || !form.start}>Create booking</button>
    </form>
  );
}

// ---------- booking detail ----------
function BookingDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-booking', id], queryFn: () => get(`/admin/bookings/${id}`) });
  const [moving, setMoving] = useState(false);
  const [newStart, setNewStart] = useState('');
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  useTitle(q.data ? `Booking ${q.data.reference}` : 'Booking');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin-booking', id] });
    qc.invalidateQueries({ queryKey: ['admin-dashboard'] });
  };
  const change = async (body, message) => {
    await patch(`/admin/bookings/${id}`, body);
    toast.success(message);
    refresh();
  };
  const uploadReport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    const fd = new FormData();
    fd.append('kind', 'report');
    fd.append('appointmentId', id);
    fd.append('title', 'Visit report');
    fd.append('file', file);
    try {
      await upload('/admin/files', fd);
      toast.success('Report attached. The patient gets a message.');
      refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };
  return (
    <QueryState query={q}>
      {(b) => (
        <div className="max-w-sheet">
          <PageTitle sub={`${b.doctor?.name} · ${fmtDate(b.start)}, ${fmtTime(b.start)}`} actions={<Stamp status={b.status} />}>{b.reference}</PageTitle>
          {b.needsAttention && (
            <div className="banner banner-warn mb-4 flex flex-wrap items-center justify-between gap-2">
              <span>{b.needsAttention}. The booking was not cancelled.</span>
              <button type="button" className="btn btn-quiet" onClick={() => change({ clearAttention: true }, 'Marked as handled')}>Mark handled</button>
            </div>
          )}
          <dl className="ruled mb-5 border-y border-line">
            {[
              ['Patient', <Link key="p" to={`/admin/patients/${b.patientId}`}>{b.patientName}</Link>],
              ['Mobile', b.phone],
              ['Email', b.email || 'None'],
              ['Reason', b.reason || 'None given'],
              ['Source', b.source],
              ['Fee recorded', `Rs ${b.feePkr?.toLocaleString('en-US')}`],
              ['Arrived', b.arrivedAt ? fmtDateTime(b.arrivedAt) : 'Not yet'],
            ].map(([k, v]) => (
              <div key={k} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 py-2 md:grid-cols-[8rem_minmax(0,1fr)]"><dt className="font-bold">{k}</dt><dd className="tabular break-words">{v}</dd></div>
            ))}
          </dl>
          {b.status === 'booked' && (
            <div className="mb-6 flex flex-wrap gap-2">
              <button type="button" className="btn btn-quiet" aria-expanded={moving} onClick={() => setMoving((v) => !v)}>Move</button>
              {new Date(b.start) <= new Date() && (
                <>
                  <button type="button" className="btn btn-quiet" onClick={() => change({ status: 'completed' }, 'Marked done').catch((e) => toast.error(e.message))}>Mark done</button>
                  <Confirm trigger={<button type="button" className="btn btn-quiet">No-show</button>} title="Mark as no-show?" body="This cannot be changed later." danger={false} confirmLabel="Mark no-show" onConfirm={() => change({ status: 'no_show' }, 'Marked no-show')} />
                </>
              )}
              <Confirm trigger={<button type="button" className="btn btn-danger">Cancel booking</button>} title="Cancel this booking?" body="The patient gets a cancellation message and the slot becomes free." confirmLabel="Cancel booking" onConfirm={() => change({ status: 'cancelled_by_clinic' }, 'Booking cancelled')} />
            </div>
          )}
          {moving && (
            <div className="sheet mb-6 p-4">
              <SlotPicker doctorId={b.doctor?.id} value={newStart} onChange={setNewStart} initialDate={pktDateOf(b.start)} />
              <button type="button" className="btn btn-primary btn-wrap mt-3" disabled={!newStart} onClick={() => change({ start: newStart }, 'Booking moved').then(() => { setMoving(false); setNewStart(''); }).catch((e) => toast.error(e.message))}>
                {newStart ? `Move to ${fmtDate(newStart)}, ${fmtTime(newStart)}` : 'Choose a new time'}
              </button>
            </div>
          )}
          <section className="mb-6">
            <h2 className="mb-2 text-lg">Reports</h2>
            {b.reports.length === 0 ? <p className="text-sm text-muted">No reports attached.</p> : (
              <ul className="ruled border-y border-line">
                {b.reports.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{r.title} <span className="text-sm text-muted">· {(r.bytes / 1024 / 1024).toFixed(1)} MB · {fmtDate(r.uploadedAt)}</span></span>
                    <span className="flex gap-2">
                      <button type="button" className="btn btn-quiet" onClick={async () => { try { const { url } = await get(`/files/${r.id}/link`); window.open(url, '_blank', 'noopener'); } catch (e) { toast.error(e.message); } }}>Open</button>
                      <Confirm trigger={<button type="button" className="btn btn-danger">Delete</button>} title="Delete this report?" body="The file is removed from storage. Old links stop working." confirmLabel="Delete report" onConfirm={async () => { await del(`/admin/files/${r.id}`); toast.success('Report deleted'); refresh(); }} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <input ref={fileRef} type="file" accept="application/pdf" className="sr-only" id="report-file" onChange={uploadReport} />
            <label htmlFor="report-file" className="btn btn-quiet mt-3">{uploading ? 'Uploading…' : 'Attach report PDF (up to 10 MB)'}</label>
          </section>
          <section>
            <h2 className="mb-2 text-lg">History</h2>
            <ul className="ruled border-y border-line text-sm">
              {b.history.map((h, i) => (
                <li key={i} className="py-2 tabular">{fmtDateTime(h.at)}: {h.action.replace(/_/g, ' ')} {h.to ? `to ${fmtDate(h.to)}, ${fmtTime(h.to)}` : ''} <span className="text-muted">({h.by})</span></li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </QueryState>
  );
}

// ---------- QR check-in (P-R03) ----------
function CheckIn() {
  const [ref, setRef] = useState('');
  const [result, setResult] = useState(null);
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef(null);
  const qc = useQueryClient();
  useTitle('Check-in');
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  const send = async (body) => {
    try {
      const res = await post('/admin/checkin', body);
      setResult({ ok: true, text: res.message, detail: res.patientName ? `${res.patientName} · ${res.doctorName} · ${fmtTime(res.start)}` : res.reference });
      qc.invalidateQueries({ queryKey: ['admin-dashboard'] });
    } catch (err) {
      setResult({ ok: false, text: err.message });
    }
  };

  useEffect(() => {
    if (!scanning) return undefined;
    let stream;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        while (!stop) {
          const codes = await detector.detect(videoRef.current).catch(() => []);
          if (codes[0]?.rawValue) {
            stop = true;
            setScanning(false);
            await send({ token: codes[0].rawValue });
            break;
          }
          await new Promise((r) => setTimeout(r, 300));
        }
      } catch {
        setResult({ ok: false, text: 'The camera could not start. Type the reference instead.' });
        setScanning(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning]);

  return (
    <div className="max-w-prose">
      <PageTitle sub="Works from 60 minutes before to 30 minutes after the booked time.">Check-in</PageTitle>
      {result && <p className={`banner mb-4 ${result.ok ? 'banner-ok' : 'banner-error'}`} role="status"><strong>{result.text}</strong>{result.detail && <span className="block text-sm">{result.detail}</span>}</p>}
      {supported && (
        <div className="mb-5">
          <button type="button" className="btn btn-quiet" onClick={() => setScanning((v) => !v)}><Camera size={18} aria-hidden="true" /> {scanning ? 'Stop camera' : 'Scan QR code'}</button>
          {scanning && <video ref={videoRef} className="mt-3 w-full max-w-[22rem] rounded border border-line" muted playsInline aria-label="Camera preview" />}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send({ reference: ref.trim().toUpperCase() }); }}>
        <Field label="Booking reference" hint="For example CD-7KQ2MX">{(p) => <input {...p} className="input tabular max-w-[16rem] uppercase" value={ref} onChange={(e) => setRef(e.target.value)} />}</Field>
        <button type="submit" className="btn btn-primary" disabled={ref.trim().length < 6}>Check in</button>
      </form>
    </div>
  );
}

export default function AdminPages() {
  return (
    <Routes>
      <Route index element={<Dashboard />} />
      <Route path="bookings" element={<Bookings />} />
      <Route path="bookings/new" element={<NewBooking />} />
      <Route path="bookings/:id" element={<BookingDetail />} />
      <Route path="checkin" element={<CheckIn />} />
      <Route path="doctors" element={<DoctorsPage />} />
      <Route path="doctors/:id" element={<DoctorEdit />} />
      <Route path="time-off" element={<TimeOffPage />} />
      <Route path="patients" element={<PatientsPage />} />
      <Route path="patients/:id" element={<PatientDetail />} />
      <Route path="reports" element={<ReportsPage scope="admin" />} />
      <Route path="notifications" element={<NotificationsPage />} />
      <Route path="whatsapp" element={<WhatsAppInbox />} />
      <Route path="campaigns" element={<CampaignsPage />} />
      <Route path="requests" element={<RequestsPage />} />
      <Route path="users" element={<UsersPage />} />
      <Route path="settings" element={<SettingsPage />} />
      <Route path="audit" element={<AuditPage />} />
      <Route path="*" element={<Empty>Page not found. <Link to="/admin">Back to the dashboard</Link></Empty>} />
    </Routes>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Download, FileText, LogOut, QrCode } from 'lucide-react';
import { useState } from 'react';
import { Toaster, toast } from 'sonner';
import { get, patch, post } from '../../api/client.js';
import { Ribbon } from '../../components/Ribbon.jsx';
import { QrImage } from '../../components/QrImage.jsx';
import { Confirm, Empty, ErrorState, Field, Loading, PageTitle, Stamp } from '../../components/ui.jsx';
import { addDays, fmtDate, fmtDateStr, fmtTime, pktDateOf, todayPkt } from '../../lib/format.js';
import { useTitle } from '../../hooks/useTitle.js';

/** Email step and code step (C-R01 to C-R05). */
function SignIn({ onDone, ended }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState('email');
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const ask = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await post('/patient/request-code', { email: email.trim() });
      setMsg(res.message);
      setStep('code');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post('/patient/verify-code', { email: email.trim(), code: code.trim() });
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card grid max-w-[52rem] grid-cols-[minmax(0,1fr)] overflow-hidden md:grid-cols-[minmax(0,1fr)_15rem]">
     <div className="card-pad md:p-6">
      {ended && <p className="banner banner-warn mb-4" role="status">Your session ended. Please ask for a new code.</p>}
      {step === 'email' ? (
        <form onSubmit={ask} noValidate>
          <p className="mb-4">There is no password. We email you a 6-digit code that works once for 10 minutes.</p>
          <Field label="Email used for your booking" error={error}>
            {(p) => <input {...p} className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <button type="submit" className="btn btn-primary" disabled={busy || !email.includes('@')}>{busy ? 'Sending…' : 'Email me a code'}</button>
        </form>
      ) : (
        <form onSubmit={verify} noValidate>
          <p className="banner banner-info mb-4" role="status">{msg}</p>
          <Field label="6-digit code" hint={`Sent to ${email}`} error={error}>
            {(p) => <input {...p} className="input tabular max-w-[12rem]" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />}
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Open my bookings'}</button>
            <button type="button" className="btn btn-quiet" onClick={() => { setStep('email'); setCode(''); setError(null); }}>Use another email</button>
          </div>
        </form>
      )}
     </div>
     <aside className="clinic-visit-note" aria-labelledby="lookup-heading">
       <p className="clinic-kicker">Appointment access</p>
       <h2 id="lookup-heading">Find a previous booking</h2>
       <p>Use the email address you booked with. Once signed in, you can view your visits and manage eligible appointments.</p>
       <p className="clinic-note-rule">Keep your booking reference with you for check-in.</p>
     </aside>
    </div>
  );
}

/** Move a booking: pick a date and a free slot of the same doctor. */
function MovePicker({ booking, onMoved, onSessionEnd }) {
  const [date, setDate] = useState(pktDateOf(booking.start));
  const [start, setStart] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const slots = useQuery({ queryKey: ['slots', booking.doctor.id, date, 'all'], queryFn: () => get(`/doctors/${booking.doctor.id}/slots?date=${date}&view=all`) });
  const dates = Array.from({ length: 14 }, (_, i) => addDays(todayPkt(), i));
  const move = async () => {
    setBusy(true);
    setError(null);
    try {
      await post(`/me/bookings/${booking.id}/move`, { start });
      onMoved();
    } catch (err) {
      if (err.code === 'SESSION_ENDED') onSessionEnd();
      setError(err.message);
      slots.refetch();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-3 rounded-lg bg-teal-soft p-4">
      <label className="field-label" htmlFor={`d-${booking.id}`}>New date</label>
      <select id={`d-${booking.id}`} className="input mb-3 max-w-[16rem]" value={date} onChange={(e) => { setDate(e.target.value); setStart(''); }}>
        {dates.map((d) => <option key={d} value={d}>{fmtDateStr(d)}</option>)}
      </select>
      {slots.isPending ? <div className="skeleton h-touch" /> : slots.isError ? <ErrorState error={slots.error} onRetry={() => slots.refetch()} /> : slots.data.slots.some((s) => s.state === 'free') ? (
        <Ribbon slots={slots.data.slots} selected={start} onSelect={setStart} label="New time" wrap />
      ) : <p className="text-sm">No free times on this date.</p>}
      {error && <p className="mt-2 font-bold text-brick" role="alert">{error}</p>}
      <button type="button" className="btn btn-primary btn-wrap mt-3" disabled={!start || busy} onClick={move}>{busy ? 'Moving…' : start ? `Move to ${fmtTime(start)}` : 'Choose a time'}</button>
    </div>
  );
}

function BookingRow({ b, onChange, onSessionEnd }) {
  const [moving, setMoving] = useState(false);
  const [qr, setQr] = useState(false);
  const calendarPath = b.calendarUrl ? b.calendarUrl.replace(/^https?:\/\/[^/]+/, '') : null;
  return (
    <li className="card card-pad">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="tabular text-md font-bold">{fmtTime(b.start)}</p>
          <p>{b.doctor?.name} <span className="text-muted">· {b.doctor?.specialty}</span></p>
          <p className="tabular text-sm text-muted">Reference {b.reference}</p>
        </div>
        <Stamp status={b.status} />
      </div>
      {b.status === 'booked' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {b.changeable ? (
            <>
              <button type="button" className="btn btn-quiet" aria-expanded={moving} onClick={() => setMoving((v) => !v)}>Move</button>
              <Confirm
                trigger={<button type="button" className="btn btn-danger">Cancel</button>}
                title="Cancel this booking?"
                body={`${b.doctor?.name}, ${fmtDate(b.start)} at ${fmtTime(b.start)}. The time becomes free for other patients.`}
                confirmLabel="Cancel booking"
                onConfirm={async () => {
                  try {
                    await post(`/me/bookings/${b.id}/cancel`);
                    toast.success('Booking cancelled');
                    onChange();
                  } catch (err) {
                    if (err.code === 'SESSION_ENDED') onSessionEnd();
                    throw err;
                  }
                }}
              />
            </>
          ) : (
            <p className="text-sm">Too late to change online. Please phone the clinic.</p>
          )}
          {calendarPath && <a className="btn btn-quiet" href={calendarPath} download><CalendarPlus size={18} aria-hidden="true" /> Add to calendar</a>}
          {b.qrToken && <button type="button" className="btn btn-quiet" aria-expanded={qr} onClick={() => setQr((v) => !v)}><QrCode size={18} aria-hidden="true" /> {qr ? 'Hide QR' : 'Show QR'}</button>}
        </div>
      )}
      {qr && <div className="mt-3"><QrImage value={b.qrToken} size={200} /></div>}
      {moving && <MovePicker booking={b} onSessionEnd={onSessionEnd} onMoved={() => { setMoving(false); toast.success('Booking moved'); onChange(); }} />}
    </li>
  );
}

function groupByDate(list) {
  const groups = new Map();
  for (const b of list) {
    const d = pktDateOf(b.start);
    if (!groups.has(d)) groups.set(d, []);
    groups.get(d).push(b);
  }
  return [...groups.entries()];
}

export default function MyBookings() {
  const qc = useQueryClient();
  const [ended, setEnded] = useState(false);
  useTitle('My bookings');
  const q = useQuery({ queryKey: ['me'], queryFn: () => get('/me/bookings'), retry: false });
  const reports = useQuery({ queryKey: ['me-reports'], queryFn: () => get('/me/reports'), enabled: q.isSuccess, retry: false });
  const refresh = () => qc.invalidateQueries({ queryKey: ['me'] });
  const sessionEnd = () => {
    setEnded(true);
    qc.removeQueries({ queryKey: ['me'] });
    qc.removeQueries({ queryKey: ['me-reports'] });
  };

  const needsLogin = q.isError && q.error.status === 401;

  const download = async () => {
    try {
      const data = await get('/me/data');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'my-clinic-data.json';
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      if (err.code === 'SESSION_ENDED') sessionEnd();
      else toast.error(err.message);
    }
  };

  const setPref = async (key, value) => {
    try {
      await patch('/me/preferences', { [key]: value });
      toast.success('Saved');
      refresh();
    } catch (err) {
      if (err.code === 'SESSION_ENDED') sessionEnd();
      else toast.error(err.message);
    }
  };

  const openReport = async (r) => {
    try {
      const { url } = await get(`/files/${r.id}/link`);
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div>
      <Toaster position="bottom-center" />
      <PageTitle
        sub={q.data ? `Signed in as ${q.data.email} for 30 minutes.` : null}
        actions={q.data && (
          <button type="button" className="btn btn-quiet" onClick={async () => { await post('/patient/logout'); sessionEnd(); setEnded(false); }}>
            <LogOut size={18} aria-hidden="true" /> Sign out
          </button>
        )}
      >
        My bookings
      </PageTitle>
      {q.isPending && <Loading rows={2} />}
      {(needsLogin || (ended && !q.data)) && <SignIn ended={ended} onDone={() => { setEnded(false); refresh(); }} />}
      {q.isError && !needsLogin && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-7 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div>
            <h2 className="section-title mb-3">Upcoming</h2>
            {q.data.upcoming.length === 0 ? (
              <Empty art action={<a href="/book" className="btn btn-primary">Book an appointment</a>}>You have no upcoming bookings.</Empty>
            ) : (
              groupByDate(q.data.upcoming).map(([date, list]) => (
                <section key={date} className="mb-5">
                  <h3 className="meta mb-2 font-bold text-ink">{fmtDateStr(date)}</h3>
                  <ul className="space-y-3">{list.map((b) => <BookingRow key={b.id} b={b} onChange={refresh} onSessionEnd={sessionEnd} />)}</ul>
                </section>
              ))
            )}
            {q.data.past.length > 0 && (
              <>
                <h2 className="section-title mb-3 mt-7">Past and cancelled</h2>
                <ul className="ruled border-y border-line">
                  {q.data.past.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <span className="tabular">{fmtDate(b.start)}, {fmtTime(b.start)} · {b.doctor?.name}</span>
                      <Stamp status={b.status} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <aside className="space-y-4">
            <section className="card card-pad">
              <h2 className="dot-title mb-2">Reports</h2>
              {reports.isPending ? <Loading rows={1} /> : reports.isError ? <ErrorState error={reports.error} onRetry={() => reports.refetch()} /> : reports.data.reports.length === 0 ? (
                <p className="text-sm text-muted">No reports yet. You get a message when one is ready.</p>
              ) : (
                <ul className="ruled border-y border-line">
                  {reports.data.reports.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="text-sm">{r.title}<span className="block text-muted">{r.visitDate ? fmtDate(r.visitDate) : ''} · {r.reference}</span></span>
                      <button type="button" className="btn btn-quiet" onClick={() => openReport(r)}><FileText size={18} aria-hidden="true" /> Open</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="card card-pad">
              <h2 className="dot-title mb-2">Messages</h2>
              <label className="flex min-h-touch items-center gap-3">
                <input type="checkbox" className="check" checked={q.data.preferences.whatsappOptIn} onChange={(e) => setPref('whatsappOptIn', e.target.checked)} />
                WhatsApp reminders
              </label>
              <label className="flex min-h-touch items-center gap-3">
                <input type="checkbox" className="check" checked={q.data.preferences.emailOptIn} onChange={(e) => setPref('emailOptIn', e.target.checked)} />
                Clinic news by email
              </label>
              <p className="text-xs text-muted">Booking confirmations by email always arrive.</p>
            </section>
            <section className="card card-pad">
              <h2 className="dot-title mb-2">Your data</h2>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-quiet" onClick={download}><Download size={18} aria-hidden="true" /> Download my data</button>
                <Confirm
                  trigger={<button type="button" className="btn btn-danger">Request deletion</button>}
                  title="Ask the clinic to delete your data?"
                  body="Staff will replace your name, phone and email in the clinic records. Booking counts stay for the clinic's statistics."
                  confirmLabel="Send request"
                  onConfirm={async () => {
                    await post('/me/data-requests', { type: 'deletion' });
                    toast.success('Request received');
                  }}
                />
              </div>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, Check, Clock, Wallet } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { get, post } from '../../api/client.js';
import { useClinic } from '../../components/Layout.jsx';
import { DemoBadge, DemoCard } from '../../components/DemoPrimitives.jsx';
import { Ribbon, RibbonKey } from '../../components/Ribbon.jsx';
import { Avatar, Empty, ErrorState, Field, Loading } from '../../components/ui.jsx';
import { addDays, fmtDate, fmtDateStr, fmtTime, todayPkt, weekdayShort } from '../../lib/format.js';
import { useTitle } from '../../hooks/useTitle.js';

const STEPS = ['Doctor', 'Date and time', 'Your details', 'Review'];
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PHONE_RE = /^(\+?92|0)\s*3\d{2}[\s-]*\d{7}$/;

function Progress({ step }) {
  return (
    <nav className="mb-5" aria-label="Booking progress">
      <p className="text-sm font-bold text-teal" aria-live="polite">Step {step} of {STEPS.length}: {STEPS[step - 1]}</p>
      <ol className="demo-progress-list">
        {STEPS.map((name, index) => (
          <li key={name} aria-current={index + 1 === step ? 'step' : undefined}>
            <span className="demo-step-number" aria-hidden="true">{index + 1 < step ? <Check size={14} /> : index + 1}</span>
            <span>{name}{index + 1 < step && <span className="sr-only">, completed</span>}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function DoctorLine({ doctor }) {
  return (
    <div className="flex items-center gap-3">
      <Avatar name={doctor.name} photoUrl={doctor.photoUrl} size={52} />
      <div className="min-w-0">
        <p className="font-bold">{doctor.name}</p>
        <p className="flex flex-wrap gap-x-3 text-sm text-muted">
          <span>{doctor.specialty}</span>
          <span className="meta"><Clock size={14} aria-hidden="true" />{doctor.slotMinutes} min</span>
          <span className="meta"><Wallet size={14} aria-hidden="true" /><span className="tabular">{doctor.feeText}</span></span>
        </p>
      </div>
    </div>
  );
}

/** Waitlist offer when every slot of a working day is taken (P-R02). */
function WaitlistOffer({ doctor, date }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', days: '3' });
  const [state, setState] = useState({ busy: false, error: null, done: null, fields: [] });
  const submit = async (e) => {
    e.preventDefault();
    setState({ busy: true, error: null, done: null, fields: [] });
    try {
      const res = await post('/waitlist', {
        doctorId: doctor.id,
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        fromDate: date,
        toDate: addDays(date, Number(form.days) - 1),
      });
      setState({ busy: false, error: null, done: res.message, fields: [] });
    } catch (err) {
      setState({ busy: false, error: err.message, done: null, fields: err.fields });
    }
  };
  if (state.done) return <p className="banner banner-ok" role="status">{state.done}</p>;
  return (
    <form onSubmit={submit} className="mt-4 rounded-lg bg-teal-soft p-4 md:p-5" noValidate>
      <h2 className="mb-1 text-md">Tell me if a slot opens</h2>
      <p className="mb-4 text-sm text-muted">If a booking with {doctor.name} is cancelled, the 3 people who joined first get a message. Nobody holds the slot: the first booking wins.</p>
      <Field label="Your name" error={state.fields.includes('name') ? 'Please enter 2 to 80 characters.' : null}>
        {(p) => <input {...p} className="input" autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />}
      </Field>
      <Field label="Mobile number" hint="For example 0300 1234567" error={state.fields.includes('phone') ? 'Please enter a Pakistani mobile number.' : null}>
        {(p) => <input {...p} className="input" type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required />}
      </Field>
      <Field label="Email" error={state.fields.includes('email') ? 'Please enter a valid email.' : null}>
        {(p) => <input {...p} className="input" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />}
      </Field>
      <Field label="For how many days from this date?">
        {(p) => (
          <select {...p} className="input" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })}>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'day' : 'days'} (to {fmtDateStr(addDays(date, n - 1))})</option>)}
          </select>
        )}
      </Field>
      {state.error && <p className="mb-3 font-bold text-brick" role="alert">{state.error}</p>}
      <button type="submit" className="btn btn-quiet" disabled={state.busy}>{state.busy ? 'Saving…' : 'Join the waitlist'}</button>
    </form>
  );
}

export function Book() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const clinic = useClinic();
  const heading = useRef(null);
  useTitle('Book an appointment');

  const [doctorId, setDoctorId] = useState(params.get('doctor') || '');
  const [date, setDate] = useState(params.get('date') || '');
  const [start, setStart] = useState(params.get('start') || '');
  const [step, setStep] = useState(params.get('doctor') ? 2 : 1);
  const [details, setDetails] = useState({ name: '', phone: '', email: '', reason: '', emailOptIn: false });
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState(null);
  const [busy, setBusy] = useState(false);

  const doctors = useQuery({ queryKey: ['doctors', ''], queryFn: () => get('/doctors') });
  const doctor = doctors.data?.doctors.find((d) => d.id === doctorId);
  const profile = useQuery({ queryKey: ['doctor', doctorId], queryFn: () => get(`/doctors/${doctorId}`), enabled: Boolean(doctorId) });
  const working = profile.data?.workingWeekdays || [];
  const horizon = clinic.data?.horizonDays || 30;
  const dates = useMemo(() => Array.from({ length: Math.min(horizon, 30) + 1 }, (_, i) => addDays(todayPkt(), i)), [horizon]);

  // Choose the first working date with the doctor's next free slot when none is set.
  useEffect(() => {
    if (!date && profile.data?.nextFree) setDate(profile.data.nextFree.date);
  }, [date, profile.data]);

  const slots = useQuery({
    queryKey: ['slots', doctorId, date, 'all'],
    queryFn: () => get(`/doctors/${doctorId}/slots?date=${date}&view=all`),
    enabled: Boolean(doctorId && date),
  });

  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  const go = (n) => {
    setBanner(null);
    setStep(n);
  };

  const validateDetails = () => {
    const e = {};
    const name = details.name.trim();
    if (name.length < 2 || name.length > 80) e.name = 'Please enter your name (2 to 80 characters).';
    if (!PHONE_RE.test(details.phone.trim())) e.phone = 'Please enter a Pakistani mobile number, such as 0300 1234567.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim())) e.email = 'Please enter a valid email. Your confirmation and codes go there.';
    if (details.reason.length > 200) e.reason = 'Please keep the reason to 200 characters.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const confirm = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const booking = await post('/bookings', {
        doctorId,
        start,
        name: details.name.trim(),
        phone: details.phone.trim(),
        email: details.email.trim(),
        ...(details.reason.trim() ? { reason: details.reason.trim() } : {}),
        ...(details.emailOptIn ? { emailOptIn: true } : {}),
        whatsappConsent: true,
        aiConsent: true,
      });
      const done = { ...booking, feeText: doctor?.feeText, clinicPhone: clinic.data?.phone };
      sessionStorage.setItem('cd_last_booking', JSON.stringify(done));
      queryClient.invalidateQueries({ queryKey: ['slots'] });
      queryClient.invalidateQueries({ queryKey: ['home'] });
      navigate('/book/done', { state: done });
    } catch (err) {
      if (err.status === 409) {
        setStart('');
        queryClient.invalidateQueries({ queryKey: ['slots', doctorId, date] });
        setStep(2);
        setBanner(err.message);
      } else if (err.status === 400 && err.fields?.length) {
        const map = {};
        for (const f of err.fields) map[f] = `Please check this field.`;
        setErrors(map);
        setStep(3);
      } else {
        setBanner(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const next = () => {
    if (step === 1 && doctorId) go(2);
    else if (step === 2 && start) go(3);
    else if (step === 3 && validateDetails()) go(4);
    else if (step === 4) confirm();
  };
  const canNext = (step === 1 && doctorId) || (step === 2 && start) || step === 3 || step === 4;

  return (
    <div className="cd-demo-book mx-auto max-w-[52rem] pb-8">
      <div className="mb-1 min-h-touch">
        {step > 1 && (
          <button type="button" className="btn-link" onClick={() => go(step - 1)}>
            <ArrowLeft size={18} aria-hidden="true" /> Back
          </button>
        )}
      </div>
      <DemoCard className="demo-book-header" aria-labelledby="local-book-title">
        <DemoBadge><CalendarDays size={15} aria-hidden="true" /> Appointment booking</DemoBadge>
        <h1 id="local-book-title" ref={heading} tabIndex={-1} className="mt-2 text-xl outline-none md:text-2xl">Book an appointment</h1>
        <p className="mt-1 text-sm">Choose a doctor and time, then review your details. No online payment.</p>
      </DemoCard>
      <Progress step={step} />
      {doctor && step > 1 && (
        <DemoCard as="aside" aria-label="Appointment summary" className="demo-book-summary">
          <span className="demo-benefit-icon" aria-hidden="true"><CalendarDays size={19} /></span>
          <div className="min-w-0">
            <p className="text-sm font-bold">Your selection: {doctor.name}</p>
            <p className="text-sm text-muted">{start ? `${fmtDate(start)}, ${fmtTime(start)} (PKT)` : date ? fmtDateStr(date) : 'No time selected yet'} · {doctor.feeText}</p>
          </div>
        </DemoCard>
      )}
      {banner && <p className="banner banner-error mb-4 font-bold" role="alert">{banner}</p>}

      {step === 1 && (
        <section aria-label="Choose a doctor">
          {doctors.isPending && <div className="card px-4"><Loading rows={3} /></div>}
          {doctors.isError && <ErrorState error={doctors.error} onRetry={() => doctors.refetch()} />}
          {doctors.data && !doctors.data.doctors.length && <Empty>No doctors are listed yet.</Empty>}
          {doctors.data && (
            <fieldset>
              <legend className="sr-only">Doctor</legend>
              <ul className="grid gap-3 md:grid-cols-2">
                {doctors.data.doctors.map((d) => (
                  <li key={d.id}>
                    <label className="pick" data-on={doctorId === d.id}>
                      <input type="radio" name="doctor" value={d.id} checked={doctorId === d.id} onChange={() => { setDoctorId(d.id); setDate(''); setStart(''); }} className="check" />
                      <Avatar name={d.name} photoUrl={d.photoUrl} size={56} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold">{d.name}</span>
                        <span className="block text-sm text-muted">{d.specialty}</span>
                        <span className="block text-sm font-bold tabular">{d.feeText}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
        </section>
      )}

      {step === 2 && doctor && (
        <section aria-label="Choose a date and time" className="card card-pad">
          <DoctorLine doctor={doctor} />
          <div className="dash my-5" />
          <p id="date-label" className="mb-2 font-bold">Choose a date</p>
          <ul className="ribbon mb-5" aria-labelledby="date-label">
            {dates.map((d) => {
              const off = profile.data && !working.includes(WEEK.indexOf(weekdayShort(d)));
              return (
                <li key={d}>
                  <button
                    type="button"
                    disabled={off}
                    aria-pressed={date === d}
                    onClick={() => { setDate(d); setStart(''); }}
                    className="daychip"
                  >
                    <span className="wd">{weekdayShort(d)}</span>{' '}
                    <span className="d">{Number(d.slice(8))}</span>
                    <span className="sr-only">{fmtDateStr(d).replace(/^\S+ \d+/, '')}{off ? ', not a working day' : ''}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {date && (
            <>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-bold">Choose a time on {fmtDateStr(date)} (PKT)</p>
                <RibbonKey className="" />
              </div>
              {slots.isPending && <div className="skeleton h-[46px] w-full" aria-hidden="true" />}
              {slots.isError && <ErrorState error={slots.error} onRetry={() => slots.refetch()} />}
              {slots.data && (
                <>
                  {slots.data.dayState === 'holiday' && <Empty>Clinic closed on this day.</Empty>}
                  {slots.data.dayState === 'leave' && <Empty>{doctor.name} is not available on this day.</Empty>}
                  {slots.data.dayState === 'closed' && <Empty>{doctor.name} does not work on this day.</Empty>}
                  {slots.data.dayState === 'past' && <Empty>No more online times on this day. Please choose another date.</Empty>}
                  {slots.data.slots.length > 0 && (
                    <Ribbon slots={slots.data.slots} selected={start} onSelect={setStart} label={`Times on ${fmtDateStr(date)}`} wrap />
                  )}
                  {slots.data.dayState === 'full' && (
                    <>
                      <p className="mt-4 font-bold">Every slot on this day is taken.</p>
                      <WaitlistOffer doctor={doctor} date={date} />
                    </>
                  )}
                </>
              )}
            </>
          )}
        </section>
      )}

      {step === 3 && (
        <form aria-label="Your details" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate className="card card-pad">
          <Field label="Full name" error={errors.name}>
            {(p) => <input {...p} className="input" autoComplete="name" value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} />}
          </Field>
          <Field label="Mobile number" hint="0300 1234567 or +92 300 1234567. We use it for WhatsApp reminders." error={errors.phone}>
            {(p) => <input {...p} className="input" type="tel" inputMode="tel" autoComplete="tel" value={details.phone} onChange={(e) => setDetails({ ...details, phone: e.target.value })} />}
          </Field>
          <Field label="Email" hint="Your confirmation and the code for My bookings come here." error={errors.email}>
            {(p) => <input {...p} className="input" type="email" autoComplete="email" value={details.email} onChange={(e) => setDetails({ ...details, email: e.target.value })} />}
          </Field>
          <Field label="Reason for the visit (optional)" hint="A few words are enough. Do not write medical details here." error={errors.reason}>
            {(p) => <textarea {...p} className="input" maxLength={200} rows={3} value={details.reason} onChange={(e) => setDetails({ ...details, reason: e.target.value })} />}
          </Field>
          <label className="flex min-h-touch items-center gap-3">
            <input type="checkbox" className="check" checked={details.emailOptIn} onChange={(e) => setDetails({ ...details, emailOptIn: e.target.checked })} />
            Send me clinic news by email (you can stop at any time)
          </label>
          <button type="submit" className="sr-only">Continue</button>
        </form>
      )}

      {step === 4 && doctor && (
        <section aria-label="Review" className="card card-pad">
            <p className="text-sm text-muted mb-3">By confirming, you agree to receive booking confirmations at the email and WhatsApp number entered. Use your own contact details or the owner's permission. By confirming, you also agree that Groq may interpret booking-related WhatsApp messages for AI-assisted scheduling. Do not send medical information, contact details or credentials in chat. This is a university demo, not a real clinic.</p>
          <DoctorLine doctor={doctor} />
          <div className="dash my-4" />
          <dl className="kv ruled">
            {[
              ['Doctor', `${doctor.name}, ${doctor.specialty}`],
              ['Date', fmtDate(start)],
              ['Time', fmtTime(start)],
              ['Fee', `${doctor.feeText}, paid at the clinic`],
              ['Name', details.name.trim()],
              ['Mobile', details.phone.trim()],
              ['Email', details.email.trim()],
              ...(details.reason.trim() ? [['Reason', details.reason.trim()]] : []),
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd className="tabular">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 rounded-md bg-teal-soft px-4 py-3 text-sm">You can move or cancel up to {clinic.data?.cutoffHours ?? 2} hours before the visit on My bookings.</p>
        </section>
      )}

      {/* Sticky bottom bar: the summary and the one main button. */}
      <div className="actionbar no-print">
        <div className="mx-auto flex max-w-[52rem] items-center justify-between gap-3 px-4 py-3">
          <p className="min-w-0 truncate text-sm">
            {doctor ? <strong>{doctor.name}</strong> : 'Choose a doctor'}
            {start && <span className="tabular"> · {fmtDate(start)}, {fmtTime(start)}</span>}
          </p>
          <button type="button" className="btn btn-primary" disabled={!canNext || busy} onClick={next}>
            {step === 4 ? (busy ? 'Booking…' : 'Confirm booking') : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { Fragment, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { get, patch, post, put } from '../../api/client.js';
import { Ribbon } from '../../components/Ribbon.jsx';
import { ArrivedMark, Confirm, Empty, Field, PageTitle, QueryState, Stamp, useUnsavedWarning } from '../../components/ui.jsx';
import { LiveIndicator, useLive } from '../../hooks/useLive.jsx';
import { useTitle } from '../../hooks/useTitle.js';
import { addDays, fmtDate, fmtDateStr, fmtDateTime, fmtTime, todayPkt } from '../../lib/format.js';

const ReportView = lazy(() => import('../reports/ReportView.jsx'));

function usePollWhileDown(live, keys) {
  const qc = useQueryClient();
  useEffect(() => {
    if (live === 'live') return undefined;
    const t = setInterval(() => keys.forEach((k) => qc.invalidateQueries({ queryKey: k })), 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, qc]);
}

const KEYS = [
  ['j', 'Next appointment'],
  ['k', 'Previous appointment'],
  ['Enter', 'Open the selected appointment'],
  ['c', 'Mark completed (after the start time)'],
  ['n', 'Mark no-show (asks first)'],
  ['?', 'Show or hide this list'],
  ['Ctrl K', 'Command palette'],
];

/** Doctor day sheet (E-R01, E-R08, P-R03, P-R04, P-R06, P-R07). */
function DaySheet({ me }) {
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || todayPkt();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [sel, setSel] = useState(0);
  const [help, setHelp] = useState(false);
  const [askNoShow, setAskNoShow] = useState(null);
  useTitle(`Day sheet ${fmtDateStr(date)}`);
  const q = useQuery({ queryKey: ['doctor-day', date], queryFn: () => get(`/doctor/day?date=${date}`) });
  const summary = useQuery({ queryKey: ['doctor-summary'], queryFn: () => get('/doctor/summary') });
  const live = useLive('/api/doctor/events', () => {
    qc.invalidateQueries({ queryKey: ['doctor-day'] });
    qc.invalidateQueries({ queryKey: ['doctor-summary'] });
  });
  usePollWhileDown(live, [['doctor-day'], ['doctor-summary']]);
  const list = useMemo(() => q.data?.appointments || [], [q.data]);

  const outcome = useCallback(async (a, status) => {
    try {
      await patch(`/doctor/appointments/${a.id}/outcome`, { status });
      toast.success(status === 'completed' ? 'Marked done' : 'Marked no-show');
      qc.invalidateQueries({ queryKey: ['doctor-day'] });
    } catch (e) {
      toast.error(e.message);
    }
  }, [qc]);

  // Keyboard shortcuts; off while a text field has focus (P-R06).
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      if (e.key === '?') { e.preventDefault(); setHelp((v) => !v); return; }
      if (!list.length) return;
      if (e.key === 'j') { e.preventDefault(); setSel((s) => Math.min(list.length - 1, s + 1)); }
      if (e.key === 'k') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
      if (e.key === 'Enter' && list[sel]) navigate(`/doctor/appointments/${list[sel].id}`);
      if (e.key === 'c' && list[sel]?.status === 'booked') outcome(list[sel], 'completed');
      if (e.key === 'n' && list[sel]?.status === 'booked') setAskNoShow(list[sel]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [list, sel, navigate, outcome]);

  useEffect(() => {
    document.getElementById(`row-${sel}`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const goDate = (d) => {
    setSel(0);
    setParams(d === todayPkt() ? {} : { date: d });
  };

  return (
    <div>
      <div className="print-only mb-4">
        <p className="font-serif text-lg">{me.doctor?.name} · {fmtDateStr(date)}</p>
      </div>
      <PageTitle sub={fmtDateStr(date)} actions={
        <>
          <LiveIndicator state={live} />
          <button type="button" className="btn btn-quiet" onClick={() => window.print()}><Printer size={18} aria-hidden="true" /> Print</button>
          <button type="button" className="btn btn-quiet" onClick={() => setHelp((v) => !v)} aria-expanded={help}>Keys (?)</button>
        </>
      }>Day sheet</PageTitle>

      <div className="no-print mb-4 flex flex-wrap items-end gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" className="btn btn-quiet px-3" onClick={() => goDate(addDays(date, -1))} aria-label="Previous day"><ChevronLeft size={18} aria-hidden="true" /></button>
          <label className="sr-only" htmlFor="day">Date</label>
          <input id="day" type="date" className="input w-[11rem] min-w-0" value={date} onChange={(e) => e.target.value && goDate(e.target.value)} />
          <button type="button" className="btn btn-quiet px-3" onClick={() => goDate(addDays(date, 1))} aria-label="Next day"><ChevronRight size={18} aria-hidden="true" /></button>
        </div>
        {date !== todayPkt() && <button type="button" className="btn btn-quiet" onClick={() => goDate(todayPkt())}>Today</button>}
        {summary.data && <p className="ml-auto text-sm tabular">Today {summary.data.today} · This week {summary.data.thisWeek}</p>}
      </div>

      {help && (
        <section className="sheet no-print mb-4 p-4" aria-label="Keyboard shortcuts">
          <h2 className="mb-2 text-md">Keyboard shortcuts</h2>
          <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-1 text-sm">{KEYS.map(([k, v]) => <Fragment key={k}><dt><kbd className="stamp stamp-cancelled">{k}</kbd></dt><dd>{v}</dd></Fragment>)}</dl>
        </section>
      )}

      <QueryState query={q}>
        {(d) => (
          <>
            {d.ribbon.length > 0 && (
              <div className="no-print mb-5">
                <Ribbon slots={d.ribbon.map((s) => ({ ...s, start: s.start, state: s.patientName ? 'taken' : s.state === 'taken' ? 'taken' : 'free' }))} showNames label="Day at a glance" />
              </div>
            )}
            {d.waiting.length > 0 && (
              <section className="card card-pad mb-5" aria-labelledby="waiting">
                <h2 id="waiting" className="dot-title">Waiting now</h2>
                <ol className="mt-3 grid gap-2 md:grid-cols-2">
                  {d.waiting.map((w, i) => (
                    <li key={w.id} className="flex items-center gap-3 rounded-md bg-teal-soft px-3 py-2">
                      <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-pill bg-teal text-sm font-bold text-white" aria-hidden="true">{i + 1}</span>
                      <span className="min-w-0">
                        <span className="block font-bold">{w.patientName}</span>
                        <span className="block text-sm text-muted tabular">Booked {fmtTime(w.start, false)}, arrived {fmtTime(w.arrivedAt, false)}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {list.length === 0 ? (
              <Empty>No bookings for this day.</Empty>
            ) : (
              <div tabIndex={0} role="region" aria-label="Day sheet" className="table-scroll">
                <table role="table" className="data-table stack">
                  <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Time</th><th role="columnheader" scope="col">Patient</th><th role="columnheader" scope="col">Reason</th><th role="columnheader" scope="col">Status</th><th role="columnheader" scope="col" className="no-print"><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody role="rowgroup">
                    {list.map((a, i) => (
                      <tr role="row" key={a.id} id={`row-${i}`} aria-selected={i === sel} className={i === sel ? 'bg-teal-tint' : ''} onClick={() => setSel(i)}>
                        <td role="cell" data-label="Time" className="tabular font-bold">{fmtTime(a.start, false)}</td>
                        <td role="cell" data-label="Patient"><Link to={`/doctor/appointments/${a.id}`}>{a.patientName}</Link></td>
                        <td role="cell" data-label="Reason">{a.reason || '—'}</td>
                        <td role="cell" data-label="Status" className="space-x-1 whitespace-nowrap"><Stamp status={a.status} />{a.arrivedAt && <ArrivedMark />}</td>
                        <td role="cell" data-label="" className="no-print whitespace-nowrap">
                          {a.status === 'booked' && new Date(a.start) <= new Date() && (
                            <span className="flex gap-1">
                              <button type="button" className="btn btn-quiet" onClick={() => outcome(a, 'completed')}>Done</button>
                              <button type="button" className="btn btn-quiet" onClick={() => setAskNoShow(a)}>No-show</button>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </QueryState>
      {askNoShow && (
        <Confirm
          open
          onOpenChange={(o) => !o && setAskNoShow(null)}
          title={`Mark ${askNoShow.patientName} as no-show?`}
          body="This cannot be changed later."
          danger={false}
          confirmLabel="Mark no-show"
          onConfirm={async () => { await outcome(askNoShow, 'no_show'); setAskNoShow(null); }}
        />
      )}
    </div>
  );
}

/** Appointment with notes and follow-up (E-R03, E-R05, E-R06, E-R10). */
function AppointmentPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['doctor-appt', id], queryFn: () => get(`/doctor/appointments/${id}`) });
  const [notes, setNotes] = useState(null);
  const [follow, setFollow] = useState({ date: '', message: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  useTitle(q.data ? `${q.data.patient.name}, ${fmtTime(q.data.start)}` : 'Appointment');

  useEffect(() => {
    if (q.data) {
      setNotes(q.data.visit?.notes || '');
      setFollow({ date: q.data.visit?.followUpDate || '', message: q.data.visit?.followUpMessage || '' });
    }
  }, [q.data]);

  const savedNotes = q.data?.visit?.notes || '';
  const dirty = notes !== null && notes !== savedNotes;
  useUnsavedWarning(dirty);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const body = { notes };
      if (follow.date) {
        body.followUpDate = follow.date;
        body.followUpMessage = follow.message.trim();
      } else if (q.data.visit?.followUpDate) body.followUpDate = null;
      await put(`/doctor/appointments/${id}/visit`, body);
      toast.success('Saved');
      await qc.invalidateQueries({ queryKey: ['doctor-appt', id] });
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const outcome = async (status) => {
    try {
      await patch(`/doctor/appointments/${id}/outcome`, { status });
      toast.success(status === 'completed' ? 'Marked done' : 'Marked no-show');
      qc.invalidateQueries({ queryKey: ['doctor-appt', id] });
      qc.invalidateQueries({ queryKey: ['doctor-day'] });
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <QueryState query={q}>
      {(a) => (
        <div className="max-w-sheet">
          {blocker.state === 'blocked' && (
            <div role="alertdialog" aria-labelledby="unsaved" className="banner banner-warn mb-4">
              <p id="unsaved" className="font-bold">You have unsaved notes. Leave without saving?</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="btn btn-quiet" onClick={() => blocker.reset()}>Stay</button>
                <button type="button" className="btn btn-danger" onClick={() => blocker.proceed()}>Leave</button>
              </div>
            </div>
          )}
          <PageTitle sub={`${fmtDate(a.start)}, ${fmtTime(a.start)} · ${a.reference}`} actions={<><Stamp status={a.status} />{a.arrivedAt && <ArrivedMark />}</>}>{a.patient.name}</PageTitle>
          <dl className="ruled mb-5 border-y border-line">
            <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 py-2 md:grid-cols-[7rem_minmax(0,1fr)]"><dt className="font-bold">Mobile</dt><dd className="tabular"><a href={`tel:${a.patient.phone}`}>{a.patient.phone}</a></dd></div>
            <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 py-2 md:grid-cols-[7rem_minmax(0,1fr)]"><dt className="font-bold">Reason</dt><dd>{a.reason || '—'}</dd></div>
          </dl>
          {a.status === 'booked' && (
            <div className="mb-5 flex flex-wrap gap-2">
              <button type="button" className="btn btn-quiet" onClick={() => outcome('completed')}>Mark done</button>
              <Confirm trigger={<button type="button" className="btn btn-quiet">No-show</button>} title="Mark as no-show?" body="This cannot be changed later." danger={false} confirmLabel="Mark no-show" onConfirm={() => outcome('no_show')} />
            </div>
          )}
          <section className="sheet mb-6 p-4" aria-labelledby="notes-h">
            <h2 id="notes-h" className="mb-1 text-lg">Visit notes</h2>
            <p className="mb-3 text-sm text-muted">Only you can read these notes. They never appear in the Admin Panel, files, chat or logs.</p>
            <Field label="Notes" hint={`${(notes || '').length} of 2000 characters`}>{(p) => <textarea {...p} className="input" rows={8} maxLength={2000} value={notes ?? ''} onChange={(e) => setNotes(e.target.value)} />}</Field>
            <h3 className="mb-2 font-sans text-base font-bold">Follow-up</h3>
            <div className="grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)]">
              <label><span className="field-label">Date</span><input type="date" className="input" min={addDays(todayPkt(), 1)} max={addDays(todayPkt(), 365)} value={follow.date} onChange={(e) => setFollow({ ...follow, date: e.target.value })} /></label>
              <label><span className="field-label">Message to the patient (optional)</span><input className="input" maxLength={160} value={follow.message} onChange={(e) => setFollow({ ...follow, message: e.target.value })} placeholder="Up to 160 characters, no diagnosis" /></label>
            </div>
            {a.visit?.followUpStatus && <p className="mt-2 text-sm">Follow-up status: {a.visit.followUpStatus}</p>}
            {error && <p className="mt-3 font-bold text-brick" role="alert">{error}</p>}
            <button type="button" className="btn btn-primary mt-4" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
          </section>
          {a.reports.length > 0 && (
            <section className="mb-6">
              <h2 className="mb-2 text-lg">Reports</h2>
              <ul className="ruled border-y border-line">
                {a.reports.map((r) => (
                  <li key={r.id} className="flex items-center justify-between py-2">{r.title}<button type="button" className="btn btn-quiet" onClick={async () => { try { const { url } = await get(`/files/${r.id}/link`); window.open(url, '_blank', 'noopener'); } catch (e) { toast.error(e.message); } }}>Open</button></li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h2 className="mb-2 text-lg">Your earlier visits with this patient</h2>
            {a.earlierVisits.length === 0 ? <p className="text-sm text-muted">No earlier visits.</p> : (
              <ul className="ruled border-y border-line">
                {a.earlierVisits.map((v) => (
                  <li key={v.id} className="py-2">
                    <p className="tabular font-bold">{fmtDate(v.start)} <Stamp status={v.status} /></p>
                    {v.notes && <p className="mt-1 whitespace-pre-wrap text-sm">{v.notes}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </QueryState>
  );
}

function BlockTime() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['doctor-timeoff'], queryFn: () => get('/doctor/time-off') });
  const [form, setForm] = useState({ date: addDays(todayPkt(), 1), toDate: '', from: '', to: '', reason: '' });
  const [msg, setMsg] = useState(null);
  useTitle('Block time');
  const submit = async (e) => {
    e.preventDefault();
    setMsg(null);
    const body = { date: form.date };
    for (const k of ['toDate', 'from', 'to', 'reason']) if (form[k]) body[k] = form[k];
    try {
      const r = await post('/doctor/time-off', body);
      setMsg({ ok: true, text: r.bookingsNeedAttention ? `Blocked. ${r.bookingsNeedAttention} existing booking(s) are listed for the admin. They are not cancelled.` : 'Blocked. No bookings were affected.' });
      qc.invalidateQueries({ queryKey: ['doctor-timeoff'] });
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    }
  };
  return (
    <div className="max-w-sheet">
      <PageTitle sub="No new bookings are offered in a blocked range.">Block time</PageTitle>
      <form onSubmit={submit} className="sheet mb-6 p-4" noValidate>
        <div className="grid gap-3 md:grid-cols-4">
          <label><span className="field-label">Date</span><input type="date" className="input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
          <label><span className="field-label">To date (optional)</span><input type="date" className="input" value={form.toDate} onChange={(e) => setForm({ ...form, toDate: e.target.value })} /></label>
          <label><span className="field-label">From (optional)</span><input type="time" className="input" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></label>
          <label><span className="field-label">To (optional)</span><input type="time" className="input" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></label>
        </div>
        <div className="mt-3"><Field label="Reason">{(p) => <input {...p} className="input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />}</Field></div>
        {msg && <p className={`banner mb-3 ${msg.ok ? 'banner-ok' : 'banner-error'}`} role="status">{msg.text}</p>}
        <button type="submit" className="btn btn-primary">Block</button>
      </form>
      <QueryState query={q} isEmpty={(d) => !d.timeOff.length} empty="No blocked time ahead.">
        {(d) => <ul className="ruled border-y border-line">{d.timeOff.map((t) => <li key={t.id} className="py-2 tabular">{fmtDateTime(t.startUtc)} to {fmtDateTime(t.endUtc)} <span className="text-muted">· {t.reason}</span></li>)}</ul>}
      </QueryState>
    </div>
  );
}

export default function DoctorPages({ me }) {
  return (
    <Routes>
      <Route index element={<DaySheet me={me} />} />
      <Route path="appointments/:id" element={<AppointmentPage />} />
      <Route path="time-off" element={<BlockTime />} />
      <Route path="reports" element={<ReportView scope="doctor" />} />
      <Route path="*" element={<Empty>Page not found. <Link to="/doctor">Back to the day sheet</Link></Empty>} />
    </Routes>
  );
}

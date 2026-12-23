import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { get, patch, post } from '../../api/client.js';
import { Confirm, Field, PageTitle, Pager, QueryState, Stamp } from '../../components/ui.jsx';
import { useTitle } from '../../hooks/useTitle.js';
import { fmtDate, fmtDateTime, fmtTime } from '../../lib/format.js';

function useParamState() {
  const [params, setParams] = useSearchParams();
  const set = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next);
  };
  return [Object.fromEntries(params.entries()), set, params.toString()];
}

export function PatientsPage() {
  const [p, set, qs] = useParamState();
  const q = useQuery({ queryKey: ['admin-patients', qs], queryFn: () => get(`/admin/patients${qs ? `?${qs}` : ''}`), placeholderData: (x) => x });
  useTitle('Patients');
  return (
    <div>
      <PageTitle sub="Contact data and booking history. Visit notes are not shown here.">Patients</PageTitle>
      <label className="mb-4 block max-w-prose"><span className="field-label">Search</span><input className="input" placeholder="Name, phone or email" defaultValue={p.q || ''} onChange={(e) => set('q', e.target.value.trim())} /></label>
      <QueryState query={q} isEmpty={(d) => d.total === 0} empty="No patients found.">
        {(d) => (
          <>
            <div tabIndex={0} role="region" aria-label="Patients" className="table-scroll">
              <table role="table" className="data-table stack tabular">
                <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Name</th><th role="columnheader" scope="col">Mobile</th><th role="columnheader" scope="col">Email</th><th role="columnheader" scope="col">Bookings</th></tr></thead>
                <tbody role="rowgroup">
                  {d.patients.map((x) => (
                    <tr role="row" key={x.id}>
                      <td role="cell" data-label="Name"><Link to={`/admin/patients/${x.id}`}>{x.name}</Link>{x.anonymised && <span className="stamp stamp-cancelled ml-2">Anonymised</span>}</td>
                      <td role="cell" data-label="Mobile">{x.phone || '—'}</td>
                      <td role="cell" data-label="Email">{x.email || '—'}</td>
                      <td role="cell" data-label="Bookings">{x.bookings}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={d.page} pages={d.pages} onPage={(n) => set('page', String(n))} />
          </>
        )}
      </QueryState>
    </div>
  );
}

export function PatientDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-patient', id], queryFn: () => get(`/admin/patients/${id}`) });
  useTitle(q.data ? q.data.name : 'Patient');
  return (
    <QueryState query={q}>
      {(x) => (
        <div className="max-w-sheet">
          <PageTitle actions={!x.anonymised && (
            <Confirm
              trigger={<button type="button" className="btn btn-danger">Anonymise</button>}
              title="Anonymise this patient?"
              body="Name, phone and email are replaced in every record. Booking counts stay. This cannot be undone."
              confirmLabel="Anonymise"
              onConfirm={async () => { await post(`/admin/patients/${id}/anonymise`); toast.success('Patient anonymised'); qc.invalidateQueries({ queryKey: ['admin-patient', id] }); }}
            />
          )}>{x.name}</PageTitle>
          {x.deletionRequest && <p className="banner banner-warn mb-4">This patient asked for deletion on {fmtDate(x.deletionRequest.createdAt)}. Anonymise, then close the request on <Link to="/admin/requests">Data requests</Link>.</p>}
          <dl className="ruled mb-6 border-y border-line">
            {[
              ['Mobile', x.phone || '—'],
              ['Email', x.email || '—'],
              ['WhatsApp reminders', x.whatsappOptIn ? 'On' : 'Off'],
              ['Clinic news by email', x.emailOptIn ? 'On' : 'Off'],
            ].map(([k, v]) => <div key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 py-2 md:grid-cols-[11rem_minmax(0,1fr)]"><dt className="font-bold">{k}</dt><dd className="tabular">{v}</dd></div>)}
          </dl>
          <h2 className="mb-2 text-lg">Booking history</h2>
          <ul className="ruled border-y border-line">
            {x.bookings.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link to={`/admin/bookings/${b.id}`} className="tabular">{fmtDate(b.start)}, {fmtTime(b.start)} · {b.doctor?.name} · {b.reference}</Link>
                <Stamp status={b.status} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </QueryState>
  );
}

export function NotificationsPage() {
  const [p, set, qs] = useParamState();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-notifications', qs], queryFn: () => get(`/admin/notifications${qs ? `?${qs}` : ''}`), placeholderData: (x) => x });
  useTitle('Notification log');
  return (
    <div>
      <PageTitle sub="Every attempt is logged. Message texts are not stored.">Notification log</PageTitle>
      <div className="mb-4 flex flex-wrap gap-3">
        <label><span className="field-label">Status</span>
          <select className="input" value={p.status || ''} onChange={(e) => set('status', e.target.value)}>
            <option value="">All</option>
            {['queued', 'sent', 'failed', 'skipped'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label><span className="field-label">Channel</span>
          <select className="input" value={p.channel || ''} onChange={(e) => set('channel', e.target.value)}>
            <option value="">All</option>
            <option value="email">Email</option>
            <option value="whatsapp">WhatsApp</option>
          </select>
        </label>
      </div>
      <QueryState query={q} isEmpty={(d) => d.total === 0} empty="No notifications match.">
        {(d) => (
          <>
            <div tabIndex={0} role="region" aria-label="Notifications" className="table-scroll">
              <table role="table" className="data-table stack tabular">
                <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Type</th><th role="columnheader" scope="col">Channel</th><th role="columnheader" scope="col">Status</th><th role="columnheader" scope="col">Due</th><th role="columnheader" scope="col">Tries</th><th role="columnheader" scope="col">Booking</th><th role="columnheader" scope="col"><span className="sr-only">Action</span></th></tr></thead>
                <tbody role="rowgroup">
                  {d.notifications.map((n) => (
                    <tr role="row" key={n.id}>
                      <td role="cell" data-label="Type">{n.type.replace(/_/g, ' ')}</td>
                      <td role="cell" data-label="Channel">{n.channel}{n.to ? <span className="block text-xs text-muted">{n.to}</span> : null}</td>
                      <td role="cell" data-label="Status"><Stamp status={n.status} />{n.reason && <span className="block text-xs text-muted">{n.status === 'skipped' ? `skipped, ${n.reason}` : n.reason}</span>}</td>
                      <td role="cell" data-label="Due">{fmtDateTime(n.dueAt)}</td>
                      <td role="cell" data-label="Tries">{n.tries}</td>
                      <td role="cell" data-label="Booking">{n.reference || '—'}</td>
                      <td role="cell" data-label="">{['failed', 'skipped'].includes(n.status) && (
                        <button type="button" className="btn btn-quiet" onClick={async () => { try { await post(`/admin/notifications/${n.id}/retry`); toast.success('Queued again. It goes out with the next job run.'); qc.invalidateQueries({ queryKey: ['admin-notifications'] }); } catch (e) { toast.error(e.message); } }}>Retry</button>
                      )}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={d.page} pages={d.pages} onPage={(x) => set('page', String(x))} />
          </>
        )}
      </QueryState>
    </div>
  );
}

export function CampaignsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-campaigns'], queryFn: () => get('/admin/campaigns') });
  const [form, setForm] = useState({ subject: '', bodyText: '' });
  useTitle('Campaigns');
  return (
    <div className="max-w-sheet">
      <PageTitle sub="Only patients who opted in get campaigns. Every email has an unsubscribe link.">Campaigns</PageTitle>
      <QueryState query={q}>
        {(d) => (
          <>
            <form className="sheet mb-6 p-4" onSubmit={(e) => e.preventDefault()} noValidate>
              <p className="mb-3 font-bold">{d.audience} opted-in patients</p>
              <Field label="Subject">{(p) => <input {...p} className="input" maxLength={120} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />}</Field>
              <Field label="Text" hint="Plain text. Do not include medical details.">{(p) => <textarea {...p} className="input" rows={6} maxLength={5000} value={form.bodyText} onChange={(e) => setForm({ ...form, bodyText: e.target.value })} />}</Field>
              <Confirm
                trigger={<button type="button" className="btn btn-primary" disabled={form.subject.trim().length < 3 || form.bodyText.trim().length < 10 || d.audience === 0}>Send campaign</button>}
                title={`Send to ${d.audience} patients?`}
                body="Emails go out now (or at 08:00 PKT during quiet hours) through Brevo."
                danger={false}
                confirmLabel="Send"
                onConfirm={async () => { const r = await post('/admin/campaigns', { subject: form.subject.trim(), bodyText: form.bodyText.trim(), send: true }); toast.success(`Queued ${r.queued} emails`); setForm({ subject: '', bodyText: '' }); qc.invalidateQueries({ queryKey: ['admin-campaigns'] }); }}
              />
            </form>
            <h2 className="mb-2 text-lg">Sent campaigns</h2>
            <ul className="ruled border-y border-line">
              {d.campaigns.length === 0 && <li className="py-2 text-muted">None yet.</li>}
              {d.campaigns.map((c) => <li key={c.id} className="py-2 tabular">{fmtDateTime(c.createdAt)} · {c.subject} · {c.audienceCount} recipients</li>)}
            </ul>
          </>
        )}
      </QueryState>
    </div>
  );
}

export function RequestsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-requests'], queryFn: () => get('/admin/data-requests') });
  useTitle('Data requests');
  return (
    <div className="max-w-sheet">
      <PageTitle sub="Anonymise the patient first, then close the request. Both actions are in the audit log.">Data requests</PageTitle>
      <QueryState query={q} isEmpty={(d) => !d.requests.length} empty="No data requests.">
        {(d) => (
          <ul className="ruled border-y border-line">
            {d.requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span><Link to={`/admin/patients/${r.patientId}`}>{r.patientName}</Link> · deletion · {fmtDate(r.createdAt)} {r.anonymised && <span className="stamp stamp-done ml-1">Anonymised</span>}</span>
                {r.status === 'open' ? (
                  <button type="button" className="btn btn-quiet" onClick={async () => { await patch(`/admin/data-requests/${r.id}`, { status: 'done' }); toast.success('Request closed'); qc.invalidateQueries({ queryKey: ['admin-requests'] }); }}>Close request</button>
                ) : <span className="stamp stamp-cancelled">Closed</span>}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </div>
  );
}

export function AuditPage() {
  const [, set, qs] = useParamState();
  const q = useQuery({ queryKey: ['admin-audit', qs], queryFn: () => get(`/admin/audit${qs ? `?${qs}` : ''}`), placeholderData: (x) => x });
  useTitle('Audit log');
  return (
    <div>
      <PageTitle sub="Who did what, and when. Secrets are never stored.">Audit log</PageTitle>
      <QueryState query={q}>
        {(d) => (
          <>
            <div tabIndex={0} role="region" aria-label="Audit log" className="table-scroll">
              <table role="table" className="data-table stack tabular">
                <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">When</th><th role="columnheader" scope="col">Who</th><th role="columnheader" scope="col">Action</th><th role="columnheader" scope="col">Target</th></tr></thead>
                <tbody role="rowgroup">
                  {d.entries.map((e) => (
                    <tr role="row" key={e.id}><td role="cell" data-label="When">{fmtDateTime(e.at)}</td><td role="cell" data-label="Who">{e.actor}</td><td role="cell" data-label="Action">{e.action}</td><td role="cell" data-label="Target" className="break-all">{e.target}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={d.page} pages={d.pages} onPage={(x) => set('page', String(x))} />
          </>
        )}
      </QueryState>
    </div>
  );
}

import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { get } from '../../api/client.js';
import { PageTitle, QueryState } from '../../components/ui.jsx';
import { useTitle } from '../../hooks/useTitle.js';
import { addDays, todayPkt } from '../../lib/format.js';

const AXIS = { fontSize: 12, fill: 'var(--muted-ink)' };

/**
 * Reports (Module G). Charts show units and the date range in titles and axis
 * labels (U-R07). Fee figures are records, not payments.
 */
export default function ReportView({ scope = 'admin' }) {
  const [range, setRange] = useState({ from: addDays(todayPkt(), -29), to: todayPkt(), doctorId: '' });
  const [applied, setApplied] = useState(range);
  const doctors = useQuery({ queryKey: ['admin-doctors'], queryFn: () => get('/admin/doctors'), enabled: scope === 'admin' });
  const qs = new URLSearchParams(Object.entries(applied).filter(([, v]) => v)).toString();
  const base = scope === 'admin' ? '/admin/reports' : '/doctor/reports';
  const q = useQuery({ queryKey: ['report', scope, qs], queryFn: () => get(`${base}?${qs}`), placeholderData: (x) => x });
  useTitle(scope === 'admin' ? 'Reports' : 'My report');

  return (
    <div>
      <PageTitle sub="Fees are recorded at the clinic. They are not payments received online.">{scope === 'admin' ? 'Reports' : 'My report'}</PageTitle>
      <form className="no-print mb-5 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); setApplied(range); }}>
        <label><span className="field-label">From (PKT)</span><input type="date" className="input" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label><span className="field-label">To (PKT)</span><input type="date" className="input" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        {scope === 'admin' && (
          <label><span className="field-label">Doctor</span>
            <select className="input" value={range.doctorId} onChange={(e) => setRange({ ...range, doctorId: e.target.value })}>
              <option value="">All doctors</option>
              {doctors.data?.doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
        )}
        <button type="submit" className="btn btn-primary">Show</button>
        {scope === 'admin' && q.data && (
          <>
            <a className="btn btn-quiet" href={`/api/admin/reports.csv?${qs}`}><Download size={18} aria-hidden="true" /> Bookings CSV</a>
            <a className="btn btn-quiet" href={`/api/admin/reports.csv?${qs}&table=doctors`}><Download size={18} aria-hidden="true" /> Doctors CSV</a>
          </>
        )}
      </form>
      <QueryState query={q} isEmpty={(d) => d.totals.total === 0} empty="No data for this range.">
        {(r) => (
          <div className="space-y-7">
            <dl className="figures">
              {[
                ['Total', r.totals.total],
                ['Completed', r.totals.completed],
                ['No-show', r.totals.no_show],
                ['Cancelled', r.totals.cancelled],
                ['Booked', r.totals.booked],
              ].map(([k, v]) => (
                <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>

            <div className="grid gap-7 lg:grid-cols-2">
              <figure className="card card-pad">
                <figcaption className="mb-3 font-bold">Bookings per {r.granularity}, {r.range.title}</figcaption>
                <div className="h-[280px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={r.series} margin={{ top: 8, right: 8, bottom: 28, left: 8 }}>
                      <CartesianGrid vertical={false} stroke="var(--line)" />
                      <XAxis dataKey="label" tick={AXIS} interval="preserveStartEnd" tickFormatter={(l) => l.replace(/^Week of /, '').replace(/ \d{4}$/, '')} label={{ value: r.granularity === 'day' ? 'Day (PKT)' : 'Week starting (PKT)', position: 'insideBottom', offset: -16, ...AXIS }} />
                      <YAxis allowDecimals={false} tick={AXIS} label={{ value: 'Bookings (count)', angle: -90, position: 'insideLeft', offset: 12, ...AXIS }} />
                      <Tooltip cursor={{ fill: 'var(--teal-tint)' }} />
                      <Bar dataKey="count" name="Bookings" fill="var(--clinic-teal)" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </figure>

              <figure className="card card-pad">
                <figcaption className="mb-3 font-bold">Visits per doctor by status, {r.range.title}</figcaption>
                <div className="h-[280px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={r.perDoctor} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
                      <CartesianGrid vertical={false} stroke="var(--line)" />
                      <XAxis dataKey="name" tick={AXIS} />
                      <YAxis allowDecimals={false} tick={AXIS} label={{ value: 'Bookings (count)', angle: -90, position: 'insideLeft', offset: 12, ...AXIS }} />
                      <Tooltip cursor={{ fill: 'var(--teal-tint)' }} />
                      <Legend />
                      <Bar dataKey="completed" name="Completed" fill="var(--moss)" isAnimationActive={false} />
                      <Bar dataKey="no_show" name="No-show" fill="var(--amber-text)" isAnimationActive={false} />
                      <Bar dataKey="cancelled" name="Cancelled" fill="var(--muted-ink)" isAnimationActive={false} />
                      <Bar dataKey="booked" name="Booked" fill="var(--clinic-teal)" isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </figure>
            </div>

            <section>
              <h2 className="mb-2 text-lg">Per doctor</h2>
              <div tabIndex={0} role="region" aria-label="Per doctor" className="table-scroll">
                <table className="data-table tabular">
                  <thead><tr><th scope="col">Doctor</th><th scope="col">Booked</th><th scope="col">Completed</th><th scope="col">No-show</th><th scope="col">Cancelled</th><th scope="col">Total</th></tr></thead>
                  <tbody>{r.perDoctor.map((d) => <tr key={d.doctorId}><td>{d.name}</td><td>{d.booked}</td><td>{d.completed}</td><td>{d.no_show}</td><td>{d.cancelled}</td><td>{d.total}</td></tr>)}</tbody>
                </table>
              </div>
            </section>

            <div className="grid gap-6 md:grid-cols-3">
              <section className="card card-pad">
                <h2 className="mb-1 text-md">No-show rate</h2>
                <p className="tabular font-serif text-xl">{r.noShow.text}</p>
                <p className="text-xs text-muted">no-show ÷ (completed + no-show)</p>
              </section>
              <section className="card card-pad">
                <h2 className="mb-1 text-md">Fees recorded</h2>
                <p className="tabular font-serif text-xl">{r.fees.text}</p>
                <p className="text-xs text-muted">{r.fees.label}</p>
              </section>
              <section className="card card-pad">
                <h2 className="mb-1 text-md">Where bookings came from</h2>
                <ul className="tabular text-sm">
                  <li>Website: {r.sources.web}</li>
                  <li>WhatsApp: {r.sources.whatsapp}</li>
                  <li>Admin (phone and walk-in): {r.sources.admin}</li>
                </ul>
              </section>
            </div>

            {r.notifications && (
              <section>
                <h2 className="mb-2 text-lg">Notifications in this range</h2>
                <div tabIndex={0} role="region" aria-label="Notifications in this range" className="table-scroll max-w-prose"><table className="data-table tabular">
                  <thead><tr><th scope="col">Channel</th><th scope="col">Sent</th><th scope="col">Failed</th><th scope="col">Skipped</th><th scope="col">Waiting</th></tr></thead>
                  <tbody>{Object.entries(r.notifications).map(([ch, v]) => <tr key={ch}><td>{ch === 'email' ? 'Email' : 'WhatsApp'}</td><td>{v.sent}</td><td>{v.failed}</td><td>{v.skipped}</td><td>{v.queued}</td></tr>)}</tbody>
                </table></div>
              </section>
            )}
          </div>
        )}
      </QueryState>
    </div>
  );
}

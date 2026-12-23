import { useQueries, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { get } from '../../api/client.js';
import { Ribbon, RibbonKey } from '../../components/Ribbon.jsx';
import { Avatar, demoPortraitId, ErrorState, Loading } from '../../components/ui.jsx';
import { addDays, fmtDate, fmtDateStr, fmtTime, todayPkt, weekdayShort } from '../../lib/format.js';
import { useTitle } from '../../hooks/useTitle.js';

/** Doctor profile: details on the left, a sticky 7-day ribbon on the right from 768 px (Section 11.6). */
export function DoctorProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['doctor', id], queryFn: () => get(`/doctors/${id}`) });
  const days = Array.from({ length: 7 }, (_, i) => addDays(todayPkt(), i));
  const working = q.data?.workingWeekdays || [];
  const dayQueries = useQueries({
    queries: days.map((date) => ({
      queryKey: ['slots', id, date, 'all'],
      queryFn: () => get(`/doctors/${id}/slots?date=${date}&view=all`),
      enabled: Boolean(q.data),
    })),
  });
  useTitle(q.data ? `${q.data.name}, ${q.data.specialty}` : 'Doctor');

  if (q.isPending) return <Loading rows={4} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const weekNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] md:gap-6">
      <div className="space-y-5">
        <section className="clinic-profile card overflow-hidden">
          <div className="relative bg-teal-tint px-5 pb-5 pt-6 md:px-6">
            <div className="flex flex-wrap items-center gap-5">
              <Avatar name={d.name} photoUrl={d.photoUrl} srcSet={d.photoSrcSet} size={112} ring />
              <div className="min-w-0">
                <h1 className="text-xl md:text-2xl">{d.name}</h1>
                <p className="mt-1 text-md text-muted">{d.specialty}</p>
                  {demoPortraitId(d.photoUrl) && <p className="clinic-demo-disclaimer">Fictional doctor · illustrative portrait</p>}
                <p className="mt-3 flex flex-wrap gap-2">
                  <span className="tag tabular">Fee {d.feeText}</span>
                  <span className="tag">{d.slotMinutes} minute visits</span>
                </p>
              </div>
            </div>
          </div>
          <div className="card-pad">
            <dl className="kv ruled">
              {d.qualifications && <div><dt>Qualifications</dt><dd>{d.qualifications}</dd></div>}
              <div>
                <dt>Working days</dt>
                <dd>
                  {d.hours.length ? (
                    <ul>{d.hours.map((h) => <li key={h.days + h.hours} className="tabular">{h.days}, {h.hours} PKT</li>)}</ul>
                  ) : 'No hours set yet.'}
                </dd>
              </div>
              <div>
                <dt>Next free slot</dt>
                <dd className="tabular">{d.nextFree ? `${fmtDate(d.nextFree.start)}, ${fmtTime(d.nextFree.start)}` : 'None in the next 30 days. Please phone the clinic.'}</dd>
              </div>
            </dl>
            {d.bio && <p className="mt-4 max-w-prose text-muted">{d.bio}</p>}
            <div className="mt-5">
              <Link to={`/book?doctor=${d.id}`} className="btn btn-primary">Book {d.name}</Link>
            </div>
          </div>
        </section>
      </div>

      <aside aria-labelledby="week-title" className="card card-pad md:sticky md:top-4 md:self-start">
        <h2 id="week-title" className="section-title">Next 7 days</h2>
        <RibbonKey />
        <ul className="ruled mt-3">
          {days.map((date, i) => {
            const wd = weekNames.indexOf(weekdayShort(date));
            const dq = dayQueries[i];
            const off = !working.includes(wd);
            return (
              <li key={date} className="py-3">
                <p className="mb-2 text-sm font-bold">{fmtDateStr(date)}</p>
                {off ? (
                  <p className="text-sm text-muted">Not working</p>
                ) : dq.isPending ? (
                  <div className="skeleton h-[46px] w-full" aria-hidden="true" />
                ) : dq.isError ? (
                  <p className="text-sm text-brick">Could not load slots.</p>
                ) : dq.data.dayState === 'holiday' ? (
                  <p className="text-sm">Clinic closed</p>
                ) : dq.data.dayState === 'leave' ? (
                  <p className="text-sm">Doctor not available</p>
                ) : (
                  <Ribbon
                    slots={dq.data.slots}
                    label={`Slots on ${fmtDateStr(date)}`}
                    onSelect={(start) => navigate(`/book?doctor=${d.id}&date=${date}&start=${encodeURIComponent(start)}`)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </aside>
    </div>
  );
}

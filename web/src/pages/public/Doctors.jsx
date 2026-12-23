import { useQuery } from '@tanstack/react-query';
import { Clock, GraduationCap, Search, Wallet } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { get } from '../../api/client.js';
import { Avatar, Empty, ErrorState, Loading, PageTitle, demoPortraitId } from '../../components/ui.jsx';
import { useTitle } from '../../hooks/useTitle.js';

/** Doctors: search, specialty chips and one card per doctor with the fee and a Book button (A-R02). */
export function Doctors() {
  const [params, setParams] = useSearchParams();
  const specialty = params.get('specialty') || '';
  const q = params.get('q') || '';
  const list = useQuery({
    queryKey: ['doctors', specialty],
    queryFn: () => get(`/doctors${specialty ? `?specialty=${encodeURIComponent(specialty)}` : ''}`),
  });
  const all = useQuery({ queryKey: ['doctors', ''], queryFn: () => get('/doctors') });
  useTitle('Doctors and fees', 'Doctors, specialties and fees. Book a visit with any doctor in four steps.');
  const specialties = all.data?.specialties || [];
  const counts = (all.data?.doctors || []).reduce((m, d) => ({ ...m, [d.specialty]: (m[d.specialty] || 0) + 1 }), {});
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const doctors = (list.data?.doctors || []).filter((d) => words.every((w) => `${d.name} ${d.specialty} ${d.qualifications || ''}`.toLowerCase().includes(w)));
  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: key === 'q' });
  };

  return (
    <div className="clinic-doctor-directory">
      <PageTitle sub="Fees are paid at the clinic. There are no online payments.">Doctors</PageTitle>
      <div className="mb-5 grid gap-4 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] md:items-center">
        <div className="search">
          <label htmlFor="doctor-filter" className="sr-only">Search a doctor or specialty</label>
          <input id="doctor-filter" type="search" placeholder="Search a doctor or specialty" value={q} onChange={(e) => setParam('q', e.target.value)} autoComplete="off" />
          <button type="button" aria-hidden="true" tabIndex={-1}><Search size={22} /></button>
        </div>
        {specialties.length > 1 && (
          <div className="chips" role="group" aria-label="Specialty">
            <button type="button" className="chip" aria-pressed={!specialty} onClick={() => setParam('specialty', '')}>All <span className="count">{all.data?.doctors.length}</span></button>
            {specialties.map((s) => (
              <button key={s} type="button" className="chip" aria-pressed={specialty === s} onClick={() => setParam('specialty', s)}>{s} <span className="count">{counts[s] || 0}</span></button>
            ))}
          </div>
        )}
      </div>
      {list.isPending && <div className="card px-4"><Loading rows={3} /></div>}
      {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {list.data && !list.data.doctors.length && <Empty>No doctors are listed yet.</Empty>}
      {list.data && list.data.doctors.length > 0 && !doctors.length && (
        <Empty action={<button type="button" className="btn btn-quiet" onClick={() => setParam('q', '')}>Clear the search</button>}>No doctor matches “{q}”.</Empty>
      )}
      {doctors.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {doctors.map((d) => (
            <li key={d.id} className="clinic-doctor-card card card-pad flex flex-col gap-4">
              <div className="flex items-start gap-4">
                <Avatar name={d.name} photoUrl={d.photoUrl} srcSet={d.photoSrcSet} size={94} />
                <div className="min-w-0 flex-1">
                  <Link to={`/doctors/${d.id}`} className="text-md font-bold text-ink no-underline hover:underline">{d.name}</Link>
                  <p className="text-muted">{d.specialty}</p>
                  {demoPortraitId(d.photoUrl) && <p className="clinic-demo-disclaimer">Fictional demo profile</p>}
                  {d.qualifications && <p className="meta mt-1"><GraduationCap size={15} aria-hidden="true" />{d.qualifications}</p>}
                </div>
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-3 rounded-md bg-teal-soft px-4 py-3">
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  <span className="meta"><Clock size={15} aria-hidden="true" />{d.slotMinutes} min visit</span>
                  <span className="meta font-bold text-ink"><Wallet size={15} aria-hidden="true" /><span className="tabular">{d.feeText}</span></span>
                </p>
                <div className="flex gap-2">
                  <Link to={`/doctors/${d.id}`} className="btn btn-quiet btn-sm">Profile</Link>
                  <Link to={`/book?doctor=${d.id}`} className="btn btn-primary btn-sm" aria-label={`Book ${d.name}`}>Book</Link>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

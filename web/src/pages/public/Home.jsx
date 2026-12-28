import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bell, CalendarClock, QrCode, CalendarPlus, ChevronDown, ClipboardList, Clock, ExternalLink, FileText, MapPin, MessageCircle, Phone, Search, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get } from '../../api/client.js';
import { useClinic } from '../../components/Layout.jsx';
import { AppointmentShowcase } from '../../components/ClinicPhotography.jsx';
import { DoctorQuickFinder } from '../../components/DoctorQuickFinder.jsx';
import { DemoBadge, DemoCard } from '../../components/DemoPrimitives.jsx';
import { Input } from '../../components/shadcn/input.jsx';
import { Skeleton } from '../../components/shadcn/skeleton.jsx';
import { Ribbon, RibbonKey } from '../../components/Ribbon.jsx';
import { Avatar, Empty, ErrorState, Loading } from '../../components/ui.jsx';
import { fmtDate, fmtDateStr, fmtTime } from '../../lib/format.js';
import { useTitle } from '../../hooks/useTitle.js';

/** WhatsApp link with a ready-made message (A-R12). Shown only when the number is set. */
export function WhatsAppLink({ number, className = 'btn btn-quiet' }) {
  if (!number) return null;
  const text = encodeURIComponent('Hello, I want to book an appointment');
  return (
    <a className={className} href={`https://wa.me/${number.replace(/\D/g, '')}?text=${text}`} target="_blank" rel="noopener noreferrer">
      <MessageCircle size={18} aria-hidden="true" /> Chat on WhatsApp
    </a>
  );
}

/** Splits the API status sentence into the state word and the detail after it. */
function statusParts(status) {
  const detail = status.text.replace(/^(Open now|Closed\.)\s*/, '');
  return { word: status.open ? 'Open now' : 'Closed', detail: detail.charAt(0).toUpperCase() + detail.slice(1) };
}

/** Search box: sends the words to the doctors list. */
export function DoctorSearch({ className = '' }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  return (
    <form
      role="search"
      className={`search ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        navigate(q.trim() ? `/doctors?q=${encodeURIComponent(q.trim())}` : '/doctors');
      }}
    >
      <label htmlFor="doctor-search" className="sr-only">Search a doctor or specialty</label>
      <Input className="cd-search-input" id="doctor-search" type="search" placeholder="Search a doctor or specialty" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      <button type="submit" aria-label="Search"><Search size={22} aria-hidden="true" /></button>
    </form>
  );
}


/** Appointment board populated only from today's clinic API. */
function AppointmentBoard({ home }) {
  const available = (home.data?.doctors || [])
    .filter((doctor) => doctor.nextFree)
    .sort((a, b) => new Date(a.nextFree.start) - new Date(b.nextFree.start))
    .slice(0, 3);
  return (
    <DemoCard as="section" aria-labelledby="availability-board-title" className="clinic-board">
      <div className="clinic-board-top">
        <div>
          <p className="clinic-kicker">Appointment desk</p>
          <h2 id="availability-board-title">Next available visits</h2>
        </div>
        <CalendarClock size={23} aria-hidden="true" />
      </div>
      {home.isPending ? <Skeleton className="clinic-board-loading" aria-label="Loading availability" /> : home.isError ? (
        <p className="clinic-board-empty">Availability couldn’t load. <button type="button" onClick={() => home.refetch()}>Retry</button></p>
      ) : available.length ? (
        <ol className="clinic-board-list">
          {available.map(({ id, name, specialty, nextFree }, i) => (
            <li key={id}>
              <Link to={`/book?doctor=${id}&date=${nextFree.date}&start=${encodeURIComponent(nextFree.start)}`}>
                <span className="clinic-board-number" aria-hidden="true">0{i + 1}</span>
                <span className="clinic-board-name"><strong>{name}</strong><small>{specialty}</small></span>
                <span className="clinic-board-time"><strong>{fmtTime(nextFree.start, false)}</strong><small>{fmtDate(nextFree.start)}</small></span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ol>
      ) : <p className="clinic-board-empty">No appointments are available online. Please call the clinic.</p>}
      <div className="clinic-board-foot"><span>Pakistan time (PKT)</span><Link to="/doctors">View all doctors <ArrowRight size={15} aria-hidden="true" /></Link></div>
    </DemoCard>
  );
}

function HomeHero({ home, clinic }) {
  const status = home.data ? statusParts(home.data.status) : null;
  const tel = clinic?.phone ? `tel:${clinic.phone.replace(/\s/g, '')}` : null;
  return (
    <section aria-labelledby="home-title" className="clinic-landing">
      <div className="clinic-landing-copy">
        <p className="clinic-kicker">ClinicDesk · Patient appointments</p>
        <h1 id="home-title">Book a clinic visit<span>.</span></h1>
        <p className="clinic-landing-lede">Find the right doctor, check the fee, and choose a time you can actually book. Pay at the clinic.</p>
        <div className="demo-hero-buttons clinic-home-actions">
          <Link to="/book" className="btn btn-primary">Book appointment <ArrowRight size={18} aria-hidden="true" /></Link>
          <Link to="/doctors" className="btn btn-quiet">Browse doctors</Link>
        </div>
        <div className="clinic-search-row"><DoctorSearch className="clinic-search" /><DoctorQuickFinder doctors={home.data?.doctors || []} /></div>
        {status && (
          <p className="clinic-openline" role="status"><span className={`clinic-status-dot ${home.data.status.open ? 'is-open' : ''}`} aria-hidden="true" /><strong>{status.word}</strong>{status.detail ? <span>{status.detail}</span> : null}</p>
        )}
        <div className="clinic-contactlinks">
          {tel && <a href={tel}><Phone size={15} aria-hidden="true" /> Call clinic</a>}
          {clinic?.mapUrl && <a href={clinic.mapUrl} target="_blank" rel="noopener noreferrer"><MapPin size={15} aria-hidden="true" /> Directions</a>}
          <Link to="/my-bookings"><ClipboardList size={15} aria-hidden="true" /> My bookings</Link>
          <Link to="/admin/whatsapp"><MessageCircle size={15} aria-hidden="true" /> Staff WhatsApp inbox</Link>
        </div>
      </div>
      <AppointmentShowcase><AppointmentBoard home={home} /></AppointmentShowcase>
    </section>
  );
}

/** How booking works: a real sequence, so the steps are numbered. */
function Steps() {
  return (
    <section aria-labelledby="steps-title">
      <h2 id="steps-title" className="section-title">How booking works</h2>
      <ol className="steps mt-5">
        {[
          ['Choose a doctor', 'See each doctor’s fee, visit length and next free time.'],
          ['Pick a free time', 'Taken times are crossed out, so you only see times you can book.'],
          ['Show your QR code', 'At reception, up to 60 minutes before your time. You pay there.'],
        ].map(([t, d], i) => (
          <li key={t} className="step">
            <span className="step-n" aria-hidden="true">{i + 1}</span>
            <div>
              <h3 className="text-md font-bold">{t}</h3>
              <p className="mt-1 text-muted">{d}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

const SPEC_ALL = 'All';

/**
 * Home: today's status and the next free time first (A-R13), each doctor's
 * free times, how booking works, visit tips, the address, the FAQ and a last call to book.
 */
export function Home() {
  const home = useQuery({ queryKey: ['home'], queryFn: () => get('/home'), refetchInterval: 60000 });
  const clinic = useClinic();
  const navigate = useNavigate();
  const c = clinic.data;
  const [spec, setSpec] = useState(SPEC_ALL);
  useTitle(c?.name ? `${c.name}: today` : 'Today');

  const doctors = useMemo(() => home.data?.doctors || [], [home.data]);
  const specs = useMemo(() => {
    const m = new Map();
    for (const d of doctors) m.set(d.specialty, (m.get(d.specialty) || 0) + 1);
    return [...m.entries()];
  }, [doctors]);
  const shown = spec === SPEC_ALL ? doctors : doctors.filter((d) => d.specialty === spec);
  const tel = c?.phone ? `tel:${c.phone.replace(/\s/g, '')}` : null;

  return (
    <div className="cd-demo-home space-y-6 md:space-y-7">
      <HomeHero home={home} clinic={c} />

      <DemoCard as="section" aria-label="What to expect">
        <ul className="demo-benefits">
          {[
            [CalendarClock, 'Current availability', 'Browse appointment times by doctor.'],
            [QrCode, 'QR check-in', 'Show your confirmation at reception.'],
            [Wallet, 'Pay at the clinic', 'See the visit fee before booking.'],
          ].map(([_Icon, title, description]) => (
            <li key={title}>
              <span className="demo-benefit-icon" aria-hidden="true"><_Icon size={20} /></span>
              <div><strong>{title}</strong><p>{description}</p></div>
            </li>
          ))}
        </ul>
      </DemoCard>

      <DemoCard aria-labelledby="next-title" className="demo-availability">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
          <div>
            <DemoBadge><Clock size={14} aria-hidden="true" /> Appointment availability</DemoBadge>
            <h2 id="next-title" className="section-title">Next free slots</h2>
            <p className="mt-1 text-sm text-muted">Tap a time to book it. All times are Pakistan time.</p>
          </div>
          <RibbonKey className="" />
        </div>
        {specs.length > 1 && (
          <div className="chips mb-3" role="group" aria-label="Specialty">
            <button type="button" className="chip" aria-pressed={spec === SPEC_ALL} onClick={() => setSpec(SPEC_ALL)}>All <span className="count">{doctors.length}</span></button>
            {specs.map(([name, n]) => (
              <button key={name} type="button" className="chip" aria-pressed={spec === name} onClick={() => setSpec(name)}>{name} <span className="count">{n}</span></button>
            ))}
          </div>
        )}
        {home.isPending && <div className="card px-4"><Loading rows={3} /></div>}
        {home.isError && <ErrorState error={home.error} onRetry={() => home.refetch()} />}
        {home.data && !doctors.length && <Empty>No doctors are listed yet.</Empty>}
        {shown.length > 0 && (
          <ul className="space-y-3">
            {shown.map((d) => (
              <li key={d.id} className="demo-doctor card card-pad grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[17rem_minmax(0,1fr)] md:gap-6">
                <div className="flex items-center gap-4">
                  <Avatar name={d.name} photoUrl={d.photoUrl} srcSet={d.photoSrcSet} size={64} />
                  <div className="min-w-0">
                    <Link to={`/doctors/${d.id}`} className="text-md font-bold text-ink no-underline hover:underline">{d.name}</Link>
                    <p className="text-sm text-muted">{d.specialty}</p>
                    <p className="mt-1 flex flex-wrap gap-x-3 text-sm">
                      <span className="meta"><Clock size={14} aria-hidden="true" />{d.slotMinutes} min</span>
                      <span className="meta font-bold text-ink"><Wallet size={14} aria-hidden="true" />{d.feeText}</span>
                    </p>
                  </div>
                </div>
                <div className="min-w-0 md:border-l md:border-line md:pl-6">
                  {d.ribbon ? (
                    <>
                      <p className="mb-2 text-sm">
                        <span className="font-bold">{fmtDateStr(d.ribbon.date)}</span>
                        {d.nextFree && <span className="text-muted">, first free at {fmtTime(d.nextFree.start)}</span>}
                      </p>
                      <Ribbon
                        slots={d.ribbon.slots}
                        label={`${d.name}, slots on ${fmtDateStr(d.ribbon.date)}`}
                        onSelect={(start) => navigate(`/book?doctor=${d.id}&date=${d.ribbon.date}&start=${encodeURIComponent(start)}`)}
                      />
                    </>
                  ) : (
                    <p className="text-sm md:pt-3">
                      {d.nextFree ? <>Next free: <strong className="tabular">{fmtDate(d.nextFree.start)}, {fmtTime(d.nextFree.start)}</strong></> : 'No free slot in the next 30 days. Please phone the clinic.'}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DemoCard>

      <Steps />

      <section aria-labelledby="tips-title" className="card card-pad">
        <h2 id="tips-title" className="section-title">Before your visit</h2>
        <ul className="mt-4 grid gap-4 md:grid-cols-3 md:gap-5">
          {[
            [<FileText key="f" size={26} />, 'Bring old reports', 'Earlier prescriptions and test results help the doctor understand your case.', 'bg-teal-tint'],
            [<CalendarClock key="c" size={26} />, 'Plans changed?', `Move or cancel on My bookings up to ${c?.cutoffHours ?? 2} hours before the visit, so someone else can take the time.`, 'bg-amber-tint'],
            [<Bell key="b" size={26} />, 'Reminders', 'If you allow WhatsApp messages, we send you a reminder before the visit. You can switch it off on My bookings.', 'bg-teal-tint'],
          ].map(([icon, title, text, tint]) => (
            <li key={title} className="flex gap-4">
              <span className={`flex h-[56px] w-[56px] shrink-0 items-center justify-center rounded-lg text-teal ${tint}`} aria-hidden="true">{icon}</span>
              <div>
                <h3 className="text-base">{title}</h3>
                <p className="mt-1 text-sm text-muted">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:gap-6">
        <section aria-labelledby="visit-title" className="card card-pad">
          <h2 id="visit-title" className="section-title">Visit us</h2>
          {c && (
            <ul className="mt-4 space-y-3">
              {c.address && <li className="flex gap-3"><MapPin size={20} aria-hidden="true" className="mt-px shrink-0 text-teal" /> {c.address}</li>}
              {c.phone && <li className="flex gap-3"><Phone size={20} aria-hidden="true" className="mt-px shrink-0 text-teal" /> <a href={tel} className="tabular">{c.phone}</a></li>}
              {c.hoursText && <li className="flex gap-3"><Clock size={20} aria-hidden="true" className="mt-px shrink-0 text-teal" /> <span className="tabular">{c.hoursText}</span></li>}
            </ul>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            {c?.mapUrl && (
              <a className="btn btn-quiet" href={c.mapUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={18} aria-hidden="true" /> Open map
              </a>
            )}
            <WhatsAppLink number={c?.whatsappNumber} />
          </div>
        </section>

        {c?.faq?.length > 0 && (
          <section aria-labelledby="faq-title" className="card card-pad">
            <h2 id="faq-title" className="section-title">Questions</h2>
            <div className="faq ruled mt-2">
              {c.faq.map((f) => (
                <details key={f.q}>
                  <summary>{f.q}<ChevronDown size={20} aria-hidden="true" /></summary>
                  <p className="pb-4 text-muted">{f.a}</p>
                </details>
              ))}
            </div>
          </section>
        )}
      </div>

      <section aria-labelledby="cta-title" className="cta">
        <div className="cta-copy">
          <h2 id="cta-title" className="cta-title">Need to see a doctor this week?</h2>
          <p className="mt-2 text-teal-tint">The free times on this page refresh every minute. Pick one and you are booked.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link to="/book" className="btn btn-light"><CalendarPlus size={18} aria-hidden="true" /> Book appointment</Link>
            {tel && <a href={tel} className="btn btn-ghost-light"><Phone size={18} aria-hidden="true" /> Call the clinic</a>}
          </div>
        </div>
      </section>
    </div>
  );
}

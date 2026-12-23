import { useMutation } from '@tanstack/react-query';
import { Clock, ExternalLink, MapPin, Phone } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { del } from '../../api/client.js';
import { useClinic } from '../../components/Layout.jsx';
import { VisitPhoto } from '../../components/ClinicPhotography.jsx';
import { PageTitle } from '../../components/ui.jsx';
import { useTitle } from '../../hooks/useTitle.js';
import { WhatsAppLink } from './Home.jsx';

export function Contact() {
  const clinic = useClinic();
  useTitle('Contact and directions');
  const c = clinic.data;
  return (
    <div>
      <PageTitle sub="Call, chat on WhatsApp or visit the clinic.">Contact</PageTitle>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-6">
        <section className="card card-pad md:p-6">
          {c && (
            <>
              <ul className="ruled">
                {c.address && <li className="flex gap-3 py-4"><MapPin size={22} aria-hidden="true" className="mt-px shrink-0 text-teal" /> {c.address}</li>}
                {c.phone && <li className="flex gap-3 py-4"><Phone size={22} aria-hidden="true" className="mt-px shrink-0 text-teal" /> <a href={`tel:${c.phone.replace(/\s/g, '')}`} className="tabular font-bold">{c.phone}</a></li>}
                {c.hoursText && <li className="flex gap-3 py-4"><Clock size={22} aria-hidden="true" className="mt-px shrink-0 text-teal" /> <span className="tabular">{c.hoursText}</span></li>}
              </ul>
              <div className="mt-5 flex flex-wrap gap-2">
                {c.mapUrl && (
                  <a href={c.mapUrl} className="btn btn-quiet" target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={18} aria-hidden="true" /> Open map in a new tab
                  </a>
                )}
                <WhatsAppLink number={c.whatsappNumber} />
              </div>
            </>
          )}
        </section>
        <aside className="clinic-visit-note" aria-labelledby="walk-in-heading">
          <p className="clinic-kicker">Planning a visit</p>
          <h2 id="walk-in-heading">Before you leave</h2>
          <p>Check the opening hours and bring your appointment reference. If you have a QR code, keep it ready for reception.</p>
          <VisitPhoto />
          <Link to="/doctors" className="btn btn-quiet">See doctors and fees</Link>
        </aside>
      </div>
    </div>
  );
}

// Draft texts: to be approved by the supervisor before the demo (A-R10).
export function Privacy() {
  const clinic = useClinic();
  const name = clinic.data?.name || 'The clinic';
  useTitle('Privacy policy');
  return (
    <article className="max-w-prose space-y-4">
      <PageTitle>Privacy policy</PageTitle>
      <p>{name} uses ClinicDesk to take appointments and send messages about them. This page says what we collect and why.</p>
      <h2 className="text-lg">What we collect</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Your name, mobile number and email address, to make and manage your booking.</li>
        <li>A short reason for the visit, if you choose to give one.</li>
        <li>Your choices about WhatsApp reminders and clinic news emails.</li>
        <li>Reports that the clinic attaches to your visit. They open only through short-lived private links.</li>
      </ul>
      <p>We do not take payments online and we do not collect card or bank details.</p>
      <h2 className="text-lg">Chat on the website and WhatsApp</h2>
      <p>Chat messages are answered first by an automated assistant and then by clinic staff when needed. The assistant gives no medical advice. Type &quot;human&quot; at any time to reach staff.</p>
      <h2 className="text-lg">Messages we send</h2>
      <p>We send booking confirmations, reminders, follow-up notes from your doctor and report notices by email and WhatsApp. You can switch WhatsApp reminders and clinic news emails off on My bookings.</p>
      <h2 className="text-lg">Your rights</h2>
      <p>On My bookings you can download your data and ask us to delete it. We then replace your name, phone and email in our records.</p>
      <h2 className="text-lg">Who sees your data</h2>
      <p>Clinic staff see your contact details and bookings. Only your treating doctor can read the doctor&apos;s visit notes.</p>
    </article>
  );
}

export function Terms() {
  const clinic = useClinic();
  useTitle('Terms');
  return (
    <article className="max-w-prose space-y-4">
      <PageTitle>Terms</PageTitle>
      <p>These terms cover online bookings with {clinic.data?.name || 'the clinic'}.</p>
      <ul className="list-disc space-y-2 pl-5">
        <li>Online bookings must be made at least {clinic.data?.leadHours ?? 2} hours ahead and up to {clinic.data?.horizonDays ?? 30} days ahead.</li>
        <li>You can move or cancel a booking online until {clinic.data?.cutoffHours ?? 2} hours before it starts. After that, please phone the clinic.</li>
        <li>One mobile number can hold up to 3 upcoming bookings.</li>
        <li>Fees are paid at the clinic. Fees shown on the website are for information.</li>
        <li>This website and its chat do not give medical advice. In an emergency, contact your local emergency services.</li>
      </ul>
    </article>
  );
}

export function NotFound() {
  useTitle('Page not found');
  return (
    <div className="card mx-auto flex max-w-[44rem] flex-col items-center gap-5 p-6 text-center md:flex-row md:p-7 md:text-left">
      <span className="clinic-404" aria-hidden="true">404</span>
      <div>
        <h1 className="text-xl md:text-2xl">Page not found</h1>
        <p className="mt-2 text-muted">This page does not exist or has moved.</p>
        <p className="mt-5"><Link to="/" className="btn btn-primary">Go to the home page</Link></p>
      </div>
    </div>
  );
}

export function WaitlistLeave() {
  const [params] = useSearchParams();
  const leave = useMutation({ mutationFn: () => del(`/waitlist/${params.get('id')}?sig=${encodeURIComponent(params.get('sig') || '')}`) });
  useTitle('Leave the waitlist');
  return (
    <div className="max-w-prose">
      <PageTitle>Leave the waitlist</PageTitle>
      {leave.isSuccess ? (
        <p className="banner banner-ok" role="status">{leave.data.message}</p>
      ) : (
        <>
          <p className="mb-4">You will get no more messages about free slots for this entry.</p>
          {leave.isError && <p className="banner banner-error mb-4" role="alert">{leave.error.message}</p>}
          <button type="button" className="btn btn-primary" disabled={leave.isPending} onClick={() => leave.mutate()}>Leave the waitlist</button>
        </>
      )}
    </div>
  );
}

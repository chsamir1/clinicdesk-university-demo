import { CalendarPlus, CheckCircle2, QrCode } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { QrImage } from '../../components/QrImage.jsx';
import { Empty } from '../../components/ui.jsx';
import { fmtDate, fmtTime } from '../../lib/format.js';
import { useTitle } from '../../hooks/useTitle.js';

function readLast() {
  try {
    return JSON.parse(sessionStorage.getItem('cd_last_booking') || 'null');
  } catch {
    return null;
  }
}

/** Success screen: reference in large heading type, details as a ruled list, then actions (Section 11.6, B-R13). */
export function BookDone() {
  const { state } = useLocation();
  const b = state || readLast();
  const [qr, setQr] = useState(false);
  useTitle(b ? `Booked: ${b.reference}` : 'Booking');
  if (!b) {
    return <Empty art action={<Link to="/book" className="btn btn-primary">Book appointment</Link>}>There is no recent booking on this device.</Empty>;
  }
  const calendarPath = b.calendarUrl ? b.calendarUrl.replace(/^https?:\/\/[^/]+/, '') : null;
  return (
    <div className="mx-auto grid max-w-[60rem] grid-cols-[minmax(0,1fr)] items-start gap-6 md:grid-cols-[minmax(0,1fr)_17rem]">
      <div>
        <div className="receipt">
          <div className="receipt-top" aria-hidden="true" />
          <div className="px-5 pt-5 md:px-7 md:pt-6">
            <p className="flex items-center gap-2 font-bold text-moss" role="status"><CheckCircle2 size={22} aria-hidden="true" /> Your appointment is booked</p>
            <p className="label-sm mt-4">Booking reference</p>
            <h1 className="tabular text-2xl tracking-normal md:text-3xl">{b.reference}</h1>
            <p className="mt-1 text-sm text-muted">Keep this reference for check-in and to manage your booking.</p>
            <div className="dash my-5" />
            <h2 className="dot-title">Appointment</h2>
            <dl className="kv ruled mt-2">
              {[
                ['Doctor', b.doctor?.name],
                ['Date', fmtDate(b.start)],
                ['Time', fmtTime(b.start)],
                ...(b.feeText ? [['Fee', `${b.feeText}, paid at the clinic`]] : []),
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd className="tabular">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 flex flex-wrap gap-2">
              {calendarPath && (
                <a href={calendarPath} className="btn btn-quiet" download>
                  <CalendarPlus size={18} aria-hidden="true" /> Add to calendar
                </a>
              )}
              {b.qrToken && (
                <button type="button" className="btn btn-quiet" aria-expanded={qr} onClick={() => setQr((v) => !v)}>
                  <QrCode size={18} aria-hidden="true" /> {qr ? 'Hide QR' : 'Show QR'}
                </button>
              )}
              <Link to="/my-bookings" className="btn btn-primary">Manage booking</Link>
            </div>
            {qr && b.qrToken && (
              <div className="mt-5 flex flex-wrap items-center gap-4 rounded-lg bg-teal-soft p-4">
                <QrImage value={b.qrToken} />
                <p className="max-w-[16rem] text-sm">Show this at reception. It works from 60 minutes before to 30 minutes after your time.</p>
              </div>
            )}
          </div>
        </div>
      </div>
      <aside className="clinic-visit-note" aria-labelledby="receipt-next">
        <p className="clinic-kicker">After booking</p>
        <h2 id="receipt-next">At reception</h2>
        <ol>
          <li>Keep your booking reference and QR code handy.</li>
          <li>Bring any reports relevant to this visit.</li>
          <li>Pay the consultation fee at the clinic.</li>
        </ol>
      </aside>
    </div>
  );
}

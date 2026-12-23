import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarPlus, ClipboardList, CloudOff, Home as HomeIcon, Hourglass, Info, Menu, Phone, Stethoscope, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { get, slowStore } from '../api/client.js';
import { ChatwootWidget } from './ChatwootWidget.jsx';
import { Wordmark } from './Wordmark.jsx';

export const DEMO = import.meta.env.VITE_DEMO_MODE === 'true';

export function useClinic() {
  return useQuery({ queryKey: ['clinic'], queryFn: () => get('/clinic'), staleTime: 5 * 60 * 1000 });
}

/** One plain banner for the slow start (M-R18), offline notice and the sample-data notice (P-R09). The sample-data notice can be closed. */
export function SystemBanners() {
  const slow = useSyncExternalStore(slowStore.subscribe, slowStore.get);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const clinic = useClinic();
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  const [closed, setClosed] = useState(() => {
    try {
      return localStorage.getItem('cd_sample_notice') === 'closed';
    } catch {
      return false;
    }
  });
  const closeNotice = () => {
    setClosed(true);
    try {
      localStorage.setItem('cd_sample_notice', 'closed');
    } catch {
      /* storage blocked: the notice stays closed for this page only */
    }
  };
  const sample = (DEMO || clinic.data?.demoMode) && !closed;
  return (
    <div aria-live="polite">
      {sample && (
        <div className="sysbar sysbar-demo px-0">
          <div className="wrap flex items-center gap-2">
            <Info size={16} aria-hidden="true" />
            <span className="flex-1">Sample data: all names, phone numbers and bookings here are made up.</span>
            <button type="button" className="sysbar-close" aria-label="Close this notice" onClick={closeNotice}><X size={16} aria-hidden="true" /></button>
          </div>
        </div>
      )}
      {!online && <p className="sysbar sysbar-demo"><CloudOff size={16} aria-hidden="true" /> You are offline. Changes will not be saved until the connection is back.</p>}
      {online && slow && (
        <p className="sysbar sysbar-info">
          <Hourglass size={16} aria-hidden="true" /> Waking the server. The free server sleeps when nobody uses it, so the first page can take up to a minute.
        </p>
      )}
    </div>
  );
}

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

const PUBLIC_NAV = [
  ['/', 'Home'],
  ['/doctors', 'Doctors'],
  ['/my-bookings', 'My bookings'],
  ['/contact', 'Contact'],
];

/** Bottom tab bar on phones (public pages). The booking wizard has its own bar. */
function TabBar() {
  return (
    <nav aria-label="Quick links" className="tabbar md:hidden">
      <ul>
        <li><NavLink to="/" end><HomeIcon size={22} aria-hidden="true" />Home</NavLink></li>
        <li><NavLink to="/doctors"><Stethoscope size={22} aria-hidden="true" />Doctors</NavLink></li>
        <li><NavLink to="/book" aria-label="Book appointment"><span className="tab-book"><CalendarPlus size={22} aria-hidden="true" /></span>Book</NavLink></li>
        <li><NavLink to="/my-bookings"><ClipboardList size={22} aria-hidden="true" />Bookings</NavLink></li>
        <li><NavLink to="/contact"><Phone size={22} aria-hidden="true" />Contact</NavLink></li>
      </ul>
    </nav>
  );
}

export function PublicLayout() {
  const clinic = useClinic();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  const name = clinic.data?.name || 'ClinicDesk';
  const onBook = pathname.startsWith('/book');
  return (
    <div className="clinic-public flex min-h-screen flex-col">
      <a href="#main" className="skip-link">Skip to content</a>
      <ScrollTop />
      <SystemBanners />
      <header className="site-header">
        <div className="wrap flex min-h-8 items-center justify-between gap-4">
          <Link to="/" className="no-underline">
            <Wordmark name={name} />
          </Link>
          <nav aria-label="Main" className="hidden md:block">
            <ul className="flex items-center gap-1">
              {PUBLIC_NAV.map(([to, label]) => (
                <li key={to}>
                  <NavLink to={to} end={to === '/'} className="navlink whitespace-nowrap">{label}</NavLink>
                </li>
              ))}
              <li className="ml-3">
                <Link to="/book" className="btn btn-primary"><span className="lg:hidden">Book</span><span className="hidden lg:inline">Book appointment</span></Link>
              </li>
            </ul>
          </nav>
          <button type="button" className="iconbtn md:hidden" aria-label="Menu" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen((v) => !v)}>
            {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </div>
        {open && (
          <nav id="mobile-nav" aria-label="Main" className="menu-scroll border-t border-line md:hidden">
            <ul className="wrap ruled">
              {PUBLIC_NAV.map(([to, label]) => (
                <li key={to}>
                  <NavLink to={to} end={to === '/'} className="mobilelink">{label}<ArrowRight size={18} aria-hidden="true" className="text-teal" /></NavLink>
                </li>
              ))}
              <li className="py-4">
                <Link to="/book" className="btn btn-primary btn-block">Book appointment</Link>
              </li>
            </ul>
          </nav>
        )}
      </header>
      <main id="main" tabIndex={-1} className="wrap flex-1 py-5 md:py-7">
        <Outlet />
      </main>
      <footer className={`site-footer ${onBook ? 'pb-actionbar' : 'pb-tabbar'}`}>
        <div className="wrap grid gap-6 py-7 md:grid-cols-[minmax(0,1fr)_auto] md:gap-8">
          <div>
            <Wordmark name={name} tone="paper" />
            {clinic.data?.address && <p className="soft mt-4 max-w-prose">{clinic.data.address}</p>}
            {clinic.data?.phone && (
              <p className="mt-1">
                <a href={`tel:${clinic.data.phone.replace(/\s/g, '')}`} className="tabular">{clinic.data.phone}</a>
              </p>
            )}
            {clinic.data?.hoursText && <p className="soft mt-1 text-sm">{clinic.data.hoursText}</p>}
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm md:gap-x-7">
            <ul className="space-y-2">
              <li><Link to="/doctors">Doctors and fees</Link></li>
              <li><Link to="/my-bookings">My bookings</Link></li>
              <li><Link to="/contact">Contact</Link></li>
            </ul>
            <ul className="space-y-2">
              <li><Link to="/privacy">Privacy policy</Link></li>
              <li><Link to="/terms">Terms</Link></li>
              <li><Link to="/status">Service status</Link></li>
              <li><Link to="/staff/login">Staff login</Link></li>
            </ul>
          </nav>
        </div>
      </footer>
      {!onBook && <TabBar />}
      <ChatwootWidget />
    </div>
  );
}

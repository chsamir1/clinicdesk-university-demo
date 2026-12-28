import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import * as Dialog from '@radix-ui/react-dialog';
import { BarChart3, Bell, CalendarDays, CalendarOff, ClipboardList, LayoutDashboard, LogOut, Megaphone, Menu, ScanLine, ScrollText, Search, Settings, ShieldCheck, Stethoscope, UserCog, Users, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Toaster } from 'sonner';
import { get, post } from '../../api/client.js';
import { SystemBanners } from '../../components/Layout.jsx';
import { Avatar, Field, Loading } from '../../components/ui.jsx';
import { Wordmark } from '../../components/Wordmark.jsx';
import { fmtDate, fmtTime } from '../../lib/format.js';
import { useTitle } from '../../hooks/useTitle.js';

const AdminPages = lazy(() => import('../admin/AdminPages.jsx'));
const DoctorPages = lazy(() => import('../doctor/DoctorPages.jsx'));

export const ADMIN_NAV = [
  ['/admin', 'Dashboard'],
  ['/admin/bookings', 'Bookings'],
  ['/admin/checkin', 'Check-in'],
  ['/admin/doctors', 'Doctors and schedules'],
  ['/admin/time-off', 'Holidays and leave'],
  ['/admin/patients', 'Patients'],
  ['/admin/reports', 'Reports'],
  ['/admin/notifications', 'Notifications'],
  ['/admin/whatsapp', 'WhatsApp inbox'],
  ['/admin/campaigns', 'Campaigns'],
  ['/admin/requests', 'Data requests'],
  ['/admin/users', 'Accounts'],
  ['/admin/settings', 'Settings'],
  ['/admin/audit', 'Audit log'],
];
export const DOCTOR_NAV = [
  ['/doctor', 'Day sheet'],
  ['/doctor/reports', 'My report'],
  ['/doctor/time-off', 'Block time'],
];

const NAV_ICONS = {
  '/admin': LayoutDashboard,
  '/admin/bookings': CalendarDays,
  '/admin/checkin': ScanLine,
  '/admin/doctors': Stethoscope,
  '/admin/time-off': CalendarOff,
  '/admin/patients': Users,
  '/admin/reports': BarChart3,
  '/admin/notifications': Bell,
  '/admin/whatsapp': Bell,
  '/admin/campaigns': Megaphone,
  '/admin/requests': ShieldCheck,
  '/admin/users': UserCog,
  '/admin/settings': Settings,
  '/admin/audit': ScrollText,
  '/doctor': ClipboardList,
  '/doctor/reports': BarChart3,
  '/doctor/time-off': CalendarOff,
};

export function useMe() {
  return useQuery({ queryKey: ['auth-me'], queryFn: () => get('/auth/me'), retry: false, staleTime: 60000 });
}

function Login() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(null);
  useTitle('Staff login');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const me = await post('/auth/login', { email: form.email.trim(), password: form.password });
      qc.setQueryData(['auth-me'], me);
      const next = params.get('next');
      navigate(next && next.startsWith(`/${me.role}`) ? next : me.role === 'admin' ? '/admin' : '/doctor', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const sendReset = async () => {
    try {
      const res = await post('/auth/forgot-password', { email: form.email.trim() });
      setForgot(res.message);
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <AuthFrame title="Staff login">
      <form onSubmit={submit} noValidate>
        <Field label="Email">{(p) => <input {...p} className="input" type="email" autoComplete="username" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
        <Field label="Password">{(p) => <input {...p} className="input" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}</Field>
        {error && <p className="mb-3 font-bold text-brick" role="alert">{error}</p>}
        {forgot && <p className="banner banner-info mb-3" role="status">{forgot}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        <button type="button" className="btn-link mt-2" disabled={!form.email.includes('@')} onClick={sendReset}>Forgot password</button>
      </form>
      <p className="mt-5 text-sm text-muted">Front desk staff use their Chatwoot agent login for chats. This page is for admin and doctor accounts only.</p>
    </AuthFrame>
  );
}

function AuthFrame({ title, children }) {
  return (
    <div className="clinic-auth flex min-h-screen flex-col">
      <SystemBanners />
      <div className="grid flex-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <aside aria-label="About ClinicDesk" className="clinic-auth-aside relative hidden overflow-hidden bg-teal-tint md:flex md:flex-col md:justify-between md:p-7">
          <div className="hero-dots" aria-hidden="true" />
          <Link to="/" className="relative inline-flex self-start no-underline"><Wordmark sub="Clinic team" tone="paper" /></Link>
          <div className="relative">
            <span className="clinic-auth-line" aria-hidden="true" /><p className="clinic-auth-display">Today’s clinic, in one place.</p>
            <p className="mt-2 max-w-prose text-muted">Bookings, the day sheet, check-in and reports for the clinic team.</p>
          </div>
        </aside>
        <main id="main" className="flex items-start justify-center px-4 py-7 md:items-center md:px-7">
          <div className="w-full max-w-[28rem]">
            <Link to="/" className="inline-flex no-underline md:hidden"><Wordmark sub="Clinic team" /></Link>
            <div className="card mt-5 p-5 md:mt-0 md:p-7">
              <h1 className="mb-5 text-xl">{title}</h1>
              {children}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

function ResetPassword() {
  const [params] = useSearchParams();
  const [pw, setPw] = useState('');
  const [state, setState] = useState({ error: null, done: null });
  useTitle('Choose a new password');
  const submit = async (e) => {
    e.preventDefault();
    try {
      const res = await post('/auth/reset-password', { token: params.get('token') || '', newPassword: pw });
      setState({ error: null, done: res.message });
    } catch (err) {
      setState({ error: err.message, done: null });
    }
  };
  return (
    <AuthFrame title="Choose a new password">
      {state.done ? (
        <p className="banner banner-ok" role="status">{state.done} <Link to="/staff/login">Log in</Link></p>
      ) : (
        <form onSubmit={submit} noValidate>
          <Field label="New password" hint="At least 10 characters." error={state.error}>{(p) => <input {...p} className="input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />}</Field>
          <button type="submit" className="btn btn-primary" disabled={pw.length < 10}>Save password</button>
        </form>
      )}
    </AuthFrame>
  );
}

function ChangePassword({ forced }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' });
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      const me = await post('/auth/change-password', form);
      qc.setQueryData(['auth-me'], me);
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <AuthFrame title="Change your password">
      {forced && <p className="banner banner-info mb-4">Please choose your own password before you continue.</p>}
      <form onSubmit={submit} noValidate>
        <Field label="Current password">{(p) => <input {...p} className="input" type="password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} />}</Field>
        <Field label="New password" hint="At least 10 characters." error={error}>{(p) => <input {...p} className="input" type="password" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />}</Field>
        <button type="submit" className="btn btn-primary" disabled={form.newPassword.length < 10}>Save password</button>
      </form>
    </AuthFrame>
  );
}

/** Command palette: Ctrl+K or Cmd+K (P-R06). Results come from the role-checked API. */
function Palette({ role }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const nav = role === 'admin' ? ADMIN_NAV : DOCTOR_NAV;
  const search = useQuery({
    queryKey: ['palette', role, q],
    queryFn: () => get(`/${role}/search?q=${encodeURIComponent(q)}`),
    enabled: open && q.trim().length >= 2,
  });
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const go = (to) => {
    setOpen(false);
    setQ('');
    navigate(to);
  };
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" className="btn btn-quiet btn-sm px-3 md:min-w-[20rem] md:justify-start md:px-4 md:font-normal md:text-muted" aria-keyshortcuts="Control+K Meta+K">
          <Search size={18} aria-hidden="true" /> <span className="sr-only md:not-sr-only">Search pages, references, phones</span> <kbd className="ml-auto hidden rounded-sm bg-teal-soft px-2 text-xs text-muted md:inline">Ctrl K</kbd>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink opacity-40" />
        <Dialog.Content className="fixed left-1/2 top-7 z-50 w-[calc(100%-32px)] max-w-prose -translate-x-1/2 overflow-hidden rounded-lg bg-surface shadow-lift">
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Dialog.Description className="sr-only">Jump to a page or find a booking.</Dialog.Description>
          <Command shouldFilter={false} label="Command palette">
            <Command.Input value={q} onValueChange={setQ} placeholder={role === 'admin' ? 'Page, reference or phone…' : 'Page or patient name…'} className="input rounded-b-none border-0 border-b" />
            <Command.List className="max-h-[60vh] overflow-y-auto p-2">
              <Command.Empty className="p-3 text-sm text-muted">{q.length < 2 ? 'Type at least 2 characters.' : search.isFetching ? 'Searching…' : 'Nothing found.'}</Command.Empty>
              {nav.some(([, label]) => label.toLowerCase().includes(q.toLowerCase())) && (
              <Command.Group heading="Pages" className="text-xs text-muted">
                {nav.filter(([, label]) => label.toLowerCase().includes(q.toLowerCase())).map(([to, label]) => (
                  <Command.Item key={to} value={`page-${to}`} onSelect={() => go(to)} className="flex min-h-touch cursor-pointer items-center rounded-sm px-3 text-base text-ink data-[selected=true]:bg-teal-tint">
                    {label}
                  </Command.Item>
                ))}
              </Command.Group>
              )}
              {search.data?.results?.length > 0 && (
                <Command.Group heading="Bookings" className="text-xs text-muted">
                  {search.data.results.map((r) => (
                    <Command.Item key={r.id} value={`b-${r.id}`} onSelect={() => go(role === 'admin' ? `/admin/bookings/${r.id}` : `/doctor/appointments/${r.id}`)} className="flex min-h-touch cursor-pointer flex-col items-start justify-center rounded-sm px-3 py-1 text-base text-ink data-[selected=true]:bg-teal-tint">
                      <span className="tabular">{r.reference} · {r.patientName}</span>
                      <span className="text-xs text-muted">{fmtDate(r.start)}, {fmtTime(r.start)}{r.doctor ? ` · ${r.doctor.name}` : ''}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Installable Doctor Panel (P-R05): manifest and service worker only on doctor pages. */
function useDoctorPwa(enabled) {
  useEffect(() => {
    if (!enabled) return;
    if (!document.querySelector('link[rel="manifest"]')) {
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = '/doctor.webmanifest';
      document.head.appendChild(link);
    }
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }
  }, [enabled]);
}

function Shell({ me, area, children }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => setOpen(false), [pathname]);
  const nav = area === 'admin' ? ADMIN_NAV : DOCTOR_NAV;
  const logout = async () => {
    await post('/auth/logout').catch(() => {});
    qc.clear();
    navigate('/staff/login', { replace: true });
  };
  const navList = (
    <ul className="space-y-1">
      {nav.map(([to, label]) => {
        const Icon = NAV_ICONS[to] || LayoutDashboard;
        return (
          <li key={to}>
            <NavLink to={to} end={to === '/admin' || to === '/doctor'} className="sidelink">
              <Icon size={19} aria-hidden="true" />
              {label}
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
  const who = me.doctor?.name || me.name || me.email;
  return (
    <div className="clinic-staff min-h-screen">
      <a href="#main" className="skip-link">Skip to content</a>
      <SystemBanners />
      <div className="nav:grid nav:grid-cols-[15rem_minmax(0,1fr)] lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="sidebar no-print hidden nav:block">
        <aside className="nav:sticky nav:top-0 nav:flex nav:h-screen nav:flex-col">
          <div className="px-5 py-5">
            <Link to={area === 'admin' ? '/admin' : '/doctor'} className="no-underline"><Wordmark name="ClinicDesk" sub={area === 'admin' ? 'Admin panel' : 'Doctor panel'} tone="paper" /></Link>
          </div>
          <nav aria-label="Panel" className="flex-1 overflow-y-auto px-3">{navList}</nav>
          <div className="clinic-staff-account m-3 flex items-center gap-3 rounded-md p-3">
            <Avatar name={who} size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{who}</p>
              <p className="soft text-xs capitalize">{me.role}</p>
            </div>
          </div>
        </aside>
        </div>
        <div className="min-w-0">
          <header className="topbar site-header sticky top-0 z-20">
            <div className="flex min-h-8 items-center justify-between gap-2 px-3 md:gap-3 md:px-6">
              <div className="flex items-center gap-2 md:gap-3">
                <button type="button" className="iconbtn nav:hidden" aria-expanded={open} aria-controls="staff-nav" onClick={() => setOpen((v) => !v)}>
                  {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}<span className="sr-only">Menu</span>
                </button>
                <Link to={area === 'admin' ? '/admin' : '/doctor'} className="inline-flex no-underline nav:hidden"><Wordmark name="ClinicDesk" sub={area === 'admin' ? 'Admin panel' : 'Doctor panel'} size={32} /></Link>
              </div>
              <div className="flex flex-1 items-center justify-end gap-2 md:justify-between">
                <Palette role={area} />
                <button type="button" className="btn btn-quiet btn-sm px-3 md:px-4" onClick={logout} aria-label="Log out"><LogOut size={18} aria-hidden="true" /><span className="hidden md:inline">Log out</span></button>
              </div>
            </div>
            {open && <nav id="staff-nav" aria-label="Panel" className="menu-scroll border-t border-line bg-surface px-3 py-3 nav:hidden">{navList}</nav>}
          </header>
          <main id="main" tabIndex={-1} className="min-w-0 px-4 py-5 md:px-6 md:py-6">
            <Suspense fallback={<Loading />}>{children}</Suspense>
          </main>
        </div>
      </div>
      <Toaster position="bottom-right" />
    </div>
  );
}

function Guard({ area }) {
  const me = useMe();
  const { pathname } = useLocation();
  useDoctorPwa(area === 'doctor');
  if (me.isPending) return <div className="p-5"><Loading /></div>;
  if (me.isError) return <Navigate to={`/staff/login?next=${encodeURIComponent(pathname)}`} replace />;
  if (me.data.mustChangePassword) return <ChangePassword forced />;
  if (me.data.role !== area) return <Navigate to={me.data.role === 'admin' ? '/admin' : '/doctor'} replace />;
  return <Shell me={me.data} area={area}>{area === 'admin' ? <AdminPages me={me.data} /> : <DoctorPages me={me.data} />}</Shell>;
}

export default function StaffArea({ area }) {
  if (area) return <Guard area={area} />;
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route path="reset-password" element={<ResetPassword />} />
      <Route path="*" element={<Navigate to="/staff/login" replace />} />
    </Routes>
  );
}

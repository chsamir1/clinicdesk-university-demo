import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { del, get, patch, post, put, upload } from '../../api/client.js';
import { Avatar, Confirm, Empty, Field, PageTitle, QueryState } from '../../components/ui.jsx';
import { useTitle } from '../../hooks/useTitle.js';
import { fmtDateTime, todayPkt } from '../../lib/format.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const blankDoctor = { name: '', specialty: '', qualifications: '', bio: '', feePkr: '', slotMinutes: '15' };

function DoctorForm({ initial, onSubmit, submitLabel }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState(null);
  const [fields, setFields] = useState([]);
  const err = (f, text) => (fields.includes(f) ? text : null);
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setFields([]);
    try {
      await onSubmit({
        name: form.name.trim(),
        specialty: form.specialty.trim(),
        qualifications: form.qualifications.trim(),
        bio: form.bio.trim(),
        feePkr: form.feePkr === '' ? NaN : Number(form.feePkr),
        slotMinutes: Number(form.slotMinutes),
      });
    } catch (e2) {
      setError(e2.message);
      setFields(e2.fields || []);
    }
  };
  return (
    <form onSubmit={submit} noValidate>
      <Field label="Name" hint="Start with 'Dr.'" error={err('name', 'Please enter 2 to 80 characters.')}>{(p) => <input {...p} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
      <Field label="Specialty" error={err('specialty', 'Please enter a specialty.')}>{(p) => <input {...p} className="input" value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} />}</Field>
      <Field label="Qualifications">{(p) => <input {...p} className="input" value={form.qualifications} onChange={(e) => setForm({ ...form, qualifications: e.target.value })} />}</Field>
      <Field label="Short bio">{(p) => <textarea {...p} className="input" rows={3} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />}</Field>
      <Field label="Fee (whole PKR)" error={err('feePkr', 'Use a whole number of rupees, 0 or more.')}>{(p) => <input {...p} className="input tabular max-w-[10rem]" inputMode="numeric" value={form.feePkr} onChange={(e) => setForm({ ...form, feePkr: e.target.value })} />}</Field>
      <Field label="Slot length" error={err('slotMinutes', 'Choose 10, 15, 20 or 30 minutes.')}>{(p) => (
        <select {...p} className="input max-w-[10rem]" value={form.slotMinutes} onChange={(e) => setForm({ ...form, slotMinutes: e.target.value })}>
          {[10, 15, 20, 30].map((m) => <option key={m} value={m}>{m} minutes</option>)}
        </select>
      )}</Field>
      {error && <p className="mb-3 font-bold text-brick" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary">{submitLabel}</button>
    </form>
  );
}

export function DoctorsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ['admin-doctors'], queryFn: () => get('/admin/doctors') });
  useTitle('Doctors');
  return (
    <div>
      <PageTitle actions={<button type="button" className="btn btn-primary" aria-expanded={adding} onClick={() => setAdding((v) => !v)}><Plus size={18} aria-hidden="true" /> Add doctor</button>}>Doctors and schedules</PageTitle>
      {adding && (
        <section className="sheet mb-6 max-w-sheet p-4">
          <h2 className="mb-3 text-lg">New doctor</h2>
          <DoctorForm initial={blankDoctor} submitLabel="Create doctor" onSubmit={async (body) => {
            const d = await post('/admin/doctors', body);
            toast.success('Doctor created. Add the weekly schedule next.');
            qc.invalidateQueries({ queryKey: ['admin-doctors'] });
            navigate(`/admin/doctors/${d.id}`);
          }} />
        </section>
      )}
      <QueryState query={q} isEmpty={(d) => !d.doctors.length} empty="No doctors yet.">
        {(d) => (
          <ul className="ruled border-y border-line">
            {d.doctors.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center gap-3 py-3">
                <Avatar name={doc.name} photoUrl={doc.photo?.url} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link to={`/admin/doctors/${doc.id}`} className="font-bold text-ink">{doc.name}</Link>
                    {!doc.active && <span className="stamp stamp-cancelled">Inactive</span>}
                  </p>
                  <p className="text-sm text-muted">{doc.specialty} · {doc.slotMinutes} min · {doc.feeText}</p>
                </div>
                <Link to={`/admin/doctors/${doc.id}`} className="btn btn-quiet">Edit</Link>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </div>
  );
}

function ScheduleEditor({ doctorId, initial }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState(initial);
  const [error, setError] = useState(null);
  useEffect(() => setRows(initial), [initial]);
  const save = async () => {
    setError(null);
    try {
      await put(`/admin/doctors/${doctorId}/schedule`, { rows: rows.map((r) => ({ weekday: Number(r.weekday), start: r.start, end: r.end })) });
      toast.success('Schedule saved');
      qc.invalidateQueries({ queryKey: ['admin-doctor', doctorId] });
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-lg">Weekly schedule (PKT)</h2>
      {rows.length === 0 && <p className="mb-2 text-sm text-muted">No working hours yet. Patients cannot book until you add some.</p>}
      <ul className="ruled border-y border-line">
        {rows.map((r, i) => (
          <li key={i} className="flex flex-wrap items-end gap-2 py-2">
            <label><span className="field-label text-sm">Day</span>
              <select className="input" value={r.weekday} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, weekday: e.target.value } : x)))}>
                {WEEKDAYS.map((w, n) => <option key={w} value={n}>{w}</option>)}
              </select>
            </label>
            <label><span className="field-label text-sm">Start</span><input type="time" className="input tabular" value={r.start} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} /></label>
            <label><span className="field-label text-sm">End</span><input type="time" className="input tabular" value={r.end} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} /></label>
            <button type="button" className="btn btn-quiet" aria-label={`Remove ${WEEKDAYS[r.weekday]} ${r.start}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={18} aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 font-bold text-brick" role="alert">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-quiet" onClick={() => setRows([...rows, { weekday: 1, start: '09:00', end: '13:00' }])}><Plus size={18} aria-hidden="true" /> Add hours</button>
        <button type="button" className="btn btn-primary" onClick={save}>Save schedule</button>
      </div>
    </section>
  );
}

export function DoctorEdit() {
  const { id } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['admin-doctor', id], queryFn: () => get(`/admin/doctors/${id}`) });
  const [uploading, setUploading] = useState(false);
  useTitle(q.data ? q.data.name : 'Doctor');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin-doctor', id] });
    qc.invalidateQueries({ queryKey: ['admin-doctors'] });
  };
  const photo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('kind', 'photo');
    fd.append('doctorId', id);
    fd.append('file', file);
    setUploading(true);
    try {
      await upload('/admin/files', fd);
      toast.success('Photo saved');
      refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };
  return (
    <QueryState query={q}>
      {(d) => (
        <div className="max-w-sheet">
          <PageTitle sub={d.active ? 'Shown on the public site' : 'Inactive: hidden from the public site'} actions={
            <>
              <button type="button" className="btn btn-quiet" onClick={async () => { await patch(`/admin/doctors/${id}`, { active: !d.active }); toast.success(d.active ? 'Doctor deactivated' : 'Doctor activated'); refresh(); }}>{d.active ? 'Deactivate' : 'Activate'}</button>
              <Confirm trigger={<button type="button" className="btn btn-danger">Delete</button>} title={`Delete ${d.name}?`} body="Only a doctor with no bookings can be deleted. Otherwise deactivate the doctor." confirmLabel="Delete doctor" onConfirm={async () => { await del(`/admin/doctors/${id}`); toast.success('Doctor deleted'); navigate('/admin/doctors'); }} />
            </>
          }>{d.name}</PageTitle>
          <section className="mb-6 flex flex-wrap items-center gap-4">
            <Avatar name={d.name} photoUrl={d.photo?.url} size={88} />
            <div>
              <input type="file" id="photo" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={photo} />
              <label htmlFor="photo" className="btn btn-quiet">{uploading ? 'Uploading…' : d.photo ? 'Change photo' : 'Upload photo'}</label>
              <p className="mt-1 text-xs text-muted">JPG, PNG or WebP up to 5 MB. Use only a photo the doctor agreed to. Without a photo, the doctor’s initials show.</p>
            </div>
          </section>
          <ScheduleEditor doctorId={id} initial={d.schedule} />
          <section>
            <h2 className="mb-3 text-lg">Details</h2>
            <DoctorForm
              initial={{ name: d.name, specialty: d.specialty, qualifications: d.qualifications || '', bio: d.bio || '', feePkr: String(d.feePkr), slotMinutes: String(d.slotMinutes) }}
              submitLabel="Save details"
              onSubmit={async (body) => { await patch(`/admin/doctors/${id}`, body); toast.success('Saved'); refresh(); }}
            />
          </section>
        </div>
      )}
    </QueryState>
  );
}

export function TimeOffPage() {
  const qc = useQueryClient();
  const doctors = useQuery({ queryKey: ['admin-doctors'], queryFn: () => get('/admin/doctors') });
  const q = useQuery({ queryKey: ['admin-timeoff'], queryFn: () => get('/admin/time-off') });
  const [form, setForm] = useState({ scope: 'clinic', doctorId: '', date: todayPkt(), toDate: '', from: '', to: '', reason: '' });
  const [error, setError] = useState(null);
  useTitle('Holidays and leave');
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    const body = { scope: form.scope, date: form.date };
    if (form.scope === 'doctor') body.doctorId = form.doctorId;
    for (const k of ['toDate', 'from', 'to', 'reason']) if (form[k]) body[k] = form[k];
    try {
      const res = await post('/admin/time-off', body);
      toast.success(res.bookingsNeedAttention ? `Saved. ${res.bookingsNeedAttention} booking(s) need attention.` : 'Saved');
      qc.invalidateQueries({ queryKey: ['admin-timeoff'] });
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <div className="max-w-sheet">
      <PageTitle sub="Existing bookings in the range are listed under 'Needs attention'. They are not cancelled.">Holidays and leave</PageTitle>
      <form onSubmit={submit} className="sheet mb-6 p-4" noValidate>
        <div className="mb-3 segmented" role="group" aria-label="Type">
          <button type="button" aria-pressed={form.scope === 'clinic'} onClick={() => setForm({ ...form, scope: 'clinic' })}>Clinic holiday</button>
          <button type="button" aria-pressed={form.scope === 'doctor'} onClick={() => setForm({ ...form, scope: 'doctor' })}>Doctor leave</button>
        </div>
        {form.scope === 'doctor' && (
          <Field label="Doctor">{(p) => (
            <select {...p} className="input" value={form.doctorId} onChange={(e) => setForm({ ...form, doctorId: e.target.value })}>
              <option value="">Choose…</option>
              {doctors.data?.doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}</Field>
        )}
        <div className="grid gap-3 md:grid-cols-4">
          <label><span className="field-label">From date</span><input type="date" className="input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
          <label><span className="field-label">To date (optional)</span><input type="date" className="input" value={form.toDate} onChange={(e) => setForm({ ...form, toDate: e.target.value })} /></label>
          <label><span className="field-label">From time (optional)</span><input type="time" className="input" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></label>
          <label><span className="field-label">To time (optional)</span><input type="time" className="input" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></label>
        </div>
        <div className="mt-3"><Field label="Reason">{(p) => <input {...p} className="input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />}</Field></div>
        {error && <p className="mb-3 font-bold text-brick" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary" disabled={form.scope === 'doctor' && !form.doctorId}>Add</button>
      </form>
      <QueryState query={q} isEmpty={(d) => !d.timeOff.length} empty="No holidays or leave planned.">
        {(d) => (
          <ul className="ruled border-y border-line">
            {d.timeOff.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="tabular">{t.scope === 'clinic' ? 'Clinic holiday' : t.doctorName}: {fmtDateTime(t.startUtc)} to {fmtDateTime(t.endUtc)} <span className="text-muted">· {t.reason}</span></span>
                <Confirm trigger={<button type="button" className="btn btn-danger">Remove</button>} title="Remove this time off?" body="The slots become bookable again." confirmLabel="Remove" onConfirm={async () => { await del(`/admin/time-off/${t.id}`); qc.invalidateQueries({ queryKey: ['admin-timeoff'] }); }} />
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </div>
  );
}

export function UsersPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-users'], queryFn: () => get('/admin/users') });
  const doctors = useQuery({ queryKey: ['admin-doctors'], queryFn: () => get('/admin/doctors') });
  const [form, setForm] = useState({ name: '', email: '', role: 'doctor', doctorId: '', password: '' });
  const [error, setError] = useState(null);
  const [temp, setTemp] = useState({});
  useTitle('Accounts');
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-users'] });
  const create = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      const body = { name: form.name.trim(), email: form.email.trim(), role: form.role, password: form.password };
      if (form.role === 'doctor') body.doctorId = form.doctorId;
      await post('/admin/users', body);
      toast.success('Account created. The user must change the password at first login.');
      setForm({ name: '', email: '', role: 'doctor', doctorId: '', password: '' });
      refresh();
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <div className="max-w-sheet">
      <PageTitle sub="Each person has an own login. Front desk staff use Chatwoot agent accounts only.">Accounts</PageTitle>
      <QueryState query={q}>
        {(d) => (
          <div tabIndex={0} role="region" aria-label="Accounts" className="table-scroll mb-6">
            <table role="table" className="data-table stack">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Name</th><th role="columnheader" scope="col">Role</th><th role="columnheader" scope="col">State</th><th role="columnheader" scope="col">Actions</th></tr></thead>
              <tbody role="rowgroup">
                {d.users.map((u) => (
                  <tr role="row" key={u.id}>
                    <td role="cell" data-label="Name">{u.name}<span className="block text-xs text-muted">{u.email}</span></td>
                    <td role="cell" data-label="Role">{u.role}</td>
                    <td role="cell" data-label="State">{u.active ? (u.mustChangePassword ? 'Must change password' : 'Active') : <span className="stamp stamp-cancelled">Inactive</span>}</td>
                    <td role="cell" data-label="Actions" className="space-y-2">
                      <Confirm trigger={<button type="button" className={`btn ${u.active ? 'btn-danger' : 'btn-quiet'}`}>{u.active ? 'Deactivate' : 'Activate'}</button>} title={`${u.active ? 'Deactivate' : 'Activate'} ${u.name}?`} body={u.active ? 'The user is logged out at the next request and cannot log in.' : 'The user can log in again.'} confirmLabel={u.active ? 'Deactivate' : 'Activate'} danger={u.active} onConfirm={async () => { await patch(`/admin/users/${u.id}`, { active: !u.active }); refresh(); }} />
                      <form className="flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); try { await patch(`/admin/users/${u.id}`, { password: temp[u.id] || '' }); toast.success('Temporary password set'); setTemp({ ...temp, [u.id]: '' }); refresh(); } catch (err) { toast.error(err.message); } }}>
                        <label className="sr-only" htmlFor={`pw-${u.id}`}>Temporary password for {u.name}</label>
                        <input id={`pw-${u.id}`} type="password" autoComplete="new-password" placeholder="New temporary password" className="input max-w-[14rem]" value={temp[u.id] || ''} onChange={(e) => setTemp({ ...temp, [u.id]: e.target.value })} />
                        <button type="submit" className="btn btn-quiet" disabled={(temp[u.id] || '').length < 10}>Reset password</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </QueryState>
      <form onSubmit={create} className="sheet p-4" noValidate>
        <h2 className="mb-3 text-lg">New account</h2>
        <Field label="Name">{(p) => <input {...p} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
        <Field label="Email">{(p) => <input {...p} className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
        <Field label="Role">{(p) => (
          <select {...p} className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="doctor">Doctor</option>
            <option value="admin">Admin</option>
          </select>
        )}</Field>
        {form.role === 'doctor' && (
          <Field label="Doctor profile">{(p) => (
            <select {...p} className="input" value={form.doctorId} onChange={(e) => setForm({ ...form, doctorId: e.target.value })}>
              <option value="">Choose…</option>
              {doctors.data?.doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}</Field>
        )}
        <Field label="Temporary password" hint="At least 10 characters. The user changes it at first login.">{(p) => <input {...p} className="input" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}</Field>
        {error && <p className="mb-3 font-bold text-brick" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary" disabled={form.password.length < 10 || (form.role === 'doctor' && !form.doctorId)}>Create account</button>
      </form>
    </div>
  );
}

const NUM_FIELDS = ['leadHours', 'horizonDays', 'cutoffHours', 'emailDailyLimit'];

/** Demo mode only (P-R09): reseed S0 after the admin types RESET. */
function DemoReset() {
  const clinic = useQuery({ queryKey: ['clinic'], queryFn: () => get('/clinic') });
  const qc = useQueryClient();
  const [word, setWord] = useState('');
  const [msg, setMsg] = useState(null);
  if (!clinic.data?.demoMode) return null;
  return (
    <section className="sheet mt-7 p-4" aria-labelledby="demo-h">
      <h2 id="demo-h" className="mb-1 text-lg">Reset sample data</h2>
      <p className="mb-3 text-sm text-muted">Replaces all bookings, patients and settings with seed S0. Accounts and the audit log stay. Works only on the sample database.</p>
      <label className="field-label" htmlFor="demo-word">Type RESET to confirm</label>
      <div className="flex flex-wrap gap-2">
        <input id="demo-word" className="input max-w-[12rem]" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
        <button type="button" className="btn btn-danger" disabled={word !== 'RESET'} onClick={async () => {
          try {
            await post('/admin/demo/reset', { confirm: 'RESET' });
            setMsg({ ok: true, text: 'Sample data reset to S0.' });
            setWord('');
            qc.invalidateQueries();
          } catch (e) {
            setMsg({ ok: false, text: e.message });
          }
        }}>Reset sample data</button>
      </div>
      {msg && <p className={`banner mt-3 ${msg.ok ? 'banner-ok' : 'banner-error'}`} role="status">{msg.text}</p>}
    </section>
  );
}

export function SettingsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-settings'], queryFn: () => get('/admin/settings') });
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  useTitle('Clinic settings');
  useEffect(() => {
    if (q.data) {
      const { updatedAt: _u, ...rest } = q.data;
      setForm({ ...rest, reminderHours: rest.reminderHours.join(', '), faq: rest.faq || [] });
    }
  }, [q.data]);
  if (q.isPending || !form) return <QueryState query={q}>{() => null}</QueryState>;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      const body = { ...form, reminderHours: form.reminderHours.split(',').map((s) => Number(s.trim())).filter(Boolean), faq: form.faq.filter((f) => f.q.trim() && f.a.trim()) };
      for (const k of NUM_FIELDS) body[k] = Number(body[k]);
      if (!body.mapUrl) body.mapUrl = '';
      await put('/admin/settings', body);
      toast.success('Settings saved');
      qc.invalidateQueries();
    } catch (err) {
      setError(err.message);
    }
  };
  const text = (k, label, hint) => <Field label={label} hint={hint}>{(p) => <input {...p} className="input" value={form[k] ?? ''} onChange={set(k)} />}</Field>;
  return (
    <form onSubmit={save} noValidate className="max-w-sheet">
      <PageTitle actions={<button type="submit" className="btn btn-primary">Save settings</button>}>Clinic settings</PageTitle>
      <h2 className="mb-3 text-lg">Clinic</h2>
      {text('clinicName', 'Clinic name')}
      {text('address', 'Address')}
      {text('phone', 'Phone')}
      {text('whatsappNumber', 'WhatsApp number for the chat link', 'Leave empty to hide the Chat on WhatsApp link.')}
      {text('hoursText', 'Opening hours text')}
      {text('mapUrl', 'Map link', 'An OpenStreetMap or Google Maps link. It opens in a new tab.')}
      <h2 className="mb-3 mt-6 text-lg">Booking rules</h2>
      {text('leadHours', 'Lead time (hours)')}
      {text('horizonDays', 'Booking horizon (days)')}
      {text('cutoffHours', 'Change cutoff (hours before the visit)')}
      <h2 className="mb-3 mt-6 text-lg">Messages</h2>
      {text('reminderHours', 'Reminder hours before the visit', 'Comma list, for example 24, 2')}
      {text('followUpSendTime', 'Follow-up send time (PKT, HH:MM)')}
      {text('quietStart', 'Quiet hours start (PKT)')}
      {text('quietEnd', 'Quiet hours end (PKT)')}
      {text('emailDailyLimit', 'Email daily limit', 'Brevo free plan limit (to verify). Extra emails wait for the next day.')}
      <label className="mb-4 flex min-h-touch items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-teal" checked={form.botEnabled} onChange={set('botEnabled')} /> Chat assistant switched on</label>
      <h2 className="mb-3 mt-6 text-lg">Questions on the home page</h2>
      {form.faq.length === 0 && <Empty>No questions yet.</Empty>}
      <ul className="ruled border-y border-line">
        {form.faq.map((f, i) => (
          <li key={i} className="py-3">
            <label className="field-label" htmlFor={`fq-${i}`}>Question {i + 1}</label>
            <input id={`fq-${i}`} className="input mb-2" value={f.q} onChange={(e) => setForm({ ...form, faq: form.faq.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) })} />
            <label className="field-label" htmlFor={`fa-${i}`}>Answer</label>
            <textarea id={`fa-${i}`} className="input" rows={2} value={f.a} onChange={(e) => setForm({ ...form, faq: form.faq.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })} />
            <button type="button" className="btn btn-quiet mt-2" onClick={() => setForm({ ...form, faq: form.faq.filter((_, j) => j !== i) })}>Remove</button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-quiet mt-3" onClick={() => setForm({ ...form, faq: [...form.faq, { q: '', a: '' }] })}><Plus size={18} aria-hidden="true" /> Add question</button>
      {error && <p className="mt-4 font-bold text-brick" role="alert">{error}</p>}
      <div className="mt-6"><button type="submit" className="btn btn-primary">Save settings</button></div>
      <p className="mt-3 text-xs text-muted">Last saved {q.data.updatedAt ? fmtDateTime(q.data.updatedAt) : 'never'}.</p>
      <DemoReset />
    </form>
  );
}

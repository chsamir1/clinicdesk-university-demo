
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { MessageCircle, RefreshCw, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { get,post } from '../../api/client.js';
import { PageTitle, QueryState, Stamp } from '../../components/ui.jsx';
import { fmtDateTime } from '../../lib/format.js';
import { useTitle } from '../../hooks/useTitle.js';


function ReplyBox({thread,onSent,connected}){
  const [text,setText]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [status,setStatus]=useState('');
  const [requestId,setRequestId]=useState(()=>crypto.randomUUID());
  async function send(e){
    e.preventDefault();
    if(!text.trim()||busy)return;
    setBusy(true);setError('');setStatus('');
    try{
      await post('/admin/whatsapp-inbox/'+thread.id+'/reply',{text:text.trim(),requestId});
      setText('');setRequestId(crypto.randomUUID());setStatus('Reply accepted by Chatwoot. WhatsApp delivery may be pending.');onSent();
    }catch(err){setError(err.message);}
    finally{setBusy(false);}
  }
  return <form onSubmit={send} className="border-t border-line pt-3 mt-3">
    <label className="font-bold text-sm block mb-1" htmlFor={'reply-'+thread.id}>Reply to {thread.patient} in WhatsApp</label>
    <textarea id={'reply-'+thread.id} rows={3} maxLength={500} className="input w-full" value={text} onChange={e=>{setText(e.target.value);setRequestId(crypto.randomUUID());setError('');setStatus('');}} placeholder="Type your reply here" disabled={busy||!connected||thread.status!=='open'}/>
    <div className="flex items-center justify-between gap-2 mt-2"><span className="text-xs text-muted">{text.length}/500 · Send to opted-in demo number</span><button className="btn btn-primary btn-sm" disabled={busy||!text.trim()||!connected||thread.status!=='open'} type="submit">{busy?'Sending...':'Send to WhatsApp'}</button></div>
    {error&&<p className="text-sm text-brick mt-2" role="alert">{error}</p>}{status&&<p className="text-sm text-teal mt-2" role="status">{status}</p>}
  </form>;
}

export default function WhatsAppInbox(){
  useTitle('WhatsApp inbox');
  const chatwootUrl=(import.meta.env.VITE_CHATWOOT_URL || (window.location.protocol+'//'+window.location.hostname+':5300')).replace(/\/$/,'');
  const q=useQuery({queryKey:['admin-whatsapp-inbox'],queryFn:()=>get('/admin/whatsapp-inbox'),refetchInterval:15000,staleTime:5000});
  return <div className="space-y-5">
    <PageTitle sub="ClinicDesk WhatsApp conversations, AI replies and appointment matching. Admin only." actions={<button className="btn btn-quiet btn-sm" type="button" onClick={()=>q.refetch()} disabled={q.isFetching}><RefreshCw size={16}/> Refresh</button>}>WhatsApp inbox</PageTitle>
    <QueryState query={q}>{d=><>
      {!d.enabled ? <p className="banner banner-info">The local WhatsApp demo is not configured.</p>:<>
        <div className="card card-pad flex flex-wrap items-center gap-3">
          <MessageCircle size={22} className="text-teal" aria-hidden="true"/>
          <strong>WhatsApp {d.connected?'connected':'not connected'}</strong>
          <span className="text-sm text-muted">Auto refresh every 15 seconds · opted-in demo contacts only</span>
        </div>
        {d.error&&<p className="banner banner-error">{d.error}</p>}
        {!d.threads.length&&!d.error&&<p className="card card-pad text-muted">No matching demo conversations yet.</p>}
        {d.threads.map(t=><section className="card card-pad space-y-4" key={t.id}>
          <div className="flex flex-wrap justify-between items-start gap-3">
            <div><h2 className="section-title">{t.patient}</h2><p className="text-sm text-muted">{t.phone} · {t.status} · {t.unread} unread</p><p className="mt-2 font-bold">Latest topic: {t.lastTopic}</p><p className="text-sm text-muted">{t.match} · {t.aiReplies} AI replies</p></div>
            <a className="btn btn-quiet btn-sm" href={chatwootUrl+'/app/accounts/1/conversations/'+t.id} target="_blank" rel="noreferrer">Full history <ExternalLink size={15}/></a>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded border border-line p-3">
              <h3 className="font-bold mb-2">Linked appointments</h3>
              {t.bookings.length===0?<p className="text-sm text-muted">No matched appointment.</p>:t.bookings.map(b=><div className="border-b border-line py-2 last:border-0" key={b.id}><div className="flex gap-2 flex-wrap items-center"><Link className="btn-link" to={'/admin/bookings/'+b.id}>{b.reference}</Link><Stamp status={b.status}/></div><p className="text-sm">{b.doctor} · {fmtDateTime(b.start)}</p></div>)}
            </div>
            <div className="rounded border border-line p-3">
              <h3 className="font-bold mb-2">Recent clinic messages</h3>
              {!t.messages.length&&<p className="text-sm text-muted">No new clinic messages since activation.</p>}
              <div className="space-y-2">{t.messages.map(m=><div className={'rounded p-3 border border-line '+(m.direction==='outgoing'?'bg-teal-tint':'bg-surface')} key={m.id}><div className="flex flex-wrap justify-between gap-1 text-xs text-muted"><strong>{m.direction==='incoming'?'Patient':'ClinicDesk'} · {m.topic}{m.simulated?' (simulation)':''}</strong><span>{fmtDateTime(m.at)}</span></div><p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.text}</p>{m.refs.length>0&&<p className="mt-1 text-xs font-bold">Reference: {m.refs.join(', ')}</p>}</div>)}</div>
            </div>
          </div>
          <ReplyBox thread={t} connected={d.connected} onSent={()=>q.refetch()}/>
        </section>)}
        <p className="text-sm text-muted">The sender is matched using the opted-in booking phone number. Multiple bookings are not automatically assumed to refer to one appointment. Chatwoot handles the full staff conversation.</p>
      </>}
    </>}</QueryState>
  </div>;
}

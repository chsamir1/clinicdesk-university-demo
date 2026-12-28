import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { classify, replyFor } from './whatsappDemoAI.js';
import { temporaryOtpWindowActive } from './localDemoDelivery.js';

const start = Date.parse(process.env.CLINICDESK_OTP_WINDOW_START || '');
const token = process.env.CLINICDESK_WA_CHATWOOT_TOKEN || '';
const base = 'http://chatwoot:3000/api/v1/accounts/1';
const enabled = env.demoMode && !env.isProduction && env.devOutbox &&
  env.mongoUri === 'mongodb://local-mongo:27017/clinicdesk_local_demo' &&
  env.dbName === 'clinicdesk_local_demo' && !!token && Number.isFinite(start);
const welcome = 'ClinicDesk AI: Hi! Happy to help. Ask me about booking, choosing a doctor, available slots, or managing your appointment. (University demo.)';
const synthetic = 'ClinicDesk university demo: list fictional doctors';

async function request(path, body) {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { api_access_token: token, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('Chatwoot HTTP ' + response.status);
  return response.json();
}

export function websiteTopic(content) {
  const text = String(content || '').trim();
  if (text === synthetic || !text || text.length > 250) return 'skip';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return 'skip';
  if (/^(here|reply here|reply her|are you there|help|hi there)[!. ]*$/i.test(text)) return 'welcome';
  return classify(text);
}

let busy = false;
async function cycle() {
  if (!enabled || busy || !temporaryOtpWindowActive() || mongoose.connection.readyState !== 1) return;
  busy = true;
  try {
    const ledger = mongoose.connection.db.collection('website_demo_ai_ledger');
    const result = await request('/conversations?inbox_id=1&status=open&page=1');
    const conversations = (result.data?.payload || []).filter(c =>
      c.inbox_id === 1 && c.status === 'open' && !c.meta?.assignee &&
      !(c.labels || []).includes('human') && Number(c.last_activity_at) * 1000 >= start);
    for (const c of conversations) {
      const data = await request('/conversations/' + c.id + '/messages');
      const latest = (data.payload || []).filter(m =>
        m.private === false && (m.message_type === 0 || m.message_type === 1))
        .sort((a,b) => Number(a.id) - Number(b.id)).at(-1);
      if (!latest || latest.message_type !== 0 || Number(latest.created_at)*1000 < start) continue;
      const topic = websiteTopic(latest.content);
      if (topic === 'skip' || topic === 'stop') continue;
      const id = 'web:' + latest.id;
      try { await ledger.insertOne({_id:id,at:new Date(),state:'claimed'}); }
      catch (error) { if (error.code === 11000) continue; throw error; }
      try {
        const reply = topic === 'welcome' ? welcome : await replyFor(topic,{channel:'web'});
        if (!temporaryOtpWindowActive()) continue;
        const message = await request('/conversations/' + c.id + '/messages',
          {content:reply,message_type:'outgoing',private:false});
        await ledger.updateOne({_id:id},{$set:{state:'accepted',chatwootMessageId:message.id}});
      } catch { await ledger.updateOne({_id:id},{$set:{state:'review_required'}}); }
    }
  } catch { /* The booking API stays available if chat is offline. */ }
  finally { busy = false; }
}

export function startWebsiteDemoAI() {
  if (!enabled) return false;
  setTimeout(cycle, 3000).unref();
  setInterval(cycle, 8000).unref();
  return true;
}

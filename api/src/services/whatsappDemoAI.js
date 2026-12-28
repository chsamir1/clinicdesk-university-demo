
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Patient, Appointment } from '../models/index.js';

const cutoff = Date.parse(process.env.CLINICDESK_WA_AI_AFTER || '');
const phones = (process.env.CLINICDESK_DEMO_CONFIRM_PHONE || '').split(',').map(x=>x.trim()).filter(x=>/^\+[1-9]\d{7,14}$/.test(x));
const token=process.env.CLINICDESK_WA_CHATWOOT_TOKEN || '';
const groq=process.env.CLINICDESK_WA_GROQ_KEY || '';
const waha=process.env.WAHA_API_KEY || '';
const account=1, inbox=2;
const api='http://chatwoot:3000/api/v1/accounts/'+account;
const enabled=env.demoMode && !env.isProduction && env.devOutbox && env.mongoUri==='mongodb://local-mongo:27017/clinicdesk_local_demo' && env.dbName==='clinicdesk_local_demo' && Number.isFinite(cutoff) && !!token && !!groq && !!waha && phones.length>0;
const FALLBACK='ClinicDesk university demo only. A staff member can review your message in Chatwoot. Please do not send medical reports or personal information here.';
const topics={
  greeting:'Welcome to ClinicDesk. This is a university demonstration, not a real clinic. I can explain the booking process.',
  thanks:'You are welcome. This is a ClinicDesk university demonstration.',
  booking:'To book, open the ClinicDesk website, choose Doctors, select an available date and time, and submit the booking form. To manage an appointment use My bookings and verify using the email code.',
  confirmation:'If you received a ClinicDesk appointment confirmation, the reference and date are in that message. Check My bookings using the email verification code. This is a university demonstration, not a real appointment.',
  doctors:'The demo doctor list and available appointment times are on the Doctors page. Select a doctor to see the available slots.',
  cancel:'To change or cancel a demo booking, open My bookings and verify using the email code. The bot cannot make changes for you.',
};
export function classify(text) {
  const s=String(text||'').trim().toLowerCase();
  if (!s || s.length>250) return 'handoff';
  if (/\b(stop|unsubscribe|opt out|band karo|mat bhejo)\b/.test(s)) return 'stop';
  if (/\b(pain|symptom|medicine|dose|diagnos|emergency|bleeding|report|prescription|fever|password|otp|code|address|phone|number)\b/.test(s)) return 'handoff';
  if (/^(hi|hello|hey|salam|assalam\s*o?\s*alaikum|aoa|aslam ?o? ?alaikum)[!. ]*$/.test(s)) return 'greeting';
  if (/^(thanks|thank you|shukriya|thankyou|ok|okay|theek hai)[!. ]*$/.test(s)) return 'thanks';
  if (/\b(cancel|reschedule|move|change|cancelled|tabdeel)\b/.test(s)) return 'cancel';
  if (/\b(confirmed|confirmation|status|reference|confirm|when|date|time|appointment time)\b/.test(s)) return 'confirmation';
  if (/\b(doctors?|fees?|specialist|availability|available|slots?)\b/.test(s)) return 'doctors';
  if (/\b(book|booking|appointment|apointment|appointments)\b/.test(s)) return 'booking';
  return 'handoff';
}
async function json(url,headers,body) {
  const r=await fetch(url,{method:body===undefined?'GET':'POST',headers:{...headers,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if(!r.ok) throw new Error('Provider HTTP '+r.status);
  return r.json();
}
const cw=(path,body)=>json(api+path,{api_access_token:token},body);
export async function replyFor(topic) {
  if (!topics[topic]) return FALLBACK;
  try {
    // No patient message, personal identifiers, booking details or medical information leave the laptop.
    const r=await json('https://api.groq.com/openai/v1/chat/completions',{Authorization:'Bearer '+groq},{
      model:'openai/gpt-oss-20b',temperature:0.2,max_completion_tokens:900,
      messages:[{role:'system',content:'You are a friendly university clinic demo FAQ assistant. Rephrase only the supplied fact in simple English or Roman Urdu, max 65 words. Do not add contact details, links, medical advice, or booking claims. Say it is a university demo.'},{role:'user',content:topics[topic]}]
    });
    const out=String(r.choices?.[0]?.message?.content||'').trim();
    return out && out.length<=650 && !/https?:\/\/|\b\d{5,}\b/.test(out) ? 'ClinicDesk AI (demo): '+out : topics[topic];
  } catch { return topics[topic]; }
}
export function isEligibleMessage(m, after=cutoff) {
  const seconds=Number(m?.created_at);
  return !!m && Number.isSafeInteger(Number(m.id)) && m.message_type===0 && m.private===false && Number.isFinite(seconds) && seconds*1000>=after && typeof m.content==='string' && m.content.trim().length>0;
}
let busy=false;
async function cycle() {
  if (!enabled || busy || mongoose.connection.readyState!==1) return;
  busy=true;
  try {
    const w=await json('http://waha:3000/api/sessions/default',{'X-Api-Key':waha});
    if (w.status!=='WORKING') return;
    const ledger=mongoose.connection.db.collection('whatsapp_demo_ai_ledger');
    for(const phone of phones) {
      const patient=await Patient.findOne({phoneE164:phone,whatsappOptIn:true,anonymised:{$ne:true}}).select('_id').lean();
      if (!patient || !await Appointment.exists({patientId:patient._id,contactPhone:phone,status:'booked'})) continue;
      if (await ledger.findOne({_id:'stop:'+phone})) continue;
      const contacts=await cw('/contacts/search?q='+encodeURIComponent(phone));
      const exact=(contacts.payload||[]).filter(c=>c.phone_number===phone && !c.blocked);
      if(exact.length!==1) continue;
      const contact=exact[0];
      const result=await cw('/contacts/'+contact.id+'/conversations');
      const conversations=(result.payload||[]).filter(c=>c.inbox_id===inbox && c.account_id===account && c.status==='open' && !c.meta?.assignee && !(c.labels||[]).includes('human'));
      for (const c of conversations) {
        const data=await cw('/conversations/'+c.id+'/messages');
        const sorted=(data.payload||[]).filter(m=>m.message_type===0 || (m.message_type===1 && !m.private)).sort((a,b)=>Number(a.id)-Number(b.id));
        const latest=sorted.at(-1);
        // Never respond to old history, agent messages, notes, or a conversation already answered.
        if(!isEligibleMessage(latest)) continue;
        const id='cw:'+account+':'+inbox+':'+latest.id;
        try {await ledger.insertOne({_id:id,at:new Date(),state:'claimed'});} catch(e) {if(e.code===11000)continue; throw e;}
        const topic=classify(latest.content);
        try {
          if(topic==='stop') {
            await ledger.updateOne({_id:'stop:'+phone},{$set:{at:new Date()}},{upsert:true});
            await ledger.updateOne({_id:id},{$set:{state:'stopped'}});
            continue;
          }
          const response=await replyFor(topic);
          const message=await cw('/conversations/'+c.id+'/messages',{content:response,message_type:'outgoing',private:false});
          await ledger.updateOne({_id:id},{$set:{state:'accepted',chatwootMessageId:message.id||null}});
        } catch {await ledger.updateOne({_id:id},{$set:{state:'review_required'}});}
      }
    }
  } catch { /* Keep the booking API available when integrations are offline. */ }
  finally {busy=false;}
}
export function startWhatsAppDemoAI() {
  if(!enabled)return false;
  setTimeout(cycle,8000).unref();
  setInterval(cycle,10000).unref();
  return true;
}

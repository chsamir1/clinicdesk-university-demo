
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Patient, Appointment, Doctor } from '../models/index.js';
import { getSettings } from './core.js';
import { nextFreeSlot } from './slots.js';
import { formatPktDate, formatPktTime } from '../utils/time.js';
import { eligibleDemoPhones,eligibleDemoPhoneSince,temporaryWindowActive } from './localDemoDelivery.js';
import { whatsappAction, clearWhatsappAction, markWhatsappActionDelivered, ensureWhatsappActionExpiry } from './whatsappActionWorkflow.js';
import { normalizePkMobile } from '../utils/misc.js';

const cutoff = Date.parse(process.env.CLINICDESK_WA_AI_AFTER || '');
const phones = (process.env.CLINICDESK_DEMO_CONFIRM_PHONE || '').split(',').map(x=>x.trim()).filter(x=>/^\+[1-9]\d{7,14}$/.test(x));
const token=process.env.CLINICDESK_WA_CHATWOOT_TOKEN || '';
const groq=process.env.CLINICDESK_WA_GROQ_KEY || '';
const waha=process.env.WAHA_API_KEY || '';
const account=1, inbox=2;
const api='http://chatwoot:3000/api/v1/accounts/'+account;
const enabled=env.demoMode && !env.isProduction && env.devOutbox && env.mongoUri==='mongodb://local-mongo:27017/clinicdesk_local_demo' && env.dbName==='clinicdesk_local_demo' && Number.isFinite(cutoff) && !!token && !!waha && phones.length>0;
const FALLBACK='Thanks for your message. A staff member can help with that. For your privacy, please avoid sharing medical records or personal details in chat.';
const topics={
  greeting:'Hi! Welcome to ClinicDesk. How can I help you with your booking? (University demo.)',
  thanks:'You are welcome! Let me know if you need any more help.',
  booking:'I can help book you in this chat. Tell me which doctor, date and preferred time you need. I will show availability and ask you to confirm before making any booking.',
  confirmation:'To check an existing appointment on this WhatsApp number, say show my appointments or give me its booking reference.',
  doctors:'Open the Doctors page and choose a doctor to see their available appointment times.',
  cancel:'Tell me which appointment you want to cancel or reschedule. I can help here and will ask for approval before changing it.',
};
export function classify(text) {
  const s=String(text||'').trim().toLowerCase();
  if (!s || s.length>250) return 'handoff';
  if (/^(?:stop|unsubscribe|opt out|band karo|mat bhejo|stop messaging me|stop sending messages|do not message me)[.! ]*$/.test(s)) return 'stop';
  if (/\b(pain|symptoms?|medicine|dose|diagnos\w*|emergency|bleeding|reports?|prescription|fever|password)\b/.test(s)) return 'handoff';
  if (/\b(my|patient|someone else)\s+(address|phone|number|email|otp|code)\b/.test(s)) return 'handoff';
  if (/\bwhere\b.*\b(my booking|my appointment|my reference)\b/.test(s)) return 'confirmation';
  if (/\b(where\s+(do|should|can|must|is|are|to|will)|location|directions?|map|clinic address|clinic ka address|clinic ki location|address of|kahan|kidhar|kahaan|kaha|pata)\b/.test(s) || /\b(address|location)\s*[?.!]*$/.test(s)) return 'location';
  if (/\b(opening hours|closing time|opening time|clinic hours|clinic timing|clinic timings|working hours|open on|closed on|weekend|saturday|sunday|what time.*open|what time.*close|kab khul|kab band)\b/.test(s)) return 'hours';
  if (/\b(clinic phone|clinic number|clinic ka number|clinic ka phone|contact number|phone number|your number|your phone|how.*contact|call clinic|rabta)\b/.test(s)) return 'contact';
  if (/\b(check[ -]?in|reception|qr code|arrive|arrival|how early|what.*bring|show.*qr)\b/.test(s)) return 'arrival';
  if (/\b(pay|payment|online payment|cash|card|charges|paisa|paise)\b/.test(s)) return 'payment';
  if (/\b(fee|fees|consultation fee|price|cost)\b/.test(s)) return 'fees';
  if (/\b(otp|verification code|email code|code not received|code nahi)\b/.test(s)) return 'verification';
  if (/\b(human|staff member|receptionist|speak to staff)\b/.test(s)) return 'handoff';
  if (/\b(address|phone|number|code)\b/.test(s)) return 'handoff';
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
const publicTopics = new Set(['location','hours','contact','arrival','payment','fees','verification','doctors']);
async function publicFaq(topic) {
  // Only website-public fields. Keep exact facts local, never send personal chat to the model.
  const s = await getSettings();
  const clinic = s.clinicName || 'ClinicDesk';
  const demo = env.demoMode;
  if (topic === 'location') {
    const address = s.address || 'See the address on the homepage';
    return demo
      ? 'The website lists the demo clinic at ' + address + '. You can open Directions on the homepage to view the area.'
      : clinic + ' is at ' + address + '. Open Directions on the homepage for the map.';
  }
  if (topic === 'hours') return 'Clinic hours on our website: ' + (s.hoursText || 'Please check the homepage.');
  if (topic === 'contact') {
    const phone = String(s.phone || '');
    return demo && /0{4}/.test(phone)
      ? 'You can reach the project team using this website chat. The phone number shown on the demo website is a placeholder.'
      : phone ? 'The clinic contact number listed on the website is ' + phone + '.' : 'Use this chat to contact the clinic team.';
  }
  if (topic === 'arrival') return 'Open your booking confirmation and show the QR code at reception. The website supports check-in up to 60 minutes before the appointment.';
  if (topic === 'payment') return 'Payment is made at the clinic. There is no online payment. You can check consultation fees on the Doctors page.';
  if (topic === 'verification') return 'Open My bookings, enter the email used for your booking and choose Get code. Check your inbox and spam folder, then enter the verification code on the website.';
  if (topic === 'doctors') {
    const doctors=await Doctor.find({active:true}).sort({name:1}).limit(8).lean();
    if(!doctors.length)return 'There are no available doctor profiles right now.';
    const rows=await Promise.all(doctors.map(async d=>{
      let next=null;
      try { next=await nextFreeSlot(d,{settings:s}); } catch { /* Availability may be unavailable. */ }
      return d.name+' ('+d.specialty+', PKR '+d.feePkr+')'+(next?.startUtc?' — next '+formatPktDate(next.startUtc)+' '+formatPktTime(next.startUtc):'');
    }));
    return 'Here are the doctors and their next available times:\n'+rows.join('\n')+'\nTell me which doctor and date you prefer.';
  }
  if (topic === 'fees') {
    const doctors = await Doctor.find({active:true}).sort({name:1}).select('name feePkr -_id').limit(8).lean();
    const list = doctors.filter(d=>Number.isFinite(d.feePkr)).map(d=>d.name + ': PKR ' + d.feePkr).join('; ');
    return list ? 'Current consultation fees on the Doctors page: ' + list + '. You can choose a doctor there.' : 'Open Doctors to see the current consultation fees.';
  }
  return FALLBACK;
}
export async function replyFor(topic,{channel='whatsapp'}={}) {
  if(channel==='web'&&['booking','confirmation','cancel'].includes(topic))return 'ClinicDesk AI: For secure appointment actions, message the clinic on WhatsApp, where your sender number can be verified. In this web chat I can show public doctors, fees and availability.';
  if (publicTopics.has(topic)) { try { return 'ClinicDesk AI: '+await publicFaq(topic); } catch { return 'ClinicDesk AI: Please check the clinic information on the homepage.'; } }
  if (!topics[topic]) return 'ClinicDesk AI: '+FALLBACK;
  if(!groq||['booking','cancel','confirmation'].includes(topic))return 'ClinicDesk AI: '+topics[topic];
  try {
    // No patient message, personal identifiers, booking details or medical information leave the laptop.
    const r=await json('https://api.groq.com/openai/v1/chat/completions',{Authorization:'Bearer '+groq},{
      model:'openai/gpt-oss-20b',temperature:0.2,max_completion_tokens:900,
      messages:[{role:'system',content:'You are a warm, helpful ClinicDesk FAQ assistant. Give concise, positive directions using only the supplied facts, in simple English or Roman Urdu, maximum 65 words. Do not add contact details, links, medical advice or booking claims. Keep the university-demo disclosure in the greeting if supplied, but do not repeat it in routine replies. Avoid saying what the bot cannot do; explain what the person can do.'},{role:'user',content:topics[topic]}]
    });
    const out=String(r.choices?.[0]?.message?.content||'').trim();
    return out && out.length<=650 && !/https?:\/\/|\b\d{5,}\b/.test(out) ? 'ClinicDesk AI: '+out : 'ClinicDesk AI: '+topics[topic];
  } catch { return 'ClinicDesk AI: '+topics[topic]; }
}
export function isEligibleMessage(m, after=cutoff) {
  const seconds=Number(m?.created_at);
  return !!m && Number.isSafeInteger(Number(m.id)) && Number(m.id)>0 && m.message_type===0 && m.private===false && Number.isFinite(seconds) && seconds*1000>=after && typeof m.content==='string' && m.content.trim().length>0;
}
// Chatwoot v4.8 supplies only 20 latest messages; previous pages use ?before=<message-id>.
// Keep a durable per-conversation frontier so a burst, restart or long transcript cannot starve a turn.
const HISTORY_PAGE_SIZE=20,HISTORY_MAX_PAGES=50;
async function recentMessages(conversation,since,frontier){
  const seen=new Map();
  let before=null;
  for(let i=0;i<HISTORY_MAX_PAGES;i++){
    const data=await cw('/conversations/'+conversation+'/messages'+(before?'?before='+before:''));
    const page=Array.isArray(data.payload)?data.payload.filter(m=>Number.isSafeInteger(Number(m.id))&&Number(m.id)>0):[];
    if(!page.length)return [...seen.values()].sort((a,b)=>Number(a.id)-Number(b.id));
    const min=Math.min(...page.map(m=>Number(m.id)));
    for(const m of page)if(Number(m.id)>frontier)seen.set(Number(m.id),m);
    if(page.length<HISTORY_PAGE_SIZE||min<=frontier||page.some(m=>Number(m.created_at)*1000<since))return [...seen.values()].sort((a,b)=>Number(a.id)-Number(b.id));
    if(before!=null&&min>=before)throw new Error('Chatwoot did not advance message pagination');
    before=min;
  }
  // Do not process a partial older backlog out of order, especially if it contains confirmations.
  throw new Error('Chatwoot history capacity reached; staff review required');
}
let busy=false;
export async function cycleWhatsAppDemoAI() {
  if (!enabled || busy || mongoose.connection.readyState!==1) return;
  busy=true;
  try {
    if((await getSettings()).botEnabled===false)return;
    await ensureWhatsappActionExpiry();
    const w=await json('http://waha:3000/api/sessions/default',{'X-Api-Key':waha});
    if (w.status!=='WORKING') return;
    const ledger=mongoose.connection.db.collection('whatsapp_demo_ai_ledger');
    phoneLoop: for(const phone of await eligibleDemoPhones()) {
      const since=Math.max(cutoff,await eligibleDemoPhoneSince(phone));
      if(!temporaryWindowActive()||!Number.isFinite(since)||normalizePkMobile(phone)!==phone)continue;
      // A first-time booking is supported only for explicitly configured demo numbers.
      const patient=await Patient.findOne({phoneE164:phone}).select('_id whatsappOptIn anonymised').lean();
      if(patient&&(patient.whatsappOptIn!==true||patient.anonymised===true))continue;
      if(!patient&&!phones.includes(phone))continue;
      if(await ledger.findOne({_id:'stop:'+phone}))continue;
      const contacts=await cw('/contacts/search?q='+encodeURIComponent(phone));
      const exact=(contacts.payload||[]).filter(c=>c.phone_number===phone && !c.blocked);
      if(exact.length!==1)continue;
      const contact=exact[0];
      const result=await cw('/contacts/'+contact.id+'/conversations');
      const conversations=(result.payload||[]).filter(c=>c.inbox_id===inbox && c.account_id===account && c.status==='open' && !c.meta?.assignee && !(c.labels||[]).includes('human'));
      const contexts=[];
      for(const c of conversations){
        if(await ledger.findOne({_id:'stop:'+phone}))continue phoneLoop;
        const cursorId='cursor:'+account+':'+inbox+':'+c.id;
        const cursor=await ledger.findOne({_id:cursorId});
        const frontier=Number(cursor?.lastSeenId)||0;
        let all;
        try {all=await recentMessages(c.id,since,frontier);}
        catch {
          await ledger.updateOne({_id:cursorId},{$set:{state:'review_required',reason:'message_history',at:new Date()}},{upsert:true});
          continue phoneLoop;
        }
        const sorted=all.filter(m=>m.message_type===0 || (m.message_type===1&&!m.private));
        const lastReply=sorted.findLastIndex(m=>m.message_type===1&&!m.private&&!/^ClinicDesk AI(?: \(demo\))?:/i.test(String(m.content||'')));
        const pending=sorted.slice(lastReply+1).filter(m=>isEligibleMessage(m,since));
        // An opt-out wins over unprocessed actions, even before a human reply or in another conversation.
        const stop=sorted.find(m=>isEligibleMessage(m,since)&&classify(m.content)==='stop');
        if(stop){
          await ledger.updateOne({_id:'stop:'+phone},{$set:{at:new Date()}},{upsert:true});
          await ledger.updateOne({_id:'cw:'+account+':'+inbox+':'+stop.id},{$set:{state:'stopped',at:new Date()}},{upsert:true});
          for(const current of conversations)await clearWhatsappAction(phone,current.id);
          continue phoneLoop;
        }
        contexts.push({c,cursorId,frontier,all,pending});
      }
      for(const {c,cursorId,frontier,all,pending} of contexts){
        // Limit new claims, not historical/duplicate messages. Otherwise old messages freeze the chat.
        let processed=0,lastHandled=frontier,drained=true;
        for(const latest of pending){
          if(processed>=5){drained=false;break;}
          if(await ledger.findOne({_id:'stop:'+phone}))continue phoneLoop;
          if(!Number.isFinite(await eligibleDemoPhoneSince(phone))||!temporaryWindowActive())continue phoneLoop;
          const id='cw:'+account+':'+inbox+':'+latest.id;
          try {await ledger.insertOne({_id:id,at:new Date(),state:'claimed'});} catch(e) {if(e.code===11000){lastHandled=Number(latest.id);continue;}throw e;}
          processed++;lastHandled=Number(latest.id);
          const topic=classify(latest.content);
          try {
            const current=await Patient.findOne({phoneE164:phone}).select('_id whatsappOptIn anonymised').lean();
            if((current&&(current.whatsappOptIn!==true||current.anonymised===true))||(!current&&!phones.includes(phone))){
              await ledger.updateOne({_id:id},{$set:{state:'ineligible'}});
              continue phoneLoop;
            }
            const patientId=current?._id??null;
            const aiAllowed=!!groq&&patientId!=null&&!!await Appointment.exists({patientId,contactPhone:phone,status:'booked',demoWhatsappConsent:true,demoAiConsent:true});
            const action=await whatsappAction({phone,patientId,conversation:c.id,message:latest.content,time:Number(latest.created_at)*1000,messageId:Number(latest.id),aiAllowed});
            const response=action?.reply||await replyFor(topic);
            if(await ledger.findOne({_id:'stop:'+phone}))continue phoneLoop;
            if(!Number.isFinite(await eligibleDemoPhoneSince(phone)) && !(action?.changed && temporaryWindowActive())){
              await ledger.updateOne({_id:id},{$set:{state:'ineligible'}});
              continue phoneLoop;
            }
            const message=await cw('/conversations/'+c.id+'/messages',{content:response,message_type:'outgoing',private:false});
            await markWhatsappActionDelivered(phone,c.id,action?.proposalCode,message.id);
            await ledger.updateOne({_id:id},{$set:{state:'accepted',chatwootMessageId:message.id||null}});
          } catch {await ledger.updateOne({_id:id},{$set:{state:'review_required'}});}
        }
        const lastSeenId=drained?Math.max(frontier,...all.map(m=>Number(m.id))):lastHandled;
        if(lastSeenId>frontier)await ledger.updateOne({_id:cursorId},{$set:{lastSeenId,state:'ready',at:new Date()}},{upsert:true});
      }
    }
  } catch { /* Keep the booking API available when integrations are offline. */ }
  finally {busy=false;}
}
export function startWhatsAppDemoAI() {
  if(!enabled)return false;
  setTimeout(cycleWhatsAppDemoAI,8000).unref();
  setInterval(cycleWhatsAppDemoAI,10000).unref();
  return true;
}

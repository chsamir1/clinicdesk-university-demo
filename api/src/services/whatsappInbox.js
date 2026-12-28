
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Appointment, Patient, Doctor } from '../models/index.js';
import { classify } from './whatsappDemoAI.js';
import { maskPhone, maskPhonesInText } from '../utils/misc.js';
import { AppError } from '../utils/errors.js';
import { eligibleDemoPhones,eligibleDemoPhoneSince } from './localDemoDelivery.js';

export async function whatsappInbox() {
  const token=process.env.CLINICDESK_WA_CHATWOOT_TOKEN || '';
  const cutoff=Date.parse(process.env.CLINICDESK_WA_AI_AFTER || '');
  const phones=await eligibleDemoPhones();
  if(!env.demoMode||env.isProduction||!env.devOutbox||env.dbName!=='clinicdesk_local_demo'||env.mongoUri!=='mongodb://local-mongo:27017/clinicdesk_local_demo'||!token||!Number.isFinite(cutoff)) {
    return {enabled:false,connected:false,threads:[]};
  }
  const base='http://chatwoot:3000/api/v1/accounts/1';
  async function get(path) {
    const r=await fetch(base+path,{headers:{api_access_token:token},signal:AbortSignal.timeout(7000)});
    if(!r.ok)throw new Error('Chatwoot unavailable');
    return r.json();
  }
  try {
    const threads=[];
    const patients=await Patient.find({phoneE164:{$in:phones},whatsappOptIn:true,anonymised:{$ne:true}}).select('name phoneE164').lean();
    for(const patient of patients){
      const phone=patient.phoneE164;
      const since=Math.max(cutoff,await eligibleDemoPhoneSince(phone));
      const appts=await Appointment.find({patientId:patient._id,contactPhone:phone}).select('reference doctorId startUtc status').sort({startUtc:-1}).limit(8).lean();
      const doctors=await Doctor.find({_id:{$in:appts.map(a=>a.doctorId)}}).select('name').lean();
      const byId=new Map(doctors.map(d=>[String(d._id),d.name]));
      const bookings=appts.map(a=>({id:String(a._id),reference:a.reference,doctor:byId.get(String(a.doctorId))||'Clinic staff',start:a.startUtc,status:a.status}));
      const c=await get('/contacts/search?q='+encodeURIComponent(phone));
      const exact=(c.payload||[]).filter(x=>x.phone_number===phone&&!x.blocked);
      if(exact.length!==1)continue;
      const r=await get('/contacts/'+exact[0].id+'/conversations');
      for(const t of (r.payload||[]).filter(x=>x.account_id===1&&x.inbox_id===2)){
        const data=await get('/conversations/'+t.id+'/messages');
        const rows=[];
        const staffRows=await mongoose.connection.db.collection('whatsapp_demo_ai_ledger').find({conversationId:t.id,state:'accepted',_id:/^staff:/},{projection:{chatwootMessageId:1}}).toArray();
        const staffIDs=new Set(staffRows.map(x=>x.chatwootMessageId));
        for(const m of (data.payload||[]).filter(m=>Number(m.created_at)*1000>=since).sort((a,b)=>a.id-b.id)){
          if(typeof m.content!=='string')continue;
          const content=m.content.trim();
          const refs=bookings.filter(a=>content.toUpperCase().includes(a.reference)).map(a=>a.reference);
          const topic=m.message_type===0?classify(content):'outgoing';
          if(m.message_type!==0&&m.message_type!==1)continue;
          // Show only clinic-related text, not unrelated personal chats or private notes.
          const isConfirmation=content.includes('Appointment Confirmed') && refs.length>0;
          const ai=m.message_type===1&&!m.private&&(content.startsWith('ClinicDesk AI (demo):')||content.startsWith('ClinicDesk AI:'));
          const staffReply=staffIDs.has(m.id);
          const visible=staffReply||ai||isConfirmation||(m.message_type===0&&!m.private&&(refs.length>0||['booking','confirmation','doctors','cancel','greeting','thanks','location','hours','contact','arrival','payment','fees','verification'].includes(topic)));
          if(!visible) {
            if(m.message_type===0&&!m.private)rows.push({id:m.id,at:m.created_at*1000,direction:'incoming',topic:'Staff review',text:'Message requires staff review. Open Chatwoot for full text.',refs:[]});
            continue;
          }
          rows.push({id:m.id,at:m.created_at*1000,direction:m.message_type===0?'incoming':'outgoing',topic:staffReply?'Staff reply':ai?'AI reply':isConfirmation?'Booking confirmation':topic,text:maskPhonesInText(content).slice(0,900),refs,simulated:content.includes('[SIMULATED PATIENT DEMO]')});
        }
        const last=rows.filter(m=>m.direction==='incoming').at(-1);
        const aiCount=await mongoose.connection.db.collection('whatsapp_demo_ai_ledger').countDocuments({_id:{$in:rows.filter(m=>m.direction==='incoming').map(m=>'cw:1:2:'+m.id)},state:'accepted'});
        threads.push({id:t.id,patient:patient.name,phone:maskPhone(phone),status:t.status,unread:t.unread_count||0,bookings,messages:rows.slice(-12),lastTopic:last?.topic||'No new clinic messages',aiReplies:aiCount,match:last?.refs?.length===1?'Reference matched':bookings.length===1?'One booking matched by phone':bookings.length>1?'Multiple bookings matched by phone; ask which reference':'No matching booking'});
      }
    }
    let connected=false;
    try{const w=await fetch('http://waha:3000/api/sessions/default',{headers:{'X-Api-Key':process.env.WAHA_API_KEY||''},signal:AbortSignal.timeout(4000)});connected=w.ok&&(await w.json()).status==='WORKING';}catch{/* offline */}
    return {enabled:true,connected,threads};
  }catch{return {enabled:true,connected:false,threads:[],error:'Chatwoot is temporarily unavailable. Refresh to retry.'};}
}

export async function sendWhatsAppInboxReply(conversationId, text, requestId) {
  const token=process.env.CLINICDESK_WA_CHATWOOT_TOKEN || '';
  const phones=await eligibleDemoPhones();
  if(!env.demoMode||env.isProduction||!env.devOutbox||env.dbName!=='clinicdesk_local_demo'||env.mongoUri!=='mongodb://local-mongo:27017/clinicdesk_local_demo'||!token)throw new AppError(403,'DEMO_ONLY','Local demo inbox only.');
  if(!Number.isSafeInteger(conversationId)||conversationId<=0)throw new AppError(400,'BAD_CONVERSATION','Invalid conversation.');
  const base='http://chatwoot:3000/api/v1/accounts/1';
  const headers={api_access_token:token,'content-type':'application/json'};
  const r=await fetch(base+'/conversations/'+conversationId,{headers,signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw new AppError(403,'NOT_APPROVED','This conversation is not an approved demo thread.');
  const c=await r.json();
  const phone=c.meta?.sender?.phone_number;
  if(c.id!==conversationId||c.account_id!==1||c.inbox_id!==2||c.status!=='open'||!phones.includes(phone)||c.meta?.sender?.blocked)throw new AppError(403,'NOT_APPROVED','This conversation is not an approved open demo thread.');
  const patient=await Patient.findOne({phoneE164:phone,whatsappOptIn:true,anonymised:{$ne:true}}).select('_id').lean();
  if(!patient||!await Appointment.exists({patientId:patient._id,contactPhone:phone,status:'booked'}))throw new AppError(403,'NOT_APPROVED','The patient must have an opted-in booked appointment.');
  const ledger=mongoose.connection.db.collection('whatsapp_demo_ai_ledger');
  if(await ledger.findOne({_id:'stop:'+phone}))throw new AppError(403,'OPTED_OUT','This patient stopped WhatsApp replies.');
  const w=await fetch('http://waha:3000/api/sessions/default',{headers:{'X-Api-Key':process.env.WAHA_API_KEY||''},signal:AbortSignal.timeout(7000)});
  if(!w.ok||(await w.json()).status!=='WORKING')throw new AppError(503,'WAHA_OFFLINE','WhatsApp is not connected.');
  const id='staff:'+conversationId+':'+requestId;
  try{await ledger.insertOne({_id:id,state:'claimed',at:new Date(),conversationId});}
  catch(e){if(e.code===11000){const prior=await ledger.findOne({_id:id});if(prior?.state==='accepted')return {accepted:true,id:prior.chatwootMessageId};throw new AppError(409,'REVIEW_REQUIRED','Previous send needs review. Check the conversation before retrying.');}throw e;}
  try{
    if(!Number.isFinite(await eligibleDemoPhoneSince(phone)))throw new Error("Temporary messaging window expired");
    const sent=await fetch(base+'/conversations/'+conversationId+'/messages',{method:'POST',headers,body:JSON.stringify({content:text,message_type:'outgoing',private:false}),signal:AbortSignal.timeout(15000)});
    if(!sent.ok)throw new Error('Chatwoot returned an error');
    const d=await sent.json();if(!d.id)throw new Error('Missing message ID');
    await ledger.updateOne({_id:id},{$set:{state:'accepted',chatwootMessageId:d.id}});
    return {accepted:true,id:d.id};
  }catch{
    await ledger.updateOne({_id:id},{$set:{state:'review_required'}});
    throw new AppError(409,'REVIEW_REQUIRED','Send status uncertain. Check the conversation before retrying.');
  }
}

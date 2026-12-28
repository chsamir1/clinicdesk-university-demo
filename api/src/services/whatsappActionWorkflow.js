import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Appointment, Doctor, Patient, Notification } from '../models/index.js';
import { createBooking, cancelBooking, moveBooking } from './bookings.js';
import { getSettings } from './core.js';
import { getDay } from './slots.js';
import { addDays, formatPktDate, formatPktTime, todayPkt } from '../utils/time.js';
import { normalizePkMobile } from '../utils/misc.js';
import { temporaryWindowActive, eligibleDemoPhoneSince } from './localDemoDelivery.js';

import { interpretBookingLanguage, planToText } from './whatsappLanguage.js';

const start = Date.parse(process.env.CLINICDESK_ACTION_AFTER || '');
const ACTION_MAX_AGE = 10 * 60 * 1000;
const prefix = 'ClinicDesk AI: ';
const START_WORDS = /^(?:start over|restart|new request|reset|stop action|cancel request|never mind|nevermind|forget it|no thanks|nahi chahiye)[.! ]*$/i;
const DENIAL = /^(?:no|nope|nah|nahi|nahin|mat karo|not now)[.! ]*$/i;
const NEGATIVE_ACTION = /\b(?:do not|don't|dont|not|never|mat|nahi|nahin)\s+(?:cancel|reschedule|move|change|book)\b|\b(?:cancel|reschedule|move|change|book)\s+(?:mat|nahi|nahin)\b/i;
const refPattern = /\bCD-[A-Z0-9]{6}\b/i;
const actionStore = () => mongoose.connection.db.collection('whatsapp_demo_action_state');
let expiryIndexReady=false;
export async function ensureWhatsappActionExpiry(){
  if(expiryIndexReady)return;
  try {
    await actionStore().createIndex({expiresAt:1},{expireAfterSeconds:0,name:'whatsapp_action_expiration'});
    expiryIndexReady=true;
  } catch {
    // Local demo may use a restricted DB user; expire abandoned drafts on the active worker.
    await actionStore().deleteMany({expiresAt:{$lte:new Date()}});
  }
}
const actionId = (phone,conversation) => crypto.createHash('sha256').update(phone+':'+conversation).digest('hex');
const dateText = value => formatPktDate(new Date(value))+' at '+formatPktTime(new Date(value));

function editDistance(a,b){
  let prev=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){const row=[i];for(let j=1;j<=b.length;j++)row[j]=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));prev=row;}
  return prev[b.length];
}
function normalizeActionText(text){
  return String(text||'').trim().toLowerCase().replace(/\b(?:apointment|appointmnt|appoitment|appontment|appoinment|apointmnt)\b/g,'appointment').replace(/\b(?:bok|boook|bokk)\b/g,'book').replace(/\b(?:bookin|boking|bokking)\b/g,'booking').replace(/\b(?:chnge|chng|chagne)\b/g,'change').replace(/\b[a-z]{5,15}\b/g,word=>{
    if(word!=='reschedule'&&/^re[sc]/.test(word)&&editDistance(word,'reschedule')<=3)return 'reschedule';
    if(word!=='cancel'&&/^can[cs]/.test(word)&&editDistance(word,'cancel')<=2)return 'cancel';
    if(['chnge','chagne','chang'].includes(word))return 'change';
    return word;
  });
}
export function doctorChangeRequested(text){
  const q=normalizeActionText(text);
  return /\b(change|switch|replace|different|another|other|badal|tabdeel)\b.{0,45}\b(doctor|dr|specialist)\b|\b(doctor|dr|specialist)\b.{0,45}\b(change|switch|replace|badal|tabdeel)\b/.test(q);
}
export function actionIntent(text){
  const q=normalizeActionText(text);
  if(!q||q.length>180||/\b(pain|symptoms?|medicine|emergency|prescription|fever|diagnos\w*|password|otp|medical reports?)\b/.test(q))return null;
  if(NEGATIVE_ACTION.test(q))return null;
  if(/\b(?:cancel|call off)\b/.test(q)&&/\b(?:reschedule|move|change|shift|postpone)\b/.test(q))return 'clarify';
  if(/\b(my bookings|which bookings i have|what bookings i have|which appointments i have|what appointments i have|which bookings do i have|what bookings do i have|what appointments do i have|list my bookings|show my bookings|show my appointments|my upcoming appointments|my appointment status|check booking|booking status|when is my appointment|when is my booking|what time is my appointment|which doctor am i seeing|appointment ki date|meri appointment kab|mera appointment kab|appointment ka time|appointment kis din|mer[iay] booking kab)\b/.test(q)&&!/\b(badal|tabdeel|move|change|reschedule|cancel|postpone|shift|delay)\b/.test(q))return 'status';
  if(doctorChangeRequested(q)||(/\b(reschedule|move|postpone|shift)\b/.test(q)&&/\b(tomorrow|today|date|time|noon|morning|evening|\d{1,2}\s+[a-z]{3})\b/.test(q)))return 'move';
  if(/\b(how|can i|where|what|procedure)\b/.test(q)&&!/\b(please|for me|kar do|kr do|book me|cancel my|reschedule my)\b/.test(q))return null;
  if(/\b(cancel|cancelled|call off|drop my appointment|remove my booking|mansookh|mansukh|khatam kar|cancel kar|cancel kr)\b/.test(q))return 'cancel';
  if(/\b(reschedule|move|change|postpone|delay|shift|push back|bring forward|another time|different time|another date|different date|tabdeel|aage kar|ag[ae] kr|time badal|date badal|waqt badal)\b/.test(q))return 'move';
  if(/\b(book|reserve|make an appointment|schedule me|schedule an appointment|appointment chahiye|appointment kar|appointment kr|appointment lag|appointment lagwa|appointment lagao|appointment lena|see a doctor|consultation chahiye)\b/.test(q))return 'book';
  if(/\b(?:want|need|like|please|chahiye|mujhe|can you)\b/.test(q)&&/\b(?:see|visit|meet|consult|slot|doctor|dr|specialist)\b/.test(q)&&/\b(?:tomorrow|tomorow|tommorow|today|kal|appointment|slot|at|morning|afternoon|evening|subah|shaam)\b/.test(q))return 'book';
  if(/\b(appointment|booking|visit)\b/.test(q)&&/\b(want|need|make|get|set|chahiye|karna|lena)\b/.test(q))return 'book';
  if(/\b(appointment|booking|visit|slot)\b/.test(q)&&/\b(can't make|cant make|cannot make|can't come|cant come|cannot come|unable to come|not coming|won't be able|wont be able|busy|nahi aa|nahin aa)\b/.test(q))return 'clarify';
  if(/\b(appointment|booking|slot|visit)\b/.test(q)&&/\b(earlier|later|tomorrow|kal|parson|next week|different day)\b/.test(q))return 'clarify';
  return null;
}
export function actionDate(text,now=new Date()){
  const q=String(text||'').trim().toLowerCase().replace(/\b(?:tomorow|tommorow|tomorro|tmrw|tmr)\b/g,'tomorrow').replace(/\b(?:tody|2day)\b/g,'today');
  const iso=q.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  if(iso){const date=new Date(iso+'T00:00:00Z');return Number.isFinite(+date)&&date.toISOString().slice(0,10)===iso?iso:null;}
  const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  const dayFirst=q.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(20\d{2}))?\b/);
  const monthFirst=q.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/);
  if(dayFirst||monthFirst){
    const d=Number(dayFirst?dayFirst[1]:monthFirst[2]), m=months.indexOf((dayFirst?dayFirst[2]:monthFirst[1]).slice(0,3))+1;
    const explicit=dayFirst?dayFirst[3]:monthFirst[3], today=todayPkt(now);
    let y=Number(explicit||today.slice(0,4));
    const make=()=>String(y)+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
    if(!explicit&&make()<today)y++;
    const value=make(), valid=new Date(value+'T00:00:00Z');
    return Number.isFinite(+valid)&&valid.toISOString().slice(0,10)===value?value:null;
  }
  if(/\b(day after tomorrow|parson|parso)\b/.test(q))return addDays(todayPkt(now),2);
  if(/\b(tomorrow|kal)\b/.test(q))return addDays(todayPkt(now),1);
  if(/\b(today|aaj)\b/.test(q))return todayPkt(now);
  const days=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const d=days.findIndex(day=>new RegExp('\\b'+day+'\\b').test(q));
  if(d>=0){const current=new Date(todayPkt(now)+'T12:00:00Z').getUTCDay();let delta=(d-current+7)%7;if(/\bnext\b/.test(q)&&delta===0)delta=7;return addDays(todayPkt(now),delta);}
  return null;
}
export function actionTime(text){
  const q=String(text||'').toLowerCase().replace(/(\d)\.(?=\d{2}\b)/g,'$1:').replace(/\./g,'');
  const ampm=q.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/);
  if(ampm){const hour=(Number(ampm[1])%12)+(ampm[3]==='pm'?12:0);return String(hour).padStart(2,'0')+':'+(ampm[2]||'00');}
  const h24=q.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if(h24)return String(Number(h24[1])).padStart(2,'0')+':'+h24[2];
  return null;
}
export function actionPeriod(text){
  const q=String(text||'').toLowerCase();
  if(/\b(after\s*noon|afternoon|after\s+12(?:\s*pm)?|dopehar|dopahar)\b/.test(q))return 'afternoon';
  if(/\b(morning|before noon|subah)\b/.test(q))return 'morning';
  if(/\b(evening|shaam|sham)\b/.test(q))return 'evening';
  return null;
}
export function slotsForPeriod(slots,period){
  if(!period)return slots;
  return slots.filter(s=>{const h=Number(slotClock(s).slice(0,2));return period==='morning'?h<12:period==='evening'?h>=17:h>=12&&h<17;});
}
function normalizedName(text){return String(text||'').toLowerCase().replace(/\b(dr|doctor)\.?\s*/g,' ').replace(/[^a-z\s]/g,' ').replace(/\s+/g,' ').trim();}
export function matchDoctor(text,doctors){
  const q=normalizedName(text); if(!q)return null;
  const names=doctors.filter(d=>{const n=normalizedName(d.name);return q.includes(n)||n.split(' ').some(w=>w.length>=4&&new RegExp('\\b'+w+'\\b').test(q));});
  return names.length===1?names[0]:null;
}
function slotClock(iso){const d=new Date(iso);return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Karachi',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d);}
function matchSlot(text,slots){
  const t=actionTime(text);if(t)return slots.findIndex(s=>slotClock(s)===t);
  const q=String(text||'').trim().toLowerCase();
  const hour=q.match(/\b(?:at\s+)?(1[0-2]|[1-9])\s*(?:baj[ey]|bjy|works|is fine|theek|okay)\b/);
  if(hour){const matched=slots.map((s,i)=>({i,t:slotClock(s)})).filter(x=>Number(x.t.slice(0,2))%12===Number(hour[1])%12&&x.t.endsWith(':00'));if(matched.length===1)return matched[0].i;}
  return -1;
}
export function confirmedAction(text,state,now=Date.now()){
  const reply=String(text||'').trim().toUpperCase();
  return state?.stage==='confirm'&&Number(state.expiresAt)>Number(now)&&(['YES','YES PLEASE','YES DO IT','CONFIRM','CONFIRMED','HAAN','HAN','THEEK HAI','GO AHEAD','OKAY CONFIRM','OK CONFIRM','PLEASE CONFIRM'].includes(reply.replace(/[!.]+$/,''))||reply==='CONFIRM '+state.confirmCode);
}
const slotNumber = (text,length) => {
  const x=String(text||'').trim();
  if(!/^[1-9]\d?$/.test(x))return -1;
  const i=Number(x)-1;return i>=0&&i<length?i:-1;
};
function confirmation(state,summary){
  const code=crypto.randomInt(100000,1000000).toString();
  return {...state,stage:'confirm',confirmCode:code,message:summary+'\n\nIf that is correct, reply YES. Reply STOP ACTION to cancel this request. No change is made until you confirm.'};
}
function patientOwned(appt,phone,patientId){
  return !!appt&&String(appt.patientId)===String(patientId)&&appt.contactPhone===phone&&appt.demoWhatsappConsent!==false;
}
async function getOwned(ref,phone,patientId){
  return Appointment.findOne({reference:ref,contactPhone:phone,patientId}).lean();
}
async function matchedBooking(phone,patientId){
  // Automatic selection is only for the exact WhatsApp sender and one upcoming
  // appointment with a previously accepted confirmation from WAHA.
  const rows=await Appointment.find({patientId,contactPhone:phone,status:'booked',startUtc:{$gt:new Date()},demoWhatsappConsent:{$ne:false}}).select('_id reference').limit(3).lean();
  if(rows.length!==1)return null;
  const accepted=await Notification.exists({appointmentId:rows[0]._id,type:'booking_confirmation',channel:'whatsapp',status:'sent',providerMessageId:{$exists:true,$nin:[null,'']}});
  return accepted?rows[0].reference:null;
}
async function upcomingForSender(phone,patientId){
  const rows=await Appointment.find({patientId,contactPhone:phone,status:'booked',startUtc:{$gt:new Date()},demoWhatsappConsent:{$ne:false}}).select('reference doctorId startUtc').sort({startUtc:1}).limit(10).lean();
  const doctors=await Doctor.find({_id:{$in:rows.map(a=>a.doctorId)}}).select('name').lean();
  const names=new Map(doctors.map(d=>[String(d._id),d.name]));
  return rows.map(a=>({reference:a.reference,doctor:names.get(String(a.doctorId))||'Doctor',start:new Date(a.startUtc).toISOString()}));
}
export function bookingList(rows){
  if(!rows.length)return 'There are no upcoming booked appointments on this WhatsApp number.';
  return 'Your upcoming appointments:\n'+rows.map(a=>'• '+a.doctor+' — '+dateText(a.start)+' ('+a.reference+')').join('\n');
}
export function selectOwnBooking(text,rows){
  const q=String(text||'').trim().toLowerCase();
  const ref=q.match(refPattern)?.[0]?.toUpperCase();
  if(ref)return rows.find(a=>a.reference===ref)||null;
  if(/^(the )?first( one| appointment| booking)?[.!]?$/.test(q))return rows[0]||null;
  if(/^(the )?last( one| appointment| booking)?[.!]?$/.test(q))return rows.at(-1)||null;
  const date=actionDate(text), time=actionTime(text);
  const nq=normalizedName(text);
  const named=rows.filter(a=>{
    const n=normalizedName(a.doctor);
    return nq.includes(n)||n.split(' ').some(w=>w.length>=4&&nq.split(' ').includes(w));
  });
  if(!date&&!time&&!named.length)return null;
  const candidates=rows.filter(a=>(!date||actionDate(dateText(a.start))===date)&&(!time||slotClock(a.start)===time)&&(!named.length||named.some(n=>n.reference===a.reference)));
  return candidates.length===1?candidates[0]:null;
}
// New senders are eligible only on configured demo phones; no public onboarding.
async function freshPermission(phone,patientId){
  const since=await eligibleDemoPhoneSince(phone);
  if(!temporaryWindowActive()||!Number.isFinite(since))return false;
  if(patientId==null){
    if(since!==0||normalizePkMobile(phone)!==phone)return false;
    return !await Patient.exists({phoneE164:phone});
  }
  return !!await Patient.exists({_id:patientId,phoneE164:phone,whatsappOptIn:true,anonymised:{$ne:true}});
}
export async function clearWhatsappAction(phone,conversation){
  await actionStore().deleteOne({_id:actionId(phone,conversation),stage:{$ne:'executing'}});
}
// Only the exact proposal that Chatwoot accepted can subsequently authorize a change.
export async function markWhatsappActionDelivered(phone,conversation,proposalCode,messageId){
  const id=Number(messageId);
  if(!proposalCode||!Number.isSafeInteger(id)||id<=0)return;
  await actionStore().updateOne({_id:actionId(phone,conversation),stage:'confirm',confirmCode:proposalCode},{$set:{deliveredMessageId:id}});
}
export function extractBookingName(text){
  const match=String(text||'').trim().match(/^(?:my name is|name\s*:?|mera naam(?: hai)?|mera nam(?: hai)?)\s+([\p{L}][\p{L}\p{M} .'’-]{1,79})$/iu);
  const name=match?.[1]?.trim();
  if(!name||/\b(?:password|pain|medicine|appointment|booking|doctor|cancel|hello|stop|confirm)\b/i.test(name))return null;
  return name;
}
async function routeWithN8n(action,stage) {
  // Send only action names and verification flags, never names, phone, emails or codes.
  if(process.env.CLINICDESK_ACTION_N8N!=='true')return true;
  try {
    const r=await fetch('http://n8n:5678/webhook/clinicdesk-local-action-router',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({action,stage,verified:stage==='execute',confirmed:stage==='execute'}),
      signal:AbortSignal.timeout(10000)
    });
    if(!r.ok)return false;
    const out=await r.json(), decision=Array.isArray(out)?out[0]:out;
    return decision?.allowed===true&&decision.action===action&&decision.stage===stage;
  }catch{return false;}
}
export function nearestSlots(slots,desired,limit=5){
  if(!desired)return slots.slice(0,limit);
  const mins=x=>{const [h,m]=x.split(':').map(Number);return h*60+m;};
  return [...slots].sort((a,b)=>Math.abs(mins(slotClock(a))-mins(desired))-Math.abs(mins(slotClock(b))-mins(desired))).slice(0,limit);
}
function appointmentSummary(state,doctor,slot){
  const fee=(state.action!=='move'||String(state.oldDoctorId)!==String(doctor._id))&&Number.isFinite(doctor.feePkr)?' (fee PKR '+doctor.feePkr+')':'';
  return (state.action==='move'?'Change appointment '+state.reference+' to ':'Book a new appointment with ')+doctor.name+' on '+dateText(slot)+fee+'?';
}
function proposeSlot(state,doctor,slot){
  if(state.action==='book'&&state.newBooking&&!state.contactName){
    return {...state,stage:'name',newStart:slot,message:appointmentSummary(state,doctor,slot)+' To book through this chat, please send your name (e.g. My name is Ali Khan). We will use this WhatsApp number. No medical details or email are needed.'};
  }
  const summary=state.action==='book'&&state.newBooking
    ? appointmentSummary(state,doctor,slot)+' Booking name: '+state.contactName+'. By replying YES you agree to create this appointment using your WhatsApp number and receive its confirmation here. Your name stays in ClinicDesk.'
    : appointmentSummary(state,doctor,slot);
  return confirmation({...state,newStart:slot,deliveredMessageId:null},summary);
}
async function chooseDoctor(state,text){
  const doctors=await Doctor.find({active:true}).sort({name:1}).select('name _id').limit(12).lean();
  if(!doctors.length)return {...state,stage:'doctor',doctorIds:[],message:'There are no doctors available at the moment. Try again later or ask staff.'};
  const chosen=matchDoctor(text,doctors);
  const next={...state,stage:'doctor',doctorIds:doctors.map(d=>String(d._id))};
  if(chosen){
    const withDoctor={...next,stage:'date',doctorId:String(chosen._id)};
    const date=actionDate(text)||state.requestedDate;
    if(date){const d=await Doctor.findOne({_id:chosen._id,active:true}).lean();if(d)return chooseDate(withDoctor,d,date+' '+(actionTime(text)||state.requestedTime||''));}
    return {...withDoctor,message:'What date and time would you like with '+chosen.name+'?'};
  }
  return {...next,message:'Which doctor would you like to see? '+doctors.map(d=>d.name).join(', ')+'. Tell me the doctor, date and preferred time in one message.'};
}
async function chooseDate(state,doctor,raw){
  const date=actionDate(raw)||((actionTime(raw)||actionPeriod(raw))?state.requestedDate:null);
  const settings=await getSettings();
  const horizon=addDays(todayPkt(),settings.horizonDays);
  if(!date||date<todayPkt()||date>horizon)
    return {...state,stage:'date',message:'What date works for you? You can say tomorrow, Monday, or a date like YYYY-MM-DD.'};
  const free=async d=>(await getDay(doctor,d,{settings})).slots.filter(s=>s.state==='free').map(s=>s.startUtc.toISOString());
  let activeDate=date, allSlots=await free(date);
  const desired=actionTime(raw)||state.requestedTime;
  const period=actionPeriod(raw)||state.requestedPeriod;
  const bareHour=!desired?String(raw||'').match(/\bat\s+(1[0-2]|[1-9])\b(?![:.]\d|\s*(?:am|pm))/i):null;
  const hourMatches=bareHour?allSlots.filter(s=>slotClock(s).endsWith(':00')&&Number(slotClock(s).slice(0,2))%12===Number(bareHour[1])%12):[];
  const matched=desired?allSlots.find(s=>slotClock(s)===desired):hourMatches.length===1?hourMatches[0]:null;
  if(matched)return proposeSlot({...state,newStart:matched,requestedDate:date},doctor,matched);
  // For a full day, find the next available day within the booking horizon.
  if(!allSlots.length){
    for(let i=1;i<=7;i++){
      const d=addDays(date,i);if(d>horizon)break;
      const alt=await free(d);
      if(alt.length){activeDate=d;allSlots=alt;break;}
    }
  }
  if(!allSlots.length)return {...state,stage:'date',requestedTime:null,message:'No slots on '+date+' or the next seven days. Would you prefer another date or another doctor?'};
  const preferred=slotsForPeriod(allSlots,period);
  const slots=nearestSlots(preferred.length?preferred:allSlots,desired);
  const why=activeDate!==date?'That day is full. The next available date is '+activeDate+'. ':desired?'That exact time is unavailable. Nearby options are: ':period&&!preferred.length?'No '+period+' slots are free. Here are other options: ':period?'Here are the available '+period+' times: ':'';
  return {...state,stage:'slot',slots,requestedDate:activeDate,requestedTime:null,requestedPeriod:null,message:why+doctor.name+' is available on '+activeDate+': '+slots.map(s=>formatPktTime(new Date(s))).join(', ')+'. Which time works for you?'};
}
// All writes pass through the normal appointment service after the actual WhatsApp
// sender and booking reference match. No raw chat or confirmation codes go to Groq.
export async function whatsappAction({phone,patientId,conversation,message,time,messageId,aiAllowed=false}){
  if(!Number.isFinite(start)||Number(time)<start||!await freshPermission(phone,patientId))return null;
  let text=String(message||'').trim();
  if(!text||text.length>180)return null;
  const id=actionId(phone,conversation), store=actionStore(), now=Date.now();
  let state=await store.findOne({_id:id,expiresAt:{$gt:new Date(now)}});
  const save=async (next)=>{
    const {message:reply,...fields}=next;
    await store.replaceOne({_id:id},{_id:id,...fields,expiresAt:new Date(Date.now()+ACTION_MAX_AGE)},{upsert:true});
    return {reply:prefix+reply,changed:false,...(fields.stage==='confirm'&&fields.confirmCode?{proposalCode:fields.confirmCode}:{})};
  };
  const clear=()=>store.deleteOne({_id:id});
  if(state?.stage==='executing')return {reply:prefix+'This request is being processed. Check your bookings before starting another.',changed:false};
  if(START_WORDS.test(text)||(state&&DENIAL.test(text))||NEGATIVE_ACTION.test(normalizeActionText(text))){
    await clear();return {reply:prefix+'No changes were made by this request. You can start again whenever you like.',changed:false};
  }
  // Unrelated greetings, acknowledgements and FAQs do not erase the saved action.
  if(state&&/^(?:hi|hello|hey|salam|thanks|thank you|shukriya|hmm|ok|okay)[.! ]*$/i.test(text))return {reply:prefix+'Your request is still open. Continue with the details, or say STOP ACTION to abandon it.',changed:false};
  if(state&&/\b(?:my bookings|show my appointments|list my bookings|my appointment status)\b/i.test(text)){
    const rows=patientId==null?[]:await upcomingForSender(phone,patientId);
    return {reply:prefix+bookingList(rows)+'\nYour current request remains open.',changed:false};
  }
  // Local exact checks and explicit confirmation remain authoritative. Groq only proposes language intent.
  if(/\b(pain|symptoms?|medicine|emergency|prescription|fever|diagnos\w*)\b/i.test(text))return null;
  if(state&&/\b(where is (the )?clinic|clinic address|opening hours|how much|fees|contact number|clinic phone)\b/i.test(text))return null;
  // Keep contextual identity, safety, approval and reference data local.
  const nextIntent=state?actionIntent(text):null;
  if(state&&['book','move','cancel'].includes(nextIntent)&&nextIntent!==state.action){
    // "Change my doctor" while arranging a new appointment is a correction, not a move of an existing booking.
    if(state.action==='book'&&nextIntent==='cancel'){
      await clear();return {reply:prefix+'The unconfirmed booking request was discarded. No appointment was cancelled. To cancel an existing appointment, ask again.',changed:false};
    }
    const newBookingCorrection=state.action==='book'&&nextIntent==='move'&&(doctorChangeRequested(text)||actionDate(text)||actionTime(text));
    if(!newBookingCorrection){await clear();state=null;}
  }
  if(state?.stage==='name'&&(actionDate(text)||actionTime(text)||doctorChangeRequested(text)||actionPeriod(text)))state={...state,stage:'slot'};
  if(state?.stage==='name'){
    const name=extractBookingName(text);
    if(!name)return {reply:prefix+'Please tell me the booking name using “My name is …”, or say STOP ACTION. Do not include medical details.',changed:false};
    const doctor=await Doctor.findOne({_id:state.doctorId,active:true}).lean();
    if(!doctor){await clear();return {reply:prefix+'That doctor is no longer available. Please start again.',changed:false};}
    return save(proposeSlot({...state,contactName:name},doctor,state.newStart));
  }
  if(aiAllowed && !['confirm','reference','executing','name'].includes(state?.stage) && !NEGATIVE_ACTION.test(text)){
    const doctors=await Doctor.find({active:true}).sort({name:1}).select('name').limit(12).lean();
    const plan=await interpretBookingLanguage(text,{state,doctors,today:todayPkt(),key:process.env.CLINICDESK_WA_GROQ_KEY});
    const canonical=planToText(plan,state?.stage);
    if(canonical)text=canonical;
  }
  if(!state){
    const intent=actionIntent(text); if(!intent)return null;
    if(intent==='clarify')return {reply:prefix+'Would you like me to move your appointment to another time, or cancel it instead?',changed:false};
    if(!await routeWithN8n(intent,'proposal'))return {reply:prefix+'The action workflow is temporarily unavailable. Please try again in a moment.',changed:false};
    state={action:intent,stage:'reference',requestedDate:actionDate(text),requestedTime:actionTime(text),requestedPeriod:actionPeriod(text),changeDoctor:doctorChangeRequested(text)};
    if(intent==='book')return save(await chooseDoctor({...state,newBooking:true},text));
    if(patientId==null)return {reply:prefix+'No existing bookings are linked to this number. You can book an appointment here by telling me the doctor, date and time.',changed:false};
    const ref=text.match(refPattern)?.[0]?.toUpperCase() || await matchedBooking(phone,patientId);
    if(!ref){
      const rows=await upcomingForSender(phone,patientId);
      if(intent==='status'){await clear();return {reply:prefix+bookingList(rows),changed:false};}
      if(!rows.length)return {reply:prefix+bookingList(rows)+' Tell me which doctor and time you want if you would like to book here.',changed:false};
      if(rows.length===1){state.reference=rows[0].reference;}
      else return save({...state,selectingBooking:true,message:bookingList(rows)+'\nWhich appointment should I use? You can tell me the doctor, date, time or reference.'});
    }else state.reference=ref;
  }
  if(state.stage==='reference'){
    if(state.selectingBooking||(!state.reference&&actionIntent(text)==='status')){
      const rows=await upcomingForSender(phone,patientId);
      if(actionIntent(text)==='status')return save({...state,selectingBooking:true,message:bookingList(rows)+'\nWhich appointment should I use for the change?'});
      const picked=selectOwnBooking(text,rows);
      if(!picked)return save({...state,message:bookingList(rows)+'\nTell me the doctor, date, time or reference of the appointment you mean.'});
      state={...state,reference:picked.reference};
    }
    const ref=(state.reference||text.match(refPattern)?.[0]||'').toUpperCase();
    if(!refPattern.test(ref)){
      const rows=await upcomingForSender(phone,patientId);
      return save({...state,selectingBooking:true,message:bookingList(rows)+'\nWhich appointment do you mean?'});
    }
    const own=await getOwned(ref,phone,patientId);
    if(!patientOwned(own,phone,patientId))return save({action:state.action,stage:'reference',message:'I could not match that reference to this WhatsApp number. Please check your confirmation and try again.'});
    const doctor=await Doctor.findById(own.doctorId).select('name active').lean();
    state={...state,reference:ref,appointmentId:String(own._id),oldStart:new Date(own.startUtc).toISOString(),oldDoctorId:String(own.doctorId)};
    if(state.action==='status'){await clear();return {reply:prefix+ref+' · '+(doctor?.name||'Doctor')+' · '+dateText(own.startUtc)+' · '+own.status.replaceAll('_',' ')+'.',changed:false};}
    if(state.action==='cancel'){
      if(own.status!=='booked'){await clear();return {reply:prefix+'That appointment is not currently booked.',changed:false};}
      return save(confirmation(state,'Cancel '+ref+' with '+(doctor?.name||'your doctor')+' on '+dateText(own.startUtc)+'?'));
    }
    if(state.action==='move'){
      if(own.status!=='booked'){await clear();return {reply:prefix+'That appointment is not currently booked.',changed:false};}
      if(state.changeDoctor||doctorChangeRequested(text)){
        const doctors=await Doctor.find({active:true}).sort({name:1}).select('name _id feePkr').limit(12).lean();
        if(!doctors.length){await clear();return {reply:prefix+'No doctors available right now.',changed:false};}
        const next={...state,stage:'doctor',changeDoctor:true,doctorIds:doctors.map(d=>String(d._id))};
        const picked=matchDoctor(text,doctors);
        if(picked){const d=await Doctor.findOne({_id:picked._id,active:true}).lean();if(d){
          const chosen=state.requestedDate||actionDate(text);
          const withDoctor={...next,doctorId:String(d._id),stage:'date'};
          if(chosen)return save(await chooseDate(withDoctor,d,chosen+' '+(state.requestedTime||'')));
          return save({...withDoctor,message:'What date and time would you prefer with '+d.name+'?'});
        }}
        return save({...next,message:'I can change your appointment '+ref+' with '+(doctor?.name||'your doctor')+' on '+dateText(own.startUtc)+'. Which new doctor do you prefer? '+doctors.map(d=>d.name).join(', ')+'.'});
      }
      const next={...state,stage:'date',doctorId:String(own.doctorId)};
      const chosen=state.selectingBooking?state.requestedDate:(actionDate(text)||state.requestedDate);
      if(chosen){const d=await Doctor.findOne({_id:own.doctorId,active:true}).lean();if(d)return save(await chooseDate(next,d,chosen+' '+((state.selectingBooking?state.requestedTime:actionTime(text)||state.requestedTime)||'')));}
      return save({...next,message:'What date and time would you like to move '+ref+' to? For example tomorrow at 11 AM.'});
    }
    const doctors=await Doctor.find({active:true}).sort({name:1}).select('name _id').limit(12).lean();
    if(!doctors.length){await clear();return {reply:prefix+'No doctors available right now.',changed:false};}
    const chosen=matchDoctor(text,doctors);
    const next={...state,stage:'doctor',doctorIds:doctors.map(d=>String(d._id))};
    if(chosen){
      const withDoctor={...next,stage:'date',doctorId:String(chosen._id)};
      const date=actionDate(text)||state.requestedDate;
      if(date){const d=await Doctor.findOne({_id:chosen._id,active:true}).lean();if(d)return save(await chooseDate(withDoctor,d,date+' '+(actionTime(text)||state.requestedTime||'')));}
      return save({...withDoctor,message:'What date and time would you like with '+chosen.name+'?'});
    }
    return save({...next,message:'Which doctor would you like to see? We have '+doctors.map(d=>d.name).join(', ')+'. You can tell me the doctor, date and preferred time in one message.'});
  }
  if(state.stage==='doctor'){
    const doctors=await Doctor.find({_id:{$in:state.doctorIds||[]},active:true}).lean();
    const i=slotNumber(text,state.doctorIds?.length||0);
    const selected=matchDoctor(text,doctors)||doctors.find(d=>String(d._id)===state.doctorIds?.[i]);
    if(!selected)return save({...state,message:'Which doctor would you like? '+doctors.map(d=>d.name).join(', ')+'.'});
    const next={...state,stage:'date',doctorId:String(selected._id),requestedTime:actionTime(text)||state.requestedTime,requestedPeriod:actionPeriod(text)||state.requestedPeriod};
    const date=actionDate(text)||state.requestedDate;
    if(date)return save(await chooseDate(next,selected,date+' '+(next.requestedTime||'')));
    return save({...next,message:'Which date and time works for you? For example tomorrow at 10 AM.'});
  }
  if(state.stage==='date'&&doctorChangeRequested(text)){
    const doctors=await Doctor.find({active:true}).sort({name:1}).select('name _id').limit(12).lean();
    const chosen=matchDoctor(text,doctors);
    const next={...state,stage:'doctor',doctorIds:doctors.map(d=>String(d._id)),requestedTime:actionTime(text)||state.requestedTime,requestedDate:actionDate(text)||state.requestedDate};
    if(!chosen)return save({...next,message:'Which doctor would you prefer? '+doctors.map(d=>d.name).join(', ')+'.'});
    const doctor=await Doctor.findOne({_id:chosen._id,active:true}).lean();
    if(doctor&&next.requestedDate)return save(await chooseDate({...next,doctorId:String(doctor._id)},doctor,next.requestedDate+' '+(next.requestedTime||'')));
    return save({...next,stage:'date',doctorId:String(chosen._id),message:'What date and time would you like with '+chosen.name+'?'});
  }
  if(state.stage==='date'){
    const doctor=await Doctor.findOne({_id:state.doctorId,active:true}).lean();
    if(!doctor){await clear();return {reply:prefix+'That doctor is not available. Please start again.',changed:false};}
    return save(await chooseDate(state,doctor,text));
  }
  if(state.stage==='slot'){
    const doctor=await Doctor.findOne({_id:state.doctorId,active:true}).lean();
    if(!doctor){await clear();return {reply:prefix+'Please start again and choose an available doctor.',changed:false};}
    if(doctorChangeRequested(text)){
      const doctors=await Doctor.find({active:true}).sort({name:1}).select('name _id').limit(12).lean();
      const picked=matchDoctor(text,doctors);
      if(picked){const d=await Doctor.findOne({_id:picked._id,active:true}).lean();if(d)return save(await chooseDate({...state,doctorId:String(d._id),changeDoctor:true},d,(actionDate(text)||state.requestedDate||'')+' '+(actionTime(text)||'')));}
      return save({...state,stage:'doctor',changeDoctor:true,doctorIds:doctors.map(d=>String(d._id)),message:'Of course. Which doctor would you prefer? '+doctors.map(d=>d.name).join(', ')+'.'});
    }
    if(actionDate(text)||actionTime(text)||actionPeriod(text)){
      const date=actionDate(text)||state.requestedDate;
      if(date)return save(await chooseDate({...state,requestedTime:actionTime(text),requestedPeriod:actionPeriod(text)},doctor,date+' '+(actionTime(text)||'')));
    }
    if(/\b(availability|available|free|slots?|timings?|times?)\b/i.test(text))return save({...state,message:doctor.name+' is available on '+state.requestedDate+': '+(state.slots||[]).map(s=>formatPktTime(new Date(s))).join(', ')+'. Which time suits you?'});
    const selected=matchSlot(text,state.slots||[]); const i=selected>=0?selected:slotNumber(text,state.slots?.length||0);
    if(i<0){const date=actionDate(text);if(date){const doctor=await Doctor.findOne({_id:state.doctorId,active:true}).lean();if(doctor)return save(await chooseDate(state,doctor,text));}return save({...state,message:'Please tell me which of the available times works for you, for example 11 AM.'});}
    return save(proposeSlot({...state,newStart:state.slots[i]},doctor,state.slots[i]));
  }
  if(state.stage==='confirm'){
    if(!confirmedAction(text,state)){
      // Corrections before confirmation never execute an older proposal.
      if(state.action!=='cancel'&&(actionDate(text)||actionTime(text)||doctorChangeRequested(text)||actionPeriod(text))){
        const doctors=await Doctor.find({active:true}).sort({name:1}).select('name _id').limit(12).lean();
        const picked=doctorChangeRequested(text)?matchDoctor(text,doctors):null;
        if(doctorChangeRequested(text)&&!picked)return save({...state,stage:'doctor',doctorIds:doctors.map(d=>String(d._id)),requestedTime:actionTime(text),requestedDate:actionDate(text)||state.requestedDate,confirmCode:null,deliveredMessageId:null,message:'Which doctor should I use instead? '+doctors.map(d=>d.name).join(', ')+'.'});
        const doctor=await Doctor.findOne({_id:picked?picked._id:state.doctorId,active:true}).lean();
        if(doctor){
          const date=actionDate(text)||state.requestedDate;
          const correction={...state,stage:'date',doctorId:String(doctor._id),requestedTime:actionTime(text),requestedPeriod:actionPeriod(text),confirmCode:null,deliveredMessageId:null};
          if(date)return save(await chooseDate(correction,doctor,date+' '+text));
          return save({...correction,message:'What date and time should I use instead?'});
        }
      }
      return {reply:prefix+'Please reply YES to approve the displayed action, or STOP ACTION to abandon it. No change has been made.',changed:false};
    }
    if(messageId!==undefined&&(!Number.isSafeInteger(state.deliveredMessageId)||Number(messageId)<=state.deliveredMessageId)){
      return {reply:prefix+(Number.isSafeInteger(state.deliveredMessageId)?'That YES was sent before the displayed proposal. Reply YES now if it is correct, or STOP ACTION.':'The proposal was not delivered. Please say STOP ACTION and start the request again.')+' No change was made.',changed:false};
    }
    if(!await freshPermission(phone,patientId))return null;
    if(!await routeWithN8n(state.action,'execute'))return {reply:prefix+'The action workflow is temporarily unavailable. No changes were made; please try confirming again.',changed:false};
    const own=state.newBooking?null:await getOwned(state.reference,phone,patientId);
    if(!state.newBooking&&!patientOwned(own,phone,patientId)){await clear();return {reply:prefix+'Your booking could not be verified. No change was made.',changed:false};}
    if(state.action!=='book'&&(own.status!=='booked'||new Date(own.startUtc).toISOString()!==state.oldStart||(state.oldDoctorId&&String(own.doctorId)!==state.oldDoctorId))){await clear();return {reply:prefix+'The appointment has changed since we started. Please start again.',changed:false};}
    // Consume the approval once, before any mutation; a crash never repeats a booking.
    const claimed=await store.findOneAndUpdate({_id:id,stage:'confirm',confirmCode:state.confirmCode,expiresAt:{$gt:new Date()}},{$set:{stage:'executing'}},{returnDocument:'before'});
    if(!claimed)return null;
    try {
      if(!await freshPermission(phone,patientId))throw new Error('Permission expired');
      if(state.action==='cancel'){
        const result=await cancelBooking(own,{by:'patient'});
        await clear();return {reply:prefix+'Done. Appointment '+result.reference+' has been cancelled.',changed:true};
      }
      if(state.action==='move'){
        const result=await moveBooking(own,state.newStart,{by:'patient',newDoctorId:state.doctorId});
        const updatedDoctor=await Doctor.findById(result.doctorId).select('name').lean();
        await clear();return {reply:prefix+'Done. Appointment '+result.reference+' is now with '+(updatedDoctor?.name||'your doctor')+' on '+dateText(result.startUtc)+'. If you need anything else about your booking, just reply here.',changed:true};
      }
      if(state.action==='book'){
        const name=state.newBooking?state.contactName:own?.contactName;
        if(!name)throw new Error('Contact details unavailable');
        const result=await createBooking({doctorId:state.doctorId,startUtc:state.newStart,name,phone,whatsappConsent:true,aiConsent:aiAllowed===true},{source:'whatsapp'});
        await clear();return {reply:prefix+'Booked! Your new reference is '+result.appt.reference+' with '+result.doctor.name+' on '+dateText(result.appt.startUtc)+'. If you need help with your appointment, just reply here.',changed:true};
      }
      await clear();return null;
    } catch(err) {
      await clear();
      const safe={PAST_CUTOFF:'It is too late to change this booking online. Please ask staff.',SLOT_TAKEN:'That slot has just been booked. Please select another.',SLOT_UNAVAILABLE:'That slot is no longer available.',BOOKING_LIMIT:'You already have the maximum number of upcoming appointments.',TOO_SOON:'Please choose a later slot.',SAME_TIME:'That is already your appointment time.'};
      return {reply:prefix+(safe[err.code]||'I could not confirm the action. Please check My bookings before trying again.'),changed:false};
    }
  }
  return {reply:prefix+'This request is being processed. Check My bookings before starting another.',changed:false};
}

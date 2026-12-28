
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Appointment, Visit } from '../models/index.js';
import { publishBookingEvent } from './core.js';

export const MISSED_GRACE_MS=30*60*1000;
export function missedQuery(now=new Date()){
  return {status:'booked',endUtc:{$lte:new Date(Number(now)-MISSED_GRACE_MS)},arrivedAt:null};
}
export async function markMissedAppointments(now=new Date()){
  // Only the isolated local university demo may change records automatically.
  if(!env.demoMode||env.isProduction||env.dbName!=='clinicdesk_local_demo'||env.mongoUri!=='mongodb://local-mongo:27017/clinicdesk_local_demo'||mongoose.connection.readyState!==1)return 0;
  const query=missedQuery(now);
  const candidates=await Appointment.find(query).select('_id').limit(200).lean();
  let count=0;
  for(const { _id } of candidates){
    if(await Visit.exists({appointmentId:_id}))continue;
    const a=await Appointment.findOneAndUpdate({_id,...query},{
      $set:{status:'no_show',needsAttention:null},
      $unset:{activeSlotKey:1},
      $push:{history:{at:now,action:'no_show',by:'system'}}
    },{new:true}).lean();
    if(a){count++;publishBookingEvent('status',a);}
  }
  return count;
}
export function startMissedAppointments(){
  let busy=false;
  async function tick(){if(busy)return;busy=true;try{await markMissedAppointments();}catch{/* Preserve booking API when database is unavailable. */}finally{busy=false;}}
  setTimeout(tick,3000).unref();setInterval(tick,30000).unref();
}

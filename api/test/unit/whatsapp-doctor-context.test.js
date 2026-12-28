import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const h=vi.hoisted(()=>{
  process.env.CLINICDESK_ACTION_AFTER='2026-12-28T00:00:00Z';
  process.env.CLINICDESK_ACTION_N8N='false';
  const old={_id:'a1',reference:'CD-AAA111',patientId:'p1',contactPhone:'+15555550123',demoWhatsappConsent:true,status:'booked',doctorId:'d1',startUtc:new Date('2026-12-30T04:00:00Z')};
  const doctors=[{_id:'d1',name:'Dr. Alpha Malik',active:true,feePkr:1500},{_id:'d2',name:'Dr. Samir Demo',active:true,feePkr:5000}];
  let pending=null;
  const query=data=>({select:()=>query(data),limit:()=>query(data),sort:()=>query(data),lean:async()=>data});
  const store={
    findOne:async()=>pending,
    replaceOne:async(_,v)=>{pending=v;return {modifiedCount:1};},
    deleteOne:async()=>{pending=null;return {deletedCount:1};},
    findOneAndUpdate:async()=>{const oldState=pending;pending={...pending,stage:'executing'};return oldState;}
  };
  const move=vi.fn(async(_,s,o)=>({...old,startUtc:new Date(s),doctorId:o.newDoctorId}));
  return {old,doctors,query,store,move,reset:()=>{pending=null;move.mockClear();}};
});
vi.mock('mongoose',()=>({default:{connection:{db:{collection:()=>h.store}}}}));
vi.mock('../../src/models/index.js',()=>({
  Appointment:{find:()=>h.query([h.old]),findOne:()=>h.query(h.old)},
  Notification:{exists:async()=>false},
  Patient:{exists:async()=>true},
  Doctor:{
    find:()=>h.query(h.doctors),
    findById:id=>h.query(h.doctors.find(d=>d._id===id)),
    findOne:q=>h.query(h.doctors.find(d=>d._id===q._id))
  }
}));
vi.mock('../../src/services/bookings.js',()=>({createBooking:vi.fn(),cancelBooking:vi.fn(),moveBooking:h.move}));
vi.mock('../../src/services/core.js',()=>({getSettings:async()=>({horizonDays:30})}));
vi.mock('../../src/services/localDemoDelivery.js',()=>({temporaryWindowActive:()=>true,eligibleDemoPhoneSince:async()=>0}));
vi.mock('../../src/services/slots.js',()=>({getDay:async(d,day)=>({slots:[
  {state:'free',startUtc:new Date(day+'T04:00:00Z')},
  {state:'free',startUtc:new Date(day+'T08:00:00Z')}
]})}));
import { whatsappAction, actionIntent, actionTime, doctorChangeRequested } from '../../src/services/whatsappActionWorkflow.js';

describe('Multi-turn doctor change and natural follow-up',()=>{
  const say=message=>whatsappAction({phone:'+15555550123',patientId:'p1',conversation:1,message,time:Date.now()});
  beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-28T09:00:00Z'));h.reset();});
  afterEach(()=>vi.useRealTimers());
  it('reads the complete sequence and changes only on explicit confirmation',async()=>{
    const first=await say('Resedule it to 29 Dec after noon....can I chnge the doctor tooo');
    expect(first.reply).toContain('Which new doctor');
    const chosen=await say('Chose Dr Samir');
    expect(chosen.reply).toContain('Dr. Samir Demo');
    expect(chosen.reply).toContain('01:00 PM');
    const available=await say('Tell me about his availability');
    expect(available.reply).toContain('Dr. Samir Demo');
    expect(available.reply).not.toContain('Dr. Alpha Malik');
    const proposal=await say('Doctor samir .29 Dec 9.00 am done plz');
    expect(proposal.reply).toContain('Dr. Samir Demo');
    expect(proposal.reply).toContain('09:00 AM');
    expect(proposal.reply).toContain('PKR 5000');
    expect(proposal.reply).toContain('Reply STOP ACTION');
    expect(h.move).not.toHaveBeenCalled();
    const approved=await say('YES');
    expect(approved.changed).toBe(true);
    expect(h.move).toHaveBeenCalledTimes(1);
    expect(h.move).toHaveBeenCalledWith(h.old,'2026-12-29T04:00:00.000Z',{by:'patient',newDoctorId:'d2'});
    expect(approved.reply).toContain('Dr. Samir Demo');
  });
  it.each([
    ['Can I change my doctor?',true],['Switch to another doctor',true],['change the dr please',true],
    ['can I chnge the doctor tooo',true],['do not change my doctor',true],['Doctor hours',false],
    ['Show available appointments',false],['Move my appointment to tomorrow',false]
  ])('detects doctor-change phrase %s',(phrase,expected)=>expect(doctorChangeRequested(phrase)).toBe(expected));
  it.each([['9.00 am','09:00'],['3.30 p.m.','15:30'],['9:00 am','09:00'],['no time',null]])('understands %s',(input,expected)=>expect(actionTime(input)).toBe(expected));
  it('does not treat basic how-to booking question or negated change as a write',()=>{
    expect(actionIntent('How can I book an appointment?')).toBe(null);
    expect(actionIntent('Do not change my doctor')).toBe(null);
  });
});

// Real poller + action state machine, with synthetic Mongo and provider adapters.
// No real phone calls, emails, appointments, AI network calls or databases.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const h=vi.hoisted(()=>{
  const phone='+923000000001';
  Object.assign(process.env,{
    CLINICDESK_WA_AI_AFTER:'2026-12-28T00:00:00Z',
    CLINICDESK_ACTION_AFTER:'2026-12-28T00:00:00Z',
    CLINICDESK_ACTION_N8N:'false',
    CLINICDESK_WA_GROQ_KEY:'',
    CLINICDESK_DEMO_CONFIRM_PHONE:phone,
    CLINICDESK_WA_CHATWOOT_TOKEN:'test-provider-token',
    WAHA_API_KEY:'test-provider-key',
  });
  const doctors=[{_id:'d1',name:'Dr. Alpha Malik',active:true,feePkr:1000},{_id:'d2',name:'Dr. Beta Khan',active:true,feePkr:2000}];
  const initialPatient={_id:'p1',phoneE164:phone,whatsappOptIn:true,anonymised:false};
  const initialBooking={_id:'a1',reference:'CD-ABC234',patientId:'p1',contactPhone:phone,contactName:'Demo Person',demoWhatsappConsent:true,demoAiConsent:false,status:'booked',doctorId:'d1',startUtc:new Date('2026-12-30T04:00:00Z')};
  let patient=null, rows=[], messages=[], id=0, settings={}, failures={}, eligibleSince=0;
  let convo={id:10,inbox_id:2,account_id:1,status:'open',meta:{},labels:[]};
  const ledger=new Map(), states=new Map();
  function matches(obj,q){
    if(!obj)return false;
    return Object.entries(q).every(([key,value])=>{
      const field=obj[key];
      if(value&&typeof value==='object'&&!(value instanceof Date)){
        return Object.entries(value).every(([op,v])=>
          op==='$gt'?field>v:op==='$ne'?field!==v:op==='$in'?v.includes(field):false);
      }
      return field===value;
    });
  }
  function collection(map){
    return {
      createIndex:async()=> 'whatsapp_action_expiration',
      deleteMany:async()=>({deletedCount:0}),
      findOne:async q=>[...map.values()].find(v=>matches(v,q))||null,
      insertOne:async v=>{if(map.has(v._id))throw Object.assign(new Error('Duplicate'),{code:11000});map.set(v._id,{...v});return {insertedId:v._id};},
      updateOne:async(q,u,o)=>{const v=map.get(q._id);if(matches(v,q)||(!v&&o?.upsert)){map.set(q._id,{_id:q._id,...v,...u.$set});return {modifiedCount:1};}return {modifiedCount:0};},
      replaceOne:async(q,v)=>{map.set(q._id,{...v});return {modifiedCount:1};},
      deleteOne:async q=>{map.delete(q._id);return {deletedCount:1};},
      findOneAndUpdate:async(q,u)=>{const v=map.get(q._id);if(!matches(v,q))return null;map.set(q._id,{...v,...u.$set});return v;},
    };
  }
  const query=value=>({select:()=>query(value),sort:()=>query(value),limit:()=>query(value),lean:async()=>value});
  const create=vi.fn(async input=>{
    if(!patient)patient={...initialPatient};
    const a={...initialBooking,_id:'a'+(rows.length+1),reference:'CD-XZY234',doctorId:input.doctorId,startUtc:new Date(input.startUtc),contactName:input.name};
    rows.push(a);
    return {appt:a,doctor:doctors.find(d=>d._id===input.doctorId)};
  });
  const move=vi.fn(async(a,start,o)=>{
    const changed={...a,startUtc:new Date(start),doctorId:o.newDoctorId};
    rows=rows.map(r=>r._id===a._id?changed:r);
    return changed;
  });
  const cancel=vi.fn(async a=>{
    const changed={...a,status:'cancelled_by_patient'};
    rows=rows.map(r=>r._id===a._id?changed:r);
    return changed;
  });
  const incoming=(content,opts={})=>{
    const m={id:++id,message_type:0,private:false,created_at:Math.floor(Date.now()/1000),content,...opts};
    messages.push(m);return m;
  };
  const fetcher=vi.fn(async(url,opts)=>{
    let out;
    if(url.endsWith('/api/sessions/default'))out={status:failures.waha?'STOPPED':'WORKING'};
    else if(url.includes('/contacts/search?'))out={payload:failures.missingContact?[]:[{id:1,phone_number:phone,blocked:!!failures.blocked}]};
    else if(url.endsWith('/contacts/1/conversations'))out={payload:[convo]};
    else if(url.includes('/conversations/10/messages')){
      if(opts.method==='POST'){
        if(failures.send){failures.send--;throw new Error('mock delivery failure');}
        const m={id:++id,message_type:1,private:false,created_at:Math.floor(Date.now()/1000),content:JSON.parse(opts.body).content};
        messages.push(m);out={id:m.id};
      }else{const before=Number(new URL(url).searchParams.get('before'))||Infinity;out={payload:messages.filter(m=>m.id<before).slice(-20)};}
    }else throw new Error('Unexpected provider URL');
    return {ok:true,json:async()=>out};
  });
  const reset=({first=false}={})=>{
    patient=first?null:{...initialPatient};rows=first?[]:[{...initialBooking}];messages=[];id=0;
    settings={botEnabled:true,horizonDays:30};failures={};eligibleSince=0;
    convo={id:10,inbox_id:2,account_id:1,status:'open',meta:{},labels:[]};
    ledger.clear();states.clear();create.mockClear();move.mockClear();cancel.mockClear();fetcher.mockClear();
  };
  return {phone,doctors,query,reset,incoming,fetcher,ledger,states,collection,create,move,cancel,
    patient:()=>patient,rows:()=>rows,messages:()=>messages,settings:()=>settings,failures:()=>failures,convo:()=>convo,
    setEligible:v=>{eligibleSince=v;},since:()=>eligibleSince,
  };
});
vi.mock('mongoose',()=>({default:{connection:{readyState:1,db:{collection:name=>h.collection(name==='whatsapp_demo_ai_ledger'?h.ledger:h.states)}}}}));
vi.mock('../../src/config/env.js',()=>({env:{demoMode:true,isProduction:false,devOutbox:true,mongoUri:'mongodb://local-mongo:27017/clinicdesk_local_demo',dbName:'clinicdesk_local_demo'}}));
vi.mock('../../src/models/index.js',()=>({
  Appointment:{find:()=>h.query(h.rows().filter(r=>r.status==='booked')),findOne:q=>h.query(h.rows().find(r=>r.reference===q.reference&&r.patientId===q.patientId&&r.contactPhone===q.contactPhone)),exists:async()=>false},
  Notification:{exists:async()=>false},
  Patient:{findOne:q=>h.query(h.patient()?.phoneE164===q.phoneE164?h.patient():null),exists:async q=>!!h.patient()&&h.patient().phoneE164===q.phoneE164&&(!q._id||(h.patient()._id===q._id&&h.patient().whatsappOptIn&&!h.patient().anonymised))},
  Doctor:{find:()=>h.query(h.doctors),findById:id=>h.query(h.doctors.find(d=>d._id===id)),findOne:q=>h.query(h.doctors.find(d=>d._id===q._id))},
}));
vi.mock('../../src/services/bookings.js',()=>({createBooking:h.create,moveBooking:h.move,cancelBooking:h.cancel}));
vi.mock('../../src/services/core.js',()=>({getSettings:async()=>h.settings()}));
vi.mock('../../src/services/slots.js',()=>({nextFreeSlot:async()=>null,getDay:async(_doc,day)=>({slots:[
  {state:'free',startUtc:new Date(day+'T04:00:00Z')},
  {state:'free',startUtc:new Date(day+'T05:00:00Z')},
  {state:'free',startUtc:new Date(day+'T06:00:00Z')},
  {state:'free',startUtc:new Date(day+'T08:00:00Z')},
  {state:'free',startUtc:new Date(day+'T10:00:00Z')},
]})}));
vi.mock('../../src/services/localDemoDelivery.js',()=>({temporaryWindowActive:()=>true,eligibleDemoPhones:async()=>[h.phone],eligibleDemoPhoneSince:async()=>h.since()}));
import { cycleWhatsAppDemoAI } from '../../src/services/whatsappDemoAI.js';
import { extractBookingName } from '../../src/services/whatsappActionWorkflow.js';

const outputs=()=>h.messages().filter(m=>m.message_type===1&&m.content.startsWith('ClinicDesk AI:'));
const say=async message=>{h.incoming(message);await cycleWhatsAppDemoAI();return outputs().at(-1)?.content;};
const state=()=>[...h.states.values()][0];
const noWrites=()=>{expect(h.create).not.toHaveBeenCalled();expect(h.move).not.toHaveBeenCalled();expect(h.cancel).not.toHaveBeenCalled();};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-28T09:00:00Z'));h.reset();vi.stubGlobal('fetch',h.fetcher);});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

describe('Actual poller: deduplication and long chats',()=>{
  it.each([6,7,10,11,15,21,30,40,70,100])('responds to all %s spaced messages once',async count=>{
    for(let i=0;i<count;i++)await say('hello');
    await cycleWhatsAppDemoAI();
    expect(outputs()).toHaveLength(count);expect([...h.ledger.keys()].filter(k=>k.startsWith('cw:'))).toHaveLength(count);noWrites();
  });
  it.each([6,7,10,11,15,21,30,40,70,100])('drains %s queued turns, five fresh claims per poll',async count=>{
    for(let i=0;i<count;i++)h.incoming('hello');
    for(let i=0;i<Math.ceil(count/5)+2;i++)await cycleWhatsAppDemoAI();
    expect(outputs()).toHaveLength(count);expect([...h.ledger.keys()].filter(k=>k.startsWith('cw:'))).toHaveLength(count);noWrites();
  });
  it.each([0,1,4,5,6,10,20])('STOP at queue index %s wins before any write or reply',async pos=>{
    for(let i=0;i<pos;i++)h.incoming('please cancel my appointment');
    h.incoming('STOP');h.incoming('YES');await cycleWhatsAppDemoAI();await cycleWhatsAppDemoAI();
    expect(outputs()).toHaveLength(0);expect(h.ledger.has('stop:'+h.phone)).toBe(true);expect(h.states.size).toBe(0);noWrites();
  });
  it.each(['waha','missingContact','blocked'])('does not act if %s',async kind=>{
    h.failures()[kind]=true;h.incoming('cancel my appointment');await cycleWhatsAppDemoAI();expect(outputs()).toHaveLength(0);noWrites();
  });
  it.each(['human label','assigned staff','closed','wrong inbox','wrong account'])('does not take over %s',async kind=>{
    const c=h.convo();if(kind==='human label')c.labels=['human'];if(kind==='assigned staff')c.meta.assignee={id:9};if(kind==='closed')c.status='resolved';if(kind==='wrong inbox')c.inbox_id=1;if(kind==='wrong account')c.account_id=2;
    h.incoming('cancel my appointment');await cycleWhatsAppDemoAI();expect(outputs()).toHaveLength(0);noWrites();
  });
  it('does not send after global bot pause',async()=>{h.settings().botEnabled=false;h.incoming('book an appointment');await cycleWhatsAppDemoAI();expect(outputs()).toHaveLength(0);noWrites();});
  it('does not act on an opted-out contact',async()=>{h.patient().whatsappOptIn=false;h.incoming('book an appointment');await cycleWhatsAppDemoAI();expect(outputs()).toHaveLength(0);noWrites();});
  it('does not act on anonymised patient',async()=>{h.patient().anonymised=true;h.incoming('book an appointment');await cycleWhatsAppDemoAI();expect(outputs()).toHaveLength(0);noWrites();});
  it('does not accept private or stale messages',async()=>{
    h.incoming('cancel my appointment',{private:true});h.incoming('book appointment',{created_at:1});
    await cycleWhatsAppDemoAI();expect(outputs()).toHaveLength(0);noWrites();
  });
  it('failed proposal delivery cannot authorize hidden action',async()=>{
    h.failures().send=1;await say('cancel my appointment');expect(state()?.deliveredMessageId).toBeUndefined();
    await say('YES');expect(outputs().at(-1).content).toContain('not delivered');noWrites();
    await cycleWhatsAppDemoAI();expect(outputs()).toHaveLength(1);
  });
  it('queued YES before the displayed proposal cannot authorize cancellation',async()=>{
    h.incoming('cancel my appointment');h.incoming('YES');await cycleWhatsAppDemoAI();
    expect(outputs().at(-1).content).toContain('before the displayed proposal');noWrites();
    await say('YES');expect(h.cancel).toHaveBeenCalledTimes(1);await cycleWhatsAppDemoAI();expect(h.cancel).toHaveBeenCalledTimes(1);
  });
});

describe('First booking through the inbound poller without a website',()=>{
  const intents=['book an appointment','bok an apointment','I need an appoitment','reserve an appointment','I want to see','appointment chahiye'];
  const dates=['tomorrow','tomorow','tommorow','tmrw','29 Dec','29th December','Tuesday'];
  const times=['9 AM','9.00 am','09:00','1 PM','1.00 pm','13:00'];
  it.each(intents.flatMap((intent,i)=>dates.map((date,j)=>[intent,date,times[(i+j)%times.length]])))('book: %s / %s / %s',async(intent,date,time)=>{
    h.reset({first:true});
    const proposal=await say(intent+' Dr. Alpha Malik '+date+' at '+time);
    expect(proposal).toContain('send your name');
    noWrites();
    const namePrompt=await say('My name is Fictional Person');
    expect(namePrompt).toContain('Reply STOP ACTION');expect(namePrompt).toContain('Booking name: Fictional Person');noWrites();
    const done=await say('YES');
    expect(done).toContain('Booked!');
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.create.mock.calls[0][0]).toMatchObject({doctorId:'d1',phone:h.phone,name:'Fictional Person',whatsappConsent:true,aiConsent:false});
    expect(h.create.mock.calls[0][0]).not.toHaveProperty('email');
    await cycleWhatsAppDemoAI();expect(h.create).toHaveBeenCalledTimes(1);
  });
  it('handles multiple natural turns, interruption and a changed doctor',async()=>{
    h.reset({first:true});
    await say('book an appointment');
    await say('Dr. Alpha Malik');
    await say('hello');
    await say('tomorrow');
    await say('change doctor to Dr Beta Khan tomorrow at 1 PM');
    expect(state().stage).toBe('name');
    await say('Show my appointments');expect(state().stage).toBe('name');
    await say('My name is Demo Person');expect(state().stage).toBe('confirm');
    await say('actually 3 PM tomorrow');expect(state().stage).toBe('confirm');expect(state().newStart).toBe('2026-12-29T10:00:00.000Z');
    noWrites();await say('YES');expect(h.create).toHaveBeenCalledTimes(1);expect(h.create.mock.calls[0][0]).toMatchObject({doctorId:'d2',startUtc:'2026-12-29T10:00:00.000Z'});
  });
  it('does not let a new customer manipulate an existing reference',async()=>{
    h.reset({first:true});await say('Cancel CD-ABC234');
    expect(outputs().at(-1).content).toContain('No existing bookings');noWrites();
  });
  it('does not onboard a phone outside its configured eligibility',async()=>{
    h.reset({first:true});h.setEligible(123);
    await say('book an appointment');expect(h.states.size).toBe(0);noWrites();
  });
  const invalidNames=['yes','hello','my name is 12345','name test@example.test','my name is A','name appointment','my name is doctor','Name http://example.test','Name password','name stop','Name '+('x'.repeat(81))];
  it.each(invalidNames)('does not collect invalid/private unrelated name "%s"',async bad=>{
    h.reset({first:true});await say('book appointment Dr Alpha Malik tomorrow 9 AM');
    await say(bad);expect(state().stage).toBe('name');noWrites();
  });
  it.each(['My name is Demo Person','Name: Ali Khan','mera naam hai Ali Raza','My name is Élodie Dupré','name محمد علی'])('validates local name %s',input=>expect(extractBookingName(input)).toBeTruthy());
});

describe('Interruptions, random text, ambiguity, negation and stale approvals',()=>{
  const random=['why is the sky blue','weather','asdfjkl','🎉','maybe','yes later','confirm wrongcode','show my appointments','hi','thanks','ok','doctor fees','where is the clinic','I have fever','what is my OTP','password 123456','random text','not sure','can we talk','hmm','could be','see you','tell me a joke','I need medicine','abc123'];
  const starts=['cancel my appointment','reschedule my appointment to tomorrow 9 AM','book appointment Dr Alpha Malik tomorrow 9 AM'];
  it.each(starts.flatMap(start=>random.map(text=>[start,text])))('does not mutate for random or interrupted reply %s | %s',async(start,text)=>{
    await say(start);await say(text);noWrites();
  });
  const stops=['STOP ACTION','No','Nope','nahi','never mind','start over','cancel request','do not cancel my appointment','cancel mat karo','not now'];
  it.each(starts.flatMap(start=>stops.map(stop=>[start,stop])))('withdrawal discards proposal %s | %s',async(start,stop)=>{
    await say(start);await say(stop);await say('YES');noWrites();expect(h.states.size).toBe(0);
  });
  it('can change intent from cancel to reschedule, not approve the older cancellation',async()=>{
    await say('cancel my appointment');await say('actually reschedule my appointment tomorrow 1 PM');
    expect(state().action).toBe('move');await say('YES');expect(h.cancel).not.toHaveBeenCalled();expect(h.move).toHaveBeenCalledTimes(1);
  });
  it('Tuesday 10 proposal → Friday at 11 instead → fresh approval, exactly one correct write',async()=>{
    await say('reschedule my appointment to Tuesday 10 AM');
    const old=state();expect(old.newStart).toBe('2026-12-29T05:00:00.000Z');
    const corrected=await say('Actually Friday at 11 instead.');
    expect(corrected).toContain('11:00 AM');expect(state().newStart).toBe('2027-01-01T06:00:00.000Z');
    expect(state().deliveredMessageId).toBeGreaterThan(old.deliveredMessageId);
    noWrites();await say('YES');expect(h.move).toHaveBeenCalledTimes(1);
    expect(h.move.mock.calls[0][1]).toBe('2027-01-01T06:00:00.000Z');
  });
  it('does not cancel an existing booking when a draft booking is abandoned',async()=>{
    await say('book appointment Dr Alpha Malik tomorrow 9 AM');await say('cancel my appointment');await say('YES');noWrites();expect(h.states.size).toBe(0);
  });
  it('withdraws expired approval',async()=>{
    await say('cancel my appointment');vi.advanceTimersByTime(11*60*1000);await say('YES');noWrites();
  });
  it('explicit status inquiry does not wipe a pending reschedule',async()=>{
    await say('reschedule my appointment tomorrow 9 AM');const code=state().confirmCode;await say('show my appointments');
    expect(state().confirmCode).toBe(code);noWrites();await say('YES');expect(h.move).toHaveBeenCalledTimes(1);
  });
  it('ambiguity between cancel and reschedule never creates a mutation',async()=>{
    await say('Should I cancel or reschedule my appointment?');await say('YES');noWrites();
  });
});

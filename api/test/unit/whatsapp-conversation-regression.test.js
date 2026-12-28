import { describe, expect, it } from 'vitest';
import { actionIntent,actionDate,actionTime,actionPeriod,confirmedAction,nearestSlots,slotsForPeriod,selectOwnBooking,bookingList } from '../../src/services/whatsappActionWorkflow.js';
const now=new Date('2026-12-28T08:00:00Z');
const appointments=[
  {reference:'CD-AAA111',doctor:'Dr. Alpha Malik',start:'2026-12-29T05:00:00Z'},
  {reference:'CD-BBB222',doctor:'Dr. Beta Khan',start:'2026-12-29T08:00:00Z'},
  {reference:'CD-CCC333',doctor:'Dr. Alpha Malik',start:'2026-12-30T06:00:00Z'}
];
const slots=appointments.map(x=>x.start);

describe('Natural WhatsApp intent recognition',()=>{
  it.each([
    ['Resedule it to 29 Dec after noon','move'],
    ['Please reschedule my appointment','move'],
    ['Can you reschedule my appointment to tomorrow at 11 AM?','move'],
    ['Move my appointment forward','move'],
    ['Change my booking to Tuesday','move'],
    ['Please postpone my appointment','move'],
    ['Delay my appointment until tomorrow','move'],
    ['Shift the appointment to tomorrow','move'],
    ['Push back my appointment','move'],
    ['Bring forward my appointment','move'],
    ['I need a different time','move'],
    ['Another date please','move'],
    ['Meri appointment ka time badal do','move'],
    ['Date badal do','move'],
    ['Aage kar do appointment','move'],
    ['Appointment tabdeel kar do','move'],
    ['Cancel my appointment','cancel'],
    ['Cancle my booking please','cancel'],
    ['Call off my appointment','cancel'],
    ['Remove my booking','cancel'],
    ['Appointment mansookh kar do','cancel'],
    ['Book an appointment for me','book'],
    ['Reserve an appointment','book'],
    ['Make an appointment with a doctor','book'],
    ['Schedule me tomorrow','book'],
    ['Schedule an appointment','book'],
    ['Appointment chahiye','book'],
    ['Appointment lagwa do','book'],
    ['Mujhe appointment lena hai','book'],
    ['I want an appointment tomorrow','book'],
    ['Which bookings I have','status'],
    ['What bookings do I have','status'],
    ['List my bookings','status'],
    ['Show my appointments','status'],
    ['What time is my appointment?','status'],
    ['Meri appointment kab hai','status'],
    ['Appointment ka time batao','status'],
    ['Check booking status','status'],
    ['I cannot come to my appointment','clarify'],
    ['I have severe pain',null],
    ['How can I book an appointment?',null],
    ['Do not cancel my appointment',null],
    ['Please do not reschedule my booking',null],
    ['What is my OTP?',null],
    ['I need medicine for fever',null],
    ['Hello',null],
    ['Thanks',null]
  ])('%s → %s',(input,result)=>expect(actionIntent(input)).toBe(result));
});

describe('Natural dates in Pakistan time',()=>{
  it.each([
    ['today','2026-12-28'],['aaj','2026-12-28'],['tomorrow','2026-12-29'],['kal','2026-12-29'],
    ['day after tomorrow','2026-12-30'],['parson','2026-12-30'],['29 Dec','2026-12-29'],['29th December','2026-12-29'],
    ['Dec 29 afternoon','2026-12-29'],['December 29, 2026','2026-12-29'],['2026-12-29','2026-12-29'],
    ['Tuesday','2026-12-29'],['next Tuesday','2026-12-29'],['next Monday','2027-01-04'],['Friday','2027-01-01'],
    ['Jan 1','2027-01-01'],['1 January','2027-01-01'],['29 Feb 2027',null],['2026-12-32',null],['whenever',null]
  ])('%s',(input,expected)=>expect(actionDate(input,now)).toBe(expected));
});

describe('Time and daypart recognition',()=>{
  it.each([
    ['11 AM','11:00'],['3pm','15:00'],['3:30 p.m.','15:30'],['12 AM','00:00'],['12 PM','12:00'],
    ['18:15','18:15'],['9:30 am','09:30'],['at 07:00','07:00'],['9:99 AM',null],['whenever',null]
  ])('time %s',(input,expected)=>expect(actionTime(input)).toBe(expected));
  it.each([
    ['after noon','afternoon'],['afternoon','afternoon'],['subah','morning'],['before noon','morning'],['shaam','evening'],['evening','evening']
  ])('period %s',(input,expected)=>expect(actionPeriod(input)).toBe(expected));
  it('suggests exact nearest available time',()=>expect(nearestSlots(slots,'11:05',2)[0]).toBe(appointments[2].start));
  it('filters afternoon availability',()=>expect(slotsForPeriod(slots,'afternoon')).toEqual([appointments[1].start]));
});

describe('Select among the same verified sender’s appointments',()=>{
  it.each([
    ['CD-BBB222','CD-BBB222'],['the first one','CD-AAA111'],['last one','CD-CCC333'],
    ['Dr Beta Khan','CD-BBB222'],['Alpha Malik 30 Dec','CD-CCC333'],['29 Dec 1 PM','CD-BBB222'],
    ['Dr Alpha Malik',null],['29 Dec',null],['CD-ZZZ999',null],['someone else',null]
  ])('selection %s',(input,expected)=>expect(selectOwnBooking(input,appointments)?.reference||null).toBe(expected));
  it('shows all references and doctor names',()=>{const list=bookingList(appointments);for(const a of appointments){expect(list).toContain(a.reference);expect(list).toContain(a.doctor);}});
  it('describes zero upcoming bookings',()=>expect(bookingList([])).toMatch(/no upcoming/i));
});

describe('Explicit confirmation and safe expiry',()=>{
  const state={stage:'confirm',confirmCode:'123456',expiresAt:new Date(2000)};
  it.each([
    ['YES',true],['Yes please!',true],['GO AHEAD',true],['haan',true],['theek hai',true],['CONFIRM 123456',true],
    ['NO',false],['maybe',false],['CONFIRM 654321',false],['what is the time?',false],['stop action',false],['yes later',false]
  ])('confirmation %s',(input,expected)=>expect(confirmedAction(input,state,1000)).toBe(expected));
  it('rejects expired approval',()=>expect(confirmedAction('YES',state,2001)).toBe(false));
  it('rejects when not awaiting approval',()=>expect(confirmedAction('YES',{...state,stage:'reference'},1000)).toBe(false));
});

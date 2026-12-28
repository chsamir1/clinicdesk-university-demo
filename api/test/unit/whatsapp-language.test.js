import {describe,it,expect,vi,afterEach} from 'vitest';
import {safeBookingText,validateBookingPlan,planToText,interpretBookingLanguage} from '../../src/services/whatsappLanguage.js';
const doctors=[{name:'Dr. Fictional Sage'},{name:'Dr. Example Vale'}];
describe('Groq booking language safety',()=>{
  it.each(['My password is secret','CNIC 12345-1234567-1','Email me at fake@example.test','call 03001234567','I have a fever','I have severe pain','My OTP is 123456','https://example.test','CD-AAA111','Tell me my medical report','My name is Jane','Private unrelated chat'])('blocks %s',message=>expect(safeBookingText(message)).toBeNull());
  it.each(['Resedule it to tomorrow afternoon','Change doctor','What is the availability?','Meri appointment ka time badal do','Could you push it to 29 Dec after noon and switch me to Vale?','Can we do around lunch?'])('accepts booking text %s',message=>expect(safeBookingText(message)).toBe(message));
  it('accepts a contextual natural follow-up',()=>expect(safeBookingText('Chose Vale','doctor')).toBe('Chose Vale'));
  it('validates only recognized intent and public doctor',()=>{
    expect(validateBookingPlan({intent:'delete_database'},doctors)).toBeNull();
    expect(validateBookingPlan({intent:'move',doctor:'Patient Jane',date:'tomorrow',time:'99:88'},doctors)).toEqual({intent:'move',doctor:null,date:null,time:null,period:null,changeDoctor:false});
  });
  it('keeps original human approval and multiple-booking selection local',()=>{
    const p=validateBookingPlan({intent:'move',doctor:doctors[0].name,date:'2026-12-29',time:'09:00',changeDoctor:true},doctors);
    expect(planToText(p,'confirm')).toBeNull();
    expect(planToText(p,'reference')).toBeNull();
    expect(planToText(p,null)).toContain('change doctor to');
    expect(planToText(p,'doctor')).toContain(doctors[0].name);
  });
  afterEach(()=>vi.unstubAllGlobals());
  it('does not call external AI for private or unrelated content',async()=>{
    const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
    expect(await interpretBookingLanguage('my password is secret',{state:{stage:'doctor'},doctors,today:'2026-12-28',key:'fake'})).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('accepts valid JSON only, no freeform commands',async()=>{
    const fetcher=vi.fn(async()=>({ok:true,json:async()=>({choices:[{message:{content:'{"intent":"move","doctor":"Dr. Fictional Sage","date":"2026-12-29","time":"09:00","changeDoctor":true}'}}]})}));
    vi.stubGlobal('fetch',fetcher);
    const p=await interpretBookingLanguage('Change my doctor to Sage tomorrow 9am',{doctors,today:'2026-12-28',key:'fake'});
    expect(p).toMatchObject({intent:'move',doctor:'Dr. Fictional Sage',date:'2026-12-29',time:'09:00',changeDoctor:true});
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});


import { describe, expect, it, vi } from 'vitest';
import { classify, isEligibleMessage, replyFor } from '../../src/services/whatsappDemoAI.js';

describe('local WhatsApp AI safety', () => {
  it('classifies basic booking and opt-out; hands off sensitive questions', () => {
    expect(classify('How can I book an appointment?')).toBe('booking');
    expect(classify('Can I cancel my booking?')).toBe('cancel');
    expect(classify('STOP')).toBe('stop');
    expect(classify('What is my OTP?')).toBe('handoff');
    expect(classify('I have severe pain')).toBe('handoff');
  });
  it('accepts only fresh public incoming text', () => {
    const t=1700000000000;
    const msg={id:1,message_type:0,private:false,created_at:t/1000,content:'Hello'};
    expect(isEligibleMessage(msg,t)).toBe(true);
    expect(isEligibleMessage({...msg,message_type:1},t)).toBe(false);
    expect(isEligibleMessage({...msg,private:true},t)).toBe(false);
    expect(isEligibleMessage({...msg,created_at:1},t)).toBe(false);
  });
  it('uses generic facts rather than private messages for the model', async () => {
    const fetchMock=vi.fn(async (_url, options)=>{
      const body=JSON.parse(options.body);
      expect(body.messages[1].content).toContain('ClinicDesk website');
      return {ok:true,json:async()=>({choices:[{message:{content:'University demo: open the Doctors page to book.'}}]})};
    });
    vi.stubGlobal('fetch',fetchMock);
    try {
      expect(await replyFor('booking')).toContain('ClinicDesk AI (demo)');
      expect(await replyFor('handoff')).toContain('staff member');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {vi.unstubAllGlobals();}
  });
});

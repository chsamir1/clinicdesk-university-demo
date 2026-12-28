import { describe, expect, it } from 'vitest';
import { actionIntent, actionDate, actionTime, confirmedAction, nearestSlots, actionPeriod, slotsForPeriod } from '../../src/services/whatsappActionWorkflow.js';
import { temporaryWindowActive, temporaryEmailWindowActive, temporaryOtpWindowActive } from '../../src/services/localDemoDelivery.js';

describe('WhatsApp appointment action safety', () => {
  it('recognizes natural administrative requests without treating medical questions as actions', () => {
    expect(actionIntent('Move my appointment to tomorrow at 11 AM')).toBe('move');
    expect(actionIntent('Resedule it to 29 Dec after noon')).toBe('move');
    expect(actionIntent('Please cancel my appointment')).toBe('cancel');
    expect(actionIntent('Book an appointment for me')).toBe('book');
    expect(actionIntent('What time is my appointment?')).toBe('status');
    expect(actionIntent('I have severe pain')).toBe(null);
    expect(actionIntent('How can I book an appointment?')).toBe(null);
  });
  it('understands dates and times in Pakistan time', () => {
    const now=new Date('2026-12-28T07:00:00Z');
    expect(actionDate('tomorrow at 11 AM',now)).toBe('2026-12-29');
    expect(actionDate('next Tuesday',now)).toBe('2026-12-29');
    expect(actionDate('Resedule it to 29 Dec after noon',now)).toBe('2026-12-29');
    expect(actionPeriod('after noon')).toBe('afternoon');
    expect(slotsForPeriod(['2026-12-29T05:00:00Z','2026-12-29T08:00:00Z'], 'afternoon')).toEqual(['2026-12-29T08:00:00Z']);
    expect(actionDate('2026-02-30',now)).toBe(null);
    expect(actionTime('at 3:30 p.m.')).toBe('15:30');
    expect(nearestSlots(['2026-12-29T05:00:00Z','2026-12-29T06:00:00Z','2026-12-29T07:00:00Z'],'11:05',2)[0]).toBe('2026-12-29T06:00:00Z');
  });
  it('accepts affirmative answers only while an exact action is awaiting confirmation', () => {
    const state={stage:'confirm',confirmCode:'123456',expiresAt:new Date(2000)};
    expect(confirmedAction('Yes please!',state,1000)).toBe(true);
    expect(confirmedAction('maybe',state,1000)).toBe(false);
    expect(confirmedAction('yes',state,2100)).toBe(false);
    expect(confirmedAction('YES',{...state,stage:'slot'},1000)).toBe(false);
  });
  it('leaves external delivery windows inactive by default', () => {
    expect(temporaryWindowActive()).toBe(false);
    expect(temporaryEmailWindowActive()).toBe(false);
    expect(temporaryOtpWindowActive()).toBe(false);
  });
});

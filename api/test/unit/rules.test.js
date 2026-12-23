// Unit tests for pure rules: PKT time, quiet hours, reminders, open status,
// references, phone numbers, CSV safety and file sniffing.
import { describe, expect, it } from 'vitest';
import {
  addDays,
  applyQuietHours,
  formatPktDate,
  formatPktTime,
  pktDateString,
  pktToUtc,
  weekdayOf,
} from '../../src/utils/time.js';
import { csvCell, makeReference, maskPhone, maskPhonesInText, normalizePkMobile, REFERENCE_RE } from '../../src/utils/misc.js';
import { followUpSendAt, reminderSchedule } from '../../src/services/notifications.js';
import { openStatus } from '../../src/services/slots.js';
import { noShowRate } from '../../src/services/reports.js';
import { sniffType } from '../../src/routes/files.js';
import { buildIcs, checkinToken, readCheckinToken } from '../../src/services/links.js';

const settings = { reminderHours: [24, 2], quietStart: '21:00', quietEnd: '08:00', followUpSendTime: '09:00' };

describe('PKT time (B-R12, N-R19, N-R20, N-R21)', () => {
  it('B-T15: 10:00 PKT is stored as 05:00Z and shown as 10:00 AM PKT', () => {
    const t = pktToUtc('2026-12-14', '10:00');
    expect(t.toISOString()).toBe('2026-12-14T05:00:00.000Z');
    expect(formatPktTime(t)).toBe('10:00 AM PKT');
    expect(formatPktDate(t)).toBe('Mon 14 Dec 2026');
  });

  it('N-T19: 23:30 PKT on 5 Dec counts on 5 Dec, 00:30 PKT on 6 Dec counts on 6 Dec', () => {
    expect(pktDateString(new Date('2026-12-05T18:30:00Z'))).toBe('2026-12-05');
    expect(pktDateString(new Date('2026-12-05T19:30:00Z'))).toBe('2026-12-06');
  });

  it('N-T20: results do not depend on the server time zone', () => {
    const before = process.env.TZ;
    process.env.TZ = 'America/New_York';
    expect(pktToUtc('2026-12-14', '09:00').toISOString()).toBe('2026-12-14T04:00:00.000Z');
    expect(pktDateString(new Date('2026-12-05T19:30:00Z'))).toBe('2026-12-06');
    expect(weekdayOf('2026-12-14')).toBe(1);
    process.env.TZ = before;
  });

  it('adds days across months', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('Quiet hours and reminder times (H-R02, H-R03, H-R13)', () => {
  it('H-T06: follow-up on 2026-12-20 is sent 2026-12-19T04:00:00Z (09:00 PKT)', () => {
    expect(followUpSendAt('2026-12-20', settings).toISOString()).toBe('2026-12-19T04:00:00.000Z');
  });

  it('H-T07: booking 2026-12-10 09:00 PKT; 2 h reminder at 07:00 PKT is held to 08:00 PKT', () => {
    const start = pktToUtc('2026-12-10', '09:00');
    expect(start.toISOString()).toBe('2026-12-10T04:00:00.000Z');
    const [r24, r2] = reminderSchedule(start, settings);
    expect(r24.sendAt.toISOString()).toBe('2026-12-09T04:00:00.000Z');
    expect(r2.dueAt.toISOString()).toBe('2026-12-10T02:00:00.000Z');
    expect(r2.sendAt.toISOString()).toBe('2026-12-10T03:00:00.000Z');
  });

  it('holds a 22:00 PKT item to 08:00 PKT the next day', () => {
    const t = pktToUtc('2026-12-10', '22:00');
    expect(applyQuietHours(t, '21:00', '08:00').toISOString()).toBe(pktToUtc('2026-12-11', '08:00').toISOString());
  });

  it('leaves daytime items alone', () => {
    const t = pktToUtc('2026-12-10', '12:00');
    expect(applyQuietHours(t, '21:00', '08:00').toISOString()).toBe(t.toISOString());
  });
});

describe('Open status (A-R13)', () => {
  const aamir = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: '09:00', end: '12:00' }));
  it('A-T18: Mon 10:00, Mon 13:00 and Sat 11:00 PKT', () => {
    // 2026-12-14 is a Monday, 2026-12-19 a Saturday.
    expect(openStatus(aamir, [], pktToUtc('2026-12-14', '10:00')).text).toBe('Open now until 12:00 PKT');
    expect(openStatus(aamir, [], pktToUtc('2026-12-14', '13:00')).text).toBe('Closed. Next opening: Tue 09:00 PKT');
    expect(openStatus(aamir, [], pktToUtc('2026-12-19', '11:00')).text).toBe('Closed. Next opening: Mon 09:00 PKT');
  });

  it('skips a clinic holiday', () => {
    const holiday = [{ startUtc: pktToUtc('2026-12-15', '00:00'), endUtc: pktToUtc('2026-12-16', '00:00') }];
    expect(openStatus(aamir, holiday, pktToUtc('2026-12-14', '13:00')).text).toBe('Closed. Next opening: Wed 09:00 PKT');
  });
});

describe('Booking reference and phone numbers (B-R05, B-R15, N-R08)', () => {
  it('B-T03: references match ^CD-[A-HJ-NP-Z2-9]{6}$', () => {
    for (let i = 0; i < 500; i += 1) expect(makeReference()).toMatch(REFERENCE_RE);
  });

  it('B-T07: three formats become +923001234567', () => {
    expect(normalizePkMobile('0300-1234567')).toBe('+923001234567');
    expect(normalizePkMobile('+92 300 1234567')).toBe('+923001234567');
    expect(normalizePkMobile('03001234567')).toBe('+923001234567');
    expect(normalizePkMobile('12345')).toBeNull();
    expect(normalizePkMobile('0421234567')).toBeNull();
  });

  it('N-T08: phones are masked except the last 4 digits', () => {
    expect(maskPhone('+923001234567')).toBe('+92300***4567');
    expect(maskPhonesInText('call 0300-1234567 now')).toBe('call +92300***4567 now');
  });
});

describe('Reports (G-R04, G-R08)', () => {
  it('G-T05: no-show rate text and n/a', () => {
    expect(noShowRate(6, 22).text).toBe('21.4% (6 of 28)');
    expect(noShowRate(0, 0).text).toBe('n/a');
  });

  it('G-T09: formula cells get a leading apostrophe', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@x')).toBe("'@x");
    expect(csvCell('Test Patient')).toBe('Test Patient');
  });
});

describe('Files are checked by content (I-R02)', () => {
  it('I-T02: JPG, PDF and an .exe renamed .jpg', () => {
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(20)]);
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(30)]);
    expect(sniffType(jpg).mime).toBe('image/jpeg');
    expect(sniffType(pdf).mime).toBe('application/pdf');
    expect(sniffType(exe)).toBeNull();
  });
});

describe('Calendar file and QR token (P-R01, P-R03)', () => {
  it('P-T01: the .ics file uses UTC times and holds no reason text', () => {
    const ics = buildIcs({
      reference: 'CD-7KQ2MX',
      doctorName: 'Dr. Aamir Sheikh',
      startUtc: pktToUtc('2026-12-14', '10:00'),
      endUtc: pktToUtc('2026-12-14', '10:20'),
      clinicName: 'ClinicDesk Family Clinic',
      address: '12 Test Road',
    });
    expect(ics).toContain('DTSTART:20261214T050000Z');
    expect(ics).toContain('SUMMARY:Appointment with Dr. Aamir Sheikh');
    expect(ics).toContain('CD-7KQ2MX');
    expect(ics).not.toMatch(/reason/i);
  });

  it('P-T08: a changed token is not accepted', () => {
    const appt = { _id: '665f00000000000000000b01', startUtc: pktToUtc('2026-12-14', '10:00') };
    const token = checkinToken(appt);
    expect(readCheckinToken(token)).toEqual({ appointmentId: '665f00000000000000000b01', startSec: Math.floor(appt.startUtc.getTime() / 1000) });
    const broken = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
    expect(readCheckinToken(broken)).toBeNull();
  });
});

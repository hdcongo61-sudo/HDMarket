import {expect,it} from 'vitest';
import {canScheduleListing,formatScheduledDate,isValidSchedule,scheduleFromLocal,toLocalDateTime,tomorrowAtNine} from './listingSchedule';
it('roundtrips local datetime to ISO instant without UTC time shift',()=>{
  const local='2027-01-01T09:00';
  expect(toLocalDateTime(scheduleFromLocal(local))).toBe(local);
  expect(formatScheduledDate(scheduleFromLocal(local))).toContain('09:00');
  expect(toLocalDateTime(tomorrowAtNine(new Date('2026-12-31T08:00:00Z')))).toBe('2027-01-01T09:00');
});
it('validates future bounds and respects already published listing',()=>{
  const now=new Date('2026-12-31T12:00:00Z');
  expect(isValidSchedule('2027-01-01T08:00:00Z',now)).toBe(true);
  expect(isValidSchedule('2026-12-31T12:00:00Z',now)).toBe(false);
  expect(canScheduleListing({status:'approved'})).toBe(false);
  expect(canScheduleListing({status:'disabled',lastStatusBeforeDisable:'approved'})).toBe(false);
  expect(canScheduleListing({status:'scheduled'})).toBe(true);
});

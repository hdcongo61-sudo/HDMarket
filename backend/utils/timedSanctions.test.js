import { afterEach, expect, it, vi } from 'vitest';
import User from '../models/userModel.js';
import { isRestricted, formatRestriction, getRestrictionTypes } from './restrictionCheck.js';
import { schemas } from '../middlewares/validate.js';

afterEach(() => vi.useRealTimers());
it.each(['canLogin', 'canPublish'])('persists and enforces the scheduled %s interval', type => {
  const start = new Date('2027-01-01T01:00:00Z');
  const end = new Date('2027-01-02T01:00:00Z');
  const user = new User({ restrictions: { [type]: { restricted: true, startDate: start, endDate: end } } });
  expect(getRestrictionTypes()).toContain(type);
  expect(schemas.restrictionParam.validate({ id: '123456789012345678901234', type }).error).toBeUndefined();
  vi.useFakeTimers();
  for (const [time, active] of [[start.getTime() - 1, false], [start, true], [end, false]]) {
    vi.setSystemTime(time);
    expect(isRestricted(user, type)).toBe(active);
    expect(formatRestriction(user.restrictions[type]).isActive).toBe(active);
  }
});

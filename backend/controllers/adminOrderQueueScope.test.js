import { describe, expect, it, vi } from 'vitest';
import { buildAdminOrderFilter } from '../services/adminOrderAutomationService.js';
import { getAdminOrderQueueFilter } from '../utils/adminOrderQueue.js';
import { adminOrderStats } from './orderController.js';
import Order from '../models/orderModel.js';

const country = 'a'.repeat(24);
const other = 'b'.repeat(24);

describe('admin order list and scoped counts', () => {
  it('preserves exact status, groups, filters, and assigned country', async () => {
    const user = { role:'admin', adminCountryIds:[country] };
    const query = { status:'paid', statusGroup:'to_process', deliveryMode:'PICKUP', paymentType:'installment', countryId:other };
    const filter = await buildAdminOrderFilter(query, user);
    expect(String(filter.countryId)).toBe(country);
    expect(filter).toMatchObject({ isDraft:false, status:'paid', $and:[getAdminOrderQueueFilter('to_process')], deliveryMode:'PICKUP', paymentType:'installment' });
    expect(await buildAdminOrderFilter({}, { role:'founder' })).not.toHaveProperty('countryId');
    await expect(buildAdminOrderFilter({}, { role:'admin', adminCountryIds:[] })).rejects.toMatchObject({ status:403 });
  });
  it('aggregates real queue counts within the same ObjectId scope as the list', async () => {
    const aggregate = vi.spyOn(Order,'aggregate').mockImplementation(async pipeline => {
      expect(String(pipeline[0].$match.countryId)).toBe(country);
      expect(pipeline[0].$match.deliveryMode).toBe('DELIVERY');
      if (pipeline.some(stage => stage.$facet)) return [{ new:[{count:99}], prepare:[{count:5}], to_process:[{count:104}], incidents:[{count:2}] }];
      if (pipeline.some(stage => stage.$group?._id === '$status')) return [{ _id:'pending', count:106 }];
      return [];
    });
    try {
      const response = { json: vi.fn() };
      const next = vi.fn();
      await adminOrderStats({ user:{ role:'admin', adminCountryIds:[country] }, query:{ deliveryMode:'DELIVERY' } },response,next);
      expect(next).not.toHaveBeenCalled();
      expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ total:106, queueCounts:expect.objectContaining({ to_process:104, incidents:2 }) }));
    } finally { aggregate.mockRestore(); }
  });
});

import { afterEach, expect, it, vi } from 'vitest';
import Order from '../models/orderModel.js';
import { getCommerceOverview } from './adminController.js';

const market = '123456789abcdef012345678';
const user = { role: 'admin', adminCountryIds: [market] };
afterEach(() => vi.restoreAllMocks());

async function overview(countryId) {
  const res = { json: vi.fn(), status: vi.fn().mockReturnThis(), set: vi.fn() };
  const next = vi.fn();
  await getCommerceOverview({ query: { countryId }, user }, res, next);
  expect(next).not.toHaveBeenCalled();
  return res;
}

it('scopes the aggregate to assigned ObjectIds and disables shared caching', async () => {
  const aggregate = vi.spyOn(Order, 'aggregate').mockResolvedValue([]);
  const res = await overview();
  const match = aggregate.mock.calls[0][0][0].$match;
  expect(match.countryId.$in.map(id => id.toHexString())).toEqual([market]);
  expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ rows: [] }));
});
it('rejects invalid and unassigned countries before querying orders', async () => {
  const aggregate = vi.spyOn(Order, 'aggregate').mockResolvedValue([]);
  expect((await overview('invalid')).status).toHaveBeenCalledWith(400);
  expect((await overview('aaaaaaaaaaaaaaaaaaaaaaaa')).status).toHaveBeenCalledWith(403);
  expect(aggregate).not.toHaveBeenCalled();
});

import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SellerPayout from '../models/sellerPayoutModel.js';
import * as settlementService from '../services/sellerSettlementService.js';
import * as providerService from '../services/pawapayService.js';
import { listSellerPayoutsAdmin, retrySellerPayoutAdmin, refreshSellerPayoutAdmin } from './settlementController.js';
import {
  buildAdminPayoutPagePipeline, buildAdminPayoutSummaryPipeline, castAdminPayoutCountryScope,
  normalizeAdminPayoutQuery, summarizeAdminPayoutRows
} from '../utils/adminSellerPayouts.js';

const [id, id2, country, foreign] = ['a','b','c','d'].map(x => x.repeat(24));
const response = () => ({ set: vi.fn().mockReturnThis(), status: vi.fn().mockReturnThis(), json: vi.fn() });
const next = error => { throw error; };
afterEach(() => vi.restoreAllMocks());

describe('admin seller payout pagination and financial summary', () => {
  it('uses stable server sorting, bounded pagination and escaped accent-insensitive search over identity and references', () => {
    const options = normalizeAdminPayoutQuery({ status: 'history', provider: 'MTN_MOMO_COG', sort: 'oldest', page: '7', limit: '20', search: 'etagere .*' });
    const scope = castAdminPayoutCountryScope({ countryId: { $in: [country, foreign] } });
    const pipeline = buildAdminPayoutPagePipeline(scope, options);
    expect(pipeline[0].$match).toEqual({
      countryId: { $in: [country, foreign].map(x => new mongoose.Types.ObjectId(x)) },
      status: { $in: ['COMPLETED','CANCELLED'] }, provider: 'MTN_MOMO_COG'
    });
    expect(pipeline[1].$sort).toEqual({ createdAt: 1, _id: 1 });
    expect(pipeline[2].$lookup.from).toBe('users');
    expect(pipeline[3].$match.$or.some(branch => Object.hasOwn(branch, 'sellerSearch.shopName'))).toBe(true);
    expect(options.matcher.test('Étagère .*')).toBe(true);
    expect(options.matcher.test('Étagère autre')).toBe(false);
    expect(pipeline.at(-1).$facet).toEqual({ items: [{ $skip: 120 }, { $limit: 20 }], metadata: [{ $count: 'total' }] });
    expect(buildAdminPayoutSummaryPipeline(scope)[0]).toEqual({ $match: scope });
  });
  it('rejects unbounded or malformed filters rather than broadening the query', () => {
    for (const query of [{ page: -1 }, { page: 2.5 }, { page: Infinity }, { limit: 101 }, { status: '__proto__' }, { search: 'a'.repeat(201) }, { provider: 'x.*' }, { sort: 'unknown' }]) {
      expect(() => normalizeAdminPayoutQuery(query)).toThrow();
    }
  });
  it('counts every status across the authorized history while separating confirmed amounts by currency', () => {
    const summary = summarizeAdminPayoutRows([
      { _id: { status: 'COMPLETED', currency: 'XAF' }, count: 105, amount: 150000 },
      { _id: { status: 'COMPLETED', currency: 'USD' }, count: 5, amount: 800 },
      { _id: { status: 'FAILED', currency: 'XAF' }, count: 7, amount: 13000 },
      { _id: { status: 'NEEDS_ATTENTION', currency: 'XAF' }, count: 2, amount: 3000 },
      { _id: { status: 'PROCESSING', currency: 'XAF' }, count: 4, amount: 5000 },
      { _id: { status: 'ENQUEUED', currency: 'XAF' }, count: 2, amount: 5000 },
      { _id: { status: 'CREATED', currency: 'XAF' }, count: 1, amount: 1000 },
      { _id: { status: 'CANCELLED', currency: 'XAF' }, count: 3, amount: 1200 }
    ]);
    expect(summary).toEqual({
      total: 129, attention: 9, processing: 7, completed: 110, cancelled: 3,
      completedAmounts: [{ currency: 'XAF', amount: 150000 }, { currency: 'USD', amount: 800 }]
    });
  });
  it('returns total and full summary beyond 100, scopes both aggregations, and restores exact page order', async () => {
    const a = { _id: new mongoose.Types.ObjectId(id), payoutId: 'older' };
    const b = { _id: new mongoose.Types.ObjectId(id2), payoutId: 'newer' };
    const aggregate = vi.spyOn(SellerPayout, 'aggregate').mockImplementation(pipeline => ({
      allowDiskUse: async () => pipeline.at(-1).$facet
        ? [{ items: [{ _id: b._id }, { _id: a._id }], metadata: [{ total: 145 }] }]
        : [{ _id: { status: 'FAILED', currency: 'XAF' }, count: 145, amount: 90000 }, { _id: { status: 'COMPLETED', currency: 'USD' }, count: 2, amount: 100 }]
    }));
    const chain = { select: vi.fn().mockReturnThis(), populate: vi.fn().mockReturnThis(), lean: vi.fn(async () => [a, b]) };
    const find = vi.spyOn(SellerPayout, 'find').mockReturnValue(chain);
    const res = response();
    await listSellerPayoutsAdmin({ user: { role: 'admin', adminCountryIds: [country] }, query: { paginated: '1', status: 'attention', page: '7', limit: '20' } }, res, next);
    for (const [pipeline] of aggregate.mock.calls) expect(pipeline[0].$match.countryId.toString()).toBe(country);
    expect(aggregate.mock.calls[1][0][0].$match).not.toHaveProperty('status');
    expect(find.mock.calls[0][0].countryId.toString()).toBe(country);
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    expect(res.json).toHaveBeenCalledWith({
      payouts: [b, a], pagination: { page: 7, limit: 20, total: 145, pages: 8 },
      summary: { total: 147, attention: 145, processing: 0, completed: 2, cancelled: 0, completedAmounts: [{ currency: 'USD', amount: 100 }] }
    });
  });
  it('preserves the legacy list response and status filter for delegated verifiers', async () => {
    const rows = [{ _id: id, status: 'PROCESSING' }];
    const chain = { populate: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), lean: vi.fn(async () => rows) };
    const find = vi.spyOn(SellerPayout, 'find').mockReturnValue(chain);
    const res = response();
    await listSellerPayoutsAdmin({ user: { role: 'manager', canVerifyPayments: true }, query: { status: 'processing', limit: '100' } }, res, next);
    expect(find).toHaveBeenCalledWith({ status: 'PROCESSING' });
    expect(chain.limit).toHaveBeenCalledWith(100);
    expect(res.json).toHaveBeenCalledWith({ payouts: rows });
  });
  it('restricts a country admin even on the legacy path', async () => {
    const chain = { populate: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), lean: vi.fn(async () => []) };
    const find = vi.spyOn(SellerPayout, 'find').mockReturnValue(chain);
    await listSellerPayoutsAdmin({ user: { role: 'admin', adminCountryIds: [country] }, query: { limit: '100', countryId: foreign } }, response(), next);
    expect(find.mock.calls[0][0]).toEqual({ countryId: country });
    const denied = vi.fn();
    await listSellerPayoutsAdmin({ user: { role: 'admin', adminCountryIds: [] }, query: {} }, response(), denied);
    expect(denied).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
    expect(find).toHaveBeenCalledTimes(1);
  });
  it('blocks cross-country and unknown-country retry/refresh before calling the provider or payout service', async () => {
    const retry = vi.spyOn(settlementService, 'retryFailedSellerPayout').mockResolvedValue(null);
    const refresh = vi.spyOn(providerService, 'getPawaPayPayoutStatus').mockResolvedValue({});
    const reconcile = vi.spyOn(settlementService, 'reconcileSellerPayout').mockResolvedValue(null);
    const req = { user: { role: 'admin', adminCountryIds: [country] }, params: { payoutId: 'protected-payout' } };
    for (const recordCountry of [foreign, null]) {
      const record = { countryId: recordCountry };
      vi.spyOn(SellerPayout, 'findOne').mockReturnValue({ ...record, select: () => ({ lean: async () => record }), then: (resolve) => resolve(record) });
      for (const controller of [retrySellerPayoutAdmin, refreshSellerPayoutAdmin]) {
        const denied = vi.fn();
        await controller(req, response(), denied);
        expect(denied).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
      }
    }
    expect(retry).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(reconcile).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { MANUAL_BOOST_STATES, manualBoostStatus, manualBoostFilter, countManualBoosts, prepareManualBoostUpdate } from './adminBoostStatus.js';

const now = new Date('2026-12-31T12:00:00Z');
const past = new Date('2026-12-30T12:00:00Z');
const future = new Date('2027-01-02T12:00:00Z');
const distant = new Date('2027-01-08T12:00:00Z');
const fields = kind => kind === 'product' ? ['boosted', 'boostStartDate', 'boostEndDate','boostedAt'] : ['shopBoosted','shopBoostStartDate','shopBoostEndDate','shopBoostedAt'];
// Model the comparisons used by these predicates, including Mongo's null/missing matching.
function matches(row, predicate) {
  return Object.entries(predicate).every(([key, value]) => {
    if (key === '$and') return value.every(part => matches(row, part));
    if (key === '$or') return value.some(part => matches(row, part));
    if (value === null) return row[key] == null;
    if (typeof value === 'object') return Object.entries(value).every(([op, argument]) => {
      if (op === '$ne') return row[key] !== argument;
      if (!(row[key] instanceof Date)) return false;
      return op === '$gt' ? row[key] > argument : op === '$lt' ? row[key] < argument : op === '$gte' ? row[key] >= argument : row[key] <= argument;
    });
    return row[key] === value;
  });
}
for (const kind of ['product', 'shop']) {
  const [flag,start,end,changed] = fields(kind);
  const row = (enabled, from, until) => ({[flag]:enabled,[start]:from,[end]:until,[changed]:past});
  describe(kind+' manual boost', () => {
    const fixtures = [
      [{},'none'],[row(false,past,future),'none'], [row(true,null,null),'active'],
      [row(true,past,null),'active'], [row(true,past,future),'active'],[row(true,now,now),'active'],
      [row(true,future,distant),'scheduled'],[row(true,future,null),'scheduled'],
      [row(true,past,past),'expired'],[row(true,null,past),'expired'],[row(true,future,past),'expired']
    ];
    it('partitions active/scheduled/expired/none with identical filter and display status', () => {
      for(const [item, expected] of fixtures) {
        expect(manualBoostStatus(item,kind,now)).toBe(expected);
        expect(MANUAL_BOOST_STATES.filter(state => matches(item,manualBoostFilter(kind,state,now)))).toEqual([expected]);
      }
    });
    it('counts whole catalog, including legacy records, and sums the exact partition', async () => {
      const model={countDocuments:vi.fn(query => Promise.resolve(fixtures.filter(([item])=>matches(item,query)).length))};
      expect(await countManualBoosts(model,{},kind,now)).toEqual({active:4,scheduled:2,expired:3,none:2,all:11});
    });
    const request = (record, enabled, status, dates={}) => ({enabled, expectedStatus:status, expected:Object.fromEntries([start,end,changed].map(k=>[k,record[k]??null])),...dates});
    it('supports renewing an expired flag directly and does not toggle it off', () => {
      const expired=row(true,past,past);
      const result=prepareManualBoostUpdate(expired,kind,request(expired,true,'expired',{[start]:now.toISOString(),[end]:future.toISOString()}),now);
      expect(result.enabled).toBe(true);
      expect(result.startDate).toEqual(now);expect(result.endDate).toEqual(future);
      expect(result.where).toEqual({[flag]:true,[start]:past,[end]:past,[changed]:past});
    });
    it('rejects stale status, stale dates and invalid or expired end dates', () => {
      const active=row(true,past,future);
      expect(prepareManualBoostUpdate(active,kind,request(active,true,'scheduled'),now).status).toBe(409);
      expect(prepareManualBoostUpdate(active,kind,request(active,true,'active',{expected:{[start]:now,[end]:future,[changed]:past}}),now).status).toBe(409);
      for(const value of ['invalid',past.toISOString(),now.toISOString()]) {
        expect(prepareManualBoostUpdate(active,kind,request(active,true,'active',{[end]:value}),now).status).toBe(400);
      }
      expect(prepareManualBoostUpdate(active,kind,request(active,true,'active',{[start]:'invalid'}),now).status).toBe(400);
      expect(prepareManualBoostUpdate(active,kind,{enabled:'true',expectedStatus:'active'},now).status).toBe(400);
    });
    it('supports explicit permanent activation and stop, never toggling in the wrong direction', () => {
      const none=row(false,null,null);
      const activation=prepareManualBoostUpdate(none,kind,request(none,true,'none'),now);
      expect(activation.endDate).toBeNull();expect(activation.startDate).toEqual(now);
      expect(prepareManualBoostUpdate(none,kind,request(none,false,'none'),now).status).toBe(409);
      const active=row(true,past,null);
      expect(prepareManualBoostUpdate(active,kind,request(active,false,'active'),now).enabled).toBe(false);
    });
  });
}

it('protects paid campaigns for the correct entity without mutating payment requests', async () => {
  const { paidBoostTargetFilter, protectedPaidBoostIds } = await import('./adminBoostStatus.js');
  expect(paidBoostTargetFilter('shop',['s'])).toEqual({status:{$in:['PENDING','APPROVED','ACTIVE']},boostType:'SHOP_BOOST',sellerId:{$in:['s']}});
  const model={distinct:vi.fn(async()=>['p1','p2'])};
  expect(await protectedPaidBoostIds(model,'product',['p1'])).toEqual(new Set(['p1','p2']));
  expect(model.distinct).toHaveBeenCalledWith('productIds',{status:{$in:['PENDING','APPROVED','ACTIVE']},boostType:{$ne:'SHOP_BOOST'},productIds:{$in:['p1']}});
  expect(await protectedPaidBoostIds(model,'shop',[])).toEqual(new Set());
  expect(model.distinct).toHaveBeenCalledTimes(1);
});

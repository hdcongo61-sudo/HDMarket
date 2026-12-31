import { describe, expect, it } from 'vitest';
import { adminOrderQueueFilters, buildAdminOrderQueueFacets, getAdminOrderQueueFilter, readAdminOrderQueueCounts } from './adminOrderQueue.js';

function matches(record, query) {
  return Object.entries(query).every(([field, condition]) => {
    if (field === '$and') return condition.every(part => matches(record, part));
    if (field === '$or') return condition.some(part => matches(record, part));
    if (field === '$nor') return !condition.some(part => matches(record, part));
    if (typeof condition === 'object' && '$in' in condition) return condition.$in.includes(record[field]);
    return record[field] === condition;
  });
}
const queues = ['to_process', 'in_progress', 'finished', 'incidents'];
const allStatuses = ['pending_payment','paid','ready_for_pickup','picked_up_confirmed','ready_for_delivery','out_for_delivery','delivery_proof_submitted','confirmed_by_client','pending','pending_installment','installment_active','installment_paid','overdue_installment','dispute_opened','confirmed','delivering','delivered','completed','cancelled'];

describe('admin order queues', () => {
  it('partitions every existing status without double-counting, including reported delays', () => {
    for (const status of allStatuses) {
      for (const delayStatus of ['on_time','delayed']) {
        for (const paymentType of ['full','installment']) {
          for (const installmentSaleStatus of ['', 'confirmed', 'ready_for_pickup', 'delivering', 'delivery_proof_submitted', 'delivered', 'picked_up_confirmed','cancelled']) {
            const row = { status, delayStatus, paymentType, installmentSaleStatus };
            const groups = queues.filter(key => matches(row, getAdminOrderQueueFilter(key)));
            expect(groups, JSON.stringify(row)).toHaveLength(1);
          }
        }
      }
    }
  });
  it('puts pending payments and orders in preparation first, but incidents override them', () => {
    const filters = adminOrderQueueFilters();
    expect(matches({ status: 'pending_payment' }, filters.to_process)).toBe(true);
    expect(matches({ status: 'ready_for_pickup' }, filters.prepare)).toBe(true);
    expect(matches({ status: 'confirmed', delayStatus: 'delayed' }, filters.to_process)).toBe(false);
    expect(matches({ status: 'confirmed', delayStatus: 'delayed' }, filters.incidents)).toBe(true);
    expect(matches({ status: 'delivered', delayStatus: 'delayed' }, filters.incidents)).toBe(false);
    expect(matches({ status: 'overdue_installment' }, filters.incidents)).toBe(true);
    expect(matches({ status: 'cancelled' }, filters.finished)).toBe(true);
  });
  it('does not treat settled installment payment as final fulfilment', () => {
    const row = { paymentType: 'installment', status: 'completed', installmentSaleStatus: 'ready_for_pickup' };
    expect(matches(row, getAdminOrderQueueFilter('prepare'))).toBe(true);
    expect(matches(row, getAdminOrderQueueFilter('finished'))).toBe(false);
    expect(matches({ ...row, installmentSaleStatus:'delivering' }, getAdminOrderQueueFilter('delivery'))).toBe(true);
    expect(matches({ ...row, installmentSaleStatus:'picked_up_confirmed' }, getAdminOrderQueueFilter('finished'))).toBe(true);
  });
  it('uses identical predicates in list and count facets, preserving empty results', () => {
    const facets = buildAdminOrderQueueFacets();
    for (const [key, stages] of Object.entries(facets)) {
      expect(stages).toEqual([{ $match:getAdminOrderQueueFilter(key) }, { $count:'count' }]);
    }
    expect(readAdminOrderQueueCounts({ to_process:[{ count:105 }], incidents:[] })).toMatchObject({ to_process:105, incidents:0, finished:0 });
    expect(getAdminOrderQueueFilter('constructor')).toBeNull();
    expect(getAdminOrderQueueFilter('unknown')).toBeNull();
  });
});

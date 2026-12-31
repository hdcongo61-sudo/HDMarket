import { describe, expect, it } from 'vitest';
import { buildPawaPayQueueFilter, castPawaPayScope, normalizePawaPayQueue, PAWAPAY_FAILED_COMPLETION, stuckCheckoutFilter, summarizePawaPayMoney, summarizePawaPayStatus } from './adminPawaPayOverview.js';
const now=new Date('2027-01-01T12:00:00Z');
describe('operational PawaPay overview',()=>{
 it('groups amounts in recorded currencies without adding unlike currencies',()=>{
   const rows=[{_id:'XAF',amount:45000,count:3},{_id:'USD',amount:52,count:1}];
   expect(summarizePawaPayMoney(rows)).toEqual({count:4,total:null,amounts:[{currency:'USD',amount:52},{currency:'XAF',amount:45000}]});
   const status=summarizePawaPayStatus(rows.map(r=>({...r,_id:{status:'COMPLETED',currency:r._id}})));
   expect(status.COMPLETED).toEqual({count:4,amount:null,amounts:[{currency:'USD',amount:52},{currency:'XAF',amount:45000}]});
 });
 it('limits finalization retry queue to confirmed completed checkouts and preserves scope',()=>{
   const scope=castPawaPayScope({countryId:'a'.repeat(24)});
   const q=normalizePawaPayQueue({queue:'failed',page:9,limit:15,search:'demo.*'});
   const filter=buildPawaPayQueueFilter(scope,q,now,['b'.repeat(24)]);
   expect(filter).toMatchObject({...PAWAPAY_FAILED_COMPLETION,countryId:scope.countryId});
   expect(filter.$or[0].checkoutId.test('demo.*')).toBe(true);
   expect(filter.$or[0].checkoutId.test('demoxxx')).toBe(false);
   expect(filter.$or.at(-1)).toEqual({user:{$in:['b'.repeat(24)]}});
   expect(q.page).toBe(9);
 });
 it('detects pending payments strictly from database state and age',()=>{
   expect(stuckCheckoutFilter(now)).toEqual({status:{$in:['WAITING_PAYMENT','PROCESSING']},createdAt:{$lt:new Date('2027-01-01T11:45:00Z')}});
   expect(normalizePawaPayQueue({queue:'unknown'})).toBeNull();
   expect(normalizePawaPayQueue({queue:'recent',limit:1000,page:-2})).toMatchObject({page:1,limit:50,status:null});
 });
});

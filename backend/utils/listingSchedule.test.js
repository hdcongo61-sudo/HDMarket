import {describe,it,expect} from 'vitest';
import {approvalPublicationStatus,editListingSchedule,validateListingSchedule} from './listingSchedule.js';
import {restoredListingStatus,listingProductGuard} from './listingPriceIntegrity.js';
const now=new Date('2026-12-31T12:00:00Z');
describe('scheduled listing state and date',()=>{
  it('accepts an explicit timezone and rejects ambiguous, past or excessively distant dates',()=>{
    expect(validateListingSchedule('2027-01-01T09:00:00+01:00',{now}).toISOString()).toBe('2027-01-01T08:00:00.000Z');
    expect(validateListingSchedule('',{now})).toBeNull();
    for(const value of ['2027-01-01T09:00','2026-12-31T11:00:00Z','2027-05-01T09:00:00Z','no-date'])
      expect(()=>validateListingSchedule(value,{now})).toThrow();
    expect(()=>validateListingSchedule('2027-01-01T09:00:00Z',{now,perishableEndDate:'2027-01-01T00:00:00Z'})).toThrow('péremption');
  });
  it('never bypasses the scheduler if the approved date is already past',()=>{
    expect(approvalPublicationStatus({scheduledPublishAt:new Date(now-1)},now)).toBe('scheduled');
    expect(approvalPublicationStatus({},now)).toBe('approved');
    expect(approvalPublicationStatus({scheduledPublishAt:new Date(now-1),scheduledPublishedAt:now},now)).toBe('approved');
  });
  it('edits dates before publication and treats publish now as a guarded due record',()=>{
    const product={status:'scheduled',scheduledPublishAt:new Date(now.getTime()+86400000)};
    const guard=listingProductGuard(product);
    editListingSchedule(product,'',now);
    expect(product.scheduledPublishAt).toEqual(now);
    expect(product.status).toBe('scheduled');
    expect(guard.scheduledPublishAt).not.toEqual(now);
    expect(()=>editListingSchedule({status:'approved'},'2027-01-01T09:00:00Z',now)).toThrow('déjà publiée');
    expect(restoredListingStatus({status:'disabled',lastStatusBeforeDisable:'scheduled',listingFeeSettled:true,scheduledPublishAt:now})).toBe('scheduled');
  });
});
